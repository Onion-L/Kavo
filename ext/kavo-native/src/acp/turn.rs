use super::{CLOSED, Connection, FRAME, INVALID, Result, explain, models::STALE};
use crate::{
    Harness,
    codex::{self, Catalog, Delivery, Request},
    store::{self, Phase},
};
use serde_json::json;
use std::{path::Path, time::Duration};
use tokio::{
    sync::mpsc,
    time::{Instant, sleep_until},
};

const CANCELLED: &str = "已取消，本轮未发送。";

pub(crate) fn spawn(cwd: String, command: String) -> Result<mpsc::Sender<Request>> {
    let (tx, mut rx) = mpsc::channel::<Request>(1);
    codex::run_worker(async move {
        let mut thread = None;
        while let Some(mut req) = rx.recv().await {
            let result = run(&mut req, &cwd, &command, &mut thread).await;
            req.end(result);
        }
    })?;
    Ok(tx)
}

// ACP updates do not identify the turn. Never reuse a pipe after a prompt.
async fn run(
    req: &mut Request,
    cwd: &str,
    command: &str,
    thread: &mut Option<String>,
) -> Result<String> {
    if req.cancellation_pending() {
        return Err(CANCELLED.into());
    }
    req.verify_binding(cwd, command, thread)?;
    let dispatch = req
        .dispatch
        .as_ref()
        .filter(|d| d.harness == Harness::Opencode)
        .ok_or(INVALID)?;
    let catalog = Catalog::opencode(command, &dispatch.identity)?;
    if !dispatch.thread_id.is_empty() {
        store::verify_cli_source("OpenCode", dispatch.binding(), catalog.source())?;
    }
    catalog
        .check(&req.model, &req.effort, dispatch.images())
        .map_err(|_| STALE)?;
    let home = store::data_directory()?.join("opencode");
    let mut conn = tokio::select! {
        biased;
        _=req.cancelled.recv()=>return Err(CANCELLED.into()),
        c=Connection::start(Path::new(command),&home,cwd,req.mode)=>c?,
    };
    let result = conn.dispatch(req, cwd, command, thread, &catalog).await;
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
                self.configure(&id,&cfg,&req.model,&req.effort).await?;
                Ok::<_,String>(id)
            }=>configured?,
        };
        catalog
            .check(&req.model, &req.effort, d.images())
            .map_err(|_| STALE)?;
        d.verify(cwd, Some(&id))?;
        if Catalog::opencode(command, &d.identity)?.source() != catalog.source() {
            return Err("OpenCode 程序已变更，本轮未发送。".into());
        }
        store::bind_source(d, command, &id, catalog.source())?;
        *thread = Some(id.clone());
        req.emit("connected", &id, &req.model)?;
        self.sequence += 1;
        let turn = d.turn_key.clone();
        let prompt = json!({
            "jsonrpc":"2.0","id":self.sequence,"method":"session/prompt",
            "params":{"sessionId":id,"prompt":req.inputs()?}
        });
        if serde_json::to_vec(&prompt).map_err(|_| INVALID)?.len() > FRAME {
            return Err("请求超过 OpenCode 消息上限。".into());
        }
        if req.cancellation_pending() {
            return Err(CANCELLED.into());
        }
        store::record_dispatch(d, command, &id, Phase::Possible)?;
        if req.cancellation_pending() {
            req.delivery = Delivery::InFlight;
            store::retract_possible(d, command, &id)?;
            req.delivery = Delivery::NotSent;
            return Err(CANCELLED.into());
        }
        req.delivery = Delivery::InFlight;
        self.write(prompt).await?;
        req.emit("started", &turn, "")?;
        self.stream(req, &id, &turn, cwd, Duration::from_secs(8))
            .await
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
                    // A colliding JSON-RPC id must never receive another
                    // method's approval, rejection or user answer.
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
                    activity = true;
                }
                if update["sessionUpdate"] == "config_option_update" {
                    super::models::confirmed(update, &req.model, &req.effort)?;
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
                    if !summaries.hide(req, native_id.unwrap_or_default())? {
                        req.delta(native_id.unwrap_or(turn), text)?;
                    }
                }
                continue;
            }
            if msg["id"] != self.sequence {
                return Err(INVALID.into());
            }
            if let Some(error) = super::response_error(&msg)? {
                req.delivery = if !activity && !stopping && super::authentication_error(error) {
                    Delivery::LoginRejected
                } else {
                    Delivery::Confirmed
                };
                return Err(explain(error));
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
    use codex::Update;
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
