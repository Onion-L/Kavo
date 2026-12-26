mod approvals;
mod events;
mod tools;
mod turn;

pub use approvals::Answer;
pub use events::{ApprovalInfo, CodexEvent, ToolInfo, TurnOutcome};
use serde_json::{Value, json};
use std::{
    env,
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    process::{Child, ChildStdin, ChildStdout, Command},
    sync::mpsc,
    time::{Instant, timeout, timeout_at},
};
use turn::{Step, Turn};

type Result<T> = std::result::Result<T, String>;
const STARTUP: Duration = Duration::from_secs(20);
const INTERRUPT: Duration = Duration::from_secs(8);
const WRITE: Duration = Duration::from_secs(2);
const IDLE: Duration = Duration::from_secs(180);

pub const EVENTS: usize = 32;
const CONTROL_SLOTS: usize = 8;
const MAX_FRAME: usize = 1024 * 1024;
const MAX_OUTPUT: usize = 64 * 1024;

pub enum Update {
    Event(Box<CodexEvent>),
    End(TurnOutcome),
}

pub enum Delivery {
    NotSent,
    InFlight,
    Confirmed,
}

pub struct Request {
    pub pending_text: Option<(String, String)>,
    pub delivery: Delivery,
    pub text: String,
    pub confirm: bool,
    pub model: String,
    pub answers: mpsc::Receiver<Answer>,
    pub events: mpsc::Sender<Update>,
    pub cancelled: mpsc::Receiver<()>,
}

impl Request {
    fn delta(&mut self, id: &str, text: &str) -> Result<()> {
        if self
            .pending_text
            .as_ref()
            .is_some_and(|(previous, _)| previous != id)
        {
            self.flush_text()?;
        }
        if self.events.capacity() > CONTROL_SLOTS {
            self.flush_text()?;
            return self.emit("delta", id, text);
        }
        let (_, pending) = self
            .pending_text
            .get_or_insert_with(|| (id.to_owned(), String::new()));
        if pending.len() + text.len() > MAX_FRAME {
            return Err("Codex text backlog too large. Connection closed.".into());
        }
        pending.push_str(text);
        Ok(())
    }

    fn flush_text(&mut self) -> Result<()> {
        if let Some((id, text)) = self.pending_text.take() {
            self.emit("delta", &id, &text)?;
        }
        Ok(())
    }

    fn end(mut self, result: Result<String>) {
        let result = self.flush_text().and(result);
        let outcome = match result {
            Ok(status) => TurnOutcome {
                status,
                error: String::new(),
            },
            Err(error) => TurnOutcome {
                status: match self.delivery {
                    Delivery::NotSent => "notSent",
                    Delivery::InFlight => "unknown",
                    Delivery::Confirmed => "failed",
                }
                .into(),
                error,
            },
        };
        let _ = self.events.try_send(Update::End(outcome));
    }

    fn emit(&self, kind: &str, id: &str, text: &str) -> Result<()> {
        self.send(kind, id, text, None, None)
    }
    fn send(
        &self,
        kind: &str,
        id: &str,
        text: &str,
        tool: Option<ToolInfo>,
        approval: Option<ApprovalInfo>,
    ) -> Result<()> {
        // One producer per turn. Always leave a slot for the outcome, even on overload.
        if self.events.capacity() <= 1 {
            return Err("Codex event queue full. Connection closed.".into());
        }
        let event = CodexEvent {
            tool,
            approval,
            kind: kind.into(),
            id: id.into(),
            text: text.into(),
        };
        if event.bytes() > MAX_FRAME {
            return Err("Codex event exceeds the size limit.".into());
        }
        self.events
            .try_send(Update::Event(Box::new(event)))
            .map_err(|_| "Codex event receiver unavailable".into())
    }
}

// Keep child I/O and timers off the NSH VM thread. The command channel owns
// the session lifetime, and each turn has its own cancellation and output.
pub fn spawn(cwd: String, command: String) -> Result<mpsc::Sender<Request>> {
    let (tx, rx) = mpsc::channel(1);
    run_worker(serve(cwd, command, rx))?;
    Ok(tx)
}

pub fn run_worker(task: impl Future<Output = ()> + Send + 'static) -> Result<()> {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|e| e.to_string())?;
    std::thread::Builder::new()
        .name("kavo-codex".into())
        .spawn(move || {
            runtime.block_on(task);
        })
        .map_err(|e| e.to_string())?;
    Ok(())
}

// Keep this binding across server restarts. A path can point elsewhere on resume.
#[derive(PartialEq)]
struct SessionDirectory<'a> {
    folder: &'a str,
    path: PathBuf,
    #[cfg(unix)]
    identity: (u64, u64),
}

impl<'a> SessionDirectory<'a> {
    fn bind(folder: &'a str) -> Result<Self> {
        let path = super::projects::directory(folder)?;
        #[cfg(unix)]
        let identity = {
            use std::os::unix::fs::MetadataExt;
            let info = path.metadata().map_err(|e| e.to_string())?;
            (info.dev(), info.ino())
        };
        Ok(Self {
            folder,
            path,
            #[cfg(unix)]
            identity,
        })
    }

    fn verify(&self) -> Result<()> {
        if Self::bind(self.folder).as_ref() != Ok(self) {
            return Err("The project directory changed or is unavailable. Check the original folder before continuing.".into());
        }
        Ok(())
    }
}

async fn serve(cwd: String, command: String, mut requests: mpsc::Receiver<Request>) {
    let directory = match SessionDirectory::bind(&cwd) {
        Ok(directory) => directory,
        Err(error) => {
            if let Some(request) = requests.recv().await {
                request.end(Err(error));
            }
            return;
        }
    };
    let mut server: Option<Server> = None;
    let mut thread_id = None;
    loop {
        let request = if let Some(active) = &mut server {
            tokio::select! {
                next=requests.recv()=>next,
                notification=active.read_unprompted()=>{
                    if notification.is_err() {
                        active.terminate().await;
                        server=None;
                    }
                    continue;
                }
            }
        } else {
            requests.recv().await
        };
        let Some(mut request) = request else { break };
        // Reconfirm the sandbox and effective model before applying a mode change.
        if server
            .as_ref()
            .is_some_and(|s| s.confirm != request.confirm || s.selected != request.model)
        {
            server = None;
        }
        if server.is_none() {
            let connected = tokio::select! {
                biased;
                _=request.cancelled.recv()=>{
                    request.end(Ok("interrupted".into()));
                    continue;
                }
                result = timeout(STARTUP, Server::open(&directory, &command, thread_id.as_deref(), request.confirm, &request.model)) => {
                    result.unwrap_or_else(|_| Err("Codex startup timed out".into()))
                }
            };
            match connected {
                Ok(s) => {
                    if let Err(error) = request.emit("connected", &s.thread, &s.model) {
                        request.end(Err(error));
                        continue;
                    }
                    thread_id = Some(s.thread.clone());
                    server = Some(s);
                }
                Err(e) => {
                    request.end(Err(e));
                    continue;
                }
            }
        }
        let Some(connected) = server.as_mut() else {
            break;
        };
        let result = match directory.verify() {
            Ok(()) => connected.turn(&mut request).await,
            Err(error) => Err(error),
        };
        if result.is_err() {
            connected.terminate().await;
            server = None;
        }
        request.end(result);
    }
    if let Some(mut s) = server {
        drop(s.stdin);
        if timeout(Duration::from_secs(1), s.child.wait())
            .await
            .is_err()
        {
            let _ = s.child.kill().await;
        }
    }
}

fn executable(command: &str) -> Result<PathBuf> {
    if command != "codex" {
        let path = PathBuf::from(command);
        if path.is_absolute() && path.is_file() {
            return Ok(path);
        }
        return Err(
            "Use codex or an existing absolute path to the Codex CLI in Settings → Providers."
                .into(),
        );
    }
    let paths = env::var_os("PATH").unwrap_or_default();
    let mut dirs: Vec<_> = env::split_paths(&paths)
        .filter(|p| p.is_absolute())
        .collect();
    if let Some(home) = env::home_dir() {
        dirs.extend([home.join(".local/bin"), home.join(".cargo/bin")]);
    }
    #[cfg(target_os = "macos")]
    dirs.extend(
        [
            "/opt/homebrew/bin",
            "/usr/local/bin",
            "/Applications/Codex.app/Contents/Resources",
        ]
        .map(PathBuf::from),
    );
    let name = if cfg!(windows) { "codex.exe" } else { "codex" };
    dirs.into_iter()
        .map(|dir| dir.join(name))
        .find(|p| p.is_file())
        .ok_or_else(|| {
            "Codex CLI not found. Install codex or set its path in Settings → Providers.".into()
        })
}

fn cli(command: &str) -> Result<Command> {
    let mut command = Command::new(executable(command)?);
    command.args(["app-server", "--listen", "stdio://"]);
    Ok(command)
}

pub async fn list_models(folder: &str, command: &str) -> Result<Vec<String>> {
    let cwd = super::projects::directory(folder)?;
    timeout(STARTUP, async {
        let mut server = Server::initialize(cli(command)?, &cwd).await?;
        let mut models = Vec::new();
        let mut cursor = Value::Null;
        loop {
            let page = server
                .rpc(
                    "model/list",
                    json!({"cursor":cursor,"limit":100,"includeHidden":false}),
                )
                .await?;
            for item in page["data"].as_array().ok_or("Invalid Codex model list")? {
                if item["hidden"] != true {
                    models.push(field(item, "/model")?.to_owned());
                }
            }
            if page["nextCursor"].is_null() {
                return Ok(models);
            }
            cursor = page["nextCursor"].clone();
        }
    })
    .await
    .map_err(|_| "Codex model list timed out")?
}

struct Server {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    frame: Vec<u8>,
    sequence: u64,
    thread: String,
    model: String,
    selected: String,
    confirm: bool,
    cwd: String,
}

fn field<'a>(data: &'a Value, path: &str) -> Result<&'a str> {
    data.pointer(path)
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("Invalid Codex response: missing {path}"))
}

fn policy(confirm: bool) -> &'static str {
    if confirm { "untrusted" } else { "never" }
}

impl Server {
    async fn terminate(&mut self) {
        let _ = timeout(Duration::from_secs(1), self.child.kill()).await;
    }

    async fn open(
        directory: &SessionDirectory<'_>,
        command: &str,
        resume: Option<&str>,
        confirm: bool,
        selected: &str,
    ) -> Result<Self> {
        directory.verify()?;
        Self::launch(cli(command)?, directory, resume, confirm, selected).await
    }

    async fn initialize(mut command: Command, cwd: &Path) -> Result<Self> {
        let mut child = command
            .current_dir(cwd)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| format!("Could not start Codex: {e}"))?;
        let mut server = Self {
            stdin: child.stdin.take().ok_or("Codex stdin unavailable")?,
            stdout: BufReader::new(child.stdout.take().ok_or("Codex stdout unavailable")?),
            frame: Vec::new(),
            child,
            sequence: 0,
            thread: String::new(),
            model: String::new(),
            selected: String::new(),
            confirm: false,
            cwd: cwd.to_string_lossy().into_owned(),
        };
        let hello = server
            .rpc(
                "initialize",
                json!({
                    "clientInfo":{"name":"kavo","title":"Kavo","version":env!("CARGO_PKG_VERSION")},
                    // Request the decision list and any additional command permissions.
                    "capabilities":{"experimentalApi":true}
                }),
            )
            .await?;
        field(&hello, "/userAgent")?;
        server.write(json!({"method":"initialized"})).await?;
        Ok(server)
    }

    async fn launch(
        command: Command,
        directory: &SessionDirectory<'_>,
        resume: Option<&str>,
        confirm: bool,
        selected: &str,
    ) -> Result<Self> {
        let cwd = directory.path.as_path();
        let mut server = Self::initialize(command, cwd).await?;
        directory.verify()?;
        server.confirm = confirm;
        server.selected = selected.to_owned();
        let mut params = json!({"cwd":cwd,"sandbox":"read-only","approvalPolicy":policy(confirm)});
        if !selected.is_empty() {
            params["model"] = json!(selected);
        }
        let method = if let Some(id) = resume {
            params["threadId"] = json!(id);
            "thread/resume"
        } else {
            "thread/start"
        };
        let result = server.rpc(method, params).await?;
        server.thread = field(&result, "/thread/id")?.into();
        server.model = field(&result, "/model")?.into();
        if !selected.is_empty() && selected != server.model {
            return Err(format!(
                "Codex selected {} instead of {selected}. Check your model configuration.",
                server.model
            ));
        }
        if resume.is_some_and(|id| id != server.thread) || Path::new(field(&result, "/cwd")?) != cwd
        {
            return Err("Codex returned a different thread or working directory".into());
        }
        if result["sandbox"]["type"] != "readOnly"
            || result["sandbox"]["networkAccess"] != false
            || result["approvalPolicy"] != policy(confirm)
        {
            return Err(
                "Codex did not confirm the requested read-only sandbox and approval policy".into(),
            );
        }
        Ok(server)
    }

    fn encode(message: Value) -> Result<Vec<u8>> {
        let mut bytes = message.to_string().into_bytes();
        bytes.push(b'\n');
        if bytes.len() > MAX_FRAME {
            return Err("Codex request exceeds the frame limit.".into());
        }
        Ok(bytes)
    }

    async fn write(&mut self, message: Value) -> Result<()> {
        self.write_frame(Self::encode(message)?).await
    }

    async fn write_frame(&mut self, bytes: Vec<u8>) -> Result<()> {
        timeout(WRITE, self.stdin.write_all(&bytes))
            .await
            .map_err(|_| "Codex write timed out")?
            .map_err(|e| format!("Codex write failed: {e}"))
    }

    async fn read(&mut self) -> Result<Value> {
        // select! can cancel a partial read. Account for bytes already in the frame.
        let remaining = MAX_FRAME + 1 - self.frame.len();
        let n = (&mut self.stdout)
            .take(remaining as u64)
            .read_until(b'\n', &mut self.frame)
            .await
            .map_err(|e| e.to_string())?;
        if self.frame.len() > MAX_FRAME {
            return Err("Codex response exceeds the frame limit.".into());
        }
        if n == 0 || !self.frame.ends_with(b"\n") {
            return Err("Codex disconnected".into());
        }
        let value =
            serde_json::from_slice(&self.frame).map_err(|e| format!("Invalid Codex message: {e}"));
        self.frame.clear();
        value
    }

    async fn unsupported(&mut self, msg: &Value) -> Result<()> {
        self.write(json!({"id":msg["id"],"error":{"code":-32601,"message":"Unsupported or inactive Kavo request"}})).await
    }

    async fn read_unprompted(&mut self) -> Result<Value> {
        loop {
            let value = self.read().await?;
            if value.get("id").is_none() || value.get("method").is_none() {
                return Ok(value);
            }
            self.unsupported(&value).await?;
        }
    }

    fn prepare(&self, method: &str, params: Value) -> Result<Vec<u8>> {
        Self::encode(json!({"id":self.sequence+1,"method":method,"params":params}))
    }

    async fn send_request(&mut self, frame: Vec<u8>) -> Result<u64> {
        self.write_frame(frame).await?;
        self.sequence += 1;
        Ok(self.sequence)
    }

    async fn rpc(&mut self, method: &str, params: Value) -> Result<Value> {
        let frame = self.prepare(method, params)?;
        let response = self.rpc_frame(frame).await?;
        Self::result(method, response)
    }

    async fn rpc_frame(&mut self, frame: Vec<u8>) -> Result<Value> {
        let id = self.send_request(frame).await?;
        loop {
            let msg = self.read_unprompted().await?;
            if msg["id"] == id {
                return Ok(msg);
            }
        }
    }

    fn result(method: &str, mut msg: Value) -> Result<Value> {
        if let Some(error) = msg["error"]["message"].as_str() {
            return Err(format!("{method}: {error}"));
        }
        Ok(msg["result"].take())
    }

    async fn turn(&mut self, request: &mut Request) -> Result<String> {
        let params = json!({"threadId":self.thread,"input":[{"type":"text","text":request.text,"text_elements":[]}],
            "approvalPolicy":policy(self.confirm), "sandboxPolicy":{"type":"readOnly","networkAccess":false}});
        let frame = self.prepare("turn/start", params)?;
        // After dispatch the request may already have run. Wait for its ID before interrupting.
        if request.cancelled.is_closed()
            || !request.cancelled.is_empty()
            || request.events.is_closed()
        {
            return Ok("interrupted".into());
        }
        request.delivery = Delivery::InFlight;
        let mut stopping = None;
        let result = {
            let start = timeout(STARTUP, self.rpc_frame(frame));
            tokio::pin!(start);
            tokio::select! {
                result = &mut start => result,
                _ = request.cancelled.recv() => {
                    let deadline = Instant::now() + INTERRUPT;
                    stopping = Some(deadline);
                    timeout_at(deadline, &mut start).await
                        .map_err(|_| "Codex did not return a turn ID before cancellation timed out")?
                }
            }.map_err(|_| "Codex turn/start timed out")??
        };
        // Only an explicit JSON-RPC rejection proves that no turn was started.
        if result.get("result").is_none()
            && matches!(result["error"]["code"].as_i64(), Some(-32602..=-32600))
            && result["error"]["message"].is_string()
        {
            request.delivery = Delivery::Confirmed;
        }
        let result = Self::result("turn/start", result)?;
        let turn = field(&result, "/turn/id")?;
        request.emit("started", turn, "")?;
        let thread = self.thread.clone();
        let cwd = self.cwd.clone();
        let mut state = Turn::new(&thread, turn, &cwd);
        let mut interrupt = None;
        let mut deadline = Instant::now() + IDLE;
        loop {
            if let Some(limit) = stopping.take() {
                deadline = limit;
                let params = json!({"threadId":self.thread,"turnId":turn});
                interrupt = Some(
                    timeout_at(
                        limit,
                        self.send_request(self.prepare("turn/interrupt", params)?),
                    )
                    .await
                    .map_err(|_| "Codex interrupt write timed out")??,
                );
            }
            let msg = tokio::select! {
                biased;
                _=request.cancelled.recv(),if interrupt.is_none()=>{
                    stopping = Some(Instant::now()+INTERRUPT);
                    continue;
                }
                Some(answer)=request.answers.recv(),if interrupt.is_none() && state.approvals.waiting()=>{
                    request.flush_text()?;
                    if let Some(reply) = state.approvals.reply(&answer) {
                        self.write(reply).await?;
                        request.emit("resolved", &answer.id, &answer.choice)?;
                    }
                    deadline=Instant::now()+IDLE;
                    continue;
                }
                _=tokio::time::sleep_until(deadline),if interrupt.is_some() || !state.approvals.waiting()=>{
                    let message = if interrupt.is_some() {
                        "Codex did not confirm cancellation. Connection closed."
                    } else {
                        "Codex stopped responding. Connection closed."
                    };
                    return Err(message.into());
                }
                next=self.read()=> next?,
            };
            match state.receive(request, &msg, interrupt)? {
                Step::End(status) => return Ok(status.into()),
                Step::Progress if interrupt.is_none() => deadline = Instant::now() + IDLE,
                Step::Progress | Step::Ignore => {}
                Step::Unsupported => {
                    if interrupt.is_some() {
                        timeout_at(deadline, self.unsupported(&msg))
                            .await
                            .map_err(|_| "Codex cancellation timed out")??;
                    } else {
                        self.unsupported(&msg).await?;
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod state_tests;

#[cfg(all(test, unix))]
mod tests;
