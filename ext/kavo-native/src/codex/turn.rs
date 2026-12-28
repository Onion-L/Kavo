use super::{
    CONTROL_SLOTS, Delivery, MAX_OUTPUT, Request, Result, approvals::Approvals, field, tools,
};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};

pub(super) enum Step {
    Ignore,
    Progress,
    Unsupported,
    End(&'static str),
}

// One instance per acknowledged turn. No handles to the transport or the UI.
pub(super) struct Turn<'a> {
    thread: &'a str,
    id: &'a str,
    cwd: &'a str,
    pub approvals: Approvals,
    pub steer: Option<super::interaction::Steer>,
    pub compacting: bool,
    output: HashMap<String, usize>,
    started: HashSet<String>,
    compacted: bool,
}

impl<'a> Turn<'a> {
    pub fn new(thread: &'a str, id: &'a str, cwd: &'a str) -> Self {
        Self {
            thread,
            id,
            cwd,
            approvals: Approvals::default(),
            steer: None,
            compacting: false,
            output: HashMap::new(),
            started: HashSet::new(),
            compacted: false,
        }
    }

    pub fn receive(
        &mut self,
        request: &mut Request,
        msg: &Value,
        interrupt: Option<u64>,
    ) -> Result<Step> {
        if msg["method"] != "item/agentMessage/delta" {
            request.flush_text()?;
        }
        let p = &msg["params"];
        if msg.get("id").is_some() && msg.get("method").is_some() {
            // Even an error reply to a colliding id would answer the wrong request.
            if self.approvals.pending_id(&msg["id"]) {
                return Err("Codex reused a pending request id. Connection closed.".into());
            }
            if interrupt.is_some()
                || p["threadId"] != self.thread
                || p["turnId"] != self.id
                || !self.approvals.enqueue(msg, request, self.cwd)?
            {
                return Ok(Step::Unsupported);
            }
            return Ok(Step::Ignore);
        }
        // turn/steer acknowledges queueing only. A delivered message must
        // reappear as a user item with this exact client id in this turn.
        if self
            .steer
            .as_ref()
            .is_some_and(|steer| msg["id"] == steer.rpc)
        {
            if msg.get("result").is_none()
                && matches!(msg["error"]["code"].as_i64(), Some(-32602..=-32600))
            {
                self.steer = None;
                request.emit("steerRejected", self.id, "")?;
            }
            return Ok(Step::Progress);
        }
        if interrupt.is_some_and(|id| msg["id"] == id)
            && let Some(e) = msg["error"]["message"].as_str()
        {
            return Err(format!("turn/interrupt: {e}"));
        }
        if msg["method"] == "account/rateLimits/updated" {
            forward_rate_limits(request, p)?;
            return Ok(Step::Progress);
        }
        if p["threadId"] != self.thread {
            return Ok(Step::Ignore);
        }
        if msg["method"] == "serverRequest/resolved" && interrupt.is_none() {
            if p.get("turnId").is_some() && p["turnId"] != self.id {
                return Ok(Step::Ignore);
            }
            self.approvals.resolve(request, &p["requestId"])?;
            return Ok(Step::Progress);
        }
        if msg["method"] == "turn/completed" && p["turn"]["id"] == self.id {
            return match field(p, "/turn/status")? {
                "completed" if request.compact() && !self.compacted => {
                    Err("Codex 未确认上下文压缩，请核对原线程。".into())
                }
                "completed" => Ok(Step::End("completed")),
                "interrupted" => Ok(Step::End("interrupted")),
                "failed" => {
                    request.delivery = Delivery::Confirmed;
                    Err(p["turn"]["error"]["message"]
                        .as_str()
                        .unwrap_or("Codex turn failed")
                        .into())
                }
                status => Err(format!("Unexpected Codex turn status: {status}")),
            };
        }
        if p["turnId"] != self.id {
            return Ok(Step::Ignore);
        }
        match msg["method"].as_str() {
            Some("turn/plan/updated") => {
                super::plan::emit(request, p)?;
            }
            Some("thread/tokenUsage/updated") => {
                let usage = &p["tokenUsage"];
                request.usage(&usage["last"]["totalTokens"], &usage["modelContextWindow"])?;
            }
            Some("item/agentMessage/delta") => {
                if let Some(delta) = p["delta"].as_str().filter(|d| !d.is_empty()) {
                    let id = field(p, "/itemId")?;
                    if !self.approvals.finished(id) {
                        request.delta(id, delta)?;
                    }
                }
            }
            Some("item/started" | "item/completed") => {
                let item = &p["item"];
                let id = field(item, "/id")?;
                let done = msg["method"] == "item/completed";
                if self.approvals.finished(id) || (!done && !self.started.insert(id.to_owned())) {
                    return Ok(Step::Progress);
                }
                // Completion invalidates approvals even when details cannot be displayed.
                if done {
                    self.approvals.finish_item(request, id)?;
                }
                if item["type"] == "userMessage"
                    && self
                        .steer
                        .as_ref()
                        .is_some_and(|steer| item["clientId"] == steer.client)
                {
                    self.steer = None;
                    request.emit("steered", self.id, "")?;
                } else if item["type"] == "contextCompaction" {
                    self.compacting = !done;
                    self.compacted = done;
                    request.emit(if done { "compacted" } else { "compacting" }, id, "")?;
                } else if done && item["type"] == "agentMessage" {
                    if let Some(text) = item["text"].as_str() {
                        request.emit("message", id, text)?;
                        if item["delivery"] == "async"
                            && !id.is_empty()
                            && let Some(form) =
                                super::interaction::message_questions(&item["questions"])
                        {
                            request.emit("messageQuestion", id, &form)?;
                        }
                    }
                } else if let Some(mut tool) = tools::describe(item, done) {
                    if tool.cwd.is_empty() {
                        self.cwd.clone_into(&mut tool.cwd);
                    }
                    if !done
                        && item["type"] == "fileChange"
                        && (request.dispatch.is_none() || complete_patch(item))
                    {
                        self.approvals.files.insert(id.into(), tool.target.clone());
                    }
                    request.send("tool", id, "", Some(tool), None)?;
                }
            }
            Some("item/commandExecution/outputDelta" | "item/fileChange/outputDelta") => {
                if let Some(delta) = p["delta"].as_str() {
                    let id = field(p, "/itemId")?;
                    if !self.approvals.finished(id) {
                        let used = self.output.entry(id.to_owned()).or_default();
                        if *used > MAX_OUTPUT {
                            return Ok(Step::Progress);
                        }
                        let available = if request.events.capacity() > CONTROL_SLOTS {
                            MAX_OUTPUT - *used
                        } else {
                            0
                        };
                        let keep = delta.floor_char_boundary(available.min(delta.len()));
                        if keep > 0 {
                            request.emit("output", id, &delta[..keep])?;
                            *used += keep;
                        }
                        if keep < delta.len() {
                            request.emit("truncated", id, "")?;
                            *used = MAX_OUTPUT + 1;
                        }
                    }
                }
            }
            _ => {}
        }
        Ok(Step::Progress)
    }
}

// Paths alone are insufficient for presenting a patch for approval.
fn complete_patch(item: &Value) -> bool {
    item["changes"].as_array().is_some_and(|changes| {
        !changes.is_empty()
            && changes.iter().all(|change| {
                let kind = &change["kind"];
                let moved = &kind["move_path"];
                matches!(kind["type"].as_str(), Some("add" | "update" | "delete"))
                    && (moved.is_null()
                        || (kind["type"] == "update"
                            && moved.as_str().is_some_and(|v| !v.trim().is_empty())))
                    && change["diff"].as_str().is_some_and(|diff| !diff.is_empty())
            })
    })
}

fn rate_limit_bucket(id: &str, v: &Value) -> Option<Value> {
    let percent = v["usedPercent"]
        .as_f64()
        .filter(|n| n.is_finite())?
        .clamp(0.0, 100.0);
    let label = match v["windowDurationMins"].as_u64() {
        Some(10_080) => "Weekly limit".to_owned(),
        Some(40_320..=44_640) => "Monthly limit".to_owned(),
        Some(mins) if mins > 0 && mins % 60 == 0 => format!("{}-hour limit", mins / 60),
        Some(mins) if mins > 0 => format!("{mins}-minute limit"),
        _ if id == "secondary" => "Weekly limit".to_owned(),
        _ => "5-hour limit".to_owned(),
    };
    let resets_at = v["resetsAt"].as_i64().filter(|&ts| ts > 0);
    Some(json!({
        "id": id,
        "label": label,
        "percent": percent.round(),
        "resetsAt": resets_at,
    }))
}

fn forward_rate_limits(request: &Request, params: &Value) -> Result<()> {
    let source = if params["rateLimits"].is_object() {
        &params["rateLimits"]
    } else if params["rateLimitsByLimitId"]["codex"].is_object() {
        &params["rateLimitsByLimitId"]["codex"]
    } else if let Some(first) = params["rateLimitsByLimitId"]
        .as_object()
        .and_then(|map| map.values().find(|v| v.is_object()))
    {
        first
    } else {
        return Ok(());
    };
    let plan = match source["planType"].as_str() {
        Some("free") => "Free",
        Some("plus") => "Plus",
        Some("pro") => "Pro",
        Some("team") => "Team",
        Some("enterprise") => "Enterprise",
        Some(other) => other,
        None => "",
    };
    let mut buckets = Vec::new();
    for id in ["primary", "secondary"] {
        if let Some(bucket) = rate_limit_bucket(id, &source[id]) {
            buckets.push(bucket);
        }
    }
    request.quota(plan, true, &buckets)
}
