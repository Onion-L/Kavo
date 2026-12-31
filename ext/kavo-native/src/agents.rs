use crate::{
    Harness, Mode,
    codex::{self, Catalog, Delivery, Request},
    store::{self, Phase},
};
use base64::prelude::*;
use sha2::{Digest, Sha256};
use std::{
    env,
    path::{Path, PathBuf},
    process::Stdio,
};
use tokio::{process::Command, sync::mpsc};

impl Harness {
    pub(crate) fn id(self) -> &'static str {
        match self {
            Self::Codex => "codex",
            Self::Claude => "claude",
            Self::Opencode => "opencode",
            Self::Gemini => "gemini",
            Self::Kimi => "kimi",
            Self::Antigravity => "antigravity",
            Self::Grok => "grok",
            Self::Glm => "glm",
            Self::Pi => "pi",
        }
    }

    pub(crate) fn label(self) -> &'static str {
        match self {
            Self::Kimi => "Kimi Code",
            Self::Antigravity => "Antigravity",
            Self::Grok => "Grok Build",
            Self::Glm => "GLM Agent",
            Self::Pi => "Pi",
            Self::Opencode => "OpenCode",
            Self::Codex => "Codex",
            Self::Claude => "Claude Code",
            Self::Gemini => "Gemini",
        }
    }

    pub(crate) fn extra(self) -> bool {
        EXTRA.contains(&self)
    }

    pub(crate) fn permits(self, mode: Mode) -> bool {
        match self {
            Self::Kimi | Self::Antigravity | Self::Grok => mode == Mode::FullAccess,
            Self::Glm => mode != Mode::AutoEdit,
            Self::Pi | Self::Opencode => true,
            _ => false,
        }
    }
}

pub(crate) const EXTRA: [Harness; 5] = [
    Harness::Glm,
    Harness::Kimi,
    Harness::Antigravity,
    Harness::Grok,
    Harness::Pi,
];

pub(crate) fn parse(name: &str) -> Result<Harness, String> {
    EXTRA
        .into_iter()
        .find(|h| h.id() == name)
        .ok_or_else(|| "不支持此执行端。".into())
}

fn default_command(h: Harness) -> Result<&'static str, String> {
    match h {
        Harness::Antigravity => Ok("agy"),
        Harness::Glm => Ok("glm-acp-agent"),
        _ if h.extra() => Ok(h.id()),
        _ => Err("不支持此执行端。".into()),
    }
}

const GROK_SDK: &str = ".local/share/kavo/grok-build/kavo-grok.mjs";

pub(crate) fn grok_sdk(path: &Path) -> bool {
    env::home_dir().is_some_and(|home| home.join(GROK_SDK) == path)
}

pub(crate) fn executable(h: Harness, cmd: &str) -> Result<PathBuf, String> {
    if h == Harness::Grok && cmd == "kavo-grok" {
        if crate::isolation::active() {
            return crate::isolation::default_cli();
        }
        let path = env::home_dir()
            .ok_or("无法核对 Grok Build 安装目录。")?
            .join(GROK_SDK);
        let error = "请在 Kavo 项目中运行 bun run setup:grok 安装 Grok Build SDK。";
        let resolved = crate::find_cli(path.to_str().ok_or(error)?, cmd, error)?;
        if resolved != path {
            return Err(error.into());
        }
        return Ok(resolved);
    }
    let default = default_command(h)?;
    crate::find_cli(
        cmd,
        default,
        &format!(
            "找不到 {}，请安装 {default} 或在设置中指定 CLI 绝对路径。",
            h.label()
        ),
    )
}

fn variables(h: Harness, path: &Path) -> &'static [&'static str] {
    match h {
        Harness::Glm => &[
            "Z_AI_API_KEY",
            "Z_AI_ORGANIZATION_ID",
            "Z_AI_PROJECT_ID",
            "XDG_CONFIG_HOME",
            "ACP_GLM_BASE_URL",
            "ACP_GLM_MODEL",
            "ACP_GLM_AVAILABLE_MODELS",
        ],
        Harness::Kimi => &["KIMI_API_KEY", "KIMI_CODE_API_KEY"],
        Harness::Antigravity => &[
            "GEMINI_API_KEY",
            "GOOGLE_CLOUD_PROJECT",
            "GOOGLE_CLOUD_LOCATION",
        ],
        Harness::Grok if grok_sdk(path) => &["CURSOR_API_KEY", "GROK_BUILD_API_KEY"],
        Harness::Grok => &["XAI_API_KEY", "GROK_API_KEY"],
        Harness::Pi => &[
            "OPENAI_API_KEY",
            "ANTHROPIC_API_KEY",
            "GEMINI_API_KEY",
            "XAI_API_KEY",
            "ZAI_API_KEY",
            "OPENROUTER_API_KEY",
            "DEEPSEEK_API_KEY",
            "MOONSHOT_API_KEY",
            "KIMI_API_KEY",
        ],
        _ => &[],
    }
}

pub(crate) fn glm_credentials(home: &Path) -> PathBuf {
    env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .unwrap_or_else(|| home.join(".config"))
        .join("glm-acp-agent/credentials.json")
}

pub(crate) fn profile(h: Harness, home: &Path, path: &Path) -> Result<String, String> {
    let files: &[&str] = match h {
        Harness::Glm => &[".config/glm-acp-agent/credentials.json"],
        Harness::Kimi => &[".kimi-code/config.toml"],
        Harness::Antigravity => &[".gemini/antigravity-cli/settings.json"],
        Harness::Grok if grok_sdk(path) => &[
            ".cursor/sdk/auth.json",
            ".local/share/kavo/grok-build/bridge.mjs",
            ".local/share/kavo/grok-build/package-lock.json",
        ],
        Harness::Grok => &[".grok/config.toml", ".grok/settings.json"],
        Harness::Pi => &[".pi/agent/models.json", ".pi/agent/settings.json"],
        _ => return Err("不支持此执行端。".into()),
    };
    if h == Harness::Glm
        && env::var_os("XDG_CONFIG_HOME")
            .is_some_and(|v| !v.is_empty() && !Path::new(&v).is_absolute())
    {
        return Err("XDG_CONFIG_HOME 必须是绝对路径。".into());
    }
    let mut hash = Sha256::new();
    for key in variables(h, path) {
        if let Some(value) = env::var_os(key) {
            hash.update(key);
            hash.update(Sha256::digest(value.as_encoded_bytes()));
        }
    }
    for file in files {
        let path = if h == Harness::Glm {
            glm_credentials(home)
        } else {
            home.join(file)
        };
        match path.metadata() {
            Ok(m) if m.is_file() && m.len() <= 4 * 1024 * 1024 => {
                hash.update(file);
                hash.update(Sha256::digest(
                    std::fs::read(path).map_err(|_| "无法核对 CLI 配置。")?,
                ));
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
            _ => return Err("无法核对 CLI 配置。".into()),
        }
    }
    Ok(format!(
        "{}-v1-{}",
        h.id(),
        BASE64_URL_SAFE_NO_PAD.encode(hash.finalize())
    ))
}

pub(crate) fn command(h: Harness, path: &Path, cwd: &str) -> Result<Command, String> {
    crate::isolation::check(path.to_str().ok_or("CLI 路径无效。")?)?;
    let mut command = Command::new(path);
    command.env_clear();
    for key in [
        "HOME",
        "LANG",
        "TMPDIR",
        "HTTPS_PROXY",
        "HTTP_PROXY",
        "NO_PROXY",
        "SSL_CERT_FILE",
        "KAVO_LAUNCH_LOG",
    ]
    .iter()
    .chain(variables(h, path))
    {
        if let Some(value) = env::var_os(key) {
            command.env(key, value);
        }
    }
    let default = if h == Harness::Grok && grok_sdk(path) {
        "kavo-grok"
    } else {
        default_command(h)?
    };
    let paths =
        env::join_paths(crate::cli_search_path(default)).map_err(|_| "CLI 搜索路径无效。")?;
    command
        .env("PATH", paths)
        .current_dir(cwd)
        .kill_on_drop(true)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    Ok(command)
}

type AgentResult<T> = std::result::Result<T, String>;
pub(crate) const CANCELLED: &str = "已取消，本轮未发送。";

pub(crate) fn spawn(cwd: String, command: String) -> AgentResult<mpsc::Sender<Request>> {
    let (tx, mut rx) = mpsc::channel::<Request>(1);
    codex::run_worker(async move {
        let mut thread = None;
        while let Some(mut req) = rx.recv().await {
            let result = run(&mut req, &cwd, &command, &mut thread).await;
            let name = req
                .dispatch
                .as_ref()
                .map_or("OpenCode", |d| d.harness.label());
            req.end(result.map_err(|e| e.replace("OpenCode", name)));
        }
    })?;
    Ok(tx)
}

async fn run(
    req: &mut Request,
    cwd: &str,
    command: &str,
    thread: &mut Option<String>,
) -> AgentResult<String> {
    let (h, catalog) = prepare(req, cwd, command, thread)?;
    if h == Harness::Pi {
        crate::pi::run(req, cwd, command, thread, &catalog).await
    } else {
        crate::acp::run(req, cwd, command, thread, &catalog, h).await
    }
}

pub(crate) fn prepare(
    req: &mut Request,
    cwd: &str,
    command: &str,
    thread: &mut Option<String>,
) -> AgentResult<(Harness, Catalog)> {
    if req.cancellation_pending() {
        return Err(CANCELLED.into());
    }
    req.verify_binding(cwd, command, thread, crate::store::DispatchHistory::Context)?;
    verified_catalog(req, command)
}

pub(crate) fn verified_catalog(req: &Request, command: &str) -> AgentResult<(Harness, Catalog)> {
    let dispatch = req
        .dispatch
        .as_ref()
        .filter(|d| d.harness.permits(req.mode))
        .ok_or("此执行端未获所需权限，请在权限菜单中确认。")?;
    let h = dispatch.harness;
    if h.extra() && req.compact() {
        return Err("当前执行端不支持手动压缩。".into());
    }
    let catalog = Catalog::agent(h, command, &dispatch.identity)?;
    if !dispatch.thread_id.is_empty() {
        store::verify_cli_source(h.label(), dispatch.binding(), catalog.source())?;
    }
    catalog
        .check(&req.model, &req.effort)
        .map_err(|_| format!("{} 模型列表已变更，请刷新后重新选择。", h.label()))?;
    Ok((h, catalog))
}

pub(crate) fn bind(
    req: &mut Request,
    cwd: &str,
    command: &str,
    thread: &mut Option<String>,
    catalog: &Catalog,
    id: &str,
    bytes: usize,
) -> AgentResult<()> {
    let d = req.dispatch.as_ref().ok_or("缺少派发记录。")?;
    if bytes > crate::stdio::PROMPT_LIMIT {
        return Err("请求超过 CLI 消息上限。".into());
    }
    catalog
        .check(&req.model, &req.effort)
        .map_err(|_| "请刷新模型列表后重新选择。")?;
    d.verify(cwd, Some(id))?;
    if Catalog::agent(d.harness, command, &d.identity)?.source() != catalog.source() {
        return Err("CLI 程序或配置已变更，本轮未发送。".into());
    }
    if req.cancellation_pending() {
        return Err(CANCELLED.into());
    }
    store::bind_source(d, command, id, catalog.source())?;
    *thread = Some(id.to_owned());
    req.emit("connected", id, &req.model)?;
    if req.cancellation_pending() {
        return Err(CANCELLED.into());
    }
    store::record_dispatch(d, command, id, Phase::Possible)?;
    req.delivery = Delivery::InFlight;
    if req.cancellation_pending() {
        store::retract_possible(d, command, id)?;
        req.delivery = Delivery::NotSent;
        return Err(CANCELLED.into());
    }
    Ok(())
}
