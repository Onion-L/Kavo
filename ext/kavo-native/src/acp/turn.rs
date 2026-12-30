use super::{CLOSED, Connection, INVALID, Result, explain};
use crate::{
    Harness,
    codex::{Catalog, Delivery, Request},
    store,
};
use serde_json::json;
use std::{path::Path, time::Duration};
use tokio::time::{Instant, sleep_until};

use crate::agents::CANCELLED;

pub(crate) async fn run(
    req: &mut Request,
    cwd: &str,
    command: &str,
    thread: &mut Option<String>,
    catalog: &Catalog,
    h: Harness,
) -> Result<String> {
    let home = store::data_directory()?.join(h.id());
    let mut conn = tokio::select! {
        biased;
        _=req.cancelled.recv()=>return Err(CANCELLED.into()),
        c=async{
            if h==Harness::Opencode {Connection::start(Path::new(command),&home,cwd,req.mode).await}
            else {Connection::agent(h,Path::new(command),cwd,Some((&req.model,&req.effort))).await}
        }=>c?,
    };
    let result = conn.dispatch(req, cwd, command, thread, catalog).await;
    conn.close().await;
    result
}

impl Connection {
    async fn dispatch(
        &mut self,
        req: &mut Request,
        cwd: &str,
        command: &str,
        thread: &mut Option<String>,
        catalog: &Catalog,
    ) -> Result<String> {
        let d = req.dispatch.as_ref().ok_or(INVALID)?;
        if !d.skills.is_empty() && !self.resume {
            return Err("当前 OpenCode 无法恢复含技能正文的会话，本轮未发送。".into());
        }
        if (!d.attachments.is_empty() && !self.resume) || (d.images() && !self.images) {
            return Err("当前 OpenCode 不支持发送或恢复这些附件。".into());
        }
        let id = tokio::select! {
            biased;
            _=req.cancelled.recv()=>return Err(CANCELLED.into()),
            configured=async{
                let replay = if !d.thread_id.is_empty() && !self.resume && self.load {
                    Some(store::opencode_transcript(d, command)?)
                } else {None};
                let (id,cfg)=self.session(cwd,&d.thread_id,replay).await?;
                if self.harness==Harness::Opencode {
                    self.configure(&id,&cfg,&req.model,&req.effort).await?;
                }else{
                    self.configure_agent(&id,cfg,&req.model,&req.effort,req.mode).await?;
                }
                Ok::<_,String>(id)
            }=>configured?,
        };
        self.sequence += 1;
        let turn = d.turn_key.clone();
        let prompt = json!({
            "jsonrpc":"2.0","id":self.sequence,"method":"session/prompt",
            "params":{"sessionId":id,"prompt":req.inputs()?}
        });
        let outcome = if self.harness == Harness::Kimi {
            super::kimi::Outcome::watch(&id)
        } else {
            None
        };
        crate::agents::bind(
            req,
            cwd,
            command,
            thread,
            catalog,
            &id,
            serde_json::to_vec(&prompt).map_err(|_| INVALID)?.len(),
        )?;
        self.write(prompt).await?;
        req.emit("started", &turn, "")?;
        let result = self
            .stream(req, &id, &turn, cwd, Duration::from_secs(8))
            .await?;
        if result == "completed"
            && let Some(watch) = outcome
            && let Some(error) = watch.failure().await
        {
            req.delivery = Delivery::Confirmed;
            return Err(error.into());
        }
        Ok(result)
    }

    async fn stream(
        &mut self,
        req: &mut Request,
        id: &str,
        turn: &str,
        cwd: &str,
        cancel_timeout: Duration,
    ) -> Result<String> {
        let mut tools = super::tools::Tools::default();
        let mut forms = super::elicitation::Forms::default();
        let mut requests = std::collections::HashSet::new();
        let mut summaries = super::summary::Filter::new(id);
        let mut stopping = false;
        let mut activity = false;
        let mut rejection = None;
        let mut deadline = Instant::now() + Duration::from_secs(180);
        loop {
            let msg = tokio::select! {
                biased;
                _=req.cancelled.recv(),if !stopping=>{
                    stopping=true;
                    deadline=Instant::now()+cancel_timeout;
                    tools.answer(self,req,cwd,None).await?;
                    forms.cancel(self).await?;
                    self.write(json!({"jsonrpc":"2.0","method":"session/cancel","params":{"sessionId":id}})).await?;
                    continue;
                },
                ans=req.answers.recv(),if !stopping && tools.waiting()=>{
                    tools.answer(self,req,cwd,ans).await?;
                    deadline=Instant::now()+Duration::from_secs(180);
                    continue
                },
                Some(reply)=req.interactions.recv(),if !stopping && forms.waiting()=>{
                    forms.respond(self,req,reply).await?;
                    deadline=Instant::now()+Duration::from_secs(180);
                    continue
                },
                _=sleep_until(deadline),if stopping || (!tools.waiting() && !forms.waiting())=>return Err("OpenCode 未确认本轮结果，请核对原线程。".into()),
                msg=self.read()=>msg?,
            };
            if msg.get("method").is_some() {
                if msg.get("id").is_some() {
                    activity = true;
                    let rpc = &msg["id"];
                    if requests.len() >= 512
                        || !(rpc.is_i64()
                            || rpc
                                .as_str()
                                .is_some_and(|v| !v.is_empty() && v.len() <= 512))
                        || !requests.insert(rpc.clone())
                    {
                        return Err(INVALID.into());
                    }
                    if !stopping && msg["params"]["sessionId"] == id {
                        let accepted = match msg["method"].as_str() {
                            Some("session/request_permission")
                                if self.harness == Harness::Antigravity
                                    && msg["params"]["toolCall"]["toolCallId"]
                                        .as_str()
                                        .is_some_and(|id| id.starts_with("interaction_")) =>
                            {
                                forms.request(req, &msg, turn, requests.len())?
                            }
                            Some("session/request_permission") => {
                                tools.request(req, cwd, &msg, turn, requests.len())?
                            }
                            Some("elicitation/create") => {
                                forms.request(req, &msg, turn, requests.len())?
                            }
                            _ => false,
                        };
                        if accepted {
                            continue;
                        }
                    }
                    self.reject(&msg).await?;
                    continue;
                }
                if msg["method"] != "session/update" || msg["params"]["sessionId"] != id {
                    continue;
                }
                if !stopping {
                    deadline = Instant::now() + Duration::from_secs(180)
                }
                let update = &msg["params"]["update"];
                if update["sessionUpdate"] == "usage_update" {
                    req.usage(&update["used"], &update["size"])?;
                    continue;
                }
                if matches!(
                    update["sessionUpdate"].as_str(),
                    Some("plan" | "plan_update")
                ) {
                    crate::codex::emit_plan(req, update)?;
                    continue;
                }
                if matches!(
                    update["sessionUpdate"].as_str(),
                    Some("agent_message_chunk" | "tool_call" | "tool_call_update")
                ) {
                    if !activity
                        && update["sessionUpdate"] == "agent_message_chunk"
                        && update["content"]["type"] == "text"
                        && let Some(text) = update["content"]["text"].as_str()
                    {
                        rejection = match (self.harness, text.trim()) {
                            (
                                Harness::Antigravity,
                                "⚠ FAILED_PRECONDITION (code 400): User location is not supported for the API use.",
                            ) => Some("Antigravity 当前所在地区不支持此 API。"),
                            (
                                Harness::Glm,
                                "[error] No API key found. Set the Z_AI_API_KEY environment variable, or run `glm-acp-agent --setup` to store one.",
                            ) => Some("GLM Agent 登录不可用，请在终端运行 glm-acp-agent --setup。"),
                            _ => None,
                        };
                        if rejection.is_some() {
                            continue;
                        }
                    }
                    activity = true;
                }
                if update["sessionUpdate"] == "config_option_update" {
                    if self.harness == Harness::Opencode {
                        super::models::confirmed(update, &req.model, &req.effort)?;
                    } else {
                        self.confirm_agent(update, &req.model, &req.effort, req.mode)?;
                    }
                }
                if matches!(
                    update["sessionUpdate"].as_str(),
                    Some("tool_call" | "tool_call_update")
                ) {
                    summaries.finish(req)?;
                    tools.update(req, cwd, update)?;
                }
                if update["sessionUpdate"] == "agent_message_chunk"
                    && update["content"]["type"] == "text"
                {
                    let native_id = update["messageId"].as_str().filter(|v| !v.is_empty());
                    let text = update["content"]["text"].as_str().ok_or(INVALID)?;
                    if self.harness != Harness::Opencode
                        || !summaries.hide(req, native_id.unwrap_or_default())?
                    {
                        req.delta(native_id.unwrap_or(turn), text)?;
                    }
                }
                continue;
            }
            if msg["id"] != self.sequence {
                return Err(INVALID.into());
            }
            let error = super::response_error(&msg)?;
            if let Some(message) = rejection
                && !activity
                && !stopping
                && (error.is_some() || msg["result"]["stopReason"] == "end_turn")
            {
                req.delivery = Delivery::LoginRejected;
                return Err(message.into());
            }
            if let Some(error) = error {
                req.delivery = if !activity && !stopping && super::authentication_error(error) {
                    Delivery::LoginRejected
                } else {
                    Delivery::Confirmed
                };
                return Err(explain(error));
            }
            if self.harness.extra() && msg["result"]["stopReason"].is_string() {
                crate::usage::record(req, &msg["result"]["usage"], 0);
            }
            return match msg["result"]["stopReason"].as_str() {
                Some("end_turn") => {
                    summaries.finish(req)?;
                    Ok("completed".into())
                }
                Some("cancelled") => Ok("interrupted".into()),
                Some("max_tokens" | "max_turn_requests" | "refusal") => {
                    req.delivery = Delivery::Confirmed;
                    Err("OpenCode 提前结束了本轮。".into())
                }
                _ => Err(CLOSED.into()),
            };
        }
    }
}

#[cfg(all(test, unix))]
#[tokio::test]
async fn acp_slow_consumer_preserves_tail_and_cancel_timeout_stays_unknown() {
    use crate::codex::{self, Update};
    use tokio::sync::mpsc;
    let home = std::env::temp_dir().join(format!("kavo stream {}", std::process::id()));
    let exe =
        super::executable(concat!(env!("CARGO_MANIFEST_DIR"), "/../../tests/acp.py")).unwrap();
    for case in ["fixture/flood", "fixture/hang"] {
        let mut conn =
            Connection::start(&exe, &home, home.to_str().unwrap(), crate::Mode::ReadOnly)
                .await
                .unwrap();
        let (stop, cancelled) = mpsc::channel(2);
        let (_answer, answers) = mpsc::channel(1);
        let (events, mut rx) = mpsc::channel(codex::EVENTS);
        let mut req = Request {
            dispatch: None,
            pending_text: None,
            delivery: Delivery::InFlight,
            text: String::new(),
            mode: crate::Mode::ReadOnly,
            model: String::new(),
            effort: String::new(),
            answers,
            interactions: tokio::sync::mpsc::channel(1).1,
            events,
            cancelled,
        };
        conn.sequence += 1;
        conn.write(json!({"jsonrpc":"2.0","id":conn.sequence,"method":case,"params":{}}))
            .await
            .unwrap();
        if case == "fixture/hang" {
            stop.try_send(()).unwrap();
            stop.try_send(()).unwrap();
        }
        let result = conn
            .stream(
                &mut req,
                "a",
                "test",
                home.to_str().unwrap(),
                Duration::from_millis(300),
            )
            .await;
        if case == "fixture/hang" {
            assert!(result.as_ref().unwrap_err().contains("未确认"))
        }
        req.end(result);
        conn.close().await;
        let mut len = 0;
        let mut truncated = false;
        let mut end = None;
        while let Some(item) = rx.recv().await {
            match item {
                Update::End(outcome) => end = Some(outcome.status),
                Update::Event(e) if e.kind == "delta" => len += e.text.chars().count(),
                Update::Event(e) if e.kind == "truncated" => truncated = true,
                Update::Event(e) => assert_eq!(e.tool.unwrap().output.len(), 65536),
            }
        }
        if case == "fixture/hang" {
            assert_eq!(end.unwrap(), "unknown")
        } else {
            assert_eq!(end.unwrap(), "completed");
            assert_eq!(len, 400 * 256);
            assert!(truncated)
        }
    }
    std::fs::remove_dir_all(home).unwrap();
}
