use super::{ApprovalInfo, Request, Result, tools::string};
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    sync::atomic::{AtomicU64, Ordering},
};

static NEXT_APPROVAL: AtomicU64 = AtomicU64::new(1);

pub struct Answer {
    pub id: String,
    pub choice: String,
}

struct Pending {
    id: Value,
    token: String,
    item: String,
    choices: Vec<String>,
    permissions: Option<Value>,
}

#[derive(Default)]
pub(super) struct Approvals {
    pending: Vec<Pending>,
    finished: HashSet<String>,
    pub files: HashMap<String, String>,
}

impl Approvals {
    pub fn finished(&self, item: &str) -> bool {
        self.finished.contains(item)
    }

    pub fn waiting(&self) -> bool {
        !self.pending.is_empty()
    }

    pub fn pending_id(&self, id: &Value) -> bool {
        self.pending.iter().any(|entry| entry.id == *id)
    }

    // Never reuse a server id as a UI handle: ids may repeat on reconnect,
    // and two subcommands of one item can both be awaiting approval.
    pub fn enqueue(&mut self, msg: &Value, request: &Request, cwd: &str) -> Result<bool> {
        let id = &msg["id"];
        let p = &msg["params"];
        let item = string(&p["itemId"]);
        if !request.mode.asks()
            || item.is_empty()
            || self.finished(item)
            || !(id.is_string() || id.is_i64())
        {
            return Ok(false);
        }
        let mut permissions = None;
        let mut choices = vec!["allow", "deny"];
        let (title, mut target) = match string(&msg["method"]) {
            "item/commandExecution/requestApproval" => {
                let command = string(&p["command"]);
                let title = if p["kind"] == "writeStdin" {
                    "Send this input?"
                } else {
                    "Run this command?"
                };
                (title, command.to_owned())
            }
            "item/fileChange/requestApproval" => {
                let Some(paths) = self.files.get(item) else {
                    return Ok(false);
                };
                ("Apply this patch?", paths.clone())
            }
            "item/permissions/requestApproval" if p["permissions"].is_object() => {
                permissions = Some(p["permissions"].clone());
                choices = vec!["turn", "deny"];
                ("Allow this action?", format!("{:#}", p["permissions"]))
            }
            _ => return Ok(false),
        };
        if target.trim().is_empty() {
            return Ok(false);
        }
        let mut extra = !p["permissions"].is_null();
        for key in [
            "networkApprovalContext",
            "additionalPermissions",
            "grantRoot",
        ] {
            if !p[key].is_null() {
                extra = true;
                target.push_str(&format!("\n{key} = {}", p[key]));
            }
        }
        if permissions.is_none() && !p["availableDecisions"].is_null() {
            let Some(decisions) = p["availableDecisions"].as_array() else {
                return Ok(false);
            };
            choices.clear();
            for (wire, label) in [
                ("accept", "allow"),
                ("acceptForSession", "session"),
                ("decline", "deny"),
            ] {
                if decisions.iter().any(|d| d == wire) {
                    choices.push(label);
                }
            }
            // Some servers only offer cancellation as the negative decision.
            // Never offer a permanent policy amendment as a session grant.
            if !choices.contains(&"deny") {
                if !decisions.iter().any(|d| d == "cancel") {
                    return Ok(false);
                }
                choices.push("cancel");
            }
        }
        // Daily has only verified single-action grants. Enforce the same
        // options when consuming a reply, even if a client submits another value.
        if request.dispatch.is_some() {
            let single = !extra && (p["kind"].is_null() || p["kind"] == "command");
            choices.retain(|choice| {
                matches!(*choice, "deny" | "cancel") || (*choice == "allow" && single)
            });
        }
        let info = ApprovalInfo {
            item_id: item.into(),
            title: title.into(),
            target,
            cwd: p["cwd"].as_str().unwrap_or(cwd).to_owned(),
            reason: string(&p["reason"]).into(),
            choices: choices.into_iter().map(String::from).collect(),
        };
        let token = NEXT_APPROVAL.fetch_add(1, Ordering::Relaxed).to_string();
        self.pending.push(Pending {
            id: id.clone(),
            token: token.clone(),
            item: item.into(),
            choices: info.choices.clone(),
            permissions,
        });
        request.send("approval", &token, "", None, Some(info))?;
        Ok(true)
    }

    pub fn resolve(&mut self, request: &Request, id: &Value) -> Result<()> {
        for entry in self.pending.extract_if(.., |entry| entry.id == *id) {
            request.emit("resolved", &entry.token, "")?;
        }
        Ok(())
    }

    pub fn finish_item(&mut self, request: &Request, item: &str) -> Result<()> {
        self.finished.insert(item.to_owned());
        self.files.remove(item);
        for entry in self.pending.extract_if(.., |entry| entry.item == item) {
            request.emit("resolved", &entry.token, "")?;
        }
        Ok(())
    }

    pub fn reply(&mut self, answer: &Answer) -> Option<Value> {
        let index = self
            .pending
            .iter()
            .position(|p| p.token == answer.id && p.choices.contains(&answer.choice))?;
        let pending = self.pending.remove(index);
        let result = if let Some(profile) = pending.permissions {
            let granted = if answer.choice == "turn" {
                profile
            } else {
                json!({})
            };
            json!({"permissions":granted,"scope":"turn"})
        } else {
            let decision = match answer.choice.as_str() {
                "allow" => "accept",
                "session" => "acceptForSession",
                "cancel" => "cancel",
                _ => "decline",
            };
            json!({"decision":decision})
        };
        Some(json!({"id":pending.id,"result":result}))
    }
}
