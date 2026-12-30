use crate::{Harness, Mode, stdio::Pipe};
use serde_json::{Value, json};
use std::{
    env,
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};
use tokio::{io::AsyncReadExt, process::Command, time::timeout};

mod agent;
mod antigravity;
pub(crate) use agent::agent_models;
mod elicitation;
mod idle;
mod kimi;
mod models;
mod replay;
pub(crate) mod summary;
mod tools;
mod turn;
pub(crate) use models::list_models;
pub(crate) use turn::{Worker, run};

type Result<T> = std::result::Result<T, String>;
const FRAME: usize = crate::stdio::PROMPT_LIMIT;
const STARTUP: Duration = Duration::from_secs(20);

const MISSING: &str = "找不到 OpenCode，请在设置的提供商中指定 CLI 绝对路径。";
const CLOSED: &str = "OpenCode 连接已断开。";
const INVALID: &str = "OpenCode 返回了无效的 ACP 消息。";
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

pub(crate) async fn output(mut c: Command, limit: usize) -> Result<Vec<u8>> {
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

async fn verify_version(exe: &Path, home: &Path) -> Result<()> {
    let mut version = command(exe, home, Mode::ReadOnly)?;
    version.arg("--version");
    let raw = output(version, 256).await?;
    crate::cli_version::require(
        "OpenCode",
        std::str::from_utf8(raw.trim_ascii()).ok(),
        VERSION,
    )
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
    if msg == "grok sdk login required" {
        "Grok Build SDK 登录不可用，请在 Kavo 项目中运行 bun run login:grok。"
    } else if authentication_error(err) {
        "OpenCode 登录不可用，请在原 CLI 完成认证后重试。"
    } else if msg.contains("model is unavailable") {
        "当前 OpenCode 模型不可用，请切换模型或稍后再试。"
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
    pipe: Pipe,
    harness: Harness,
    version: Option<String>,
    initial_models: Value,
    sequence: u64,
    images: bool,
    resume: bool,
    supports_close: bool,
    reusable: bool,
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
        verify_version(exe, home).await?;
        Self::launch(exe, home, cwd, mode)?
            .initialize(deadline)
            .await
    }

    async fn start_turn(exe: &Path, home: &Path, cwd: &str, mode: Mode) -> Result<Self> {
        let (version, peer) = tokio::join!(
            biased;
            verify_version(exe, home),
            async { Self::launch(exe, home, cwd, mode) },
        );
        if let Err(error) = version {
            if let Ok(mut peer) = peer {
                peer.pipe.kill().await;
            }
            return Err(error);
        }
        peer?.initialize(STARTUP).await
    }

    fn launch(exe: &Path, home: &Path, cwd: &str, mode: Mode) -> Result<Self> {
        let mut c = command(exe, home, mode)?;
        c.args(["acp", "--pure"])
            .current_dir(cwd)
            .stdin(Stdio::piped());
        Self::open(Harness::Opencode, &mut c)
    }

    fn open(harness: Harness, c: &mut Command) -> Result<Self> {
        Ok(Self {
            pipe: Pipe::open(c, FRAME)?,
            harness,
            version: None,
            initial_models: Value::Null,
            sequence: 0,
            images: false,
            resume: false,
            supports_close: false,
            reusable: false,
            load: false,
        })
    }

    async fn initialize(mut self, deadline: Duration) -> Result<Self> {
        let params = json!({"protocolVersion":1,"clientCapabilities":{"elicitation":{"form":{}}},"clientInfo":{"name":"Kavo","version":env!("CARGO_PKG_VERSION")}});
        let init = match self.rpc("initialize", params, deadline).await {
            Ok(init) => init,
            Err(e) => {
                self.close().await;
                return Err(e);
            }
        };
        if init["protocolVersion"] != 1 || !init["agentCapabilities"].is_object() {
            self.close().await;
            return Err("OpenCode ACP 版本不兼容。".into());
        }
        let harness = self.harness;
        let name = &init["agentInfo"]["name"];
        let matches = match harness {
            Harness::Glm => name == "glm-acp-agent",
            Harness::Kimi => name == "Kimi Code CLI",
            Harness::Antigravity => name == "Antigravity ACP Server",
            Harness::Grok => {
                init["_meta"]["modelState"]["availableModels"].is_array()
                    && init["_meta"]["agentVersion"].is_string()
            }
            Harness::Opencode => true,
            _ => false,
        };
        if !matches {
            self.close().await;
            return Err(format!(
                "CLI 与 {} 不匹配，请核对路径和版本。",
                harness.label()
            ));
        }
        if harness == Harness::Glm
            && init["authMethods"]
                .as_array()
                .is_some_and(|methods| methods.iter().any(|m| m["id"] == "z-ai-api-key"))
            && env::var_os("Z_AI_API_KEY").is_none_or(|v| v.is_empty())
            && !env::home_dir().is_some_and(|home| crate::agents::glm_credentials(&home).is_file())
        {
            self.close().await;
            return Err("GLM Agent 登录不可用，请在终端运行 glm-acp-agent --setup。".into());
        }
        self.version = init["agentInfo"]["version"]
            .as_str()
            .or_else(|| init["_meta"]["agentVersion"].as_str())
            .filter(|v| v.len() <= 32 && v.bytes().all(|b| b.is_ascii_digit() || b == b'.'))
            .map(str::to_owned);
        self.initial_models = init["_meta"]["modelState"].clone();
        self.images = init["agentCapabilities"]["promptCapabilities"]["image"] == true;
        self.resume = init["agentCapabilities"]["sessionCapabilities"]["resume"].is_object();
        self.supports_close = init["agentCapabilities"]["sessionCapabilities"]["close"].is_object();
        self.load = init["agentCapabilities"]["loadSession"] == true;
        Ok(self)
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

    async fn close(self) {
        self.pipe.close().await;
    }

    async fn write(&mut self, msg: Value) -> Result<()> {
        self.pipe.write(msg).await
    }

    async fn read(&mut self) -> Result<Value> {
        let msg = self.pipe.read().await.map_err(|e| {
            if e.contains("断开") {
                CLOSED
            } else {
                INVALID
            }
        })?;
        if msg["jsonrpc"] != "2.0" {
            return Err(INVALID.into());
        }
        Ok(msg)
    }

    async fn reject(&mut self, msg: &Value) -> Result<()> {
        let id = &msg["id"];
        if msg["method"] == "elicitation/create" {
            self.write(json!({"jsonrpc":"2.0","id":id,"result":{"action":"decline"}}))
                .await
        } else if msg["method"] == "session/request_permission" {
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

    #[test]
    fn model_unavailable_is_distinct_from_authentication_and_quota_errors() {
        let err =
            json!({"code": -32603, "message": "Upstream request failed: Model is unavailable."});
        assert_eq!(
            explain(&err),
            "当前 OpenCode 模型不可用，请切换模型或稍后再试。"
        );
        assert!(!authentication_error(&err));
    }

    #[tokio::test]
    async fn turn_start_rechecks_version_before_any_protocol_input() {
        let exe = executable(concat!(env!("CARGO_MANIFEST_DIR"), "/../../tests/acp.py")).unwrap();
        let home = env::temp_dir().join(format!("kavo startup gate {}", std::process::id()));
        std::fs::create_dir(&home).unwrap();
        for name in ["version-barrier", "bad-version"] {
            std::fs::write(home.join(name), "").unwrap();
        }
        let cwd = home.to_str().unwrap();
        let error = Connection::start_turn(&exe, &home, cwd, Mode::Confirm)
            .await
            .err()
            .unwrap();
        assert!(error.contains("1.19.7"));
        assert!(!home.join("received").exists());
        let pid = std::fs::read_to_string(home.join("peer-started")).unwrap();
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
        assert!(error.contains("1.19.7") && error.contains("1.19.6"));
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
