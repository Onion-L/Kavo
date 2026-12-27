use super::{
    CONTROL_SLOTS, Delivery, MAX_OUTPUT, Request, Result, approvals::Approvals, field, tools,
};
use serde_json::Value;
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
        if interrupt.is_some_and(|id| msg["id"] == id)
            && let Some(e) = msg["error"]["message"].as_str()
        {
            return Err(format!("turn/interrupt: {e}"));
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
                if item["type"] == "contextCompaction" {
                    self.compacted = done;
                    request.emit(if done { "compacted" } else { "compacting" }, id, "")?;
                } else if done && item["type"] == "agentMessage" {
                    if let Some(text) = item["text"].as_str() {
                        request.emit("message", id, text)?;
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
