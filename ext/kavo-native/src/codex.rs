mod approvals;
mod tools;
use super::{ApprovalInfo, CodexEvent, ToolInfo};
pub use approvals::Answer;
use approvals::Approvals;
use serde_json::{Value, json};
use std::{
    env,
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines},
    process::{Child, ChildStdin, ChildStdout, Command},
    sync::mpsc,
    time::{Instant, timeout},
};

type Result<T> = std::result::Result<T, String>;
const STARTUP: Duration = Duration::from_secs(20);
const INTERRUPT: Duration = Duration::from_secs(8);
const IDLE: Duration = Duration::from_secs(180);

pub enum Update {
    Event(Box<CodexEvent>),
    End(Result<String>),
}
pub struct Request {
    pub text: String,
    pub confirm: bool,
    pub model: String,
    pub answers: mpsc::UnboundedReceiver<Answer>,
    pub events: mpsc::UnboundedSender<Update>,
    pub cancelled: mpsc::Receiver<()>,
}

impl Request {
    fn emit(&self, kind: &str, id: &str, text: &str) {
        self.send(kind, id, text, None, None);
    }
    fn send(
        &self,
        kind: &str,
        id: &str,
        text: &str,
        tool: Option<ToolInfo>,
        approval: Option<ApprovalInfo>,
    ) {
        let _ = self.events.send(Update::Event(Box::new(CodexEvent {
            tool,
            approval,
            kind: kind.into(),
            id: id.into(),
            text: text.into(),
        })));
    }
}

// Keep child I/O and timers off the NSH VM thread. The command channel owns
// the session lifetime, and each turn has its own cancellation and output.
pub fn spawn(cwd: String, command: String) -> Result<mpsc::UnboundedSender<Request>> {
    let (tx, rx) = mpsc::unbounded_channel();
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

async fn serve(cwd: String, command: String, mut requests: mpsc::UnboundedReceiver<Request>) {
    let mut server: Option<Server> = None;
    let mut thread_id = None;
    loop {
        let request = if let Some(active) = &mut server {
            tokio::select! {
                next=requests.recv()=>next,
                notification=active.read_unprompted()=>{
                    if notification.is_err() { server=None; }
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
                    let _=request.events.send(Update::End(Ok("interrupted".into())));
                    continue;
                }
                result = timeout(STARTUP, Server::open(&cwd, &command, thread_id.as_deref(), request.confirm, &request.model)) => {
                    result.unwrap_or_else(|_| Err("Codex startup timed out".into()))
                }
            };
            match connected {
                Ok(s) => {
                    request.emit("connected", &s.thread, &s.model);
                    thread_id = Some(s.thread.clone());
                    server = Some(s);
                }
                Err(e) => {
                    let _ = request.events.send(Update::End(Err(e)));
                    continue;
                }
            }
        }
        let Some(connected) = server.as_mut() else {
            break;
        };
        let result = connected.turn(&mut request).await;
        if result.is_err() {
            server = None;
        }
        let _ = request.events.send(Update::End(result));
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
    lines: Lines<BufReader<ChildStdout>>,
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
    async fn open(
        folder: &str,
        command: &str,
        resume: Option<&str>,
        confirm: bool,
        selected: &str,
    ) -> Result<Self> {
        let cwd = super::projects::directory(folder)?;
        Self::launch(cli(command)?, &cwd, resume, confirm, selected).await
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
            lines: BufReader::new(child.stdout.take().ok_or("Codex stdout unavailable")?).lines(),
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
        cwd: &Path,
        resume: Option<&str>,
        confirm: bool,
        selected: &str,
    ) -> Result<Self> {
        let mut server = Self::initialize(command, cwd).await?;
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

    async fn write(&mut self, message: Value) -> Result<()> {
        let mut buf = message.to_string();
        buf.push('\n');
        self.stdin
            .write_all(buf.as_bytes())
            .await
            .map_err(|e| format!("Codex write failed: {e}"))
    }

    async fn read(&mut self) -> Result<Value> {
        let line = self
            .lines
            .next_line()
            .await
            .map_err(|e| e.to_string())?
            .ok_or("Codex disconnected")?;
        serde_json::from_str(&line).map_err(|e| format!("Invalid Codex message: {e}"))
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

    async fn request(&mut self, method: &str, params: Value) -> Result<u64> {
        self.sequence += 1;
        self.write(json!({"id":self.sequence,"method":method,"params":params}))
            .await?;
        Ok(self.sequence)
    }

    async fn rpc(&mut self, method: &str, params: Value) -> Result<Value> {
        let id = self.request(method, params).await?;
        loop {
            let mut msg = self.read_unprompted().await?;
            if msg["id"] != id {
                continue;
            }
            if let Some(error) = msg["error"]["message"].as_str() {
                return Err(format!("{method}: {error}"));
            }
            return Ok(msg["result"].take());
        }
    }

    async fn turn(&mut self, request: &mut Request) -> Result<String> {
        let params = json!({"threadId":self.thread,"input":[{"type":"text","text":request.text,"text_elements":[]}],
            "approvalPolicy":policy(self.confirm), "sandboxPolicy":{"type":"readOnly","networkAccess":false}});
        let result = timeout(STARTUP, self.rpc("turn/start", params))
            .await
            .map_err(|_| "Codex turn/start timed out")??;
        let turn = field(&result, "/turn/id")?;
        request.emit("started", turn, "");
        let mut approvals = Approvals::default();
        let mut interrupt = None;
        let mut deadline = Instant::now() + IDLE;
        loop {
            let msg = tokio::select! {
                biased;
                _=request.cancelled.recv(),if interrupt.is_none()=>{
                    let params=json!({"threadId":self.thread,"turnId":turn});
                    interrupt=Some(self.request("turn/interrupt",params).await?);
                    deadline=Instant::now()+INTERRUPT;
                    continue;
                }
                Some(answer)=request.answers.recv(),if interrupt.is_none() && approvals.waiting()=>{
                    approvals.answer(request,self,answer).await?;
                    deadline=Instant::now()+IDLE;
                    continue;
                }
                _=tokio::time::sleep_until(deadline),if interrupt.is_some() || !approvals.waiting()=>{
                    let message = if interrupt.is_some() {
                        "Codex did not confirm cancellation. Connection closed."
                    } else {
                        "Codex stopped responding. Connection closed."
                    };
                    return Err(message.into());
                }
                next=self.read()=> next?,
            };
            let p = &msg["params"];
            if msg.get("id").is_some() && msg.get("method").is_some() {
                if interrupt.is_some()
                    || p["threadId"] != self.thread
                    || p["turnId"] != turn
                    || !approvals.enqueue(&msg, request, &self.cwd)
                {
                    self.unsupported(&msg).await?;
                }
                continue;
            }
            if interrupt.is_some_and(|id| msg["id"] == id)
                && let Some(e) = msg["error"]["message"].as_str()
            {
                return Err(format!("turn/interrupt: {e}"));
            }
            if p["threadId"] != self.thread {
                continue;
            }
            if msg["method"] == "serverRequest/resolved" && interrupt.is_none() {
                approvals.resolve(request, &p["requestId"]);
                deadline = Instant::now() + IDLE;
                continue;
            }
            if msg["method"] == "turn/completed" && p["turn"]["id"] == turn {
                return match field(p, "/turn/status")? {
                    "completed" => Ok("completed".into()),
                    "interrupted" => Ok("interrupted".into()),
                    "failed" => Err(p["turn"]["error"]["message"]
                        .as_str()
                        .unwrap_or("Codex turn failed")
                        .into()),
                    status => Err(format!("Unexpected Codex turn status: {status}")),
                };
            }
            if p["turnId"] != turn {
                continue;
            }
            if interrupt.is_none() {
                deadline = Instant::now() + IDLE;
            }
            match msg["method"].as_str() {
                Some("item/agentMessage/delta") => {
                    if let Some(delta) = p["delta"].as_str().filter(|d| !d.is_empty()) {
                        request.emit("delta", field(p, "/itemId")?, delta);
                    }
                }
                Some("item/completed") if p["item"]["type"] == "agentMessage" => {
                    if let Some(text) = p["item"]["text"].as_str() {
                        request.emit("message", field(p, "/item/id")?, text);
                    }
                }
                Some("item/started" | "item/completed") => {
                    let done = msg["method"] == "item/completed";
                    if let Some(mut tool) = tools::describe(&p["item"], done) {
                        if tool.cwd.is_empty() {
                            tool.cwd.clone_from(&self.cwd);
                        }
                        let id = field(p, "/item/id")?;
                        if done {
                            approvals.finish_item(request, id);
                        } else if p["item"]["type"] == "fileChange" {
                            approvals.files.insert(id.into(), tool.target.clone());
                        }
                        request.send("tool", id, "", Some(tool), None);
                    }
                }
                Some("item/commandExecution/outputDelta" | "item/fileChange/outputDelta") => {
                    if let Some(delta) = p["delta"].as_str() {
                        request.emit("output", field(p, "/itemId")?, delta);
                    }
                }
                _ => {}
            }
        }
    }
}

#[cfg(all(test, unix))]
mod tests;
