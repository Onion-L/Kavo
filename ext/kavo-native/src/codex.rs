use super::CodexEvent;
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
    Event(CodexEvent),
    End(Result<String>),
}
pub struct Request {
    pub text: String,
    pub events: mpsc::UnboundedSender<Update>,
    pub cancelled: mpsc::Receiver<()>,
}

impl Request {
    fn emit(&self, kind: &str, id: &str, text: &str) {
        let _ = self.events.send(Update::Event(CodexEvent {
            kind: kind.into(),
            id: id.into(),
            text: text.into(),
        }));
    }
}

// Keep child I/O and timers off the NSH VM thread. The command channel owns
// the session lifetime, and each turn has its own cancellation and output.
pub fn spawn(cwd: String, command: String) -> Result<mpsc::UnboundedSender<Request>> {
    let (tx, rx) = mpsc::unbounded_channel();
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|e| e.to_string())?;
    std::thread::Builder::new()
        .name("kavo-codex".into())
        .spawn(move || {
            runtime.block_on(serve(cwd, command, rx));
        })
        .map_err(|e| e.to_string())?;
    Ok(tx)
}

async fn serve(cwd: String, command: String, mut requests: mpsc::UnboundedReceiver<Request>) {
    let mut server: Option<Server> = None;
    let mut thread_id = None;
    loop {
        let request = if let Some(active) = &mut server {
            tokio::select! {
                next=requests.recv()=>next,
                notification=active.read()=>{
                    if notification.is_err() { server=None; }
                    continue;
                }
            }
        } else {
            requests.recv().await
        };
        let Some(mut request) = request else { break };
        if server.is_none() {
            let connected = tokio::select! {
                biased;
                _=request.cancelled.recv()=>{
                    let _=request.events.send(Update::End(Ok("interrupted".into())));
                    continue;
                }
                result = timeout(STARTUP, Server::open(&cwd, &command, thread_id.as_deref())) => {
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

struct Server {
    child: Child,
    stdin: ChildStdin,
    lines: Lines<BufReader<ChildStdout>>,
    sequence: u64,
    thread: String,
    model: String,
}

fn field<'a>(data: &'a Value, path: &str) -> Result<&'a str> {
    data.pointer(path)
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("Invalid Codex response: missing {path}"))
}

impl Server {
    async fn open(folder: &str, command: &str, resume: Option<&str>) -> Result<Self> {
        let cwd = super::projects::directory(folder)?;
        let mut command = Command::new(executable(command)?);
        command.args(["app-server", "--listen", "stdio://"]);
        Self::launch(command, &cwd, resume).await
    }

    async fn launch(mut command: Command, cwd: &Path, resume: Option<&str>) -> Result<Self> {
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
        };
        let hello = server
            .rpc(
                "initialize",
                json!({
                    "clientInfo":{"name":"kavo","title":"Kavo","version":env!("CARGO_PKG_VERSION")},
                    "capabilities":null
                }),
            )
            .await?;
        field(&hello, "/userAgent")?;
        server.write(json!({"method":"initialized"})).await?;
        let mut params = json!({"cwd":cwd,"sandbox":"read-only","approvalPolicy":"never"});
        let method = if let Some(id) = resume {
            params["threadId"] = json!(id);
            "thread/resume"
        } else {
            "thread/start"
        };
        let result = server.rpc(method, params).await?;
        server.thread = field(&result, "/thread/id")?.into();
        server.model = field(&result, "/model")?.into();
        if resume.is_some_and(|id| id != server.thread) || Path::new(field(&result, "/cwd")?) != cwd
        {
            return Err("Codex returned a different thread or working directory".into());
        }
        if result["sandbox"]["type"] != "readOnly"
            || result["sandbox"]["networkAccess"] != false
            || result["approvalPolicy"] != "never"
        {
            return Err("Codex did not confirm a read-only sandbox".into());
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
        loop {
            let line = self
                .lines
                .next_line()
                .await
                .map_err(|e| e.to_string())?
                .ok_or("Codex disconnected")?;
            let value: Value =
                serde_json::from_str(&line).map_err(|e| format!("Invalid Codex message: {e}"))?;
            if value.get("id").is_some() && value.get("method").is_some() {
                // A server request must not hang the turn or silently grant access.
                self.write(json!({"id":value["id"],"error":{"code":-32601,"message":"Unsupported in Kavo read-only chat"}})).await?;
                continue;
            }
            return Ok(value);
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
            let mut msg = self.read().await?;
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
            "approvalPolicy":"never", "sandboxPolicy":{"type":"readOnly","networkAccess":false}});
        let result = timeout(STARTUP, self.rpc("turn/start", params))
            .await
            .map_err(|_| "Codex turn/start timed out")??;
        let turn = field(&result, "/turn/id")?;
        request.emit("started", turn, "");
        let mut interrupt = None;
        let mut deadline = Instant::now() + IDLE;
        loop {
            let msg = tokio::select! {
                _=request.cancelled.recv(),if interrupt.is_none()=>{
                    let params=json!({"threadId":self.thread,"turnId":turn});
                    interrupt=Some(self.request("turn/interrupt",params).await?);
                    deadline=Instant::now()+INTERRUPT;
                    continue;
                }
                _=tokio::time::sleep_until(deadline)=>{
                    let message = if interrupt.is_some() {
                        "Codex did not confirm cancellation. Connection closed."
                    } else {
                        "Codex stopped responding. Connection closed."
                    };
                    return Err(message.into());
                }
                next=self.read()=> next?,
            };
            if interrupt.is_some_and(|id| msg["id"] == id)
                && let Some(e) = msg["error"]["message"].as_str()
            {
                return Err(format!("turn/interrupt: {e}"));
            }
            let p = &msg["params"];
            if p["threadId"] != self.thread {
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
                _ => {}
            }
        }
    }
}

#[cfg(all(test, unix))]
mod tests;
