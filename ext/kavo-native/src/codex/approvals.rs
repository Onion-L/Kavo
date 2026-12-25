use super::{Request, Result, Server, tools::string};
use crate::ApprovalInfo;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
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
    pub files: HashMap<String, String>,
}

impl Approvals {
    pub fn waiting(&self) -> bool {
        !self.pending.is_empty()
    }

    // Never reuse a server id as a UI handle: ids may repeat on reconnect,
    // and two subcommands of one item can both be awaiting approval.
    pub fn enqueue(&mut self, msg: &Value, request: &Request, cwd: &str) -> bool {
        let id = &msg["id"];
        let p = &msg["params"];
        let item = string(&p["itemId"]);
        if !request.confirm
            || item.is_empty()
            || !(id.is_string() || id.is_i64())
            || self.pending.iter().any(|entry| entry.id == *id)
        {
            return false;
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
                    return false;
                };
                ("Apply this patch?", paths.clone())
            }
            "item/permissions/requestApproval" if p["permissions"].is_object() => {
                permissions = Some(p["permissions"].clone());
                choices = vec!["turn", "deny"];
                ("Allow this action?", format!("{:#}", p["permissions"]))
            }
            _ => return false,
        };
        if target.trim().is_empty() {
            return false;
        }
        for key in [
            "networkApprovalContext",
            "additionalPermissions",
            "grantRoot",
        ] {
            if !p[key].is_null() {
                target.push_str(&format!("\n{key} = {}", p[key]));
            }
        }
        if permissions.is_none() && !p["availableDecisions"].is_null() {
            let Some(decisions) = p["availableDecisions"].as_array() else {
                return false;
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
                    return false;
                }
                choices.push("cancel");
            }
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
        request.send("approval", &token, "", None, Some(info));
        true
    }

    pub fn resolve(&mut self, request: &Request, id: &Value) {
        self.pending.retain(|entry| {
            if entry.id != *id {
                return true;
            }
            request.emit("resolved", &entry.token, "");
            false
        });
    }

    pub fn finish_item(&mut self, request: &Request, item: &str) {
        self.files.remove(item);
        self.pending.retain(|entry| {
            if entry.item != item {
                return true;
            }
            request.emit("resolved", &entry.token, "");
            false
        });
    }

    pub async fn answer(
        &mut self,
        request: &Request,
        server: &mut Server,
        answer: Answer,
    ) -> Result<()> {
        let Some(index) = self
            .pending
            .iter()
            .position(|p| p.token == answer.id && p.choices.contains(&answer.choice))
        else {
            return Ok(());
        };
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
        server
            .write(json!({"id":pending.id,"result":result}))
            .await?;
        request.emit("resolved", &pending.token, &answer.choice);
        Ok(())
    }
}
