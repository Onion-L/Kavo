use super::{Connection, FRAME, INVALID, Result};
use crate::codex::{Delivery, Request, ToolInfo};
use serde_json::{Value, json};
use std::{collections::HashMap, time::Duration};
use tokio::time::{Instant, sleep_until};

const UNKNOWN: &str = "Claude Code 未确认本轮结果，请核对原线程。";
const IDLE: Duration = Duration::from_secs(180);

impl Connection {
    pub(super) async fn stream(
        &mut self,
        req: &mut Request,
        cwd: &str,
        id: &str,
        turn: &str,
    ) -> Result<String> {
        let mut stopping = false;
        let mut deadline = Instant::now() + IDLE;
        let mut state = Stream::default();
        loop {
            let msg = tokio::select! {
                biased;
                _=req.cancelled.recv(), if !stopping=>{
                    stopping=true;
                    deadline=Instant::now()+Duration::from_secs(8);
                    self.write(b"{\"type\":\"control_request\",\"request_id\":\"stop\",\"request\":{\"subtype\":\"interrupt\"}}\n").await?;
                    continue;
                },
                _=sleep_until(deadline)=>return Err(UNKNOWN.into()),
                m=self.read()=>m?,
            };
            if !stopping {
                deadline = Instant::now() + IDLE;
            }
            if msg["type"] == "control_response"
                && stopping
                && msg["response"]["request_id"] == "stop"
            {
                // Acknowledging interrupt says nothing about the outcome of the user message.
                continue;
            }
            if msg["session_id"] != id
                || msg.get("user_message_uuid").is_some_and(|v| v != turn)
                || msg
                    .get("user_message_uuids")
                    .is_some_and(|v| v != &json!([turn]))
            {
                return Err(INVALID.into());
            }
            match msg["type"].as_str() {
                Some("system") if msg["subtype"] == "init" => {
                    if state.started
                        || msg["cwd"] != cwd
                        || msg["permissionMode"] != "dontAsk"
                        || msg["model"] != req.model
                        || msg["user_message_uuids"] != json!([turn])
                        || msg["mcp_servers"] != json!([])
                        || !msg["tools"].as_array().is_some_and(|v| {
                            v.iter()
                                .all(|t| matches!(t.as_str(), Some("Read" | "Glob" | "Grep")))
                        })
                    {
                        return Err(INVALID.into());
                    }
                    state.started = true;
                    req.emit("connected", id, &req.model)?;
                    req.emit("started", turn, "")?;
                }
                Some("system" | "command_lifecycle" | "rate_limit_event") => {}
                _ if !state.started => return Err(INVALID.into()),
                Some("stream_event") => {
                    let e = &msg["event"];
                    if e["type"] == "content_block_delta" && e["delta"]["type"] == "text_delta" {
                        let key = msg["api_message_id"].as_str().ok_or(INVALID)?;
                        state.activity = true;
                        req.delta(key, e["delta"]["text"].as_str().ok_or(INVALID)?)?;
                    }
                }
                Some("assistant") => state.answer(req, cwd, &msg)?,
                Some("user") => state.tools(req, &msg)?,
                Some("result") if msg["user_message_uuid"] == turn => {
                    return state.finish(req, &msg, stopping);
                }
                _ => return Err(INVALID.into()),
            }
        }
    }
}

#[derive(Default)]
struct Stream {
    started: bool,
    activity: bool,
    login_rejected: bool,
    message: String,
    text: String,
    tools: HashMap<String, ToolInfo>,
}

impl Stream {
    fn answer(&mut self, req: &mut Request, cwd: &str, msg: &Value) -> Result<()> {
        let m = &msg["message"];
        if m["model"] == "<synthetic>" && msg["error"].is_string() {
            self.login_rejected = msg["error"] == "authentication_failed";
            return Ok(());
        }
        if m["model"] != req.model || msg.get("error").is_some() {
            return Err(INVALID.into());
        }
        self.activity = true;
        let id = m["id"].as_str().filter(|s| !s.is_empty()).ok_or(INVALID)?;
        req.flush_text()?;
        for block in m["content"].as_array().ok_or(INVALID)? {
            match block["type"].as_str() {
                Some("text") => {
                    // A single API message can deliver multiple finalized text blocks.
                    if self.message != id {
                        self.message = id.to_owned();
                        self.text.clear();
                    }
                    let part = block["text"].as_str().ok_or(INVALID)?;
                    if self.text.len() + part.len() > FRAME {
                        return Err(INVALID.into());
                    }
                    self.text.push_str(part);
                    req.emit("message", id, &self.text)?;
                }
                Some("tool_use") => {
                    let key = block["id"]
                        .as_str()
                        .filter(|s| !s.is_empty())
                        .ok_or(INVALID)?;
                    let name = block["name"].as_str().ok_or(INVALID)?;
                    let input = &block["input"];
                    let action = match name {
                        "Read" => "Read",
                        "Glob" | "Grep" => "Search",
                        _ => "Tool",
                    };
                    let target = input["file_path"]
                        .as_str()
                        .or_else(|| input["pattern"].as_str())
                        .unwrap_or(name);
                    let tool = || ToolInfo {
                        action: action.into(),
                        target: target.into(),
                        invocation: name.into(),
                        cwd: cwd.into(),
                        output: String::new(),
                        state: "running".into(),
                        exit_code: None,
                    };
                    if self.tools.len() >= 128 || self.tools.insert(key.into(), tool()).is_some() {
                        return Err(INVALID.into());
                    }
                    req.send("tool", key, "", Some(tool()), None)?;
                }
                _ => {}
            }
        }
        Ok(())
    }

    fn tools(&mut self, req: &Request, msg: &Value) -> Result<()> {
        // Ignore replayed user text. Only settle tool calls observed on this pipe.
        for block in msg["message"]["content"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|b| b["type"] == "tool_result")
        {
            let key = block["tool_use_id"].as_str().ok_or(INVALID)?;
            let mut tool = self.tools.remove(key).ok_or(INVALID)?;
            tool.state = match block.get("is_error") {
                Some(Value::Bool(true)) => "failed",
                None | Some(Value::Bool(false))
                    if tool.action != "Tool" && block.get("content").is_some() =>
                {
                    "done"
                }
                _ => "unknown",
            }
            .into();
            let output = block["content"].as_str().unwrap_or("");
            let end = output.floor_char_boundary(64 * 1024);
            tool.output = output[..end].into();
            req.send("tool", key, "", Some(tool), None)?;
            if end < output.len() {
                req.emit("truncated", key, "")?;
            }
        }
        Ok(())
    }

    fn finish(&self, req: &mut Request, msg: &Value, stopping: bool) -> Result<String> {
        match (
            msg["subtype"].as_str(),
            msg["is_error"].as_bool(),
            msg["terminal_reason"].as_str(),
        ) {
            (Some("success"), Some(false), Some("completed"))
                if !self.login_rejected
                    && self.tools.is_empty()
                    && msg["stop_reason"] == "end_turn"
                    && !self.text.is_empty() =>
            {
                Ok("completed".into())
            }
            (Some("error_during_execution"), Some(true), Some("aborted_streaming")) if stopping => {
                Ok("interrupted".into())
            }
            (Some("success"), Some(true), Some("api_error"))
                if self.login_rejected && !self.activity =>
            {
                req.delivery = Delivery::LoginRejected;
                Err("Claude Code 登录不可用，请在原 CLI 完成认证后重试。".into())
            }
            (Some("success" | "error_during_execution"), Some(true), Some("api_error")) => {
                req.delivery = Delivery::Confirmed;
                Err("Claude Code 请求失败，请检查登录、模型与额度。".into())
            }
            _ => Err(UNKNOWN.into()),
        }
    }
}

#[cfg(all(test, unix))]
#[tokio::test]
async fn claude_turn_requires_matching_result_even_on_stop_and_disconnection() {
    use crate::{
        Mode,
        codex::{self, Update},
    };
    use tokio::sync::mpsc;
    let command = super::executable(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/claude.py"
    ))
    .unwrap();
    let cwd = std::env::temp_dir().canonicalize().unwrap();
    let cwd = cwd.to_str().unwrap();
    let id = "63f9b048-edf8-4a3b-98af-20ed75ff12c0";
    for (case, expected) in [
        ("read", "completed"),
        ("interrupt", "interrupted"),
        ("missing-result", "unknown"),
        ("wrong-turn", "unknown"),
        ("auth", "failed"),
        ("mismatch", "unknown"),
    ] {
        let mut conn = Connection::start(
            cwd,
            command.to_str().unwrap(),
            &["--session-id", id, "--model", "local/basic"],
            &super::Settings::default(),
        )
        .unwrap();
        let models = conn.initialize(Some(id)).await.unwrap();
        assert!(models.iter().any(|m| m["id"] == "local/basic"));
        let (events, mut rx) = mpsc::channel(codex::EVENTS);
        let (stop, cancelled) = mpsc::channel(2);
        let mut req = Request {
            dispatch: None,
            pending_text: None,
            delivery: Delivery::InFlight,
            mode: Mode::ReadOnly,
            model: "local/basic".into(),
            effort: String::new(),
            answers: mpsc::channel(1).1,
            text: case.into(),
            events,
            cancelled,
        };
        let input = json!({"type":"user","message":{"content":case},"uuid":"turn"});
        conn.write(format!("{input}\n").as_bytes()).await.unwrap();
        if case == "interrupt" {
            stop.try_send(()).unwrap();
            stop.try_send(()).unwrap();
        }
        let result = conn.stream(&mut req, cwd, id, "turn").await;
        req.end(result);
        conn.close().await;
        let mut complete = false;
        let mut read = false;
        while let Some(update) = rx.recv().await {
            match update {
                Update::End(end) => {
                    assert_eq!(end.status, expected, "{case}");
                    assert_eq!(end.restore_draft, case == "auth");
                    complete = true;
                }
                Update::Event(e) if e.kind == "tool" => {
                    let tool = e.tool.unwrap();
                    read |= tool.state == "done" && tool.output == "apple";
                }
                _ => {}
            }
        }
        assert!(complete);
        assert_eq!(read, case == "read");
    }
}
