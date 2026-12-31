use super::{Result, legacy};
use crate::Mode;
use serde_json::{Value, json};
use std::{
    env,
    path::{Path, PathBuf},
    process::Stdio,
};
use tokio::process::Command;

const MISSING: &str = "找不到 OpenCode，请在设置的提供商中指定 CLI 绝对路径。";
pub(crate) const VERSION: &str = "1.19.6";

pub(crate) fn executable(name: &str) -> Result<PathBuf> {
    crate::find_cli(name, "opencode", MISSING)
}

pub(crate) fn data_home() -> Result<PathBuf> {
    env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .or_else(|| env::home_dir().map(|p| p.join(".local/share")))
        .filter(|p| p.is_absolute())
        .ok_or_else(|| MISSING.into())
}

pub(crate) fn permissions(mode: Mode) -> Value {
    let (edit, bash, external) = match mode {
        Mode::ReadOnly => ("deny", "deny", "deny"),
        Mode::Confirm => ("ask", "ask", "deny"),
        Mode::AutoEdit => ("allow", "ask", "deny"),
        Mode::FullAccess => ("allow", "allow", "allow"),
    };
    json!({"*":"deny","read":"allow","glob":"allow","grep":"allow","list":"allow",
        "edit":edit,"bash":bash,"external_directory":external,"question":"allow"})
}

pub(crate) fn command(exe: &Path, home: &Path, mode: Mode) -> Result<Command> {
    crate::isolation::check(exe.to_str().ok_or(MISSING)?)?;
    std::fs::create_dir_all(home).map_err(|_| "无法准备 OpenCode 数据目录。")?;
    let permissions = permissions(mode);
    let mut c = Command::new(exe);
    c.env_clear();
    for k in [
        "PATH",
        "LANG",
        "TMPDIR",
        "HTTPS_PROXY",
        "HTTP_PROXY",
        "NO_PROXY",
        "SSL_CERT_FILE",
        "KAVO_LAUNCH_LOG",
    ] {
        if let Some(v) = env::var_os(k) {
            c.env(k, v);
        }
    }
    c.env("HOME", home)
        .env("XDG_DATA_HOME", data_home()?)
        .env("XDG_CONFIG_HOME", home.join("config"))
        .env("XDG_STATE_HOME", home.join("state"))
        .env("XDG_CACHE_HOME", home.join("cache"))
        .env("OPENCODE_DB", home.join(legacy::DATABASE))
        .env("OPENCODE_DISABLE_AUTOUPDATE", "true")
        .env("OPENCODE_DISABLE_PROJECT_CONFIG", "true")
        .env("OPENCODE_DISABLE_DEFAULT_PLUGINS", "true")
        .env("OPENCODE_DISABLE_CLAUDE_CODE", "true")
        .env("OPENCODE_PERMISSION", permissions.to_string())
        .env(
            "OPENCODE_CONFIG_CONTENT",
            json!({"share":"disabled","permission":permissions,"lsp":false,"formatter":false})
                .to_string(),
        )
        .current_dir(home)
        .kill_on_drop(true)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .stdout(Stdio::piped());
    Ok(c)
}

pub(crate) async fn verify_version(exe: &Path, home: &Path) -> Result<()> {
    let mut version = command(exe, home, Mode::ReadOnly)?;
    version.arg("--version");
    let raw = crate::stdio::output(version, 256).await?;
    crate::cli_version::require(
        "OpenCode",
        std::str::from_utf8(raw.trim_ascii()).ok(),
        VERSION,
    )
}
