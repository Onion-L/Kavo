mod acp;
mod claude;
mod cli_version;
mod codex;
mod fonts;
mod isolation;
mod projects;
mod store;
#[cfg(unix)]
mod terminal;
mod usage;

use nsh_core::prelude::*;
use tokio::sync::mpsc;

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Harness {
    Codex,
    Gemini,
    Opencode,
    Claude,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Mode {
    #[default]
    ReadOnly,
    Confirm,
    AutoEdit,
    FullAccess,
}

impl Mode {
    fn asks(self) -> bool {
        matches!(self, Self::Confirm | Self::AutoEdit)
    }
}

#[native_module("kavo-native")]
fn native(registry: &mut Registry) {
    #[cfg(unix)]
    registry.class::<terminal::LocalTerminal>();
    registry
        .fake("kavo/tests", std::sync::Arc::new(isolation::Headless))
        .class::<CodexSession>()
        .module::<CodexModels>()
        .module::<OpenCodeModels>()
        .module::<ClaudeModels>()
        .module::<store::LocalStore>()
        .module::<projects::Projects>()
        .module::<usage::Usage>()
        .module::<fonts::Fonts>();
}

#[derive(JsObject)]
pub struct CodexEvent {
    kind: String,
    id: String,
    text: String,
    tool: Option<ToolInfo>,
    approval: Option<ApprovalInfo>,
}

#[derive(JsObject)]
pub struct ToolInfo {
    action: String,
    target: String,
    invocation: String,
    cwd: String,
    output: String,
    state: String,
    exit_code: Option<i32>,
    background: Option<BackgroundInfo>,
}

#[derive(JsObject)]
pub struct BackgroundInfo {
    task_id: Option<String>,
    description: Option<String>,
    started_at: Option<f64>,
    completed_at: Option<f64>,
    output_file: Option<String>,
}

#[derive(JsObject)]
pub struct ApprovalInfo {
    item_id: String,
    title: String,
    target: String,
    cwd: String,
    reason: String,
    choices: Vec<String>,
}

#[derive(JsObject)]
pub struct TurnOutcome {
    pub restore_draft: bool,
    status: String,
    error: String,
}

impl From<codex::BackgroundInfo> for BackgroundInfo {
    fn from(value: codex::BackgroundInfo) -> Self {
        Self {
            task_id: value.task_id,
            description: value.description,
            started_at: value.started_at,
            completed_at: value.completed_at,
            output_file: value.output_file,
        }
    }
}

impl From<codex::CodexEvent> for CodexEvent {
    fn from(value: codex::CodexEvent) -> Self {
        Self {
            kind: value.kind,
            id: value.id,
            text: value.text,
            tool: value.tool.map(Into::into),
            approval: value.approval.map(Into::into),
        }
    }
}

impl From<codex::ToolInfo> for ToolInfo {
    fn from(value: codex::ToolInfo) -> Self {
        Self {
            action: value.action,
            target: value.target,
            invocation: value.invocation,
            cwd: value.cwd,
            output: value.output,
            state: value.state,
            exit_code: value.exit_code,
            background: value.background.map(Into::into),
        }
    }
}

impl From<codex::ApprovalInfo> for ApprovalInfo {
    fn from(value: codex::ApprovalInfo) -> Self {
        Self {
            item_id: value.item_id,
            title: value.title,
            target: value.target,
            cwd: value.cwd,
            reason: value.reason,
            choices: value.choices,
        }
    }
}

impl From<codex::TurnOutcome> for TurnOutcome {
    fn from(value: codex::TurnOutcome) -> Self {
        Self {
            restore_draft: value.restore_draft,
            status: value.status,
            error: value.error,
        }
    }
}

/// Local model discovery for the configured Codex CLI.
#[module]
pub struct CodexModels;

#[module]
impl CodexModels {
    /// Pin the executable path for the life of the local binding.
    pub async fn source(command: String) -> Result<String, String> {
        let (tx, rx) = tokio::sync::oneshot::channel();
        codex::run_worker(async move {
            let path = codex::executable(&command).and_then(|p| {
                p.canonicalize()
                    .map_err(|e| e.to_string())?
                    .into_os_string()
                    .into_string()
                    .map_err(|_| "Invalid CLI path".into())
            });
            let _ = tx.send(path);
        })?;
        rx.await.map_err(|_| "Cannot locate Codex")?
    }

    /// Local only. A cold start or switching conversations never runs a CLI.
    pub async fn cached(cwd: String, command: String, identity: String) -> String {
        let (tx, rx) = tokio::sync::oneshot::channel();
        let _ = codex::run_worker(async move {
            let raw = codex::Catalog::new(&cwd, &command, &identity)
                .ok()
                .and_then(|catalog| catalog.read());
            let _ = tx.send(raw);
        });
        rx.await.ok().flatten().unwrap_or_default()
    }

    /// Query the configured provider without starting a conversation.
    pub async fn list(
        cwd: String,
        command: String,
        identity: String,
        pinned: bool,
        refresh: bool,
    ) -> Result<String, String> {
        let (tx, rx) = tokio::sync::oneshot::channel();
        codex::run_worker(async move {
            let result = async {
                if !identity.is_empty() {
                    projects::verify(&cwd, &identity)?;
                }
                if pinned {
                    let path = std::path::Path::new(&command);
                    if path.canonicalize().ok().as_deref() != Some(path) {
                        return Err("原 Codex 路径不可用或已变更。".into());
                    }
                }
                if !identity.is_empty() {
                    return codex::Catalog::new(&cwd, &command, &identity)?
                        .load(&cwd, &identity, refresh)
                        .await;
                }
                let (options, _) = codex::list_models(&cwd, &command).await?;
                serde_json::to_string(&options).map_err(|e| e.to_string())
            }
            .await;
            let _ = tx.send(result);
        })?;
        rx.await.map_err(|_| "Could not load Codex models")?
    }
}

fn find_cli(name: &str, default: &str, missing: &str) -> Result<std::path::PathBuf, String> {
    use std::{
        env,
        path::{Path, PathBuf},
    };
    let path = if name == default {
        if crate::isolation::active() {
            return crate::isolation::default_cli();
        }
        let mut dirs: Vec<_> = env::split_paths(&env::var_os("PATH").unwrap_or_default())
            .filter(|d| d.is_absolute())
            .collect();
        if let Some(home) = env::home_dir() {
            if default == "opencode" {
                dirs.push(home.join(".opencode/bin"));
            }
            dirs.extend([home.join(".local/bin"), home.join(".bun/bin")]);
        }
        dirs.extend([
            PathBuf::from("/opt/homebrew/bin"),
            PathBuf::from("/usr/local/bin"),
        ]);
        dirs.into_iter()
            .map(|d| d.join(default))
            .find(|p| p.is_file())
            .ok_or(missing)?
    } else {
        let p = Path::new(name);
        if !p.is_absolute() || !p.is_file() {
            return Err(missing.into());
        }
        p.to_owned()
    };
    let path = path.canonicalize().map_err(|_| missing)?;
    crate::isolation::check(path.to_str().ok_or(missing)?)?;
    Ok(path)
}

async fn provider_source(
    command: String,
    resolve: fn(&str) -> Result<std::path::PathBuf, String>,
) -> Result<String, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    codex::run_worker(async move {
        let path = resolve(&command).and_then(|p| {
            p.into_os_string()
                .into_string()
                .map_err(|_| "Invalid CLI path".into())
        });
        let _ = tx.send(path);
    })?;
    rx.await.map_err(|_| "找不到 CLI。")?
}

type ProviderCatalog = fn(&str, &str) -> Result<codex::Catalog, String>;

async fn provider_cache(command: String, identity: String, build: ProviderCatalog) -> String {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let _ = codex::run_worker(async move {
        let _ = tx.send(build(&command, &identity).ok().and_then(|c| c.read()));
    });
    rx.await.ok().flatten().unwrap_or_default()
}

async fn provider_list(
    cwd: String,
    command: String,
    identity: String,
    binding: String,
    refresh: bool,
    label: &'static str,
    build: ProviderCatalog,
) -> Result<String, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    codex::run_worker(async move {
        let result = async {
            projects::verify(&cwd, &identity)?;
            let catalog = build(&command, &identity)?;
            if !binding.is_empty() {
                let path = std::path::Path::new(&command);
                if path.canonicalize().ok().as_deref() != Some(path) {
                    return Err(format!("原 {label} 路径不可用或已变更。"));
                }
                let ids: [String; 3] = serde_json::from_str(&binding)
                    .map_err(|_| format!("无法核对原 {label} 绑定。"))?;
                store::verify_cli_source(
                    label,
                    ids.each_ref().map(String::as_str),
                    catalog.source(),
                )?;
            }
            catalog.load(&cwd, &identity, refresh).await
        }
        .await;
        let _ = tx.send(result);
    })?;
    rx.await.map_err(|_| format!("无法加载 {label} 模型。"))?
}

/// Discover models through the local OpenCode CLI.
#[module]
pub struct OpenCodeModels;

#[module]
impl OpenCodeModels {
    /// Resolve the executable for a local binding.
    pub async fn source(command: String) -> Result<String, String> {
        provider_source(command, acp::executable).await
    }

    /// Read locally without launching the CLI.
    pub async fn cached(cwd: String, command: String, identity: String) -> String {
        let _ = cwd;
        provider_cache(command, identity, codex::Catalog::opencode).await
    }

    /// Query the CLI when missing or explicitly refreshed.
    pub async fn list(
        cwd: String,
        command: String,
        identity: String,
        binding: String,
        refresh: bool,
    ) -> Result<String, String> {
        provider_list(
            cwd,
            command,
            identity,
            binding,
            refresh,
            "OpenCode",
            codex::Catalog::opencode,
        )
        .await
    }
}

/// Discover models through the local Claude Code CLI.
#[module]
pub struct ClaudeModels;

#[module]
impl ClaudeModels {
    /// Resolve the executable for a local binding.
    pub async fn source(command: String) -> Result<String, String> {
        provider_source(command, claude::executable).await
    }

    /// Read locally without launching the CLI.
    pub async fn cached(cwd: String, command: String, identity: String) -> String {
        let _ = cwd;
        provider_cache(command, identity, codex::Catalog::claude).await
    }

    /// Query the CLI when missing or explicitly refreshed.
    pub async fn list(
        cwd: String,
        command: String,
        identity: String,
        binding: String,
        refresh: bool,
    ) -> Result<String, String> {
        provider_list(
            cwd,
            command,
            identity,
            binding,
            refresh,
            "Claude Code",
            codex::Catalog::claude,
        )
        .await
    }
}

/// One conversation. The server is started only on first send.
#[class]
pub struct CodexSession {
    cwd: String,
    command: String,
    needs_review: bool,
    worker: Option<mpsc::Sender<codex::Request>>,
    harness: Option<Harness>,
    cancel: Option<mpsc::Sender<()>>,
    answers: Option<mpsc::Sender<codex::Answer>>,
    interactions: Option<mpsc::Sender<codex::Interaction>>,
}

impl CodexSession {
    fn begin(
        &mut self,
        text: String,
        mode: Mode,
        model: String,
        effort: String,
        dispatch: String,
    ) -> Result<mpsc::Receiver<codex::Update>, String> {
        if self.needs_review {
            return Err("Check the previous turn and project files before continuing.".into());
        }
        if self.cancel.is_some() {
            return Err("A turn is already running".into());
        }
        if text.trim().is_empty() {
            return Err("Empty message".into());
        }
        let mut dispatch: Option<projects::Dispatch> = if dispatch.is_empty() {
            None
        } else {
            Some(serde_json::from_str(&dispatch).map_err(|_| "Invalid turn binding")?)
        };
        let source = dispatch.as_ref().map_or(Harness::Codex, |d| d.harness);
        if source == Harness::Gemini || self.harness.is_some_and(|h| h != source) {
            return Err("Unsupported harness".into());
        }
        if dispatch.is_none()
            && mode != Mode::ReadOnly
            && !(mode == Mode::Confirm && isolation::active())
        {
            return Err("修改项目需要可核对的本地会话绑定。".into());
        }
        if let Some(d) = &mut dispatch {
            d.mode = mode;
        }
        let worker = match &self.worker {
            Some(worker) => worker,
            None => {
                let spawn = match source {
                    Harness::Codex => codex::spawn,
                    Harness::Opencode => acp::spawn,
                    Harness::Claude => claude::spawn,
                    Harness::Gemini => return Err("Unsupported harness".into()),
                };
                let worker = spawn(self.cwd.clone(), self.command.clone())?;
                self.harness = Some(source);
                self.worker.insert(worker)
            }
        };
        let (events, rx) = mpsc::channel(codex::EVENTS);
        let (cancel, cancelled) = mpsc::channel(1);
        let (tx, answers) = mpsc::channel(8);
        let (input, interactions) = mpsc::channel(2);
        let request = codex::Request {
            dispatch,
            pending_text: None,
            delivery: codex::Delivery::NotSent,
            mode,
            model,
            effort,
            answers,
            interactions,
            text,
            events,
            cancelled,
        };
        worker
            .try_send(request)
            .map_err(|_| "Local worker stopped. Start a new chat.")?;
        self.cancel = Some(cancel);
        self.answers = Some(tx);
        self.interactions = Some(input);
        Ok(rx)
    }
}

#[class]
impl CodexSession {
    /// Binds the session to a local project directory.
    pub fn new(cwd: String, command: String) -> Self {
        Self {
            cwd,
            command,
            needs_review: false,
            worker: None,
            harness: None,
            cancel: None,
            answers: None,
            interactions: None,
        }
    }

    /// Acknowledges a manual check. Does not send or resume anything.
    pub fn acknowledge_review(&mut self) {
        self.needs_review = false;
    }

    /// Streams one turn and reports whether its outcome is known.
    pub async fn send_message(
        this: Instance<Self>,
        text: String,
        mode: String,
        model: String,
        effort: String,
        dispatch: String,
        on_event: Callback<CodexEvent>,
    ) -> Result<TurnOutcome, String> {
        let mode = serde_json::from_value(serde_json::Value::String(mode))
            .map_err(|_| "Invalid permission mode".to_string())?;
        let mut events = this.with_mut(|s| s.begin(text, mode, model, effort, dispatch))?;
        let result = loop {
            match events.recv().await {
                Some(codex::Update::Event(event)) => {
                    if let Err(error) = on_event.call_async((*event).into()).await {
                        break TurnOutcome {
                            restore_draft: false,
                            status: "unknown".into(),
                            error,
                        };
                    }
                }
                Some(codex::Update::End(result)) => break TurnOutcome::from(result),
                None => {
                    break TurnOutcome {
                        restore_draft: false,
                        status: "unknown".into(),
                        error: "Local worker disconnected".into(),
                    };
                }
            }
        };
        this.with_mut(|s| {
            s.needs_review = result.status == "unknown";
            s.cancel = None;
            s.answers = None;
            s.interactions = None;
        });
        Ok(result)
    }

    /// Returns the decision to the worker for this turn only.
    pub fn respond_to_permission(&self, id: String, choice: String) -> bool {
        self.answers
            .as_ref()
            .is_some_and(|answers| answers.try_send(codex::Answer { id, choice }).is_ok())
    }

    /// Returns user input without offering any permission decision.
    pub fn submit_answers(&self, id: String, payload: String) -> bool {
        if payload.len() > 256 * 1024 {
            return false;
        }
        let Ok(answers) = serde_json::from_str::<Vec<Vec<String>>>(&payload) else {
            return false;
        };
        self.interactions.as_ref().is_some_and(|tx| {
            tx.try_send(codex::Interaction::Respond { id, answers })
                .is_ok()
        })
    }

    /// Local enqueue only. Delivery is confirmed by a matching user item.
    pub fn steer(&self, turn: String, text: String) -> bool {
        self.harness == Some(Harness::Codex)
            && !turn.is_empty()
            && !text.trim().is_empty()
            && !text.trim().starts_with('/')
            && text.len() <= 65536
            && self.interactions.as_ref().is_some_and(|tx| {
                tx.try_send(codex::Interaction::Steer { turn, text })
                    .is_ok()
            })
    }

    /// Asks Codex to interrupt the active turn. Repeated calls are harmless.
    pub fn cancel(&mut self) {
        if let Some(cancel) = &self.cancel {
            let _ = cancel.try_send(());
        }
    }

    /// Releases the server when its conversation is removed or the app closes.
    pub fn disconnect(&mut self) {
        self.cancel();
        self.worker = None;
    }
}
