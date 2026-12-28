use super::approvals::{Actions, Call};
use super::{Connection, FRAME, INVALID, Result};
use crate::codex::{Delivery, Request, ToolInfo};
use serde_json::{Value, json};
use std::{collections::HashSet, time::Duration};
use tokio::time::{Instant, sleep_until};

const UNKNOWN: &str = "Claude Code 未确认本轮结果，请核对原线程。";
const IDLE: Duration = Duration::from_secs(180);

fn matches_turn(msg: &Value, id: &str, turn: &str) -> bool {
    msg.get("session_id").is_none_or(|v| v == id)
        && msg.get("user_message_uuid").is_none_or(|v| v == turn)
        && msg.get("user_message_uuids").is_none_or(|v| v == &json!([turn]))
}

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
                _=sleep_until(deadline), if stopping || !state.actions.waiting()=>return Err(UNKNOWN.into()),
                m=self.read()=>m?,
                Some(reply)=req.interactions.recv(), if !stopping && state.actions.waiting()=>{
                    state.actions.respond(self,req,reply).await?;
                    deadline=Instant::now()+IDLE;
                    continue;
                }
                answer=req.answers.recv(), if !stopping && state.actions.waiting()=>{
                    state.actions.answer(self,req,cwd,answer.ok_or(INVALID)?).await?;
                    deadline=Instant::now()+IDLE;
                    continue;
                }
            };
            if !stopping {
                deadline = Instant::now() + IDLE;
            }
            // Control frames are scoped to this process and may have no session_id.
            if !matches_turn(&msg, id, turn) {
                return Err(INVALID.into());
            }
            match msg["type"].as_str() {
                Some("control_request") if state.started => {
                    if !stopping {
                        state.actions.request(self, req, &msg, turn).await?;
                    }
                }
                Some("control_cancel_request") if state.started => {
                    state
                        .actions
                        .cancel(req, msg["request_id"].as_str().ok_or(INVALID)?)?;
                }
                Some("control_response") if state.started => {
                    let rpc = msg["response"]["request_id"].as_str().ok_or(INVALID)?;
                    // The CLI echoes host replies. Only the matching tool_result completes a tool.
                    if !(state.actions.seen.contains(rpc) || (stopping && rpc == "stop")) {
                        return Err(INVALID.into());
                    }
                }
                _ if msg["session_id"] != id => return Err(INVALID.into()),
                Some("system") if msg["subtype"] == "init" => {
                    if state.started
                        || msg["cwd"] != cwd
                        || msg["permissionMode"] != super::permission(req.mode)
                        || msg["model"] != req.model
                        || msg["user_message_uuids"] != json!([turn])
                        || msg["mcp_servers"] != json!([])
                        || !msg["tools"].as_array().is_some_and(|v| {
                            v.iter().all(|t| {
                                matches!(
                                    t.as_str(),
                                    Some(
                                        "Read" | "Glob" | "Grep" | "TodoWrite" | "AskUserQuestion"
                                    )
                                ) || (req.mode == crate::Mode::Confirm
                                    && matches!(t.as_str(), Some("Bash" | "Edit" | "Write")))
                            })
                        })
                    {
                        return Err(INVALID.into());
                    }
                    state.started = true;
                    req.emit("connected", id, &req.model)?;
                    req.emit("started", turn, "")?;
                }
                Some("rate_limit_event") => {
                    forward_rate_limit(req, &msg["rate_limit_info"])?;
                }
                Some("system" | "command_lifecycle") => self.background(req, &msg)?,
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
                Some("user") => state.tools(self, req, &msg)?,
                Some("result") if msg["user_message_uuid"] == turn => {
                    let status = state.finish(req, &msg, stopping)?;
                    if !self.background.is_empty() {
                        self.drain_background(req, id, turn).await;
                    }
                    return Ok(status);
                }
                _ => return Err(INVALID.into()),
            }
        }
    }
}

const OUTPUT_LIMIT: usize = 64 * 1024;

fn now_ms() -> f64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0.0, |d| d.as_millis() as f64)
}

/// The end of the CLI's output file, within the frame budget.
fn output_tail(path: &str) -> String {
    use std::io::{Read, Seek, SeekFrom};
    let Ok(meta) = std::fs::symlink_metadata(path) else {
        return String::new();
    };
    if !meta.is_file() {
        return String::new();
    }
    #[cfg(unix)]
    if std::os::unix::fs::MetadataExt::nlink(&meta) != 1 {
        return String::new();
    }
    let Ok(mut file) = std::fs::File::open(path) else {
        return String::new();
    };
    let size = file.metadata().map(|m| m.len()).unwrap_or(0);
    let start = size.saturating_sub(OUTPUT_LIMIT as u64);
    if file.seek(SeekFrom::Start(start)).is_err() {
        return String::new();
    }
    let mut bytes = Vec::new();
    if file.take(OUTPUT_LIMIT as u64).read_to_end(&mut bytes).is_err() {
        return String::new();
    }
    let text = String::from_utf8_lossy(&bytes);
    // Reading from the middle of the file starts inside a line; drop that line.
    let text = if start > 0 {
        text.split_once('\n').map_or_else(String::new, |(_, rest)| rest.to_owned())
    } else {
        text.into_owned()
    };
    let mut text = text;
    let end = text.floor_char_boundary(OUTPUT_LIMIT);
    text.truncate(end);
    text
}

impl Connection {
    // A result confirms this turn, but the CLI can still flush task events
    // on EOF. Never answer new requests or start another turn during shutdown.
    async fn drain_background(&mut self, req: &Request, id: &str, turn: &str) {
        drop(self.input.take());
        let deadline = Instant::now() + Duration::from_secs(2);
        while Instant::now() < deadline && !self.background.is_empty() {
            let Ok(Ok(msg)) = tokio::time::timeout_at(deadline, self.read()).await else {
                break;
            };
            if msg["session_id"] == id
                && matches_turn(&msg, id, turn)
                && matches!(msg["type"].as_str(), Some("system" | "command_lifecycle"))
                && self.background(req, &msg).is_err()
            {
                break;
            }
        }
    }

    /// Claude reports a background task's start, changes and end as system messages
    /// (`task_started`, `task_updated`, `task_notification`), each by task id.
    fn background(&mut self, req: &Request, msg: &Value) -> Result<()> {
        if !matches!(msg["subtype"].as_str(), Some("task_started" | "task_updated" | "task_notification")) {
            return Ok(());
        }
        let Some(task) = msg["task_id"].as_str() else {
            return Ok(());
        };
        let Some(index) = self.background.iter().position(|(_, info)| {
            info.background.as_ref().and_then(|b| b.task_id.as_deref()) == Some(task)
        }) else {
            return Ok(());
        };
        let (key, mut tool) = self.background[index].clone();
        if !background_update(&mut tool, msg) {
            return Ok(());
        }
        if msg["subtype"] == "task_notification" && tool.state != "running" {
            self.background.swap_remove(index);
        } else {
            self.background[index].1 = tool.clone();
        }
        req.send("tool", &key, "", Some(tool), None)
    }
}

/// Applies one task event to its tool record; false when the message changes nothing.
fn background_update(tool: &mut ToolInfo, msg: &Value) -> bool {
    let started = now_ms();
    let Some(info) = tool.background.as_mut() else {
        return false;
    };
    match msg["subtype"].as_str() {
        Some("task_started") => {
            if info.started_at.is_some() {
                return false;
            }
            info.started_at = Some(started);
        }
        Some("task_updated") => {
            let patch = &msg["patch"];
            let state = background_state(patch["status"].as_str());
            let end = patch["end_time"].as_f64().filter(|n| n.is_finite());
            if state.is_none() && end.is_none() {
                return false;
            }
            tool.state = state.unwrap_or(tool.state.as_str()).into();
            info.completed_at = end.or(info.completed_at);
        }
        Some("task_notification") => {
            if let Some(state) = background_state(msg["status"].as_str()) {
                tool.state = state.into();
            }
            info.completed_at = info.completed_at.or(Some(started));
            if let Some(file) = msg["output_file"].as_str() {
                info.output_file = Some(file.to_owned());
                tool.output = output_tail(file);
            }
            let summary = msg["summary"].as_str().unwrap_or("");
            if tool.output.is_empty() && !summary.is_empty() {
                tool.output = summary.to_owned();
            }
        }
        _ => return false,
    }
    true
}

/// The CLI task a launch confirmation names, as Claude's background Bash reports it.
fn launched_task(output: &str) -> Option<&str> {
    output
        .split("Command running in background with ID: ")
        .nth(1)
        .and_then(|rest| rest.split(['.', ' ']).next())
        .filter(|id| !id.is_empty() && id.len() <= 128)
}

fn background_state(status: Option<&str>) -> Option<&'static str> {
    match status {
        Some("completed") => Some("done"),
        Some("failed") => Some("failed"),
        Some("stopped") | Some("killed") => Some("stopped"),
        _ => None,
    }
}

fn forward_rate_limit(req: &Request, info: &Value) -> Result<()> {
    let Some(kind) = info["rateLimitType"].as_str().filter(|s| !s.is_empty()) else {
        return Ok(());
    };
    let Some(util) = info["utilization"].as_f64().filter(|n| n.is_finite()) else {
        return Ok(());
    };
    let label = match kind {
        "five_hour" => "5-hour limit",
        "seven_day" => "Weekly limit",
        "seven_day_opus" => "Weekly limit · Opus",
        "seven_day_sonnet" => "Weekly limit · Sonnet",
        "overage" => "Overage limit",
        other => other,
    };
    let percent = (util * 100.0).clamp(0.0, 100.0).round();
    let resets_at = info["resetsAt"].as_i64().filter(|&ts| ts > 0);
    req.quota(
        "",
        false,
        &[json!({
            "id": kind,
            "label": label,
            "percent": percent,
            "resetsAt": resets_at,
        })],
    )
}

#[derive(Default)]
struct Stream {
    started: bool,
    activity: bool,
    login_rejected: bool,
    message: String,
    text: String,
    actions: Actions,
    items: HashSet<String>,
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
                    let call = Call::new(cwd, name, block["input"].clone());
                    // The UI retains finished tool records for the whole turn.
                    if key.len() > 512
                        || self.items.len() >= 4096
                        || !self.items.insert(key.into())
                        || self.actions.calls.len() >= 128
                    {
                        return Err(INVALID.into());
                    }
                    if name != "AskUserQuestion" {
                        call.emit(req, key)?;
                    }
                    if name == "TodoWrite" {
                        crate::codex::emit_plan(req, &block["input"])?;
                    }
                    self.actions.calls.insert(key.into(), call);
                }
                _ => {}
            }
        }
        Ok(())
    }

    fn tools(&mut self, conn: &mut Connection, req: &Request, msg: &Value) -> Result<()> {
        // Ignore replayed user text. Only settle tool calls observed on this pipe.
        for block in msg["message"]["content"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|b| b["type"] == "tool_result")
        {
            let key = block["tool_use_id"].as_str().ok_or(INVALID)?;
            let call = self.actions.calls.remove(key).ok_or(INVALID)?;
            if call.info.invocation == "AskUserQuestion" {
                self.actions.finish_question(req, key)?;
                continue;
            }
            if block["is_error"] != true {
                call.verify_result()?;
            }
            let mut tool = call.info;
            let launched = tool.background.is_some()
                && block.get("is_error") != Some(&Value::Bool(true));
            tool.state = match block.get("is_error") {
                Some(Value::Bool(true)) => "failed",
                None | Some(Value::Bool(false))
                    if launched
                        || ((tool.action != "Tool" || tool.invocation == "TodoWrite")
                            && block.get("content").is_some()) =>
                {
                    "done"
                }
                _ => "unknown",
            }
            .into();
            let output = block["content"].as_str().unwrap_or("");
            if launched {
                // "Command running in background with ID: <id>. ..." confirms the launch;
                // the tool result itself is the agent's, not the command's, output.
                let Some(id) = launched_task(output).map(str::to_owned) else {
                    return Err(INVALID.into());
                };
                tool.state = "running".into();
                if let Some(info) = tool.background.as_mut() {
                    info.task_id = Some(id);
                    if info.started_at.is_none() {
                        info.started_at = Some(now_ms());
                    }
                }
                req.send("tool", key, "", Some(tool.clone()), None)?;
                conn.background.retain(|(known, _)| known != key);
                conn.background.push((key.into(), tool));
                continue;
            }
            let end = output.floor_char_boundary(64 * 1024);
            if tool.invocation != "TodoWrite" {
                tool.output = output[..end].into();
            }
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
                    && self.actions.calls.is_empty()
                    && !self.actions.waiting()
                    && msg["stop_reason"] == "end_turn"
                    && !self.text.is_empty() =>
            {
                Ok("completed".into())
            }
            (
                Some("error_during_execution"),
                Some(true),
                Some("aborted_streaming" | "aborted_tools"),
            ) if stopping => Ok("interrupted".into()),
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
        ("ui-invalidate", "completed"),
        ("read", "completed"),
        ("reuse-id", "unknown"),
        ("stop-at-approval", "interrupted"),
        ("interrupt", "interrupted"),
        ("missing-result", "unknown"),
        ("wrong-turn", "unknown"),
        ("auth", "failed"),
        ("mismatch", "unknown"),
    ] {
        let mode = if case == "stop-at-approval" {
            Mode::Confirm
        } else {
            Mode::ReadOnly
        };
        let mut conn = Connection::start(
            cwd,
            command.to_str().unwrap(),
            &["--session-id", id, "--model", "local/basic"],
            &super::Settings::default(),
            mode,
        )
        .unwrap();
        let models = conn.initialize(Some(id)).await.unwrap();
        assert!(models.iter().any(|m| m["id"] == "local/basic"));
        let (events, mut rx) = mpsc::channel(codex::EVENTS);
        let (stop, cancelled) = mpsc::channel(2);
        let (_answers, answers) = mpsc::channel(1);
        let mut req = Request {
            dispatch: None,
            pending_text: None,
            delivery: Delivery::InFlight,
            mode,
            model: "local/basic".into(),
            effort: String::new(),
            answers,
            interactions: tokio::sync::mpsc::channel(1).1,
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
        let run = conn.stream(&mut req, cwd, id, "turn");
        let result = if case == "stop-at-approval" {
            let watch = async {
                while let Some(update) = rx.recv().await {
                    if let Update::Event(e) = update
                        && e.kind == "approval"
                    {
                        assert_eq!(e.id, "turn/approval/1");
                        stop.try_send(()).unwrap();
                        return;
                    }
                }
                panic!("missing approval");
            };
            tokio::time::timeout(Duration::from_secs(5), async { tokio::join!(run, watch) })
                .await
                .unwrap()
                .0
        } else {
            run.await
        };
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

#[cfg(test)]
#[test]
fn claude_rate_limit_event_forwards_valid_buckets_only() {
    use crate::codex::Update;
    let (events, mut rx) = tokio::sync::mpsc::channel(crate::codex::EVENTS);
    let (_stop, cancelled) = tokio::sync::mpsc::channel(1);
    let (_answer, answers) = tokio::sync::mpsc::channel(1);
    let req = Request {
        dispatch: None,
        pending_text: None,
        delivery: Delivery::InFlight,
        mode: crate::Mode::ReadOnly,
        model: "local/basic".into(),
        effort: String::new(),
        answers,
        interactions: tokio::sync::mpsc::channel(1).1,
        text: String::new(),
        events,
        cancelled,
    };
    forward_rate_limit(&req, &json!({"rateLimitType": "five_hour"})).unwrap();
    assert!(rx.try_recv().is_err());
    forward_rate_limit(
        &req,
        &json!({
            "rateLimitType": "five_hour",
            "utilization": 0.42,
            "resetsAt": 1800000000
        }),
    )
    .unwrap();
    let Update::Event(ev) = rx.try_recv().unwrap() else {
        panic!("expected quota event");
    };
    assert_eq!(ev.kind, "quota");
    let payload: Value = serde_json::from_str(&ev.text).unwrap();
    assert_eq!(payload["replace"], false);
    assert_eq!(payload["buckets"][0]["id"], "five_hour");
    assert_eq!(payload["buckets"][0]["label"], "5-hour limit");
    assert_eq!(payload["buckets"][0]["percent"], 42.0);
    assert_eq!(payload["buckets"][0]["resetsAt"], 1800000000);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::codex::BackgroundInfo;

    fn launched() -> ToolInfo {
        ToolInfo {
            action: "Run".into(),
            target: "sleep 8".into(),
            invocation: "sleep 8".into(),
            cwd: "/tmp".into(),
            output: String::new(),
            state: "running".into(),
            exit_code: None,
            background: Some(BackgroundInfo {
                task_id: Some("bdqirlcyw".into()),
                description: Some("Background sleep test".into()),
                started_at: Some(1000.0),
                ..Default::default()
            }),
        }
    }

    #[test]
    fn claude_reads_the_background_task_from_the_launch_confirmation() {
        assert_eq!(
            launched_task("Command running in background with ID: bdqirlcyw. Output is being written to: /tmp/x.output. You will be notified when it completes."),
            Some("bdqirlcyw")
        );
        assert_eq!(launched_task("Command running in background with ID: . x"), None);
        assert_eq!(launched_task("done"), None);
    }

    #[test]
    fn claude_background_events_update_state_times_and_output() {
        let mut tool = launched();
        assert!(!background_update(&mut tool, &json!({"subtype":"task_started","task_id":"bdqirlcyw"})));
        assert!(background_update(
            &mut tool,
            &json!({"subtype":"task_updated","task_id":"bdqirlcyw","patch":{"status":"completed","end_time":1790285131896u64}})
        ));
        assert_eq!(tool.state, "done");
        assert_eq!(tool.background.as_ref().unwrap().completed_at, Some(1790285131896.0));
        assert!(!background_update(&mut tool, &json!({"subtype":"task_updated","task_id":"bdqirlcyw","patch":{}})));

        let dir = std::env::temp_dir().join(format!("kavo-bg-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("task.output");
        std::fs::write(&file, "first\nsecond\nBG_DONE\n").unwrap();
        let mut failed = launched();
        assert!(background_update(
            &mut failed,
            &json!({"subtype":"task_notification","task_id":"bdqirlcyw","tool_use_id":"toolu_1","status":"failed",
                "output_file":file,"summary":"Background command \"Background sleep test\" failed (exit code 1)"})
        ));
        assert_eq!(failed.state, "failed");
        assert_eq!(failed.output, "first\nsecond\nBG_DONE\n");
        assert_eq!(failed.background.as_ref().unwrap().output_file.as_deref(), file.to_str());
        std::fs::remove_dir_all(&dir).unwrap();

        let mut stopped = launched();
        assert!(background_update(
            &mut stopped,
            &json!({"subtype":"task_notification","task_id":"bdqirlcyw","status":"stopped","summary":"stopped"})
        ));
        assert_eq!(stopped.state, "stopped");
        assert_eq!(stopped.output, "stopped");
        assert!(stopped.background.as_ref().unwrap().completed_at.is_some());
        let mut plain = launched();
        plain.background = None;
        assert!(!background_update(&mut plain, &json!({"subtype":"task_notification","status":"completed"})));
    }

    #[test]
    fn claude_output_tail_keeps_the_end_within_the_frame_budget() {
        let dir = std::env::temp_dir().join(format!("kavo-tail-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("out");
        assert_eq!(output_tail(file.to_str().unwrap()), "");
        std::fs::write(&file, "short").unwrap();
        assert_eq!(output_tail(file.to_str().unwrap()), "short");
        std::fs::write(&file, "a\nb").unwrap();
        assert_eq!(output_tail(dir.to_str().unwrap()), "");
        let long = "line\n".repeat(OUTPUT_LIMIT / 5 + 10);
        std::fs::write(&file, &long).unwrap();
        let tail = output_tail(file.to_str().unwrap());
        assert!(tail.len() <= OUTPUT_LIMIT);
        assert!(tail.starts_with("line\n") && tail.ends_with("line\n") && !tail.contains("\nline\nline\n\n"));
        let dir2 = dir.join("d");
        std::fs::create_dir_all(&dir2).unwrap();
        std::fs::write(dir2.join("h"), "x").unwrap();
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&file, dir.join("link")).unwrap();
            assert_eq!(output_tail(dir.join("link").to_str().unwrap()), "");
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
