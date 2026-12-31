use super::{
    Api, CLOSED, INVALID, Result, STARTUP, history, id, read_json, response, tools::Actions,
};
use crate::codex::{Delivery, Request};
use reqwest::{RequestBuilder, Response};
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    time::Duration,
};
use tokio::time::{Instant, sleep_until, timeout};

pub(super) struct Stream {
    response: Response,
    buffer: Vec<u8>,
}

impl Stream {
    pub(super) async fn open(api: &Api, cwd: &str) -> Result<Self> {
        timeout(STARTUP, async {
            let response = response(
                api.request(reqwest::Method::GET, "/event", cwd)
                    .header("accept", "text/event-stream"),
            )
            .await?;
            let mut stream = Self {
                response,
                buffer: Vec::new(),
            };
            if stream.next().await?["type"] != "server.connected" {
                return Err(INVALID.into());
            }
            Ok(stream)
        })
        .await
        .map_err(|_| CLOSED)?
    }
    async fn next(&mut self) -> Result<Value> {
        loop {
            if let Some(i) = self.buffer.iter().position(|c| *c == b'\n') {
                let line: Vec<_> = self.buffer.drain(..=i).collect();
                if let Some(data) = line.strip_prefix(b"data:") {
                    return serde_json::from_slice(data).map_err(|_| INVALID.into());
                }
                continue;
            }
            let bytes = self
                .response
                .chunk()
                .await
                .map_err(|_| CLOSED)?
                .ok_or(CLOSED)?;
            if self.buffer.len() + bytes.len() > 4 * 1024 * 1024 {
                return Err(INVALID.into());
            }
            self.buffer.extend_from_slice(&bytes);
        }
    }
}

pub(super) struct Turn<'a> {
    pub(super) api: &'a Api,
    pub(super) cwd: &'a str,
    pub(super) turn: &'a str,
    pub(super) session: &'a str,
    pub(super) size: u64,
    pub(super) previous: HashSet<String>,
}

#[derive(Default)]
struct Progress {
    users: HashSet<String>,
    assistants: HashSet<String>,
    summaries: HashSet<String>,
    text: HashMap<String, (String, String)>,
    actions: Actions,
    error: Option<Value>,
    idle: bool,
}

impl Progress {
    fn part(&mut self, req: &mut Request, cwd: &str, p: &Value) -> Result<()> {
        let part = &p["part"];
        let message = id(&part["messageID"])?;
        if !self.assistants.contains(message) {
            return Ok(());
        }
        if part["sessionID"] != p["sessionID"] {
            return Err(INVALID.into());
        }
        match part["type"].as_str() {
            Some("tool") => self.actions.tool(req, cwd, part)?,
            Some("text") if part["ignored"] != true && part["synthetic"] != true => {
                let key = id(&part["id"])?;
                let (owner, body) = self
                    .text
                    .entry(key.into())
                    .or_insert_with(|| (message.into(), String::new()));
                let value = part["text"].as_str().ok_or(INVALID)?;
                if owner != message {
                    return Err(INVALID.into());
                }
                if let Some(suffix) = value.strip_prefix(body.as_str())
                    && !suffix.is_empty()
                {
                    req.delta(message, suffix)?;
                    body.push_str(suffix);
                }
            }
            _ => {}
        }
        Ok(())
    }

    fn message(&mut self, req: &mut Request, info: &Value) -> Result<()> {
        let key = id(&info["id"])?;
        if info["role"] == "user" {
            self.users.insert(key.into());
        } else if info["role"] == "assistant" && self.users.contains(id(&info["parentID"])?) {
            if info["summary"] == true {
                if self.summaries.insert(key.into()) {
                    req.emit("compacting", key, "")?;
                }
            } else if !req.compact() {
                self.assistants.insert(key.into());
            }
        }
        Ok(())
    }
}

fn usage(req: &Request, info: &Value, limit: u64) -> Result<()> {
    let tokens = &info["tokens"];
    let used = tokens["total"].as_u64().unwrap_or_else(|| {
        [
            &tokens["input"],
            &tokens["output"],
            &tokens["reasoning"],
            &tokens["cache"]["read"],
            &tokens["cache"]["write"],
        ]
        .into_iter()
        .filter_map(Value::as_u64)
        .fold(0, u64::saturating_add)
    });
    if used > 0 {
        req.usage(&json!(used), &json!(limit))?;
    }
    Ok(())
}

fn terminal_message(reply: &Value) -> bool {
    let Some(parts) = reply["parts"].as_array() else {
        return false;
    };
    match reply["info"]["finish"].as_str() {
        Some("tool-calls") => {
            let mut rejected = false;
            for p in parts.iter().filter(|p| p["type"] == "tool") {
                match p["state"]["status"].as_str() {
                    Some("error") => rejected = true,
                    Some("completed") => (),
                    _ => return false,
                }
            }
            rejected
        }
        Some("stop" | "length" | "content-filter" | "other") => true,
        _ => false,
    }
}

impl Turn<'_> {
    pub(super) async fn run(
        &self,
        req: &mut Request,
        mut events: Stream,
        call: RequestBuilder,
    ) -> Result<String> {
        let mut progress = Progress::default();
        let mut stopping = false;
        let idle = Duration::from_secs(180);
        let mut deadline = Instant::now() + idle;
        let mut result = None;
        let request = read_json(call);
        tokio::pin!(request);
        loop {
            if progress.idle
                && let Some(reply) = result.take()
            {
                return self.finish(req, progress, reply, stopping).await;
            }
            let event = tokio::select! {
                biased;
                _ = req.cancelled.recv(), if !stopping => {
                    stopping = true;
                    deadline = Instant::now() + Duration::from_secs(8);
                    progress.actions.decide(self.api, self.cwd, req, None).await?;
                    self.api.confirm(&format!("/session/{}/abort", self.session), self.cwd, &Value::Null).await?;
                    continue;
                },
                Some(answer) = req.answers.recv(), if !stopping && progress.actions.waiting() => {
                    progress.actions.decide(self.api, self.cwd, req, Some(answer)).await?;
                    deadline = Instant::now() + idle;
                    continue;
                },
                Some(answer) = req.interactions.recv(), if !stopping && progress.actions.waiting() => {
                    progress.actions.respond(self.api, self.cwd, req, answer).await?;
                    deadline = Instant::now() + idle;
                    continue;
                },
                _ = sleep_until(deadline), if stopping || result.is_some() || !progress.actions.waiting() => return Err("OpenCode 未确认本轮结果，请核对原线程。".into()),
                reply = &mut request, if result.is_none() => {
                    result = Some(reply?);
                    if !stopping { deadline = Instant::now() + Duration::from_secs(8); }
                    continue;
                },
                event = events.next() => event?,
            };
            let p = &event["properties"];
            if p["sessionID"] != self.session {
                continue;
            }
            let kind = event["type"].as_str().ok_or(INVALID)?;
            match kind {
                "message.updated" if p["info"]["sessionID"] == self.session => {
                    if !self.previous.contains(id(&p["info"]["id"])?) {
                        progress.message(req, &p["info"])?;
                    }
                }
                "message.part.updated" => progress.part(req, self.cwd, p)?,
                "message.part.delta" if p["field"] == "text" => {
                    let message = id(&p["messageID"])?;
                    if let Some((owner, text)) = progress.text.get_mut(id(&p["partID"])?)
                        && owner == message
                    {
                        let delta = p["delta"].as_str().ok_or(INVALID)?;
                        if text.len() + delta.len() > 4 * 1024 * 1024 {
                            return Err(INVALID.into());
                        }
                        text.push_str(delta);
                        req.delta(message, delta)?;
                    }
                }
                "session.error" => progress.error = Some(p["error"].clone()),
                "session.idle" => progress.idle = true,
                "session.status" => progress.idle = p["status"]["type"] == "idle",
                "session.compacted" if !req.compact() && !progress.summaries.is_empty() => {
                    req.flush_text()?;
                    req.emit("compacted", self.session, "")?;
                    progress.summaries.clear();
                }
                "permission.asked" | "question.asked" => {
                    progress.actions.ask(self, req, kind, p, stopping).await?
                }
                _ => continue,
            }
            if !stopping && result.is_none() {
                deadline = Instant::now() + idle;
            }
        }
    }

    async fn finish(
        &self,
        req: &mut Request,
        progress: Progress,
        reply: Value,
        stopping: bool,
    ) -> Result<String> {
        let info = &reply["info"];
        if stopping
            && (info["error"]["name"] == "MessageAbortedError"
                || progress
                    .error
                    .as_ref()
                    .is_some_and(|e| e["name"] == "MessageAbortedError"))
        {
            return Ok("interrupted".into());
        }
        if progress.actions.waiting() {
            return Err(INVALID.into());
        }
        if let Some(error) = progress
            .error
            .as_ref()
            .or_else(|| info.get("error"))
            .filter(|e| !e.is_null())
        {
            if error["name"] == "ProviderAuthError" && progress.text.is_empty() {
                req.delivery = Delivery::LoginRejected;
                return Err("OpenCode 登录不可用，请在原 CLI 完成认证后重试。".into());
            }
            req.delivery = Delivery::Confirmed;
            if error["name"] == "APIError"
                && let Some(hint) = error["data"]["message"]
                    .as_str()
                    .and_then(super::model_error)
            {
                return Err(hint.into());
            }
            return Err("OpenCode 请求失败，请检查模型、登录和原线程。".into());
        }
        if req.compact() {
            if reply != true {
                return Err(INVALID.into());
            }
            let messages = self.api.messages(self.cwd, self.session).await?;
            history::summary(&messages, &self.previous)?;
            if progress.summaries.is_empty() {
                req.emit("compacting", self.session, "")?;
            }
        } else {
            let message = id(&info["id"])?;
            if info["sessionID"] != self.session
                || info["role"] != "assistant"
                || info["summary"] == true
                || !progress.assistants.contains(message)
                || !info["time"]["completed"].is_u64()
                || !terminal_message(&reply)
                || format!(
                    "{}/{}",
                    info["providerID"].as_str().ok_or(INVALID)?,
                    info["modelID"].as_str().ok_or(INVALID)?
                ) != req.model
            {
                return Err(INVALID.into());
            }
            let final_text = history::text(&reply);
            if !final_text.is_empty() {
                req.flush_text()?;
                req.emit("message", message, &final_text)?;
            }
            usage(req, info, self.size)?;
        }
        Ok("completed".into())
    }
}

#[test]
fn rejected_tool_can_end_a_turn_without_a_followup_message() {
    let mut reply = json!({"info":{"finish":"tool-calls"},"parts":[]});
    assert!(!terminal_message(&reply));
    reply["parts"] = json!([{"type":"tool","state":{"status":"error"}}]);
    assert!(terminal_message(&reply));
    reply["parts"]
        .as_array_mut()
        .unwrap()
        .push(json!({"type":"tool","state":{"status":"running"}}));
    assert!(!terminal_message(&reply));
    reply["info"]["finish"] = json!("error");
    assert!(!terminal_message(&reply));
}
