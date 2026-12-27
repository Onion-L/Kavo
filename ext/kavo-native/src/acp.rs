// The first supported ACP profile is OpenCode. Never infer the protocol from a
// filename or share a live pipe between bindings.
use crate::Mode;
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
    time::timeout,
};

mod models;
mod replay;
pub(crate) mod summary;
mod tools;
mod turn;
pub(crate) use models::list_models;
pub(crate) use turn::spawn;

type Result<T> = std::result::Result<T, String>;
const FRAME: usize = 1 << 20;
const STARTUP: Duration = Duration::from_secs(20);
const WRITE: Duration = Duration::from_secs(2);
const MISSING: &str = "找不到 OpenCode，请在设置的提供商中指定 CLI 绝对路径。";
const CLOSED: &str = "OpenCode 连接已断开。";
const INVALID: &str = "OpenCode 返回了无效的 ACP 消息。";
const INCOMPATIBLE: &str = "尚未验证此 OpenCode 版本的权限，请使用 1.19.6。";

pub(crate) fn executable(name: &str) -> Result<PathBuf> {
    let path = if name == "opencode" {
        if crate::isolation::active() {
            return crate::isolation::default_cli();
        }
        let mut dirs: Vec<_> = env::split_paths(&env::var_os("PATH").unwrap_or_default())
            .filter(|d| d.is_absolute())
            .collect();
        if let Some(home) = env::home_dir() {
            dirs.extend([
                home.join(".opencode/bin"),
                home.join(".local/bin"),
                home.join(".bun/bin"),
            ]);
        }
        dirs.extend([
            PathBuf::from("/opt/homebrew/bin"),
            PathBuf::from("/usr/local/bin"),
        ]);
        dirs.into_iter()
            .map(|d| d.join("opencode"))
            .find(|p| p.is_file())
            .ok_or(MISSING)?
    } else {
        let p = Path::new(name);
        if !p.is_absolute() || !p.is_file() {
            return Err(MISSING.into());
        }
        p.to_owned()
    };
    let path = path.canonicalize().map_err(|_| MISSING)?;
    crate::isolation::check(path.to_str().ok_or(MISSING)?)?;
    Ok(path)
}

pub(crate) fn data_home() -> Result<PathBuf> {
    env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .or_else(|| env::home_dir().map(|p| p.join(".local/share")))
        .filter(|p| p.is_absolute())
        .ok_or_else(|| MISSING.into())
}

fn command(exe: &Path, home: &Path, mode: Mode) -> Result<Command> {
    crate::isolation::check(exe.to_str().ok_or(MISSING)?)?;
    std::fs::create_dir_all(home).map_err(|_| "无法准备 OpenCode 数据目录。")?;
    let (edit, bash, external) = match mode {
        Mode::ReadOnly => ("deny", "deny", "deny"),
        Mode::Confirm => ("ask", "ask", "deny"),
        Mode::AutoEdit => ("allow", "ask", "deny"),
        Mode::FullAccess => ("allow", "allow", "allow"),
    };
    let permissions = json!({"*":"deny","read":"allow","glob":"allow","grep":"allow","list":"allow",
        "edit":edit,"bash":bash,"external_directory":external});
    let mut c = Command::new(exe);
    // Load credentials through OpenCode's own data directory. Leave global
    // agents, project instructions, formatters and extensions out of this profile.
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
    let data = data_home()?;
    c.env("HOME", home)
        .env("XDG_DATA_HOME", data)
        .env("XDG_CONFIG_HOME", home.join("config"))
        .env("XDG_STATE_HOME", home.join("state"))
        .env("XDG_CACHE_HOME", home.join("cache"))
        .env("OPENCODE_DB", home.join(summary::DATABASE))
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

async fn output(mut c: Command, limit: usize) -> Result<Vec<u8>> {
    timeout(STARTUP, async {
        let mut child = c.spawn().map_err(|_| MISSING)?;
        let mut bytes = Vec::new();
        child
            .stdout
            .take()
            .ok_or(CLOSED)?
            .take(limit as u64 + 1)
            .read_to_end(&mut bytes)
            .await
            .map_err(|_| CLOSED)?;
        if bytes.len() > limit {
            return Err("OpenCode 输出过大，请缩小模型范围。".into());
        }
        if !child.wait().await.map_err(|_| CLOSED)?.success() {
            return Err("OpenCode 命令失败，请检查 CLI 配置和登录。".into());
        }
        Ok(bytes)
    })
    .await
    .map_err(|_| "OpenCode 启动超时。")?
}

async fn checked(exe: &Path, home: &Path, mode: Mode) -> Result<Command> {
    let mut version = command(exe, home, Mode::ReadOnly)?;
    version.arg("--version");
    if output(version, 256).await?.trim_ascii() != b"1.19.6" {
        return Err(INCOMPATIBLE.into());
    }
    command(exe, home, mode)
}

fn response_error(msg: &Value) -> Result<Option<&Value>> {
    let Some(error) = msg.get("error") else {
        return Ok(None);
    };
    if msg.get("result").is_some() || !error["code"].is_i64() || !error["message"].is_string() {
        return Err(INVALID.into());
    }
    Ok(Some(error))
}

fn authentication_error(err: &Value) -> bool {
    let msg = err["message"].as_str().unwrap_or("").to_lowercase();
    [
        "api key",
        "unauthoriz",
        "login",
        "authenticat",
        "credential",
    ]
    .iter()
    .any(|s| msg.contains(s))
        || err["code"] == -32000
}

fn explain(err: &Value) -> String {
    let msg = err["message"].as_str().unwrap_or("").to_lowercase();
    if authentication_error(err) {
        "OpenCode 登录不可用，请在原 CLI 完成认证后重试。"
    } else if msg.contains("limit") || msg.contains("quota") {
        "OpenCode 模型额度不足或限流，请稍后再试。"
    } else if err["code"] == -32602 {
        "OpenCode 拒绝了当前配置，请刷新模型并重新选择。"
    } else {
        "OpenCode 请求失败，请检查模型、登录和原线程。"
    }
    .into()
}

struct Connection {
    child: Child,
    input: ChildStdin,
    out: BufReader<ChildStdout>,
    frame: Vec<u8>,
    sequence: u64,
    images: bool,
    resume: bool,
    load: bool,
}

impl Connection {
    async fn start(exe: &Path, home: &Path, cwd: &str, mode: Mode) -> Result<Self> {
        Self::connect(exe, home, cwd, mode, STARTUP).await
    }

    async fn connect(
        exe: &Path,
        home: &Path,
        cwd: &str,
        mode: Mode,
        deadline: Duration,
    ) -> Result<Self> {
        let mut c = checked(exe, home, mode).await?;
        let mut child = c
            .args(["acp", "--pure"])
            .current_dir(cwd)
            .stdin(Stdio::piped())
            .spawn()
            .map_err(|_| MISSING)?;
        let mut conn = Self {
            input: child.stdin.take().ok_or(CLOSED)?,
            out: BufReader::new(child.stdout.take().ok_or(CLOSED)?),
            child,
            frame: Vec::new(),
            sequence: 0,
            images: false,
            resume: false,
            load: false,
        };
        let params = json!({"protocolVersion":1,"clientCapabilities":{},"clientInfo":{"name":"Kavo","version":env!("CARGO_PKG_VERSION")}});
        let init = match conn.rpc("initialize", params, deadline).await {
            Ok(init) => init,
            Err(e) => {
                conn.close().await;
                return Err(e);
            }
        };
        if init["protocolVersion"] != 1 || !init["agentCapabilities"].is_object() {
            conn.close().await;
            return Err("OpenCode ACP 版本不兼容。".into());
        }
        conn.images = init["agentCapabilities"]["promptCapabilities"]["image"] == true;
        conn.resume = init["agentCapabilities"]["sessionCapabilities"]["resume"].is_object();
        conn.load = init["agentCapabilities"]["loadSession"] == true;
        Ok(conn)
    }

    async fn session(
        &mut self,
        cwd: &str,
        original: &str,
        history: Option<crate::store::Transcript>,
    ) -> Result<(String, Value)> {
        let mut params = json!({"cwd":cwd,"mcpServers":[]});
        let method = if original.is_empty() {
            "session/new"
        } else {
            params["sessionId"] = json!(original);
            if self.resume {
                "session/resume"
            } else if self.load && history.is_some() {
                "session/load"
            } else {
                return Err("当前 OpenCode 不支持恢复原线程。".into());
            }
        };
        let mut replay = history.map(|h| replay::Replay::new(original, h));
        let result = self
            .rpc_checked(method, params, STARTUP, replay.as_mut())
            .await?;
        if let Some(replay) = replay {
            replay.finish()?;
        }
        let id = match result.get("sessionId") {
            None => original,
            Some(v) => v.as_str().ok_or(INVALID)?,
        };
        if id.trim().is_empty() || (!original.is_empty() && original != id) {
            return Err("OpenCode 线程不匹配。".into());
        }
        Ok((id.to_owned(), result))
    }

    async fn close(mut self) {
        drop(self.input);
        if timeout(Duration::from_secs(1), self.child.wait())
            .await
            .is_err()
        {
            let _ = self.child.kill().await;
        }
    }

    async fn write(&mut self, msg: Value) -> Result<()> {
        let mut bytes = serde_json::to_vec(&msg).map_err(|_| INVALID)?;
        if bytes.len() > FRAME {
            return Err("请求超过 OpenCode 消息上限。".into());
        }
        bytes.push(b'\n');
        timeout(WRITE, self.input.write_all(&bytes))
            .await
            .map_err(|_| "OpenCode 写入超时。")?
            .map_err(|_| CLOSED.into())
    }

    async fn read(&mut self) -> Result<Value> {
        let left = FRAME + 1 - self.frame.len();
        let n = (&mut self.out)
            .take(left as u64)
            .read_until(b'\n', &mut self.frame)
            .await
            .map_err(|_| CLOSED)?;
        if n == 0 {
            return Err(CLOSED.into());
        }
        if !self.frame.ends_with(b"\n") {
            return Err(INVALID.into());
        }
        let msg: Value = serde_json::from_slice(&self.frame).map_err(|_| INVALID)?;
        self.frame.clear();
        if msg["jsonrpc"] != "2.0" {
            return Err(INVALID.into());
        }
        Ok(msg)
    }

    async fn reject(&mut self, msg: &Value) -> Result<()> {
        let id = &msg["id"];
        if msg["method"] == "session/request_permission" {
            self.write(
                json!({"jsonrpc":"2.0","id":id,"result":{"outcome":{"outcome":"cancelled"}}}),
            )
            .await
        } else {
            self.write(
                json!({"jsonrpc":"2.0","id":id,"error":{"code":-32601,"message":"Unsupported"}}),
            )
            .await
        }
    }

    async fn call(&mut self, method: &str, params: Value) -> Result<Value> {
        self.rpc(method, params, STARTUP).await
    }

    async fn rpc(&mut self, method: &str, params: Value, deadline: Duration) -> Result<Value> {
        self.rpc_checked(method, params, deadline, None).await
    }

    async fn rpc_checked(
        &mut self,
        method: &str,
        params: Value,
        deadline: Duration,
        mut replay: Option<&mut replay::Replay<'_>>,
    ) -> Result<Value> {
        self.sequence += 1;
        let id = self.sequence;
        self.write(json!({"jsonrpc":"2.0","id":id,"method":method,"params":params}))
            .await?;
        timeout(deadline, async {
            let mut announced = None;
            loop {
                let mut msg = self.read().await?;
                if msg.get("method").is_some() {
                    if msg.get("id").is_some() {
                        self.reject(&msg).await?;
                    } else if method == "session/set_config_option"
                        && msg["method"] == "session/update"
                        && msg["params"]["sessionId"] == params["sessionId"]
                        && msg["params"]["update"]["sessionUpdate"] == "config_option_update"
                    {
                        let options = msg["params"]["update"]["configOptions"].take();
                        if !options.is_array() || announced.as_ref().is_some_and(|v| v != &options)
                        {
                            return Err(models::STALE.into());
                        }
                        announced = Some(options);
                    } else if let Some(check) = replay.as_deref_mut() {
                        check.observe(&msg)?;
                    }
                    // Setup notifications (including load replay) are never live output.
                    continue;
                }
                if msg["id"] != id {
                    return Err(INVALID.into());
                }
                if let Some(e) = response_error(&msg)? {
                    return Err(explain(e));
                }
                if !msg["result"].is_object() {
                    return Err(INVALID.into());
                }
                if announced.is_some_and(|v| v != msg["result"]["configOptions"]) {
                    return Err(models::STALE.into());
                }
                return Ok(msg["result"].take());
            }
        })
        .await
        .map_err(|_| "OpenCode 响应超时。")?
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    #[tokio::test]
    async fn errors_are_bounded_and_leave_no_peer_running() {
        let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/acp.py");
        let home = env::temp_dir().join(format!("kavo acp errors {}", std::process::id()));
        std::fs::create_dir(&home).unwrap();
        let exe = home.join("with spaces");
        std::fs::copy(src, &exe).unwrap();
        crate::isolation::register_peer(&exe);
        for (method, expected) in [
            ("timeout", "超时"),
            ("mismatch", INVALID),
            ("invalid", INVALID),
            ("exit", CLOSED),
        ] {
            let mut c = Connection::start(&exe, &home, home.to_str().unwrap(), Mode::ReadOnly)
                .await
                .unwrap();
            let err = c
                .rpc(method, json!({}), Duration::from_millis(300))
                .await
                .unwrap_err();
            assert!(err.contains(expected), "{err}");
            c.close().await;
        }
        std::fs::write(home.join("bad-version"), "").unwrap();
        let error = Connection::start(&exe, &home, home.to_str().unwrap(), Mode::ReadOnly)
            .await
            .err()
            .unwrap();
        assert_eq!(error, INCOMPATIBLE);
        std::fs::remove_file(home.join("bad-version")).unwrap();
        std::fs::write(home.join("slow-init"), "").unwrap();
        let err = Connection::connect(
            &exe,
            &home,
            home.to_str().unwrap(),
            Mode::ReadOnly,
            Duration::from_millis(300),
        )
        .await
        .err()
        .unwrap();
        assert!(err.contains("超时"));
        let pid = std::fs::read_to_string(home.join("pid")).unwrap();
        assert!(
            !std::process::Command::new("/bin/kill")
                .args(["-0", pid.trim()])
                .output()
                .unwrap()
                .status
                .success()
        );
        std::fs::remove_dir_all(home).unwrap();
    }

    #[tokio::test]
    async fn acp_uses_its_own_peer_and_pins_session_identity() {
        let exe = executable(concat!(env!("CARGO_MANIFEST_DIR"), "/../../tests/acp.py")).unwrap();
        let home = env::temp_dir().join(format!("kavo acp {}", std::process::id()));
        let mut c = Connection::start(&exe, &home, home.to_str().unwrap(), Mode::ReadOnly)
            .await
            .unwrap();
        let (id, config) = c.session(home.to_str().unwrap(), "", None).await.unwrap();
        assert_eq!(id, "a");
        for (model, effort, ok) in [
            ("basic", "", true),
            ("smart", "high", true),
            ("smart", "default", true),
            ("basic", "", true),
            ("smart", "", false),
            ("smart", "missing", false),
            ("basic", "low", false),
            ("unsupported", "", false),
        ] {
            assert_eq!(
                c.configure(&id, &config, &format!("local/{model}"), effort)
                    .await
                    .is_ok(),
                ok
            );
        }
        assert!(
            c.session(home.to_str().unwrap(), "wrong", None)
                .await
                .is_err()
        );
        assert!(
            c.session(home.to_str().unwrap(), "invalid-id", None)
                .await
                .is_err()
        );
        assert!(c.call("permission-test", json!({})).await.is_ok());
        c.close().await;
        std::fs::remove_dir_all(home).unwrap();
        assert!(!explain(&json!({"message":"API key expired secret"})).contains("secret"));
    }
}
