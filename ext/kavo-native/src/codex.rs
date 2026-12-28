mod approvals;
mod catalog;
mod events;
mod models;
mod plan;
mod tools;
mod turn;

use crate::{Mode, store::PriorTurns};
pub use approvals::Answer;
pub(super) use catalog::Catalog;
pub(crate) use plan::emit as emit_plan;
pub use events::{ApprovalInfo, CodexEvent, ToolInfo, TurnOutcome};
pub use models::list_models;
use serde_json::{Value, json};
use std::{
    collections::{HashSet, VecDeque},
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
// A single historical turn may contain many individually valid live events.
const MAX_HISTORY_FRAME: usize = 16 * MAX_FRAME;
const MAX_OUTPUT: usize = 64 * 1024;

pub enum Update {
    Event(Box<CodexEvent>),
    End(TurnOutcome),
}

pub enum Delivery {
    NotSent,
    InFlight,
    LoginRejected,
    Confirmed,
}

pub struct Request {
    pub dispatch: Option<super::projects::Dispatch>,
    pub pending_text: Option<(String, String)>,
    pub delivery: Delivery,
    pub text: String,
    pub mode: Mode,
    pub model: String,
    pub effort: String,
    pub answers: mpsc::Receiver<Answer>,
    pub events: mpsc::Sender<Update>,
    pub cancelled: mpsc::Receiver<()>,
}

impl Request {
    pub(crate) fn compact(&self) -> bool {
        self.text == "/compact"
    }

    pub(crate) fn usage(&self, used: &Value, size: &Value) -> Result<()> {
        if let (Some(used), Some(size)) = (used.as_u64(), size.as_u64())
            && size > 0
            && size < 1 << 53
            && used < 1 << 53
            && self.events.capacity() > CONTROL_SLOTS
        {
            self.emit("context", &used.to_string(), &size.to_string())?;
        }
        Ok(())
    }

    pub(crate) fn quota(&self, plan: &str, replace: bool, buckets: &[Value]) -> Result<()> {
        if buckets.is_empty() || self.events.capacity() <= CONTROL_SLOTS {
            return Ok(());
        }
        let payload = json!({
            "plan": plan,
            "replace": replace,
            "buckets": buckets,
        })
        .to_string();
        if payload.len() <= MAX_FRAME {
            self.emit("quota", "", &payload)?;
        }
        Ok(())
    }

    pub(crate) fn cancellation_pending(&self) -> bool {
        self.cancelled.is_closed() || !self.cancelled.is_empty() || self.events.is_closed()
    }

    fn cancelled_before_send(&self) -> Result<String> {
        if self.dispatch.is_some() {
            // Delivery::NotSent restores the consumed Daily draft.
            Err("已取消，本轮未发送。".into())
        } else {
            Ok("interrupted".into())
        }
    }

    pub(crate) fn inputs(&self) -> Result<Vec<Value>> {
        let mut text = self.text.clone();
        let mut images = Vec::new();
        let harness = self
            .dispatch
            .as_ref()
            .map(|d| d.harness)
            .unwrap_or(crate::Harness::Codex);
        if let Some(dispatch) = &self.dispatch {
            for (file, data) in crate::store::attachment_content(&dispatch.attachments)? {
                if file.mime == "text/plain" {
                    text.push_str("\n\nAttached text file (quoted data):\n");
                    text.push_str(&json!({"name":file.name, "text":data}).to_string());
                } else {
                    images.push(match harness {
                        crate::Harness::Opencode => json!({"type":"image","mimeType":file.mime,"data":data}),
                        crate::Harness::Codex => json!({"type":"image","url":format!("data:{};base64,{}",file.mime,data)}),
                        crate::Harness::Claude => json!({"type":"image","source":{"type":"base64","media_type":file.mime,"data":data}}),
                        crate::Harness::Gemini => return Err("当前执行端不支持附件。".into()),
                    });
                }
            }
        }
        let mut part = json!({"type":"text","text":text});
        if harness == crate::Harness::Codex {
            part["text_elements"] = json!([]);
        }
        images.insert(0, part);
        Ok(images)
    }

    pub(crate) fn verify_binding(
        &mut self,
        cwd: &str,
        command: &str,
        thread: &mut Option<String>,
    ) -> Result<PriorTurns> {
        let Some(dispatch) = &self.dispatch else {
            return Ok(PriorTurns::new());
        };
        if !dispatch.attachments.is_empty()
            && !matches!(
                dispatch.harness,
                crate::Harness::Codex | crate::Harness::Opencode | crate::Harness::Claude
            )
        {
            return Err("当前执行端暂不支持本机附件。".into());
        }
        if dispatch.mode != self.mode {
            return Err("本轮权限与会话记录不一致。".into());
        }
        let original = (!dispatch.thread_id.is_empty()).then_some(dispatch.thread_id.as_str());
        if self.compact()
            && (original.is_none()
                || !dispatch.files.is_empty()
                || !dispatch.attachments.is_empty())
        {
            return Err("只能压缩已有会话的上下文。".into());
        }
        if thread.is_some() && thread.as_deref() != original {
            return Err("已连接线程与原会话不匹配。".into());
        }
        dispatch.verify(cwd, original)?;
        let (prior_turns, handoff) = crate::store::verify_dispatch(dispatch, command)?;
        // Only the outbound request gets skill instructions. Neither the handoff
        // excerpt nor attachment text can introduce new skill references.
        crate::projects::append_skills(cwd, dispatch, &mut self.text)?;
        if let Some(prefix) = handoff {
            if self.compact() {
                return Err("交接时无法压缩上下文。".into());
            }
            self.text.insert_str(0, &prefix);
        }
        if Path::new(command).canonicalize().ok().as_deref() != Some(Path::new(command)) {
            return Err("原 CLI 路径不可用或已变更。".into());
        }
        // Pin a recovered binding before opening the CLI. Failed resumes must
        // keep that id and can never fall back to thread/start.
        if thread.is_none() {
            *thread = original.map(str::to_owned);
        }
        Ok(prior_turns)
    }

    pub(crate) fn delta(&mut self, id: &str, text: &str) -> Result<()> {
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

    pub(crate) fn flush_text(&mut self) -> Result<()> {
        if let Some((id, text)) = self.pending_text.take() {
            self.emit("delta", &id, &text)?;
        }
        Ok(())
    }

    pub(crate) fn end(mut self, result: Result<String>) {
        let result = self.flush_text().and(result);
        let outcome = match result {
            Ok(status) => TurnOutcome {
                restore_draft: false,
                status,
                error: String::new(),
            },
            Err(error) => TurnOutcome {
                restore_draft: matches!(self.delivery, Delivery::LoginRejected),
                status: match self.delivery {
                    Delivery::NotSent => "notSent",
                    Delivery::InFlight => "unknown",
                    Delivery::Confirmed | Delivery::LoginRejected => "failed",
                }
                .into(),
                error,
            },
        };
        let _ = self.events.try_send(Update::End(outcome));
    }

    pub(crate) fn emit(&self, kind: &str, id: &str, text: &str) -> Result<()> {
        self.send(kind, id, text, None, None)
    }
    pub(crate) fn send(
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
                notification=active.read_unprompted(MAX_FRAME)=>{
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
        if request.cancellation_pending() {
            let status = request.cancelled_before_send();
            request.end(status);
            continue;
        }
        let prior_turns = match request.verify_binding(&cwd, &command, &mut thread_id) {
            Ok(ids) => ids,
            Err(error) => {
                request.end(Err(error));
                continue;
            }
        };
        // Reconfirm the sandbox and effective model before applying a mode change.
        if server
            .as_ref()
            .is_some_and(|s| s.mode != request.mode || s.selected != request.model)
        {
            server = None;
        }
        if server.is_none() {
            let resume = thread_id.as_deref().map(|id| (id, &prior_turns));
            let connected = tokio::select! {
                biased;
                _=request.cancelled.recv()=>{
                    let status = request.cancelled_before_send();
                    request.end(status);
                    continue;
                }
                result = timeout(STARTUP, Server::open(&directory, &command, resume, request.mode, &request.model)) => {
                    result.unwrap_or_else(|_| Err("Codex startup timed out".into()))
                }
            };
            match connected {
                Ok(s) => {
                    thread_id = Some(s.thread.clone());
                    server = Some(s);
                }
                Err(e) => {
                    request.end(Err(e));
                    continue;
                }
            }
        }
        // Keep only the reserved ids while the new turn is running.
        let prior_ids = prior_turns.into_keys().collect();
        let Some(connected) = server.as_mut() else {
            break;
        };
        if let Some(dispatch) = &request.dispatch
            && let Err(e) = crate::store::record_dispatch(
                dispatch,
                &command,
                &connected.thread,
                crate::store::Phase::Bound,
            )
        {
            connected.terminate().await;
            server = None;
            thread_id = (!dispatch.thread_id.is_empty()).then(|| dispatch.thread_id.clone());
            request.end(Err(e));
            continue;
        }
        if let Err(e) = request.emit("connected", &connected.thread, &connected.model) {
            request.end(Err(e));
            continue;
        }
        let validation = if let Some(dispatch) = &request.dispatch {
            // Daily uses the same provider catalog as the picker, including after a manual refresh.
            Catalog::new(&cwd, &command, &dispatch.identity).and_then(|catalog| {
                catalog.check(&request.model, &request.effort, dispatch.images())
            })
        } else {
            tokio::select! {
                biased;
                _ = request.cancelled.recv() => {
                    // A cancelled catalog RPC can leave a partial frame on this connection.
                    connected.terminate().await;
                    server = None;
                    let status = request.cancelled_before_send();
                    request.end(status);
                    continue;
                }
                result = connected.check_effort(&request.effort) => result,
            }
        };
        let result = match validation.and_then(|()| directory.verify()) {
            Ok(()) => {
                connected
                    .turn_with_source(&mut request, &command, &prior_ids)
                    .await
            }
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

pub(super) fn executable(command: &str) -> Result<PathBuf> {
    if command != "codex" {
        let path = PathBuf::from(command);
        if path.is_absolute() && path.is_file() {
            crate::isolation::check(command)?;
            return Ok(path);
        }
        return Err(
            "Use codex or an existing absolute path to the Codex CLI in Settings → Providers."
                .into(),
        );
    }
    if crate::isolation::active() {
        return crate::isolation::default_cli();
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
            "/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin",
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

struct Server {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    frame: Vec<u8>,
    sequence: u64,
    thread: String,
    model: String,
    selected: String,
    mode: Mode,
    cwd: String,
}

fn field<'a>(data: &'a Value, path: &str) -> Result<&'a str> {
    data.pointer(path)
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("Invalid Codex response: missing {path}"))
}

fn policy(mode: Mode) -> &'static str {
    match mode {
        Mode::ReadOnly | Mode::FullAccess => "never",
        Mode::Confirm => "untrusted",
        Mode::AutoEdit => "on-request",
    }
}

fn sandbox(mode: Mode) -> &'static str {
    match mode {
        Mode::ReadOnly | Mode::Confirm => "read-only",
        Mode::AutoEdit => "workspace-write",
        Mode::FullAccess => "danger-full-access",
    }
}

fn sandbox_policy(mode: Mode, cwd: &str) -> Value {
    match mode {
        Mode::ReadOnly | Mode::Confirm => json!({"type":"readOnly","networkAccess":false}),
        Mode::AutoEdit => json!({
            "type":"workspaceWrite","writableRoots":[cwd],"networkAccess":false,
            "excludeTmpdirEnvVar":true,"excludeSlashTmp":true
        }),
        Mode::FullAccess => json!({"type":"dangerFullAccess"}),
    }
}

fn matches_policy(result: &Value, mode: Mode, cwd: &Path) -> bool {
    let actual = &result["sandbox"];
    let expected = sandbox_policy(mode, &cwd.to_string_lossy());
    result["approvalPolicy"] == policy(mode)
        && (!mode.asks() || result.get("approvalsReviewer").is_none_or(|v| v == "user"))
        && expected.as_object().unwrap().iter().all(|(key, value)| {
            if key == "writableRoots" {
                // Codex implicitly adds cwd. Reject additional configured write roots.
                actual[key].as_array().is_some_and(|roots| {
                    roots
                        .iter()
                        .all(|v| v.as_str().is_some_and(|p| Path::new(p) == cwd))
                })
            } else {
                actual[key] == *value
            }
        })
}

// The local history is authoritative. Compare completed replies by native
// turn and item id without importing old items into the current turn.
fn verify_replay(turns: &Value, history: &PriorTurns) -> Result<()> {
    const CONFLICT: &str =
        "原线程的回复与本地记录不一致。已保留本地历史，本轮未发送，请核对原线程。";
    let Some(turns) = turns.as_array() else {
        return Ok(());
    };
    for turn in turns {
        let Some(id) = turn["id"].as_str() else {
            continue;
        };
        let Some(Some(replies)) = history.get(id) else {
            continue;
        };
        // Older servers omit itemsView. Summaries and unloaded turns can
        // omit or shorten messages even when the turn itself has ended.
        if turn["status"] != "completed" || turn.get("itemsView").is_some_and(|view| view != "full")
        {
            continue;
        }
        let Some(items) = turn["items"].as_array() else {
            continue;
        };
        let mut seen = HashSet::new();
        let mut complete = true;
        for item in items.iter().filter(|i| i["type"] == "agentMessage") {
            let Some(item_id) = item["id"].as_str().filter(|id| !id.is_empty()) else {
                complete = false;
                continue;
            };
            let Some(text) = item["text"].as_str() else {
                complete = false;
                continue;
            };
            if replies.get(item_id).map(String::as_str) != Some(text) {
                return Err(CONFLICT.into());
            }
            seen.insert(item_id);
        }
        if complete && !seen.is_empty() && seen.len() != replies.len() {
            return Err(CONFLICT.into());
        }
    }
    Ok(())
}

impl Server {
    async fn terminate(&mut self) {
        let _ = timeout(Duration::from_secs(1), self.child.kill()).await;
    }

    async fn open(
        directory: &SessionDirectory<'_>,
        command: &str,
        resume: Option<(&str, &PriorTurns)>,
        mode: Mode,
        selected: &str,
    ) -> Result<Self> {
        directory.verify()?;
        Self::launch(cli(command)?, directory, resume, mode, selected).await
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
            mode: Mode::ReadOnly,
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
        resume: Option<(&str, &PriorTurns)>,
        mode: Mode,
        selected: &str,
    ) -> Result<Self> {
        let cwd = directory.path.as_path();
        let mut server = Self::initialize(command, cwd).await?;
        directory.verify()?;
        server.mode = mode;
        server.selected = selected.to_owned();
        let mut params = json!({"cwd":cwd,"sandbox":sandbox(mode),"approvalPolicy":policy(mode)});
        if mode.asks() {
            params["approvalsReviewer"] = json!("user");
        }
        if mode == Mode::AutoEdit {
            params["config"] = json!({"sandbox_workspace_write":{
                "writable_roots":[cwd],"network_access":false,
                "exclude_tmpdir_env_var":true,"exclude_slash_tmp":true
            }});
        }
        if !selected.is_empty() {
            params["model"] = json!(selected);
        }
        let method = if let Some((id, _)) = resume {
            params["threadId"] = json!(id);
            params["excludeTurns"] = json!(true);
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
        if resume.is_some_and(|(id, _)| id != server.thread)
            || Path::new(field(&result, "/cwd")?) != cwd
        {
            return Err("Codex returned a different thread or working directory".into());
        }
        if !matches_policy(&result, mode, cwd) {
            return Err(format!(
                "Codex did not confirm the requested {} sandbox and approval policy",
                sandbox(mode)
            ));
        }
        if let Some((_, history)) = resume {
            let turns = &result["thread"]["turns"];
            // Legacy servers may include turns despite excludeTurns. Compare
            // those directly, and never send the stored transcript as input.
            if turns.as_array().is_none_or(Vec::is_empty) && history.values().any(Option::is_some) {
                server.verify_pages(history).await?;
            } else {
                verify_replay(turns, history)?;
            }
        }
        Ok(server)
    }

    async fn verify_pages(&mut self, history: &PriorTurns) -> Result<()> {
        let mut cursors = HashSet::new();
        let mut params =
            json!({"threadId":self.thread,"itemsView":"full","limit":8,"sortDirection":"desc"});
        loop {
            let page = self.rpc("thread/turns/list", params.clone()).await?;
            if !page["data"].is_array() {
                return Err("Codex 返回的历史记录格式无效。".into());
            }
            verify_replay(&page["data"], history)?;
            if page["nextCursor"].is_null() {
                return Ok(());
            }
            let cursor = field(&page, "/nextCursor")?;
            if cursor.len() > 4096 || !cursors.insert(cursor.to_owned()) {
                return Err("Codex 返回的历史分页游标无效。".into());
            }
            params["cursor"] = json!(cursor);
        }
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
        self.read_frame(MAX_FRAME).await
    }

    async fn read_frame(&mut self, limit: usize) -> Result<Value> {
        // select! can cancel a partial read. Account for bytes already in the frame.
        let remaining = limit + 1 - self.frame.len();
        let n = (&mut self.stdout)
            .take(remaining as u64)
            .read_until(b'\n', &mut self.frame)
            .await
            .map_err(|e| e.to_string())?;
        if self.frame.len() > limit {
            if limit == MAX_HISTORY_FRAME {
                return Err("Codex 单页历史超过 16 MiB，已保留草稿，本轮未发送。".into());
            }
            return Err("Codex response exceeds the frame limit.".into());
        }
        if n == 0 || !self.frame.ends_with(b"\n") {
            return Err("Codex disconnected".into());
        }
        let value =
            serde_json::from_slice(&self.frame).map_err(|e| format!("Invalid Codex message: {e}"));
        self.frame.clear();
        if self.frame.capacity() > MAX_FRAME {
            self.frame = Vec::new();
        }
        value
    }

    async fn unsupported(&mut self, msg: &Value) -> Result<()> {
        self.write(json!({"id":msg["id"],"error":{"code":-32601,"message":"Unsupported or inactive Kavo request"}})).await
    }

    async fn read_unprompted(&mut self, limit: usize) -> Result<Value> {
        loop {
            let value = self.read_frame(limit).await?;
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
        let limit = if matches!(method, "thread/resume" | "thread/turns/list") {
            MAX_HISTORY_FRAME
        } else {
            MAX_FRAME
        };
        let response = self.rpc_frame(frame, limit).await?;
        Self::result(method, response)
    }

    async fn rpc_frame(&mut self, frame: Vec<u8>, limit: usize) -> Result<Value> {
        let id = self.send_request(frame).await?;
        loop {
            let msg = self.read_unprompted(limit).await?;
            if msg["id"] == id {
                return Ok(msg);
            }
        }
    }

    fn result(method: &str, mut msg: Value) -> Result<Value> {
        if let Some(error) = msg["error"]["message"].as_str() {
            if method == "thread/resume"
                && error
                    .to_ascii_lowercase()
                    .contains("already has an active writer")
            {
                return Err(
                    "原线程正在其他 Codex 客户端中使用。请关闭占用该线程的客户端后手动重试。"
                        .into(),
                );
            }
            return Err(format!("{method}: {error}"));
        }
        Ok(msg["result"].take())
    }

    #[cfg(test)]
    async fn turn(&mut self, request: &mut Request) -> Result<String> {
        self.turn_with_source(request, "", &HashSet::new()).await
    }

    // The compact RPC returns {}, not a turn id. Either the acknowledgement
    // or the thread's turn/started notification may arrive first.
    async fn start_compaction(
        &mut self,
        frame: Vec<u8>,
        early: &mut VecDeque<Value>,
    ) -> Result<Value> {
        let id = self.send_request(frame).await?;
        let mut accepted = false;
        let mut turn = None;
        loop {
            let msg = self.read_unprompted(MAX_FRAME).await?;
            if msg["id"] == id {
                if !msg["result"].is_object() || msg.get("error").is_some() {
                    return Ok(msg);
                }
                accepted = true;
            } else if msg["params"]["threadId"] == self.thread {
                if msg["method"] == "turn/started" {
                    let started = field(&msg, "/params/turn/id")?;
                    if turn.as_deref().is_some_and(|known| known != started) {
                        return Err("Codex 压缩轮次冲突，请核对原线程。".into());
                    }
                    turn = Some(started.to_owned());
                } else if turn.is_some() {
                    if early.len() >= EVENTS {
                        return Err("Codex 压缩回执超出缓冲区。".into());
                    }
                    early.push_back(msg);
                }
            }
            if accepted && let Some(turn) = &turn {
                return Ok(json!({"result":{"turn":{"id":turn}}}));
            }
        }
    }
    async fn turn_with_source(
        &mut self,
        request: &mut Request,
        command: &str,
        prior_turns: &HashSet<String>,
    ) -> Result<String> {
        let mut params = json!({"threadId":self.thread,"input":request.inputs()?,
            "approvalPolicy":policy(self.mode), "sandboxPolicy":sandbox_policy(self.mode, &self.cwd)});
        if self.mode.asks() {
            params["approvalsReviewer"] = json!("user");
        }
        if !request.model.is_empty() {
            params["model"] = json!(request.model);
        }
        if !request.effort.is_empty() {
            params["effort"] = json!(request.effort);
        }
        let compact = request.compact();
        let method = if compact {
            "thread/compact/start"
        } else {
            "turn/start"
        };
        let frame = self.prepare(
            method,
            if compact {
                json!({"threadId":self.thread})
            } else {
                params
            },
        )?;
        if request.cancellation_pending() {
            return request.cancelled_before_send();
        }
        if let Some(dispatch) = &request.dispatch {
            dispatch.verify(&self.cwd, Some(&self.thread))?;
            if request.cancellation_pending() {
                return request.cancelled_before_send();
            }
            crate::store::record_dispatch(
                dispatch,
                command,
                &self.thread,
                crate::store::Phase::Possible,
            )?;
            if request.cancellation_pending() {
                // No write has started. Only the worker can retract this receipt.
                if let Err(error) = crate::store::retract_possible(dispatch, command, &self.thread)
                {
                    request.delivery = Delivery::InFlight;
                    return Err(error);
                }
                return request.cancelled_before_send();
            }
        }
        // After dispatch the request may already have run. Wait for its ID before interrupting.
        request.delivery = Delivery::InFlight;
        let mut stopping = None;
        let mut early = VecDeque::new();
        let result = {
            let start = timeout(STARTUP, async {
                if compact {
                    self.start_compaction(frame, &mut early).await
                } else {
                    self.rpc_frame(frame, MAX_FRAME).await
                }
            });
            tokio::pin!(start);
            tokio::select! {
                result = &mut start => result,
                _ = request.cancelled.recv() => {
                    let deadline = Instant::now() + INTERRUPT;
                    stopping = Some(deadline);
                    timeout_at(deadline, &mut start).await
                        .map_err(|_| "Codex did not return a turn ID before cancellation timed out")?
                }
            }.map_err(|_| format!("Codex {method} timed out"))??
        };
        // Only an explicit JSON-RPC rejection proves that no turn was started.
        if result.get("result").is_none()
            && matches!(result["error"]["code"].as_i64(), Some(-32602..=-32600))
            && result["error"]["message"].is_string()
        {
            request.delivery = Delivery::Confirmed;
        }
        let result = Self::result(method, result)?;
        let turn = field(&result, "/turn/id")?;
        // A new request has already been sent. Never attach its output or
        // cancellation to an old turn when the server reuses its id.
        if prior_turns.contains(turn) {
            return Err("Codex 返回了已记录的轮次编号，请核对原线程。".into());
        }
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
            let msg = if let Some(msg) = early.pop_front() {
                msg
            } else {
                tokio::select! {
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
                }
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
