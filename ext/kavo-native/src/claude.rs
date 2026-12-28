mod approvals;
mod settings;
mod stream;
mod turn;
pub(crate) use settings::Settings;
pub(crate) use turn::spawn;

// Claude Code 2.1.358 print mode. Each process owns at most one user message.
use crate::Mode;
use crate::codex::ToolInfo;
use serde_json::{Value, json};
use std::{env, path::PathBuf, process::Stdio, time::Duration};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    process::{Child, ChildStdin, ChildStdout, Command},
    time::timeout,
};

type Result<T> = std::result::Result<T, String>;
const MISSING: &str = "找不到 Claude Code，请在设置的提供商中指定 CLI 绝对路径。";
const CLOSED: &str = "Claude Code 连接已断开，请检查原线程、版本和登录。";
const INVALID: &str = "Claude Code 返回的会话或消息不匹配。";
pub(crate) const VERSION: &str = "2.1.358";
const FRAME: usize = 1 << 20;
// 2.1.358 has no modality field. Match the concrete models verified in
// docs/archive/CLAUDE-RESULTS.md, never an alias from the user's settings.
const IMAGE_MODELS: &[&str] = &[
    "claude-sonnet-5-6",
    "claude-opus-5-5",
    "claude-sonnet-5-5",
    "claude-haiku-5-5",
];

pub(crate) fn executable(name: &str) -> Result<PathBuf> {
    crate::find_cli(name, "claude", MISSING)
}

pub(crate) fn data_home() -> Result<PathBuf> {
    env::var_os("CLAUDE_CONFIG_DIR")
        .map(PathBuf::from)
        .or_else(|| env::home_dir().map(|p| p.join(".claude")))
        .filter(|p| p.is_absolute())
        .ok_or_else(|| "请为 Claude Code 配置绝对路径。".into())
}

fn permission(mode: Mode) -> &'static str {
    if mode == Mode::Confirm {
        "default"
    } else {
        "dontAsk"
    }
}

struct Connection {
    mode: Mode,
    child: Child,
    input: Option<ChildStdin>,
    out: BufReader<ChildStdout>,
    frame: Vec<u8>,
    /// Background commands the CLI keeps running past their turn, by tool use id.
    background: Vec<(String, ToolInfo)>,
}

impl Connection {
    fn start(
        cwd: &str,
        command: &str,
        args: &[&str],
        settings: &Settings,
        mode: Mode,
    ) -> Result<Self> {
        crate::isolation::check(command)?;
        let mut process = Command::new(command);
        process.env_clear();
        for key in [
            "HOME",
            "PATH",
            "LANG",
            "TMPDIR",
            "HTTP_PROXY",
            "HTTPS_PROXY",
            "NO_PROXY",
            "SSL_CERT_FILE",
            "CLAUDE_CONFIG_DIR",
            "KAVO_LAUNCH_LOG",
        ] {
            if let Some(value) = env::var_os(key) {
                process.env(key, value);
            }
        }
        settings.apply(&mut process);
        // The default mode can run commands such as pwd without asking.
        // Require the host to authorize every mutating tool, including repeats.
        match mode {
            Mode::ReadOnly => {
                process.args([
                    "--tools",
                    "Read,Glob,Grep,TodoWrite,AskUserQuestion",
                    "--permission-prompts",
                    "host",
                    "--permission-prompt-tool",
                    "stdio",
                    "--settings",
                    r#"{"permissions":{"ask":["AskUserQuestion"]}}"#,
                ]);
            }
            Mode::Confirm => {
                process.args([
                    "--tools",
                    "Read,Glob,Grep,Edit,Write,Bash,TodoWrite,AskUserQuestion",
                    "--permission-prompts",
                    "host",
                    "--permission-prompt-tool",
                    "stdio",
                    "--settings",
                    r#"{"permissions":{"ask":["Edit","Write","Bash","AskUserQuestion"]}}"#,
                ]);
            }
            _ => return Err("Claude Code 仅支持只读和逐次确认。".into()),
        }
        let mut child = process
            .current_dir(cwd)
            .args([
                "-p",
                "--verbose",
                "--input-format",
                "stream-json",
                "--output-format",
                "stream-json",
                "--include-partial-messages",
                "--replay-user-messages",
                "--safe-mode",
                "--restricted",
                "--strict-mcp-config",
                "--disable-slash-commands",
                "--permission-mode",
                permission(mode),
            ])
            .args(args)
            .env("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "1")
            .env("DISABLE_AUTOUPDATER", "1")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true)
            .spawn()
            .map_err(|_| MISSING)?;
        Ok(Self {
            mode,
            input: Some(child.stdin.take().ok_or(CLOSED)?),
            out: BufReader::new(child.stdout.take().ok_or(CLOSED)?),
            child,
            frame: Vec::new(),
            background: Vec::new(),
        })
    }

    async fn close(mut self) {
        drop(self.input);
        if timeout(Duration::from_secs(2), self.child.wait())
            .await
            .is_err()
        {
            let _ = self.child.kill().await;
        }
    }

    async fn write(&mut self, bytes: &[u8]) -> Result<()> {
        let input = self.input.as_mut().ok_or(CLOSED)?;
        timeout(Duration::from_secs(2), input.write_all(bytes))
            .await
            .map_err(|_| "Claude Code 写入超时。")?
            .map_err(|_| CLOSED.into())
    }

    // Keep partial frames across cancellation in select!.
    async fn read(&mut self) -> Result<Value> {
        let limit = FRAME + 1 - self.frame.len();
        let n = (&mut self.out)
            .take(limit as u64)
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
        Ok(msg)
    }

    async fn initialize(&mut self, expected: Option<&str>) -> Result<Vec<Value>> {
        self.write(b"{\"type\":\"control_request\",\"request_id\":\"init\",\"request\":{\"subtype\":\"initialize\"}}\n").await?;
        timeout(Duration::from_secs(20), async {
            loop {
                let msg = self.read().await?;
                if let Some(id) = expected
                    && msg.get("session_id").is_some_and(|v| v != id)
                {
                    return Err(INVALID.into());
                }
                match msg["type"].as_str() {
                    Some("system") => continue,
                    Some("control_response") => return catalog(&msg["response"], self.mode),
                    Some("result") if msg["is_error"] == true => {
                        return Err("无法恢复原 Claude Code 线程，请检查原线程和登录。".into());
                    }
                    _ => return Err(INVALID.into()),
                }
            }
        })
        .await
        .map_err(|_| "Claude Code 启动超时。")?
    }
}

fn catalog(response: &Value, mode: Mode) -> Result<Vec<Value>> {
    let data = &response["response"];
    if response["request_id"] != "init"
        || response["subtype"] != "success"
        || data["current_permission_mode"] != permission(mode)
        || data["session_state"] != "idle"
        || response["pending_permission_requests"] != json!([])
    {
        return Err("Claude Code 未确认当前权限或空闲状态。".into());
    }
    crate::cli_version::require("Claude Code", data["claude_code_version"].as_str(), VERSION)?;
    let mut options = Vec::<Value>::new();
    for model in data["models"].as_array().ok_or(INVALID)? {
        let Some(id) = model["resolvedModel"].as_str().filter(|id| {
            !id.is_empty() && !id.starts_with('-') && !id.contains(char::is_whitespace)
        }) else {
            continue;
        };
        let default = model["value"] == "default";
        // The default and an explicit alias often resolve to the same model.
        if let Some(option) = options.iter_mut().find(|v| v["id"] == id) {
            if default {
                option["isDefault"] = json!(true);
            }
            continue;
        }
        let efforts: Vec<_> = model["supportedEffortLevels"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|e| e.as_str())
            .filter(|e| matches!(*e, "low" | "medium" | "high" | "xhigh" | "max"))
            .map(|e| json!({"id":e,"description":""}))
            .collect();
        options.push(
            json!({"id":id, "name":id, "isDefault":default,"efforts":efforts,"defaultEffort":"",
                "images":IMAGE_MODELS.contains(&id)}),
        );
    }
    if options.is_empty() {
        return Err("Claude Code 没有返回可用模型。".into());
    }
    Ok(options)
}

pub(crate) async fn list_models(
    cwd: &str,
    command: &str,
    settings: &Settings,
) -> Result<Vec<Value>> {
    let mut conn = Connection::start(
        cwd,
        command,
        &["--no-session-persistence"],
        settings,
        Mode::ReadOnly,
    )?;
    let models = conn.initialize(None).await;
    conn.close().await;
    models
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn claude_images_require_a_verified_resolved_model() {
        let hello = json!({"request_id":"init","subtype":"success","pending_permission_requests":[],
        "response":{"claude_code_version":VERSION,"current_permission_mode":"dontAsk","session_state":"idle",
        "models":[
            {"value":"default","resolvedModel":"claude-opus-5-5"},
            {"value":"opus","resolvedModel":"claude-opus-5-5"},
            {"value":"sonnet","resolvedModel":"claude-sonnet-5-5"},
            {"value":"haiku","resolvedModel":"claude-haiku-5-5"},
            {"value":"claude-sonnet-5-5","resolvedModel":"custom"},
            {"value":"other","resolvedModel":"claude-haiku-5-5-preview"}
        ]}});
        let models = catalog(&hello, Mode::ReadOnly).unwrap();
        assert_eq!(models.len(), 5);
        assert!(models[..3].iter().all(|m| m["images"] == true));
        assert!(models[3..].iter().all(|m| m["images"] == false));
    }

    #[test]
    fn claude_models_use_concrete_ids_and_reject_unverified_sessions() {
        let mut hello = json!({"request_id":"init","subtype":"success","pending_permission_requests":[],
            "response":{"claude_code_version": VERSION,"current_permission_mode":"dontAsk","session_state":"idle",
            "models":[{"value":"default","resolvedModel":"a","supportedEffortLevels":["low","other"]},
            {"value":"alias","resolvedModel":"a"}, {"value":"b","resolvedModel":"claude-sonnet-5-6"}]}});
        let models = catalog(&hello, Mode::ReadOnly).unwrap();
        assert_eq!(models.len(), 2);
        assert_eq!(models[0]["images"], false);
        assert_eq!(models[1]["images"], true);
        assert_eq!(models[0]["isDefault"], true);
        assert_eq!(models[0]["efforts"], json!([{"id":"low","description":""}]));
        assert_eq!(models[1]["efforts"], json!([]));
        for (key, value) in [
            ("current_permission_mode", "plan"),
            ("session_state", "running"),
            ("claude_code_version", "other"),
        ] {
            let mut bad = hello.clone();
            bad["response"][key] = json!(value);
            assert!(catalog(&bad, Mode::ReadOnly).is_err());
        }
        hello["response"]["claude_code_version"] = json!("2.1.359");
        let error = catalog(&hello, Mode::ReadOnly).unwrap_err();
        assert!(error.contains("2.1.359") && error.contains(VERSION));
        hello["response"]["claude_code_version"] = json!("2.1.359 private-token");
        let error = catalog(&hello, Mode::ReadOnly).unwrap_err();
        assert!(!error.contains("private-token"));
        hello["response"]["claude_code_version"] = json!(VERSION);
        hello["pending_permission_requests"] = json!([{}]);
        assert!(catalog(&hello, Mode::ReadOnly).is_err());
    }
}
