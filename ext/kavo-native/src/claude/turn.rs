use super::{Connection, FRAME, INVALID, Result};
use crate::{
    Harness, Mode,
    codex::{self, Catalog, Delivery, Request},
    store::{self, Phase},
};
use serde_json::json;
use std::io::Read;
use tokio::sync::mpsc;

const CANCELLED: &str = "已取消，本轮未发送。";
const STALE: &str = "Claude Code 模型已变更，请刷新后重新选择。";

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

fn uuid() -> Result<String> {
    let mut bytes = [0; 16];
    std::fs::File::open("/dev/urandom")
        .and_then(|mut file| file.read_exact(&mut bytes))
        .map_err(|_| "无法分配 Claude Code 请求编号。")?;
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let hex = format!("{:032x}", u128::from_be_bytes(bytes));
    Ok(format!(
        "{}-{}-{}-{}-{}",
        &hex[..8],
        &hex[8..12],
        &hex[12..16],
        &hex[16..20],
        &hex[20..]
    ))
}

async fn run(
    req: &mut Request,
    cwd: &str,
    command: &str,
    thread: &mut Option<String>,
) -> Result<String> {
    if !matches!(req.mode, Mode::ReadOnly | Mode::Confirm) || req.compact() {
        return Err("Claude Code 仅支持只读和逐次确认，无法手动压缩上下文。".into());
    }
    if req.cancellation_pending() {
        return Err(CANCELLED.into());
    }
    req.verify_binding(cwd, command, thread)?;
    let d = req
        .dispatch
        .as_ref()
        .filter(|d| d.harness == Harness::Claude)
        .ok_or(INVALID)?;
    let catalog = Catalog::claude(command, &d.identity)?;
    let (action, id) = if d.thread_id.is_empty() {
        ("--session-id", uuid()?)
    } else {
        store::verify_cli_source("Claude Code", d.binding(), catalog.source())?;
        ("--resume", d.thread_id.clone())
    };
    // --resume also accepts names. Never let a malformed saved ID select by name.
    if id.len() != 36
        || !id.bytes().enumerate().all(|(i, b)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        })
    {
        return Err(INVALID.into());
    }
    catalog
        .check(&req.model, &req.effort, d.images())
        .map_err(|_| STALE)?;
    let mut args = vec![action, &id, "--model", &req.model];
    if !req.effort.is_empty() {
        args.extend(["--effort", &req.effort]);
    }
    let mut conn = Connection::start(cwd, command, &args, catalog.claude_settings()?, req.mode)?;
    let result = conn.dispatch(req, cwd, command, thread, &id, catalog).await;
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
        id: &str,
        catalog: Catalog,
    ) -> Result<String> {
        let options = tokio::select! {
            biased;
            _=req.cancelled.recv()=>return Err(CANCELLED.into()),
            models=self.initialize(Some(id))=>models?,
        };
        let d = req.dispatch.as_ref().ok_or(INVALID)?;
        if !options.iter().any(|o| {
            o["id"] == req.model
                && (!d.images() || o["images"] == true)
                && (req.effort.is_empty()
                    || o["efforts"]
                        .as_array()
                        .is_some_and(|es| es.iter().any(|e| e["id"] == req.effort)))
        }) {
            return Err(STALE.into());
        }
        let turn = uuid()?;
        let content = if d.attachments.is_empty() {
            json!(req.text)
        } else {
            serde_json::Value::Array(req.inputs()?)
        };
        let mut prompt = serde_json::to_vec(
            &json!({"type":"user","uuid":turn,"session_id":id,"parent_tool_use_id":null,
            "message":{"role":"user","content":content}}),
        )
        .map_err(|_| INVALID)?;
        if prompt.len() > FRAME {
            return Err("请求超过 Claude Code 消息上限。".into());
        }
        prompt.push(b'\n');
        d.verify(cwd, Some(id))?;
        if Catalog::claude(command, &d.identity)?.cache_key() != catalog.cache_key() {
            return Err("Claude Code 程序或模型配置已变更，请刷新后重新选择。".into());
        }
        if req.cancellation_pending() {
            return Err(CANCELLED.into());
        }
        store::bind_source(d, command, id, catalog.source())?;
        *thread = Some(id.to_owned());
        req.emit("connected", id, "")?;
        store::record_dispatch(d, command, id, Phase::Possible)?;
        req.delivery = Delivery::InFlight;
        if req.cancellation_pending() {
            store::retract_possible(d, command, id)?;
            req.delivery = Delivery::NotSent;
            return Err(CANCELLED.into());
        }
        self.write(&prompt).await?;
        self.stream(req, cwd, id, &turn).await
    }
}
