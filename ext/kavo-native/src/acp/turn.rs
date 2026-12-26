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
    let dispatch = req
        .dispatch
        .as_ref()
        .filter(|d| d.harness == Harness::Opencode)
        .ok_or(INVALID)?;
    req.verify_binding(cwd, command, thread)?;
    let catalog = Catalog::opencode(command, &dispatch.identity)?;
    catalog.check(&req.model, &req.effort).map_err(|_| STALE)?;
    let home = store::data_directory()?.join("opencode");
    let mut conn = tokio::select! {
        biased;
        _=req.cancelled.recv()=>return Err(CANCELLED.into()),
        c=Connection::start(Path::new(command),&home,cwd,req.confirm)=>c?,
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
        let id = tokio::select! {
            biased;
            _=req.cancelled.recv()=>return Err(CANCELLED.into()),
            configured=async{
                let (id,cfg)=self.session(cwd,&d.thread_id).await?;
                self.configure(&id,&cfg,&req.model,&req.effort).await?;
                Ok::<_,String>(id)
            }=>configured?,
        };
        catalog.check(&req.model, &req.effort).map_err(|_| STALE)?;
        d.verify(cwd, Some(&id))?;
        store::record_dispatch(d, command, &id, Phase::Bound)?;
        *thread = Some(id.clone());
        req.emit("connected", &id, &req.model)?;
        self.sequence += 1;
        let turn = d.turn_key.clone();
        let prompt = json!({
            "jsonrpc":"2.0","id":self.sequence,"method":"session/prompt",
            "params":{"sessionId":id,"prompt":[{"type":"text","text":req.text}]}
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
        self.stream(req, &id, &turn, cwd).await
    }

    async fn stream(
        &mut self,
        req: &mut Request,
        id: &str,
        turn: &str,
        cwd: &str,
    ) -> Result<String> {
        let mut tools = super::tools::Tools::default();
        let mut stopping = false;
        let mut deadline = Instant::now() + Duration::from_secs(180);
        loop {
            let msg = tokio::select! {
                biased;
                _=req.cancelled.recv(),if !stopping=>{
                    stopping=true;
                    deadline=Instant::now()+Duration::from_secs(8);
                    tools.answer(self,req,cwd,None).await?;
                    self.write(json!({"jsonrpc":"2.0","method":"session/cancel","params":{"sessionId":id}})).await?;
                    continue;
                },
                ans=req.answers.recv(),if !stopping && tools.waiting()=>{
                    tools.answer(self,req,cwd,ans).await?;
                    deadline=Instant::now()+Duration::from_secs(180);
                    continue
                },
                _=sleep_until(deadline),if stopping || !tools.waiting()=>return Err("OpenCode 未确认本轮结果，请核对原线程。".into()),
                msg=self.read()=>msg?,
            };
            if msg.get("method").is_some() {
                if msg.get("id").is_some() {
                    if !stopping
                        && msg["method"] == "session/request_permission"
                        && msg["params"]["sessionId"] == id
                        && tools.request(req, cwd, &msg, turn)?
                    {
                        continue;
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
                if matches!(
                    update["sessionUpdate"].as_str(),
                    Some("tool_call" | "tool_call_update")
                ) {
                    tools.update(req, cwd, update)?;
                }
                if update["sessionUpdate"] == "agent_message_chunk"
                    && update["content"]["type"] == "text"
                {
                    req.delta(turn, update["content"]["text"].as_str().ok_or(INVALID)?)?;
                }
                continue;
            }
            if msg["id"] != self.sequence {
                return Err(INVALID.into());
            }
            if let Some(error) = msg.get("error") {
                req.delivery = Delivery::Confirmed;
                return Err(explain(error));
            }
            return match msg["result"]["stopReason"].as_str() {
                Some("end_turn") => Ok("completed".into()),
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
