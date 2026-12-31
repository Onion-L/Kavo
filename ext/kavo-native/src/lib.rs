mod acp;
mod agents;
mod claude;
mod cli_version;
mod codex;
mod fonts;
mod isolation;
mod opencode;
mod pi;
mod projects;
mod stdio;
mod store;
#[cfg(unix)]
mod terminal;
mod usage;

use nsh_core::prelude::*;
use tokio::sync::mpsc;

#[derive(
    Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, serde::Deserialize, serde::Serialize,
)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Harness {
    Codex,
    Gemini,
    Opencode,
    Claude,
    Glm,
    Kimi,
    Antigravity,
    Grok,
    Pi,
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
        .module::<AgentModels>()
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

#[module]
pub struct CodexModels;

#[module]
impl CodexModels {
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

fn node_bin(home: &std::path::Path) -> Option<std::path::PathBuf> {
    fn components(version: &str) -> Option<Vec<u32>> {
        let numbers = version
            .trim()
            .trim_start_matches('v')
            .split('.')
            .map(str::parse)
            .collect::<Result<Vec<u32>, _>>()
            .ok()?;
        (numbers.len() <= 3).then_some(numbers)
    }
    let root = home.join(".nvm");
    let alias = std::fs::read_to_string(root.join("alias/default")).ok()?;
    let prefix = components(&alias)?;
    std::fs::read_dir(root.join("versions/node"))
        .ok()?
        .flatten()
        .filter_map(|entry| {
            let version = components(entry.file_name().to_str()?)?;
            let bin = entry.path().join("bin");
            (version.len() == 3 && version.starts_with(&prefix) && bin.join("node").is_file())
                .then_some((version, bin))
        })
        .max()
        .map(|(_, bin)| bin)
}

fn cli_dirs(
    default: &str,
    paths: &std::ffi::OsStr,
    home: Option<&std::path::Path>,
) -> Vec<std::path::PathBuf> {
    use std::path::PathBuf;
    let mut dirs: Vec<_> = std::env::split_paths(paths)
        .filter(|d| d.is_absolute())
        .collect();
    if let Some(home) = home {
        if default == "opencode" {
            dirs.push(home.join(".opencode/bin"));
        }
        if default == "kimi" {
            dirs.push(home.join(".kimi-code/bin"));
        }
        if default == "grok" {
            dirs.push(home.join(".grok/bin"));
        }
        dirs.extend([home.join(".local/bin"), home.join(".bun/bin")]);
    }
    dirs.extend([
        PathBuf::from("/opt/homebrew/bin"),
        PathBuf::from("/usr/local/bin"),
    ]);
    if matches!(default, "pi" | "glm-acp-agent" | "kavo-grok")
        && let Some(bin) = home.and_then(node_bin)
    {
        dirs.push(bin);
    }
    dirs
}

fn cli_search_path(default: &str) -> Vec<std::path::PathBuf> {
    cli_dirs(
        default,
        &std::env::var_os("PATH").unwrap_or_default(),
        std::env::home_dir().as_deref(),
    )
}

fn find_cli(name: &str, default: &str, missing: &str) -> Result<std::path::PathBuf, String> {
    use std::path::Path;
    let path = if name == default {
        if crate::isolation::active() {
            return crate::isolation::default_cli();
        }
        cli_search_path(default)
            .into_iter()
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
    resolve: impl FnOnce(&str) -> Result<std::path::PathBuf, String> + Send + 'static,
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

trait ProviderCatalog: FnOnce(&str, &str) -> Result<codex::Catalog, String> + Send + 'static {}
impl<T: FnOnce(&str, &str) -> Result<codex::Catalog, String> + Send + 'static> ProviderCatalog
    for T
{
}

async fn provider_cache(command: String, identity: String, build: impl ProviderCatalog) -> String {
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
    build: impl ProviderCatalog,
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

#[module]
pub struct AgentModels;

#[module]
impl AgentModels {
    pub async fn source(harness: String, command: String) -> Result<String, String> {
        let h = agents::parse(&harness)?;
        provider_source(command, move |path| agents::executable(h, path)).await
    }

    pub async fn cached(harness: String, command: String, identity: String) -> String {
        let Ok(h) = agents::parse(&harness) else {
            return String::new();
        };
        provider_cache(command, identity, move |cmd, id| {
            codex::Catalog::agent(h, cmd, id)
        })
        .await
    }

    pub async fn list(
        harness: String,
        cwd: String,
        command: String,
        identity: String,
        binding: String,
        refresh: bool,
    ) -> Result<String, String> {
        let h = agents::parse(&harness)?;
        provider_list(
            cwd,
            command,
            identity,
            binding,
            refresh,
            h.label(),
            move |cmd, id| codex::Catalog::agent(h, cmd, id),
        )
        .await
    }
}

#[module]
pub struct OpenCodeModels;

#[module]
impl OpenCodeModels {
    pub async fn source(command: String) -> Result<String, String> {
        provider_source(command, opencode::executable).await
    }

    pub async fn cached(cwd: String, command: String, identity: String) -> String {
        let _ = cwd;
        provider_cache(command, identity, codex::Catalog::opencode).await
    }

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

#[module]
pub struct ClaudeModels;

#[module]
impl ClaudeModels {
    pub async fn source(command: String) -> Result<String, String> {
        provider_source(command, claude::executable).await
    }

    pub async fn cached(cwd: String, command: String, identity: String) -> String {
        let _ = cwd;
        provider_cache(command, identity, codex::Catalog::claude).await
    }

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

enum Worker {
    Persistent(mpsc::Sender<codex::Request>),
    OpenCode(opencode::Worker),
}

#[class]
pub struct CodexSession {
    cwd: String,
    command: String,
    needs_review: bool,
    worker: Option<Worker>,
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
        let worker = match &mut self.worker {
            Some(worker) => worker,
            None => {
                let worker = match source {
                    Harness::Codex => {
                        Worker::Persistent(codex::spawn(self.cwd.clone(), self.command.clone())?)
                    }
                    Harness::Opencode => Worker::OpenCode(opencode::Worker::default()),
                    Harness::Glm
                    | Harness::Kimi
                    | Harness::Grok
                    | Harness::Antigravity
                    | Harness::Pi => {
                        Worker::Persistent(agents::spawn(self.cwd.clone(), self.command.clone())?)
                    }
                    Harness::Claude => {
                        Worker::Persistent(claude::spawn(self.cwd.clone(), self.command.clone())?)
                    }
                    Harness::Gemini => return Err("Unsupported harness".into()),
                };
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
        match worker {
            Worker::Persistent(tx) => tx
                .try_send(request)
                .map_err(|_| "Local worker stopped. Start a new chat.")?,
            Worker::OpenCode(worker) => worker.send(&self.cwd, &self.command, request)?,
        }
        self.cancel = Some(cancel);
        self.answers = Some(tx);
        self.interactions = Some(input);
        Ok(rx)
    }
}

#[class]
impl CodexSession {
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

    pub fn acknowledge_review(&mut self) {
        self.needs_review = false;
    }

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

    pub fn respond_to_permission(&self, id: String, choice: String) -> bool {
        self.answers
            .as_ref()
            .is_some_and(|answers| answers.try_send(codex::Answer { id, choice }).is_ok())
    }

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

    pub fn cancel(&mut self) {
        if let Some(cancel) = &self.cancel {
            let _ = cancel.try_send(());
        }
    }

    pub fn disconnect(&mut self) {
        self.cancel();
        self.worker = None;
    }
}

#[cfg(test)]
#[test]
fn gui_paths_include_only_the_default_node_version_for_node_agents() {
    let home = std::env::temp_dir().join(format!("kavo-cli-dirs-{}", std::process::id()));
    std::fs::create_dir_all(home.join(".nvm/alias")).unwrap();
    for version in ["v22.9.0", "v22.22.1", "v24.1.1"] {
        let bin = home.join(".nvm/versions/node").join(version).join("bin");
        std::fs::create_dir_all(&bin).unwrap();
        std::fs::write(bin.join("node"), "").unwrap();
    }
    std::fs::write(home.join(".nvm/alias/default"), "22\n").unwrap();
    let paths = std::ffi::OsStr::new("/usr/bin:/bin:.");
    let expected = home.join(".nvm/versions/node/v22.22.1/bin");
    for cmd in ["pi", "glm-acp-agent"] {
        let dirs = cli_dirs(cmd, paths, Some(&home));
        assert!(dirs.iter().all(|dir| dir.is_absolute()));
        assert!(dirs.contains(&home.join(".local/bin")));
        assert_eq!(
            dirs.iter()
                .filter(|dir| dir.starts_with(home.join(".nvm")))
                .collect::<Vec<_>>(),
            vec![&expected]
        );
    }
    assert!(!cli_dirs("codex", paths, Some(&home)).contains(&expected));
    std::fs::remove_dir_all(home).unwrap();
}
