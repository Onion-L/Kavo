use crate::{Harness, stdio::Pipe};
#[cfg(test)]
use crate::{
    Mode,
    opencode::{command, executable, verify_version},
};
use serde_json::{Value, json};
use std::env;
use std::time::Duration;
#[cfg(test)]
use std::{path::Path, process::Stdio};
use tokio::{process::Command, time::timeout};

mod agent;
mod antigravity;
pub(crate) use agent::agent_models;
mod elicitation;
mod kimi;
const STALE: &str = "OpenCode 模型或推理强度已变更，请刷新列表并重新选择。";
pub(crate) mod tools;
mod turn;
pub(crate) use turn::run;

type Result<T> = std::result::Result<T, String>;
const FRAME: usize = crate::stdio::PROMPT_LIMIT;
const STARTUP: Duration = Duration::from_secs(20);

const CLOSED: &str = "OpenCode 连接已断开。";
const INVALID: &str = "OpenCode 返回了无效的 ACP 消息。";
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
}

impl Connection {
    #[cfg(test)]
    async fn start(exe: &Path, home: &Path, cwd: &str, mode: Mode) -> Result<Self> {
        Self::connect(exe, home, cwd, mode, STARTUP).await
    }

    #[cfg(test)]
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

    #[cfg(test)]
    fn launch(exe: &Path, home: &Path, cwd: &str, mode: Mode) -> Result<Self> {
        let mut c = command(exe, home, mode)?;
        c.arg("acp").current_dir(cwd).stdin(Stdio::piped());
        Self::open(Harness::Kimi, &mut c)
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
        Ok(self)
    }

    async fn session(&mut self, cwd: &str, original: &str) -> Result<(String, Value)> {
        let mut params = json!({"cwd":cwd,"mcpServers":[]});
        let method = if original.is_empty() {
            "session/new"
        } else {
            params["sessionId"] = json!(original);
            if self.resume {
                "session/resume"
            } else {
                return Err("当前 OpenCode 不支持恢复原线程。".into());
            }
        };
        let result = self.call(method, params).await?;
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
                            return Err(STALE.into());
                        }
                        announced = Some(options);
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
                    return Err(STALE.into());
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
        let (id, _) = c.session(home.to_str().unwrap(), "").await.unwrap();
        assert_eq!(id, "a");
        assert!(c.session(home.to_str().unwrap(), "wrong").await.is_err());
        assert!(
            c.session(home.to_str().unwrap(), "invalid-id")
                .await
                .is_err()
        );
        assert!(c.call("permission-test", json!({})).await.is_ok());
        c.close().await;
        std::fs::remove_dir_all(home).unwrap();
        assert!(!explain(&json!({"message":"API key expired secret"})).contains("secret"));
    }
}
