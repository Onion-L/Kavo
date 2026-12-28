mod approvals;
mod catalog;
mod events;
mod goal;
pub(crate) mod interaction;
mod models;
mod plan;
mod tools;
mod turn;

use crate::{
    Mode,
    store::{ForkPoint, PriorTurns},
};
pub use approvals::Answer;
pub use interaction::Interaction;
pub(super) use catalog::Catalog;
pub(crate) use plan::emit as emit_plan;
pub use events::{ApprovalInfo, BackgroundInfo, CodexEvent, ToolInfo, TurnOutcome};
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
use goal::{Goal, GoalCommand, GoalReply};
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
// Codex starts the next turn of an active goal moments after the last one ends.
const GOAL_GRACE: Duration = Duration::from_secs(15);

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
    pub interactions: mpsc::Receiver<Interaction>,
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
    ) -> Result<(PriorTurns, Option<ForkPoint>)> {
        let Some(dispatch) = &self.dispatch else {
            return Ok((PriorTurns::new(), None));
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
        let (prior_turns, handoff, fork) = crate::store::verify_dispatch(dispatch, command)?;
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
        Ok((prior_turns, fork))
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
                    match notification {
                        // Codex resumed an active goal by itself. That turn has no
                        // approvals or display here: stop it and hold the goal.
                        Ok(msg) if msg["method"] == "turn/started"
                            && msg["params"]["threadId"] == active.thread =>
                        {
                            active.stop_unowned(msg["params"]["turn"]["id"].as_str()).await;
                        }
                        Ok(_) => {}
                        Err(_) => {
                            active.terminate().await;
                            server=None;
                        }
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
        let (prior_turns, fork) = match request.verify_binding(&cwd, &command, &mut thread_id) {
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
            let open = match (thread_id.as_deref(), fork.as_ref()) {
                (Some(id), _) => OpenThread::Resume(id, &prior_turns),
                (None, Some(point)) => OpenThread::Fork(point),
                (None, None) => OpenThread::Start,
            };
            let connected = tokio::select! {
                biased;
                _=request.cancelled.recv()=>{
                    let status = request.cancelled_before_send();
                    request.end(status);
                    continue;
                }
                result = timeout(STARTUP, Server::open(&directory, &command, open, request.mode, &request.model)) => {
                    result.unwrap_or_else(|_| Err("Codex startup timed out".into()))
                }
            };
            match connected {
                Ok(mut s) => {
                    if !matches!(open, OpenThread::Start)
                        && let Err(error) = s.hold_resumed_goal().await
                    {
                        s.terminate().await;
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
        if let Err(e) = request
            .emit("connected", &connected.thread, &connected.model)
            .and(if connected.goal.is_some() {
                connected.emit_goal(&request)
            } else {
                Ok(())
            })
        {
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

#[derive(Clone, Copy)]
enum OpenThread<'a> {
    Start,
    Resume(&'a str, &'a PriorTurns),
    Fork(&'a ForkPoint),
}

struct Server {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    frame: Vec<u8>,
    sequence: u64,
    version: Option<String>,
    thread: String,
    model: String,
    selected: String,
    mode: Mode,
    cwd: String,
    goal: Option<Goal>,
    goal_grace: Duration,
}

fn goal_status(status: &str) -> &'static str {
    match status {
        "active" => "进行中",
        "paused" => "已暂停",
        "blocked" => "受阻",
        "usageLimited" => "用量受限",
        "budgetLimited" => "已达预算",
        _ => "已完成",
    }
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
        open: OpenThread<'_>,
        mode: Mode,
        selected: &str,
    ) -> Result<Self> {
        directory.verify()?;
        Self::launch(cli(command)?, directory, open, mode, selected).await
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
            version: None,
            thread: String::new(),
            model: String::new(),
            selected: String::new(),
            mode: Mode::ReadOnly,
            cwd: cwd.to_string_lossy().into_owned(),
            goal: None,
            goal_grace: GOAL_GRACE,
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
        server.version = crate::cli_version::codex(field(&hello, "/userAgent")?);
        server.write(json!({"method":"initialized"})).await?;
        Ok(server)
    }

    async fn launch(
        command: Command,
        directory: &SessionDirectory<'_>,
        open: OpenThread<'_>,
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
        let method = match open {
            OpenThread::Start => "thread/start",
            OpenThread::Resume(id, _) => {
                params["threadId"] = json!(id);
                params["excludeTurns"] = json!(true);
                "thread/resume"
            }
            OpenThread::Fork(point) => {
                params["threadId"] = json!(point.thread);
                params["lastTurnId"] = json!(point.turn);
                params["excludeTurns"] = json!(true);
                "thread/fork"
            }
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
        if matches!(open, OpenThread::Resume(id, _) if id != server.thread)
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
        if let OpenThread::Fork(point) = open {
            if server.thread == point.thread
                || result["thread"]["forkedFromId"]
                    .as_str()
                    .is_some_and(|id| id != point.thread)
            {
                return Err("Codex 未返回独立的分叉线程，本轮未发送。".into());
            }
            // Older servers can ignore lastTurnId and include later turns.
            let page = server
                .rpc(
                    "thread/turns/list",
                    json!({
                        "threadId": server.thread, "limit": 1, "sortDirection": "desc"
                    }),
                )
                .await?;
            if page["data"][0]["id"] != point.turn || page["data"][0]["status"] != "completed" {
                return Err("Codex 分叉位置与所选回复不一致，本轮未发送。".into());
            }
        }
        if let OpenThread::Resume(_, history) = open {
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

    /// Reads (`thread/goal/get`) or changes the thread's goal and keeps the
    /// result. `None` when this Codex has no goals feature.
    ///
    /// `early` keeps the notifications that arrive before the answer: a goal is
    /// activated once its turn has begun, and that turn's items must not be lost.
    async fn goal(
        &mut self,
        method: &str,
        mut params: Value,
        mut early: Option<&mut VecDeque<Value>>,
    ) -> Result<Option<GoalReply>> {
        params["threadId"] = json!(self.thread);
        let id = self.send_request(self.prepare(method, params)?).await?;
        let mut response = loop {
            // With a live turn, an incoming approval is a separate request,
            // even if its numeric id matches this RPC's id.
            let msg = if early.is_some() {
                self.read().await?
            } else {
                self.read_unprompted(MAX_FRAME).await?
            };
            if msg["id"] == id && msg.get("method").is_none() {
                break msg;
            }
            if let Some(early) = early.as_deref_mut() {
                if early.len() >= EVENTS {
                    return Err("Codex 目标回执超出缓冲区。".into());
                }
                early.push_back(msg);
            }
        };
        let error = response["error"]["message"]
            .as_str()
            .map(str::to_owned);
        // As T3 Code reads it: the feature is off, or the method is unknown.
        let lower = error.as_deref().unwrap_or_default().to_ascii_lowercase();
        if error.is_some()
            && !["goals feature is disabled", "method not found", "unknown method", "not supported"]
                .iter()
                .any(|needle| lower.contains(needle))
        {
            return Err(format!("{method}: {}", error.unwrap_or_default()));
        }
        if error.is_some() {
            return Ok(None);
        }
        let result = response["result"].take();
        let reply = goal::goal_reply(method, &result);
        self.goal = match &reply {
            GoalReply::Goal(goal) => Some(goal.clone()),
            GoalReply::Cleared => None,
        };
        Ok(Some(reply))
    }

    fn emit_goal(&self, request: &Request) -> Result<()> {
        request.emit("goal", &self.thread, &goal::goal_payload(self.goal.as_ref()))
    }

    /// Codex continues an active goal as soon as the thread loads. No turn of
    /// Kavo's is running: hold it until the user's next message.
    async fn hold_resumed_goal(&mut self) -> Result<()> {
        if let Some(GoalReply::Goal(goal)) = self.goal("thread/goal/get", json!({}), None).await?
            && goal.active()
        {
            self.pause_goal().await?;
        }
        Ok(())
    }

    async fn pause_goal(&mut self) -> Result<()> {
        let reply = self.goal("thread/goal/set", json!({"status":"paused"}), None).await?;
        match reply {
            Some(GoalReply::Goal(goal)) if !goal.active() => Ok(()),
            _ => Err("Codex 未确认目标已暂停，请核对原线程。".into()),
        }
    }

    /// Leaves a goal paused between Kavo's turns: a turn without Kavo's
    /// approvals and display must never run.
    async fn hold_goal(&mut self, request: &Request) -> Result<()> {
        if self.goal.as_ref().is_some_and(Goal::active) {
            self.pause_goal().await?;
            self.emit_goal(request)?;
        }
        Ok(())
    }

    /// The turn Codex starts by itself after a completed goal turn; `None` when
    /// the goal ends, the user stops, or none follows.
    async fn next_goal_turn(
        &mut self,
        request: &mut Request,
        early: &mut VecDeque<Value>,
    ) -> Result<Option<String>> {
        // The previous turn no longer accepts steer or question replies while
        // we wait to see if the server starts its successor.
        request.emit("goalTurn", "", "")?;
        let limit = Instant::now() + self.goal_grace;
        loop {
            // Messages that arrived while an answer was pending come first.
            let msg = if let Some(msg) = early.pop_front() {
                msg
            } else {
                tokio::select! {
                    biased;
                    _=request.cancelled.recv()=>return Ok(None),
                    _=tokio::time::sleep_until(limit)=>return Ok(None),
                    next=self.read()=>next?,
                }
            };
            if msg["params"]["threadId"] != self.thread {
                continue;
            }
            match msg["method"].as_str() {
                Some("thread/goal/updated") => {
                    self.goal = goal::parse_goal(&msg["params"]["goal"]);
                    self.emit_goal(request)?;
                    if !self.goal.as_ref().is_some_and(Goal::active) {
                        return Ok(None);
                    }
                }
                Some("thread/goal/cleared") => {
                    self.goal = None;
                    self.emit_goal(request)?;
                    return Ok(None);
                }
                Some("turn/started") => {
                    return Ok(msg["params"]["turn"]["id"]
                        .as_str()
                        .filter(|id| !id.is_empty())
                        .map(str::to_owned));
                }
                _ => {}
            }
        }
    }

    /// A control word (`/goal`, `/goal clear`, `/goal pause`) never reaches the model.
    async fn goal_control(&mut self, request: &mut Request, command: &GoalCommand) -> Result<String> {
        let current = self.goal("thread/goal/get", json!({}), None).await?;
        let text = match (command, current) {
            (_, None) => return Err("当前 Codex 不支持目标。".into()),
            (_, Some(GoalReply::Cleared)) => Some("没有设置目标。".to_owned()),
            (GoalCommand::Clear, Some(GoalReply::Goal(_))) => {
                self.goal("thread/goal/clear", json!({}), None).await?;
                None
            }
            (GoalCommand::Pause, Some(GoalReply::Goal(_))) => {
                self.pause_goal().await?;
                None
            }
            (_, Some(GoalReply::Goal(goal))) => Some(format!("目标（{}）：{}", goal_status(goal.status), goal.objective)),
        };
        self.emit_goal(request)?;
        if let Some(text) = text {
            request.emit("message", "goal", &text)?;
        }
        Ok("completed".into())
    }

    /// Interrupts a turn Kavo did not start and holds the goal that drove it.
    async fn stop_unowned(&mut self, turn: Option<&str>) {
        let Some(turn) = turn else { return };
        let frame = self.prepare("turn/interrupt", json!({"threadId":self.thread,"turnId":turn}));
        if let Ok(frame) = frame {
            let _ = self.send_request(frame).await;
        }
        if self.goal.as_ref().is_some_and(Goal::active) {
            let _ = self.goal("thread/goal/set", json!({"status":"paused"}), None).await;
        }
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
        let goal_command = goal::goal_command(&request.text);
        if let Some(control @ (GoalCommand::Show | GoalCommand::Clear | GoalCommand::Pause)) = &goal_command {
            // The control reaches Codex like any turn: its receipt is written first.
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
                    if let Err(error) = crate::store::retract_possible(dispatch, command, &self.thread) {
                        request.delivery = Delivery::InFlight;
                        return Err(error);
                    }
                    return request.cancelled_before_send();
                }
            }
            request.delivery = Delivery::InFlight;
            return self.goal_control(request, control).await;
        }
        let mut params = json!({"threadId":self.thread,"input":request.inputs()?,
            "approvalPolicy":policy(self.mode), "sandboxPolicy":sandbox_policy(self.mode, &self.cwd)});
        // As T3 Code starts a goal: it is set and held paused until this turn
        // has begun, so Codex cannot start one on its own first.
        if let Some(command) = goal_command
            .as_ref()
            .filter(|c| matches!(c, GoalCommand::Set(_) | GoalCommand::Resume))
        {
            params["input"] = json!(command.input().unwrap_or_default());
            let current = match self.goal("thread/goal/get", json!({}), None).await? {
                Some(current) => current,
                None => return Err("当前 Codex 不支持目标。".into()),
            };
            match (&command, current) {
                (GoalCommand::Set(objective), GoalReply::Goal(_)) => {
                    self.goal("thread/goal/clear", json!({}), None).await?;
                    self.goal("thread/goal/set", json!({"objective":objective,"status":"paused"}), None).await?;
                }
                (GoalCommand::Set(objective), _) => {
                    self.goal("thread/goal/set", json!({"objective":objective,"status":"paused"}), None).await?;
                }
                (GoalCommand::Resume, GoalReply::Goal(goal)) if goal.status != "complete" => {}
                (GoalCommand::Resume, GoalReply::Goal(_)) => {
                    self.emit_goal(request)?;
                    return request.emit("message", "goal", "目标已完成。").map(|()| "completed".into());
                }
                (GoalCommand::Resume, GoalReply::Cleared) => {
                    self.emit_goal(request)?;
                    return request.emit("message", "goal", "没有设置目标。").map(|()| "completed".into());
                }
                _ => {}
            }
            self.emit_goal(request)?;
        }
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
        let turn = field(&result, "/turn/id")?.to_owned();
        // A new request has already been sent. Never attach its output or
        // cancellation to an old turn when the server reuses its id.
        if prior_turns.contains(&turn) {
            return Err("Codex 返回了已记录的轮次编号，请核对原线程。".into());
        }
        request.emit("started", &turn, "")?;
        // This turn is already in flight. Keep its items and approvals even if
        // activation fails, and report the failure once the outcome is known.
        let mut activation_error = None;
        if matches!(goal_command, Some(GoalCommand::Set(_)) | Some(GoalCommand::Resume)) {
            let activate = self.goal("thread/goal/set", json!({"status":"active"}), Some(&mut early));
            match timeout(STARTUP, activate).await {
                Ok(Ok(Some(GoalReply::Goal(goal)))) if goal.active() => self.emit_goal(request)?,
                Ok(Ok(Some(_))) => {
                    self.emit_goal(request)?;
                    activation_error = Some("Codex 未返回进行中的目标。".to_owned());
                }
                Ok(Ok(None)) => activation_error = Some("当前 Codex 不支持目标。".to_owned()),
                Ok(Err(error)) => activation_error = Some(error),
                Err(_) => activation_error = Some("Codex 未及时确认目标状态。".to_owned()),
            }
        }
        let thread = self.thread.clone();
        let cwd = self.cwd.clone();
        let mut turn = turn;
        let mut state = Turn::new(&thread, &turn, &cwd);
        let mut interrupt = None;
        let mut deadline = Instant::now() + IDLE;
        loop {
            if let Some(limit) = stopping.take() {
                deadline = limit;
                let params = json!({"threadId":self.thread,"turnId":turn.as_str()});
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
                    _=tokio::time::sleep_until(deadline),if interrupt.is_some() || !state.approvals.blocking()=>{
                        let message = if interrupt.is_some() {
                            "Codex did not confirm cancellation. Connection closed."
                        } else {
                            "Codex stopped responding. Connection closed."
                        };
                        return Err(message.into());
                    }
                    next=self.read()=> next?,
                    // Consume already available item completions and invalidations first.
                    Some(input)=request.interactions.recv(),if interrupt.is_none()=>{
                        request.flush_text()?;
                        match input {
                            Interaction::Respond { id, answers } => {
                                if let Some(reply) = state.approvals.reply_questions(&id, &answers) {
                                    self.write(reply).await?;
                                    request.emit("resolved", &id, "")?;
                                } else {
                                    request.emit("answerRejected", &id, "")?;
                                }
                            }
                            Interaction::Steer { turn: expected, text } => {
                                if turn != expected || state.approvals.waiting() || state.steer.is_some()
                                    || request.compact() || state.compacting {
                                    request.emit("steerRejected", &expected, "")?;
                                } else {
                                    let (client, params) = interaction::steer_params(&thread, &turn, text);
                                    let rpc = self.send_request(self.prepare("turn/steer", params)?).await?;
                                    state.steer = Some(interaction::Steer { rpc, client });
                                }
                            }
                        }
                        deadline = Instant::now()+IDLE;
                        continue;
                    }
                }
            };
            if matches!(msg["method"].as_str(), Some("thread/goal/updated" | "thread/goal/cleared"))
                && msg["params"]["threadId"] == self.thread
            {
                self.goal = if msg["method"] == "thread/goal/cleared" {
                    None
                } else {
                    goal::parse_goal(&msg["params"]["goal"])
                };
                self.emit_goal(request)?;
                deadline = Instant::now() + IDLE;
                continue;
            }
            if msg["method"] == "turn/started"
                && msg["params"]["threadId"] == self.thread
                && msg["params"]["turn"]["id"] != turn.as_str()
            {
                // A turn Kavo did not start has no approvals or display here.
                let id = msg["params"]["turn"]["id"].as_str().unwrap_or_default().to_owned();
                let frame = self.prepare("turn/interrupt", json!({"threadId":self.thread,"turnId":id}))?;
                self.send_request(frame).await?;
                continue;
            }
            match state.receive(request, &msg, interrupt)? {
                Step::End(status) => {
                    // Codex starts the next turn of an active goal itself: follow
                    // it under this request, or hold the goal before returning.
                    if status == "completed" && let Some(error) = activation_error {
                        request.delivery = Delivery::Confirmed;
                        self.hold_goal(request).await?;
                        return Err(format!("本轮已完成，但未能确认目标已激活。{error}"));
                    }
                    if status == "completed"
                        && self.goal.as_ref().is_some_and(Goal::active)
                        && let Some(next) = self.next_goal_turn(request, &mut early).await?
                    {
                        turn = next;
                        request.emit("goalTurn", &turn, "")?;
                        state = Turn::new(&thread, &turn, &cwd);
                        interrupt = None;
                        deadline = Instant::now() + IDLE;
                        continue;
                    }
                    if let Err(error) = self.hold_goal(request).await {
                        request.delivery = Delivery::Confirmed;
                        return Err(error);
                    }
                    return Ok(status.into());
                }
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
