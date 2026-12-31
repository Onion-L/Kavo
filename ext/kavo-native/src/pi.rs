mod approval;
use crate::{
    Harness, Mode,
    agents::{self, CANCELLED},
    codex::{Catalog, Delivery, Request, ToolInfo},
    stdio::Pipe,
};
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    path::Path,
    process::Stdio,
    time::Duration,
};
use tokio::time::{Instant, sleep_until, timeout};

type Result<T> = std::result::Result<T, String>;
const START: Duration = Duration::from_secs(20);
const INVALID: &str = "Pi RPC 响应无效，请检查 CLI 版本。";
const CHANGED: &str = "Pi 的线程、模型或推理强度不匹配，本轮未发送。";
const LIMIT: usize = 16 * 1024 * 1024;

fn open(path: &Path, cwd: &str, session: Option<&str>, mode: Mode) -> Result<Pipe> {
    let mut cmd = agents::command(Harness::Pi, path, cwd)?;
    cmd.args([
        "--mode",
        "rpc",
        "--offline",
        "--no-approve",
        "--no-extensions",
        "--no-mcp",
        "--no-skills",
        "--no-prompt-templates",
        "--no-themes",
    ]);
    if mode.asks() {
        cmd.arg("--extension")
            .arg(approval::extension()?)
            .args(["--tools", "read,grep,find,ls,bash,edit,write"]);
    } else if mode == Mode::ReadOnly {
        cmd.args(["--tools", "read,grep,find,ls"]);
    }
    match session {
        None => {
            cmd.arg("--no-session");
        }
        Some("") => {}
        Some(id) => {
            if !valid_id(id) {
                return Err(CHANGED.into());
            }
            cmd.args(["--session", id]);
        }
    }
    Pipe::open(&mut cmd, LIMIT)
}

fn valid_id(id: &str) -> bool {
    id.len() == 36
        && id.bytes().enumerate().all(|(i, b)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        })
}

async fn call(pipe: &mut Pipe, mut input: Value) -> Result<Value> {
    let id = input["type"].as_str().ok_or(INVALID)?.to_owned();
    input["id"] = json!(id);
    pipe.write(input).await?;
    timeout(START, async {
        loop {
            let mut msg = pipe.read().await?;
            if msg["type"] == "thinking_level_changed" {
                continue;
            }
            if msg["type"] != "response" || msg["id"] != id || msg["command"] != id {
                return Err(INVALID.into());
            }
            if msg["success"] != true {
                return Err("Pi 拒绝了当前配置，请检查登录、模型和原线程。".into());
            }
            return Ok(msg["data"].take());
        }
    })
    .await
    .map_err(|_| "Pi 启动超时。")?
}

fn model_id(model: &Value) -> Result<String> {
    let provider = model["provider"]
        .as_str()
        .filter(|s| !s.is_empty() && !s.contains('/'))
        .ok_or(INVALID)?;
    let id = model["id"]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or(INVALID)?;
    Ok(format!("{provider}/{id}"))
}

fn catalog(list: &Value, state: &Value) -> Result<Vec<Value>> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    let current = model_id(&state["model"]).ok();
    for model in list["models"].as_array().ok_or(INVALID)? {
        let id = model_id(model)?;
        if !seen.insert(id.clone()) {
            return Err(INVALID.into());
        }
        let preferred = current.as_ref() == Some(&id);
        let name = model["name"].as_str().unwrap_or(&id);
        let images = model["input"]
            .as_array()
            .is_some_and(|a| a.iter().any(|i| i == "image"));
        let mut efforts = Vec::new();
        if model["reasoning"] == true {
            for level in ["off", "minimal", "low", "medium", "high", "xhigh", "max"] {
                if model["thinkingLevelMap"]
                    .get(level)
                    .map_or(!matches!(level, "xhigh" | "max"), |v| !v.is_null())
                {
                    efforts.push(json!({"id":level,"description":""}));
                }
            }
        }
        let default = efforts
            .iter()
            .find(|e| preferred && e["id"] == state["thinkingLevel"])
            .or_else(|| efforts.iter().find(|e| e["id"] == "medium"))
            .or_else(|| efforts.first())
            .and_then(|e| e["id"].as_str())
            .unwrap_or("");
        out.push(json!({"id":id,"name":format!("{} / {name}",model["provider"].as_str().ok_or(INVALID)?),"images":images,"isDefault":preferred,"defaultEffort":default,"efforts":efforts}));
    }
    if out.is_empty() {
        return Err("Pi 暂无可用模型，请在 Pi 中使用 /login 后刷新。".into());
    }
    Ok(out)
}

pub(crate) async fn list_models(path: &Path, dir: &Path) -> Result<(Vec<Value>, Option<String>)> {
    let dir = dir.join("pi/probe");
    std::fs::create_dir_all(&dir).map_err(|_| "无法准备 Pi 模型检测目录。")?;
    let cwd = dir.to_str().ok_or(INVALID)?;
    let mut version = agents::command(Harness::Pi, path, cwd)?;
    version.arg("--version").stdin(Stdio::null());
    let bytes = crate::stdio::output(version, 256)
        .await
        .map_err(|_| "无法检测 Pi 版本。")?;
    let version = std::str::from_utf8(bytes.trim_ascii())
        .ok()
        .filter(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit() || b == b'.'))
        .ok_or(INVALID)?;
    let mut pipe = open(path, cwd, None, Mode::ReadOnly)?;
    let result = async {
        let state = call(&mut pipe, json!({"type":"get_state"})).await?;
        let list = call(&mut pipe, json!({"type":"get_available_models"})).await?;
        Ok((catalog(&list, &state)?, Some(version.to_owned())))
    }
    .await;
    pipe.close().await;
    result
}

async fn configure(
    pipe: &mut Pipe,
    model: &str,
    effort: &str,
    original: &str,
) -> Result<(String, Value)> {
    let (provider, id) = model.split_once('/').ok_or(CHANGED)?;
    let before = call(pipe, json!({"type":"get_state"})).await?;
    let sid = before["sessionId"]
        .as_str()
        .filter(|id| valid_id(id))
        .ok_or(CHANGED)?;
    if before["isStreaming"] != false
        || before["isCompacting"] != false
        || before["pendingMessageCount"] != 0
        || (if original.is_empty() {
            before["messageCount"] != 0
        } else {
            sid != original || before["messageCount"].as_u64().unwrap_or(0) == 0
        })
    {
        return Err(CHANGED.into());
    }
    let selected = call(
        pipe,
        json!({"type":"set_model","provider":provider,"modelId":id}),
    )
    .await?;
    if model_id(&selected)? != model {
        return Err(CHANGED.into());
    }
    if !effort.is_empty() {
        call(pipe, json!({"type":"set_thinking_level","level":effort})).await?;
    }
    let state = call(pipe, json!({"type":"get_state"})).await?;
    if state["sessionId"] != sid
        || model_id(&state["model"])? != model
        || (!effort.is_empty() && state["thinkingLevel"] != effort)
    {
        return Err(CHANGED.into());
    }
    Ok((sid.to_owned(), selected["contextWindow"].clone()))
}

pub(crate) async fn run(
    req: &mut Request,
    cwd: &str,
    command: &str,
    thread: &mut Option<String>,
    catalog: &Catalog,
) -> Result<String> {
    let d = req.dispatch.as_ref().ok_or(INVALID)?;
    let original = d.thread_id.clone();
    let turn = d.turn_key.clone();
    let mut inputs = req.inputs()?;
    let prompt =
        json!({"type":"prompt","id":"prompt","message":inputs.remove(0)["text"],"images":inputs});
    let size = serde_json::to_vec(&prompt).map_err(|_| INVALID)?.len();
    let mut pipe = open(Path::new(command), cwd, Some(&original), req.mode)?;
    let result = async {
        let (sid, window) = tokio::select! {
            biased;
            _=req.cancelled.recv()=>return Err(CANCELLED.into()),
            result=async{
                if req.mode.asks(){approval::ready(&mut pipe).await?;}
                configure(&mut pipe,&req.model,&req.effort,&original).await
            }=>result?,
        };
        agents::bind(req, cwd, command, thread, catalog, &sid, size)?;
        pipe.write(prompt).await?;
        req.emit("started", &turn, "")?;
        stream(&mut pipe, req, &turn, cwd, &window).await
    }
    .await;
    pipe.close().await;
    result
}

#[derive(Default)]
struct ToolTargets(HashMap<String, Invocation>);

struct Invocation {
    name: String,
    target: String,
    approval: Option<Value>,
}

impl ToolTargets {
    fn track(&mut self, id: &str, name: &str, msg: &Value) -> Result<String> {
        if id.len() > 512 || name.len() > 512 {
            return Err(INVALID.into());
        }
        if msg["type"] == "tool_execution_start" {
            let args = &msg["args"];
            let target = args["command"]
                .as_str()
                .or_else(|| args["path"].as_str())
                .unwrap_or(name);
            if target.len() > 65536 || self.0.len() >= 128 || self.0.contains_key(id) {
                return Err(INVALID.into());
            }
            self.0.insert(
                id.into(),
                Invocation {
                    name: name.into(),
                    target: target.into(),
                    approval: (matches!(name, "bash" | "edit" | "write")
                        && args.to_string().len() <= 131072)
                        .then(|| args.clone()),
                },
            );
        }
        if msg["type"] == "tool_execution_end" {
            return self
                .0
                .remove(id)
                .filter(|v| v.name == name)
                .map(|v| v.target)
                .ok_or_else(|| INVALID.into());
        }
        self.0
            .get(id)
            .filter(|v| v.name == name)
            .map(|v| v.target.clone())
            .ok_or_else(|| INVALID.into())
    }
}

fn tool(req: &mut Request, cwd: &str, msg: &Value, targets: &mut ToolTargets) -> Result<()> {
    let id = msg["toolCallId"]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or(INVALID)?;
    let name = msg["toolName"].as_str().ok_or(INVALID)?;
    let action = match name {
        "read" => "Read",
        "edit" | "write" => "Patch",
        "bash" => "Run",
        "grep" | "find" | "ls" => "Search",
        _ => "Tool",
    };
    let target = targets.track(id, name, msg)?;
    let done = msg["type"] == "tool_execution_end";
    let state = if !done {
        "running"
    } else if msg["isError"] == true {
        "failed"
    } else if msg["isError"] == false {
        "done"
    } else {
        "unknown"
    };
    let result = if done {
        &msg["result"]
    } else {
        &msg["partialResult"]
    };
    let text = text_blocks(result);
    let mut end = text.len().min(65536);
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    req.flush_text()?;
    req.send(
        "tool",
        id,
        "",
        Some(ToolInfo {
            action: action.into(),
            target: target.clone(),
            invocation: target,
            cwd: cwd.into(),
            state: state.into(),
            output: text[..end].into(),
            exit_code: None,
            background: None,
        }),
        None,
    )?;
    if end < text.len() {
        req.emit("truncated", id, "")?;
    }
    Ok(())
}

fn text_blocks(msg: &Value) -> String {
    msg["content"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|v| v["type"] == "text")
        .filter_map(|v| v["text"].as_str())
        .collect()
}

async fn stream(
    pipe: &mut Pipe,
    req: &mut Request,
    turn: &str,
    cwd: &str,
    window: &Value,
) -> Result<String> {
    let idle = Duration::from_secs(180);
    let mut deadline = Instant::now() + idle;
    let mut stopping = false;
    let mut accepted = false;
    let mut reason = String::new();
    let mut insufficient_balance = false;
    let mut rendered = String::new();
    let mut ordinal = 0;
    let mut targets = ToolTargets::default();
    let mut approvals = HashSet::new();
    loop {
        let msg = tokio::select! {
            biased;
            _=req.cancelled.recv(),if !stopping=>{
                stopping=true;
                deadline=Instant::now()+Duration::from_secs(8);
                pipe.write(json!({"type":"abort","id":"abort"})).await?;
                continue;
            }
            _=sleep_until(deadline)=>return Err("Pi 未确认本轮结果，请核对原线程。".into()),
            msg=pipe.read()=>msg?,
        };
        match msg["type"].as_str() {
            Some("response")
                if msg["id"] == "prompt" && msg["command"] == "prompt" && !accepted =>
            {
                if msg["success"] == false {
                    req.delivery = Delivery::Confirmed;
                    return Err("Pi 拒绝了本轮请求，请检查模型与登录。".into());
                }
                if msg["success"] != true || msg["data"]["disposition"] != "started" {
                    return Err(INVALID.into());
                }
                accepted = true;
            }
            Some("message_update") if msg["assistantMessageEvent"]["type"] == "text_delta" => {
                let delta = msg["assistantMessageEvent"]["delta"]
                    .as_str()
                    .ok_or(INVALID)?;
                if rendered.len() + delta.len() > LIMIT {
                    return Err(INVALID.into());
                }
                rendered.push_str(delta);
                req.delta(turn, delta)?;
            }
            Some("message_end") if msg["message"]["role"] == "assistant" => {
                let m = &msg["message"];
                let text = text_blocks(m);
                let tail = text.strip_prefix(&rendered).ok_or(INVALID)?;
                if !tail.is_empty() {
                    req.delta(turn, tail)?;
                }
                rendered.clear();
                reason = m["stopReason"].as_str().ok_or(INVALID)?.into();
                insufficient_balance = reason == "error"
                    && m["errorMessage"].as_str().is_some_and(|s| {
                        s.starts_with("402 ")
                            || s.to_ascii_lowercase().contains("insufficient balance")
                    });
                ordinal += 1;
                crate::usage::record(req, &m["usage"], ordinal);
                req.usage(&m["usage"]["totalTokens"], window)?;
            }
            Some("tool_execution_start" | "tool_execution_end" | "tool_execution_update") => {
                tool(req, cwd, &msg, &mut targets)?
            }
            Some("agent_settled") if accepted && msg["aborted"].is_boolean() => {
                if msg["aborted"] == true {
                    return Ok("interrupted".into());
                }
                if reason == "stop" {
                    return Ok("completed".into());
                }
                if matches!(reason.as_str(), "length" | "error" | "aborted") {
                    req.delivery = Delivery::Confirmed;
                    if insufficient_balance {
                        return Err(
                            "Pi 模型服务余额不足，请检查所选提供商的账户或切换模型。".into()
                        );
                    }
                    return Err("Pi 未完成本轮，请检查模型、登录和上下文长度。".into());
                }
                return Err(INVALID.into());
            }
            Some("extension_ui_request") => {
                if msg["method"] == "setStatus" || msg["method"] == "notify" {
                    continue;
                }
                let id = msg["id"]
                    .as_str()
                    .filter(|s| !s.is_empty() && s.len() <= 512)
                    .ok_or(INVALID)?;
                if approvals.len() >= 512 || !approvals.insert(id.to_owned()) {
                    return Err(INVALID.into());
                }
                if stopping
                    || msg["method"] != "confirm"
                    || msg["title"] != "Kavo"
                    || !req.mode.asks()
                {
                    pipe.write(json!({"type":"extension_ui_response","id":id,"cancelled":true}))
                        .await?;
                    continue;
                }
                let answer =
                    approval::confirm(req, cwd, &msg, turn, approvals.len(), &mut targets).await?;
                pipe.write(json!({"type":"extension_ui_response","id":id,"confirmed":answer.unwrap_or(false)})).await?;
                if answer.is_none() {
                    stopping = true;
                    deadline = Instant::now() + Duration::from_secs(8);
                    pipe.write(json!({"type":"abort","id":"abort"})).await?;
                }
            }
            _ => continue,
        }
        if !stopping {
            deadline = Instant::now() + idle;
        }
    }
}

#[cfg(test)]
#[test]
fn pi_completion_keeps_the_invocation_when_rpc_omits_arguments() {
    let mut targets = ToolTargets::default();
    let begin = json!({"type":"tool_execution_start","args":{"command":"cat ./marker.txt"}});
    let end = json!({"type":"tool_execution_end","isError":false});
    let id = "call";
    assert_eq!(
        targets.track(id, "bash", &begin).unwrap(),
        "cat ./marker.txt"
    );
    assert_eq!(targets.track(id, "bash", &end).unwrap(), "cat ./marker.txt");
    assert!(targets.track(id, "bash", &end).is_err());
}
