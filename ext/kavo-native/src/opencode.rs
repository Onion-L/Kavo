mod config;
pub(crate) mod legacy;
mod models;
pub(crate) use config::{VERSION, command, data_home, executable, verify_version};
pub(crate) use models::list_models;
mod events;
mod history;
mod idle;
mod tools;
mod worker;

use crate::{
    Mode,
    codex::{Catalog, Request},
    store::{ForkPoint, PriorTurns},
};
use reqwest::{Client, RequestBuilder, Response};
use serde_json::{Value, json};
use std::{path::Path, time::Duration};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, BufReader},
    process::Child,
    time::timeout,
};
pub(crate) use worker::Worker;

type Result<T> = std::result::Result<T, String>;
const INVALID: &str = "OpenCode 服务返回了无法核对的数据，请检查原线程。";
const CLOSED: &str = "OpenCode 服务连接已断开，请核对原线程。";
const STALE: &str = "OpenCode 模型或推理强度已变更，请刷新列表并重新选择。";
const STARTUP: Duration = Duration::from_secs(20);
const LIMIT: usize = 32 * 1024 * 1024;

pub(crate) fn model_error(message: &str) -> Option<&'static str> {
    let message = message.to_ascii_lowercase();
    if message.contains("model is unavailable") {
        Some("当前 OpenCode 模型不可用，请切换模型或稍后再试。")
    } else if message.contains("rate limit") || message.contains("quota") {
        Some("OpenCode 模型额度不足或限流，请稍后再试。")
    } else {
        None
    }
}

struct Connection {
    child: Child,
    api: Api,
}

struct Api {
    client: Client,
    base: String,
    password: String,
}

fn id(value: &Value) -> Result<&str> {
    value
        .as_str()
        .filter(|s| {
            !s.is_empty()
                && s.len() <= 256
                && s.bytes()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
        })
        .ok_or_else(|| INVALID.into())
}

async fn response(call: RequestBuilder) -> Result<Response> {
    let r = call.send().await.map_err(|_| CLOSED)?;
    if !r.status().is_success() {
        return Err(format!(
            "OpenCode 服务请求失败（{}），请核对原线程。",
            r.status().as_u16()
        ));
    }
    Ok(r)
}

async fn read_json(call: RequestBuilder) -> Result<Value> {
    let mut r = response(call).await?;
    let mut data = Vec::new();
    while let Some(bytes) = r.chunk().await.map_err(|_| CLOSED)? {
        if data.len() + bytes.len() > LIMIT {
            return Err(INVALID.into());
        }
        data.extend_from_slice(&bytes);
    }
    serde_json::from_slice(&data).map_err(|_| INVALID.into())
}

impl Api {
    fn request(&self, method: reqwest::Method, path: &str, cwd: &str) -> RequestBuilder {
        self.client
            .request(method, format!("{}{path}", self.base))
            .query(&[("directory", cwd)])
            .basic_auth("opencode", Some(&self.password))
    }

    async fn get(&self, path: &str, cwd: &str) -> Result<Value> {
        read_json(
            self.request(reqwest::Method::GET, path, cwd)
                .timeout(STARTUP),
        )
        .await
    }

    fn post(&self, path: &str, cwd: &str, data: &Value) -> RequestBuilder {
        self.request(reqwest::Method::POST, path, cwd).json(data)
    }

    async fn confirm(&self, path: &str, cwd: &str, data: &Value) -> Result<()> {
        if read_json(self.post(path, cwd, data).timeout(Duration::from_secs(4))).await? != true {
            return Err(INVALID.into());
        }
        Ok(())
    }

    async fn configure(&self, cwd: &str, mode: Mode, selection: &str, effort: &str) -> Result<u64> {
        let (provider, model) = selection.split_once('/').ok_or(STALE)?;
        let (config, providers, path) = tokio::try_join!(
            self.get("/config", cwd),
            self.get("/config/providers", cwd),
            self.get("/path", cwd)
        )?;
        if path["directory"] != cwd
            || config["permission"] != config::permissions(mode)
            || config["share"] != "disabled"
            || config["plugin"]
                .as_array()
                .is_some_and(|list| !list.is_empty())
        {
            return Err("OpenCode 工作目录或权限配置不匹配，本轮未发送。".into());
        }
        let entry = providers["providers"]
            .as_array()
            .ok_or(STALE)?
            .iter()
            .find(|p| p["id"] == provider)
            .ok_or(STALE)?;
        let chosen = &entry["models"][model];
        let efforts = chosen["variants"].as_object();
        let has_effort = efforts.is_some_and(|v| v.values().any(|e| e["disabled"] != true));
        if chosen["id"] != model
            || chosen["providerID"] != provider
            || chosen["disabled"] == true
            || chosen["status"] == "deprecated"
            || has_effort == effort.is_empty()
            || (!effort.is_empty()
                && effort != "default"
                && !efforts.is_some_and(|v| v.get(effort).is_some_and(|e| e["disabled"] != true)))
        {
            return Err(STALE.into());
        }
        Ok(chosen["limit"]["context"].as_u64().unwrap_or(0))
    }
}

impl Connection {
    async fn start(exe: &Path, home: &Path, cwd: &str, mode: Mode) -> Result<Self> {
        let mut bytes = [0; 24];
        getrandom::fill(&mut bytes).map_err(|_| INVALID)?;
        let password = base64::Engine::encode(&base64::prelude::BASE64_URL_SAFE_NO_PAD, bytes);
        let mut child = command(exe, home, mode)?
            .current_dir(cwd)
            .args(["serve", "--pure", "--hostname", "127.0.0.1", "--port", "0"])
            .env("OPENCODE_SERVER_PASSWORD", &password)
            .spawn()
            .map_err(|_| CLOSED)?;
        let ready = timeout(STARTUP, async {
            let mut stdout = BufReader::new(child.stdout.take().ok_or(CLOSED)?.take(4096));
            let mut line = String::new();
            let ((), _) = tokio::try_join!(verify_version(exe, home), async {
                stdout
                    .read_line(&mut line)
                    .await
                    .map_err(|_| CLOSED.to_owned())
            })?;
            let port = line
                .trim()
                .strip_prefix("opencode server listening on http://127.0.0.1:")
                .and_then(|s| s.parse::<u16>().ok())
                .filter(|p| *p != 0)
                .ok_or(INVALID)?;
            let api = Api {
                client: Client::builder()
                    .no_proxy()
                    .redirect(reqwest::redirect::Policy::none())
                    .connect_timeout(Duration::from_secs(3))
                    .build()
                    .map_err(|_| CLOSED)?,
                base: format!("http://127.0.0.1:{port}"),
                password,
            };
            let health = api.get("/global/health", cwd).await?;
            if health["healthy"] != true || health["version"] != VERSION {
                return Err(INVALID.to_owned());
            }
            Ok(api)
        })
        .await
        .unwrap_or_else(|_| Err("OpenCode 启动超时。".into()));
        match ready {
            Ok(api) => Ok(Self { child, api }),
            Err(e) => {
                let _ = child.kill().await;
                Err(e)
            }
        }
    }

    async fn close(mut self) {
        let _ = self.child.kill().await;
    }

    async fn release(&self, cwd: &str) -> bool {
        self.api
            .confirm("/instance/dispose", cwd, &Value::Null)
            .await
            .is_ok()
    }

    async fn dispatch(
        &mut self,
        req: &mut Request,
        cwd: &str,
        command: &str,
        thread: &mut Option<String>,
        catalog: &Catalog,
        history: (PriorTurns, Option<ForkPoint>),
    ) -> Result<String> {
        let d = req.dispatch.as_ref().ok_or(INVALID)?;
        let turn = d.turn_key.clone();
        let compact = req.compact();
        let ready = async {
            let size = self
                .api
                .configure(cwd, req.mode, &req.model, &req.effort)
                .await?;
            let (session, previous) = self.api.session(cwd, &d.thread_id, history).await?;
            let events = events::Stream::open(&self.api, cwd).await?;
            Ok::<_, String>((size, session, previous, events))
        };
        let (size, session, previous, events) = tokio::select! {
            biased;
            _ = req.cancelled.recv() => return Err(crate::agents::CANCELLED.into()),
            result = ready => result?,
        };
        let (provider, model) = req.model.split_once('/').ok_or(STALE)?;
        let model = json!({"providerID":provider,"modelID":model});
        let (action, body) = if compact {
            let mut body = model;
            body["auto"] = false.into();
            ("summarize", body)
        } else {
            let mut parts = req.inputs()?;
            for part in parts.iter_mut().skip(1) {
                let mime = part["mimeType"].as_str().ok_or(INVALID)?;
                let data = part["data"].as_str().ok_or(INVALID)?;
                *part =
                    json!({"type":"file","mime":mime,"url":format!("data:{mime};base64,{data}")});
            }
            let mut body = json!({"model":model,"agent":"build","parts":parts});
            if !req.effort.is_empty() && req.effort != "default" {
                body["variant"] = req.effort.clone().into();
            }
            ("message", body)
        };
        let call = self
            .api
            .post(&format!("/session/{session}/{action}"), cwd, &body);
        crate::agents::bind(
            req,
            cwd,
            command,
            thread,
            catalog,
            &session,
            serde_json::to_vec(&body).map_err(|_| INVALID)?.len(),
        )?;
        req.emit("started", &turn, "")?;
        let ctx = events::Turn {
            api: &self.api,
            session: &session,
            cwd,
            turn: &turn,
            size,
            previous,
        };
        ctx.run(req, events, call).await
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[tokio::test]
    async fn turn_start_rechecks_version_before_any_protocol_input() {
        let exe = executable(concat!(env!("CARGO_MANIFEST_DIR"), "/../../tests/acp.py")).unwrap();
        let home = std::env::temp_dir().join(format!("kavo startup gate {}", std::process::id()));
        std::fs::create_dir(&home).unwrap();
        for name in ["version-barrier", "bad-version"] {
            std::fs::write(home.join(name), "").unwrap();
        }
        let cwd = home.to_str().unwrap();
        let error = Connection::start(&exe, &home, cwd, Mode::Confirm)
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
    async fn server_rechecks_models_and_effort_in_the_current_directory() {
        let exe = executable(concat!(env!("CARGO_MANIFEST_DIR"), "/../../tests/acp.py")).unwrap();
        let home = std::env::temp_dir().join(format!("kavo server catalog {}", std::process::id()));
        let cwd = home.to_str().unwrap();
        let c = Connection::start(&exe, &home, cwd, Mode::ReadOnly)
            .await
            .unwrap();
        assert!(
            c.api
                .configure(cwd, Mode::Confirm, "local/basic", "")
                .await
                .is_err()
        );
        for (model, effort, ok) in [
            ("basic", "", true),
            ("smart", "high", true),
            ("smart", "default", true),
            ("basic", "", true),
            ("smart", "", false),
            ("smart", "missing", false),
            ("basic", "low", false),
            ("unsupported", "", false),
            ("conflict", "", false),
        ] {
            assert_eq!(
                c.api
                    .configure(cwd, Mode::ReadOnly, &format!("local/{model}"), effort)
                    .await
                    .is_ok(),
                ok
            );
        }
        c.close().await;
        std::fs::remove_dir_all(home).unwrap();
    }
}
