use super::{Connection, INVALID, Result};
use crate::codex::{Answer, ApprovalInfo, Request, ToolInfo};
use crate::projects::edits::{absent, preview, unchanged};
use crate::{Harness, Mode};
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    path::{Path, PathBuf},
};

const LIMIT: usize = 64 * 1024;
#[derive(Default)]
struct Tool {
    kind: String,
    target: String,
    title: String,
    patch: String,
    proposed: Option<String>,
    command: Option<Shell>,
    state: String,
    allowed: bool,
    exit_code: Option<i32>,
}

impl Tool {
    fn consistent(&self, cwd: &str, u: &Value) -> bool {
        if let Some(shell) = &self.command {
            return u.get("kind").is_none_or(|k| k == "execute") && shell.matches(u, cwd);
        }
        let check_path = |path: &Value| {
            path.as_str()
                .is_some_and(|p| Path::new(cwd).join(p) == Path::new(&self.target))
        };
        let check_body = |s: &Value| {
            s.as_str()
                .is_some_and(|v| Some(v) == self.proposed.as_deref())
        };
        let input = &u["rawInput"];
        u.get("kind").is_none_or(|v| v == "edit")
            && input.get("filePath").is_none_or(check_path)
            && input.get("filepath").is_none_or(check_path)
            && input.get("file_path").is_none_or(check_path)
            && input.get("path").is_none_or(check_path)
            && input.get("content").is_none_or(check_body)
            && u["locations"]
                .as_array()
                .is_none_or(|a| a.iter().all(|v| check_path(&v["path"])))
            && u["content"].as_array().is_none_or(|a| {
                a.iter().all(|v| {
                    v["type"] != "diff" || (check_path(&v["path"]) && check_body(&v["newText"]))
                })
            })
            && (u["status"] != "completed"
                || self
                    .proposed
                    .as_deref()
                    .is_some_and(|body| unchanged(Path::new(&self.target), body)))
    }

    fn emit(&self, req: &Request, id: &str, cwd: &str, output: String) -> Result<()> {
        let action = match self.kind.as_str() {
            "read" => "Read",
            "edit" => "Patch",
            "search" => "Search",
            "execute" => "Run",
            _ => "Tool",
        };
        let mut end = output.len().min(LIMIT);
        while !output.is_char_boundary(end) {
            end -= 1
        }
        req.send(
            "tool",
            id,
            "",
            Some(ToolInfo {
                action: action.into(),
                target: self.target.clone(),
                cwd: self.command.as_ref().map_or_else(
                    || cwd.into(),
                    |s| s.directory.to_string_lossy().into_owned(),
                ),
                state: self.state.clone(),
                invocation: if !self.patch.is_empty() {
                    self.patch.clone()
                } else {
                    self.title.clone()
                },
                output: output[..end].to_string(),
                exit_code: self.exit_code,
                background: None,
            }),
            None,
        )?;
        if end != output.len() {
            req.emit("truncated", id, "")?
        }
        Ok(())
    }
}

struct Pending {
    rpc: Value,
    token: String,
    item: String,
    action: Action,
    once: String,
    reject: String,
}

enum Action {
    Edit { path: PathBuf, old: Option<String> },
    Run(Shell),
}

#[derive(Clone, PartialEq)]
struct Shell {
    command: String,
    directory: PathBuf,
}

fn kimi_bash(update: &Value, cwd: &str) -> Option<Shell> {
    #[derive(serde::Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Input {
        command: String,
    }
    let [block] = update["content"].as_array()?.as_slice() else {
        return None;
    };
    if block["type"] != "content"
        || block["content"]["type"] != "text"
        || update["status"] != "in_progress"
        || update.get("locations").is_some()
    {
        return None;
    }
    let input: Input = serde_json::from_str(block["content"]["text"].as_str()?).ok()?;
    Shell::parse(
        &json!({"rawInput":{"command":input.command,"cwd":cwd}}),
        cwd,
    )
}

fn kimi_permission(call: &Value, tool: &Tool) -> Option<Value> {
    let command = &tool.command.as_ref()?.command;
    let expected = json!({
        "title":"Bash","toolCallId":call["toolCallId"],
        "content":[{"type":"content","content":{"type":"text","text":format!("Requesting approval to Running: {command}")}}]
    });
    if call != &expected || tool.title != "Bash" || tool.kind != "execute" {
        return None;
    }
    Some(
        json!({"kind":"execute","rawInput":{"command":command,"cwd":tool.command.as_ref()?.directory}}),
    )
}

impl Shell {
    fn parse(u: &Value, cwd: &str) -> Option<Self> {
        let input = &u["rawInput"];
        let command = input["command"].as_str()?;
        if command.trim().is_empty()
            || command.len() > LIMIT
            || command
                .chars()
                .any(|c| c.is_control() && !matches!(c, '\t' | '\n'))
        {
            return None;
        }
        let directory = Path::new(cwd).join(
            input
                .get("workdir")
                .or_else(|| input.get("cwd"))?
                .as_str()?,
        );
        let shell = Self {
            command: command.into(),
            directory,
        };
        (shell.matches(u, cwd) && shell.valid(cwd)).then_some(shell)
    }

    fn valid(&self, cwd: &str) -> bool {
        self.directory.starts_with(cwd)
            && self.directory.is_dir()
            && self.directory.canonicalize().ok().as_ref() == Some(&self.directory)
    }

    fn matches(&self, u: &Value, cwd: &str) -> bool {
        let check = |v: &Value| {
            v.as_str()
                .is_some_and(|p| Path::new(cwd).join(p) == self.directory)
        };
        let input = &u["rawInput"];
        input
            .get("command")
            .is_none_or(|v| v.as_str() == Some(&self.command))
            && input.get("workdir").is_none_or(check)
            && input.get("cwd").is_none_or(check)
            && input.get("directories").is_none()
            && u.get("locations").is_none_or(|v| {
                v.as_array()
                    .is_some_and(|a| a.iter().all(|l| check(&l["path"])))
            })
    }
}

pub(crate) enum Permission<'a> {
    Acp(&'a Value),
    Opencode { id: &'a Value, call: &'a Value },
}

fn permission_options(h: Harness, input: &Value) -> Option<(String, String)> {
    let mut allow = None;
    let mut deny = None;
    let mut ids = HashSet::new();
    for option in input.as_array()? {
        let id = option["optionId"].as_str()?;
        if id.is_empty() || !ids.insert(id) {
            return None;
        }
        match option["kind"].as_str()? {
            "allow_once"
                if h == Harness::Antigravity && id == "run-this-time" && allow.is_none() =>
            {
                allow = Some(id.to_owned())
            }
            "reject_once"
                if h == Harness::Antigravity && id == "stop-this-command" && deny.is_none() =>
            {
                deny = Some(id.to_owned())
            }
            "allow_once"
                if allow.is_none()
                    && matches!(
                        id,
                        "allow" | "once" | "approve_once" | "allow_once" | "allow-once"
                    ) =>
            {
                allow = Some(id.to_owned())
            }
            "reject_once"
                if deny.is_none()
                    && matches!(id, "reject" | "deny" | "reject_once" | "reject-once") =>
            {
                deny = Some(id.to_owned())
            }
            "allow_always" | "reject_always" => (),
            _ => return None,
        }
    }
    Some((allow?, deny?))
}

fn cli_asks(req: &Request) -> bool {
    req.mode == Mode::FullAccess
        && req.dispatch.as_ref().is_some_and(|d| {
            matches!(
                d.harness,
                Harness::Kimi | Harness::Grok | Harness::Antigravity
            )
        })
}

fn glm_proposal(cwd: &str, call: &Value, tool: &Tool) -> Option<(PathBuf, Option<String>, String)> {
    let args = &call["rawInput"];
    let name = args["path"].as_str()?;
    let path = Path::new(cwd).join(name);
    let [location] = call["locations"].as_array()?.as_slice() else {
        return None;
    };
    if call["kind"] != "edit"
        || tool.kind != "edit"
        || call["status"] != "pending"
        || name.trim() != name
        || name.contains(['\n', '\r'])
        || location["path"] != name
        || tool.target != name
        || !path.starts_with(cwd)
    {
        return None;
    }
    let old = if absent(&path) {
        None
    } else {
        let meta = path.symlink_metadata().ok()?;
        if !meta.is_file() || meta.len() > LIMIT as u64 || path.canonicalize().ok()? != path {
            return None;
        }
        let text = std::fs::read_to_string(&path).ok()?;
        if !unchanged(&path, &text) {
            return None;
        }
        Some(text)
    };
    let new = if let Some(content) = args["content"].as_str() {
        if args.get("old_text").is_some() || args.get("new_text").is_some() {
            return None;
        }
        content.to_owned()
    } else {
        let before = old.as_deref()?;
        let find = args["old_text"].as_str()?;
        if find.is_empty() || before.match_indices(find).count() != 1 {
            return None;
        }
        before.replacen(find, args["new_text"].as_str()?, 1)
    };
    if old.as_ref().is_some_and(|s| s == &new || s.contains('\0'))
        || new.contains('\0')
        || new.len() + old.as_ref().map_or(0, String::len) > LIMIT
    {
        return None;
    }
    Some((path, old, new))
}

fn cli_proposal(cwd: &str, call: &Value, tool: &Tool) -> Option<(PathBuf, Option<String>, String)> {
    let mut normalized = call.clone();
    let mut diffs = call["content"]
        .as_array()?
        .iter()
        .filter(|v| v["type"] == "diff");
    let diff = diffs.next()?;
    if diffs.next().is_some() {
        return None;
    }
    let name = diff["path"].as_str()?;
    let path = Path::new(cwd).join(name);
    let [loc] = call["locations"].as_array()?.as_slice() else {
        return None;
    };
    if Path::new(cwd).join(loc["path"].as_str()?) != path {
        return None;
    }
    for key in ["path", "filepath", "filePath", "file_path"] {
        if let Some(v) = call["rawInput"].get(key)
            && Path::new(cwd).join(v.as_str()?) != path
        {
            return None;
        }
    }
    if call.get("status").is_none() {
        normalized["status"] = json!("pending");
    }
    normalized["locations"] = json!([{"path":path}]);
    normalized["content"] = json!([diff]);
    normalized["content"][0]["path"] = json!(path);
    normalized["rawInput"] = json!({"filepath":path});
    proposal(cwd, &normalized, tool)
}

fn proposal(cwd: &str, call: &Value, tool: &Tool) -> Option<(PathBuf, Option<String>, String)> {
    if !matches!(call["status"].as_str(), Some("pending" | "in_progress"))
        || call["kind"] != "edit"
        || tool.kind != "edit"
        || tool.state != "running"
        || tool.target.is_empty()
    {
        return None;
    }
    let [diff] = call["content"].as_array()?.as_slice() else {
        return None;
    };
    let [location] = call["locations"].as_array()?.as_slice() else {
        return None;
    };
    if diff["type"] != "diff"
        || location["path"] != diff["path"]
        || call["rawInput"]["filepath"] != diff["path"]
    {
        return None;
    }
    let name = diff["path"].as_str()?;
    let path = Path::new(name);
    let root = Path::new(cwd);
    if name.contains(['\r', '\n']) || !path.starts_with(root) || root.join(&tool.target) != path {
        return None;
    }
    let old = match diff.get("oldText") {
        Some(Value::String(s)) => s.as_str(),
        Some(Value::Null) if absent(path) => "",
        _ => return None,
    };
    let create = old.is_empty() && absent(path);
    let new = diff["newText"].as_str()?;
    if (!create && old == new)
        || old.len() + new.len() > LIMIT
        || old.contains('\0')
        || new.contains('\0')
        || tool.proposed.as_ref().is_some_and(|s| s != new)
        || (!create && !unchanged(path, old))
    {
        return None;
    }
    Some((
        path.to_owned(),
        (!create).then(|| old.to_owned()),
        new.into(),
    ))
}

#[derive(Default)]
pub(crate) struct Tools {
    calls: HashMap<String, Tool>,
    pending: Option<Pending>,
}

impl Tools {
    pub(crate) fn update(&mut self, req: &mut Request, cwd: &str, u: &Value) -> Result<()> {
        let normalized;
        let harness = req.dispatch.as_ref().map(|d| d.harness);
        let u = if harness == Some(Harness::Antigravity) {
            normalized = super::antigravity::normalize(u).ok_or(INVALID)?;
            &normalized
        } else {
            u
        };
        let id = u["toolCallId"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or(INVALID)?;
        if self.pending.as_ref().is_some_and(|p| p.item == id) {
            return Err("审批期间工具请求已变化，已停止连接。".into());
        }
        if self.calls.len() >= 512 && !self.calls.contains_key(id) {
            return Err(INVALID.into());
        }
        let tool = self.calls.entry(id.into()).or_default();
        if !tool.state.is_empty() && tool.state != "running" {
            return Ok(());
        }
        if matches!(harness, Some(Harness::Antigravity | Harness::Grok))
            && let Some(code) = u["exitCode"].as_i64()
        {
            tool.exit_code = i32::try_from(code).ok();
        }
        if tool.command.is_some() && u.get("kind").is_some_and(|kind| kind != "execute") {
            return Err(INVALID.into());
        }
        if tool.allowed && !tool.consistent(cwd, u) {
            return Err("工具更新与批准的操作不符，请核对执行结果。".into());
        }
        if !tool.allowed {
            if let Some(kind) = u["kind"].as_str() {
                tool.kind = kind.into()
            }
            if let Some(title) = u["title"].as_str() {
                tool.title = title.into()
            }
            let input = &u["rawInput"];
            if let Some(path) = input["filePath"]
                .as_str()
                .or_else(|| u["locations"][0]["path"].as_str())
            {
                tool.target = path.into();
            }
            if let Some(body) = input["content"].as_str() {
                tool.proposed = Some(body.into())
            }
            if tool.kind == "execute"
                && tool.title == "Bash"
                && u.get("rawInput").is_none()
                && req
                    .dispatch
                    .as_ref()
                    .is_some_and(|d| d.harness == Harness::Kimi)
            {
                tool.command = kimi_bash(u, cwd);
            }
            if tool.kind == "execute" && u.get("rawInput").is_some() {
                tool.command = Shell::parse(u, cwd);
                if let Some(cmd) = input["command"].as_str() {
                    tool.title = cmd.into()
                }
            }
            if tool.kind == "execute" || tool.kind == "search" {
                tool.target = tool.title.clone()
            }
        }
        let output = u["content"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|c| c["content"]["text"].as_str())
            .collect::<Vec<_>>()
            .join("\n");
        tool.state = match u["status"].as_str() {
            Some("completed") if tool.kind == "edit" && !tool.allowed => {
                let path = Path::new(cwd).join(&tool.target);
                if matches!(req.mode, Mode::AutoEdit | Mode::FullAccess)
                    && (req.mode == Mode::FullAccess || path.starts_with(cwd))
                    && path.is_file()
                    && path.canonicalize().ok().as_ref() == Some(&path)
                    && tool.proposed.as_deref().is_none_or(|s| unchanged(&path, s))
                {
                    "done"
                } else {
                    "unknown"
                }
            }
            Some("completed")
                if tool.kind == "execute" && !tool.allowed && req.mode != Mode::FullAccess =>
            {
                "unknown"
            }
            Some("completed") => "done",
            Some("failed") => "failed",
            Some("pending" | "in_progress") | None => "running",
            _ => "unknown",
        }
        .into();
        req.flush_text()?;
        tool.emit(req, id, cwd, output)
    }

    pub(crate) fn request(
        &mut self,
        req: &mut Request,
        cwd: &str,
        permission: Permission<'_>,
        turn: &str,
        ordinal: usize,
    ) -> Result<bool> {
        if self.pending.is_some() || !(req.mode.asks() || cli_asks(req)) {
            return Ok(false);
        }
        let h = req
            .dispatch
            .as_ref()
            .map_or(Harness::Opencode, |d| d.harness);
        let (rpc, call, subject, once, reject) = match permission {
            Permission::Opencode { id, call } if h == Harness::Opencode => {
                (id, call, None, "once".to_owned(), "reject".to_owned())
            }
            Permission::Acp(msg) if h != Harness::Opencode => {
                let p = &msg["params"];
                let Some((once, reject)) = permission_options(h, &p["options"]) else {
                    return Ok(false);
                };
                (&msg["id"], &p["toolCall"], p.get("subject"), once, reject)
            }
            _ => return Ok(false),
        };
        let Some(item) = call["toolCallId"].as_str() else {
            return Ok(false);
        };
        let Some(tool) = self.calls.get_mut(item) else {
            return Ok(false);
        };
        if tool.allowed || tool.state != "running" {
            return Ok(false);
        }
        let normalized = if h == Harness::Kimi && call.get("kind").is_none() {
            kimi_permission(call, tool)
        } else if h == Harness::Antigravity {
            if item.starts_with("interaction_") {
                return Ok(false);
            }
            let Some(mut value) = super::antigravity::normalize(call) else {
                return Ok(false);
            };
            if tool.kind == "execute" {
                let Some(shell) = tool.command.as_ref() else {
                    return Ok(false);
                };
                if call.get("rawInput").is_none() && call.get("rawOutput").is_none() {
                    value["rawInput"] = json!({"command":shell.command,"cwd":shell.directory});
                }
                if let Some(subject) = subject
                    && subject["command"] != shell.command
                {
                    return Ok(false);
                }
            }
            Some(value)
        } else {
            None
        };
        let call = normalized.as_ref().unwrap_or(call);
        let (action, title, directory) = if call["kind"] == "execute" && tool.kind == "execute" {
            if h == Harness::Glm || cli_asks(req) {
                let mut command = call.clone();
                if command["rawInput"]["command"].as_str().is_none() {
                    return Ok(false);
                }
                if h == Harness::Glm {
                    command["rawInput"]["cwd"] = json!(cwd);
                }
                if h == Harness::Kimi && command["rawInput"]["cwd"].is_null() {
                    let directory =
                        call["content"]
                            .as_array()
                            .into_iter()
                            .flatten()
                            .find_map(|c| {
                                c["content"]["text"]
                                    .as_str()?
                                    .strip_prefix("Working directory\n")
                            });
                    command["rawInput"]["cwd"] = json!(directory);
                }
                if tool
                    .command
                    .as_ref()
                    .is_some_and(|s| !s.matches(&command, cwd))
                {
                    return Ok(false);
                }
                tool.command = Shell::parse(&command, cwd);
            }
            let Some(shell) = &tool.command else {
                return Ok(false);
            };
            if !(matches!(call["status"].as_str(), Some("pending" | "in_progress"))
                || (cli_asks(req) && call.get("status").is_none()))
                || call["rawInput"]["command"] != shell.command
                || !shell.matches(call, cwd)
                || !shell.valid(cwd)
            {
                return Ok(false);
            }
            tool.target = shell.command.clone();
            (
                Action::Run(shell.clone()),
                "执行命令",
                shell.directory.to_string_lossy().into_owned(),
            )
        } else {
            if req.mode != Mode::Confirm && !cli_asks(req) {
                return Ok(false);
            }
            let proposed = if h == Harness::Glm {
                glm_proposal(cwd, call, tool)
            } else if cli_asks(req) {
                cli_proposal(cwd, call, tool)
            } else {
                proposal(cwd, call, tool)
            };
            let Some((path, old, new)) = proposed else {
                return Ok(false);
            };
            tool.patch = preview(old.as_deref().unwrap_or(""), &new);
            tool.proposed = Some(new);
            tool.target = path.to_string_lossy().into_owned();
            let title = if old.is_none() {
                "新建文件"
            } else {
                "修改文件"
            };
            (Action::Edit { path, old }, title, cwd.into())
        };
        let token = format!("{turn}/approval/{ordinal}");
        req.flush_text()?;
        tool.emit(req, item, cwd, String::new())?;
        req.send(
            "approval",
            &token,
            "",
            None,
            Some(ApprovalInfo {
                item_id: item.into(),
                title: title.into(),
                target: tool.target.clone(),
                cwd: directory,
                reason: String::new(),
                choices: vec!["deny".into(), "allow".into()],
            }),
        )?;
        self.pending = Some(Pending {
            rpc: rpc.clone(),
            token,
            item: item.into(),
            action,
            once,
            reject,
        });
        Ok(true)
    }

    pub(crate) fn waiting(&self) -> bool {
        self.pending.is_some()
    }

    pub(super) async fn answer(
        &mut self,
        conn: &mut Connection,
        req: &Request,
        cwd: &str,
        answer: Option<Answer>,
    ) -> Result<()> {
        self.resolve(req, cwd, answer, |rpc, option| {
            let outcome = match option {
                Some(id) => json!({"outcome":"selected","optionId":id}),
                None => json!({"outcome":"cancelled"}),
            };
            conn.write(json!({"jsonrpc":"2.0","id":rpc,"result":{"outcome":outcome}}))
        })
        .await
    }

    pub(crate) async fn resolve<F: Future<Output = Result<()>>>(
        &mut self,
        req: &Request,
        cwd: &str,
        answer: Option<Answer>,
        send: impl FnOnce(Value, Option<String>) -> F,
    ) -> Result<()> {
        let Some(p) = self.pending.as_ref() else {
            return Ok(());
        };
        if answer
            .as_ref()
            .is_some_and(|a| a.id != p.token || !matches!(a.choice.as_str(), "allow" | "deny"))
        {
            return Ok(());
        }
        let p = self.pending.take().ok_or(INVALID)?;
        let choice = answer
            .as_ref()
            .map(|a| a.choice.as_str())
            .unwrap_or("cancel");
        let tool = self.calls.get_mut(&p.item).ok_or(INVALID)?;
        let valid = choice != "allow"
            || ((req.mode.asks() || cli_asks(req))
                && !req.cancellation_pending()
                && tool.state == "running"
                && req
                    .dispatch
                    .as_ref()
                    .is_some_and(|d| crate::projects::verify(cwd, &d.identity).is_ok())
                && match &p.action {
                    Action::Edit { path, old } => {
                        (req.mode == Mode::Confirm || cli_asks(req))
                            && tool.target == path.to_string_lossy()
                            && old
                                .as_ref()
                                .map_or_else(|| absent(path), |s| unchanged(path, s))
                    }
                    Action::Run(shell) => tool.command.as_ref() == Some(shell) && shell.valid(cwd),
                });
        let outcome = match choice {
            "allow" if valid => Some(p.once),
            "deny" => Some(p.reject),
            _ => None,
        };
        send(p.rpc, outcome).await?;
        tool.allowed = choice == "allow" && valid;
        req.emit("resolved", &p.token, if valid { choice } else { "cancel" })?;
        if !valid {
            return Err("审批期间文件或请求已变化，已取消授权，请核对。".into());
        }
        Ok(())
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::fs;
    #[test]
    fn kimi_bash_requires_complete_arguments_without_hidden_options() {
        let cwd = std::env::current_dir().unwrap().canonicalize().unwrap();
        let input = |text: &str| {
            kimi_bash(
                &json!({
                    "status":"in_progress",
                    "content":[{"type":"content","content":{"type":"text","text":text}}]
                }),
                cwd.to_str().unwrap(),
            )
        };
        assert!(input(r#"{"command":"printf ok"}"#).is_some());
        for text in [
            r#"{"command":"printf ok"#,
            r#"{"command":"printf ok","command":"printf other"}"#,
            r#"{"command":"printf ok","cwd":"/tmp"}"#,
            r#"{"command":"printf ok","run_in_background":true}"#,
        ] {
            assert!(input(text).is_none());
        }
    }

    #[test]
    fn acp_pins_wire_options_and_approved_edits() {
        for (allow, deny) in [
            ("always", "reject"),
            ("always", "once"),
            ("reject", "once"),
            ("once", "always"),
        ] {
            assert!(permission_options(Harness::Kimi, &json!([{"kind":"allow_once","optionId":allow},{"kind":"reject_once","optionId":deny}])).is_none());
        }
        let approved = Tool {
            allowed: true,
            kind: "edit".into(),
            target: "/tmp/test".into(),
            proposed: Some("after".into()),
            ..Tool::default()
        };
        assert!(approved.consistent(
            "/tmp",
            &json!({"rawInput":{"filePath":"test","content":"after"}})
        ));
        for invalid in [
            json!({"rawInput":{"filePath":"other"}}),
            json!({"kind":"execute"}),
            json!({"locations":[{"path":"other"}]}),
            json!({"rawInput":{"content":"other"}}),
        ] {
            assert!(!approved.consistent("/tmp", &invalid));
        }
    }

    #[test]
    fn acp_approval_binds_command_and_directory_without_trusting_titles() {
        let root = std::env::temp_dir().canonicalize().unwrap();
        let cwd = root.to_str().unwrap();
        let update = json!({"kind":"execute","title":"description",
            "rawInput":{"cwd":cwd,"command":"bun test"},"locations":[{"path":cwd}]});
        let shell = Shell::parse(&update, cwd).unwrap();
        assert!(shell.matches(
            &json!({"rawInput":{"command":"bun test"},"locations":[]}),
            cwd
        ));
        for invalid in [
            json!({"rawInput":{"command":"other"}}),
            json!({"rawInput":{"workdir":"/"}}),
            json!({"locations":[{"path":"/"}]}),
            json!({"rawInput":{"directories":["/"]}}),
        ] {
            assert!(!shell.matches(&invalid, cwd));
        }
        for invalid in [
            json!({"title":"bun test"}),
            json!({"rawInput":{"cwd":"/","command":"bun test"}}),
            json!({"rawInput":{"cwd":cwd,"command":"a\rb"}}),
            json!({"rawInput":{"command":"bun test"}}),
        ] {
            assert!(Shell::parse(&invalid, cwd).is_none());
        }
    }

    #[test]
    fn acp_approval_checks_contents_location_and_file_aliases() {
        let root = std::env::temp_dir()
            .canonicalize()
            .unwrap()
            .join(format!("kavo-check-edit-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let path = root.join("a");
        fs::write(&path, "old").unwrap();
        let tool = Tool {
            kind: "edit".into(),
            state: "running".into(),
            target: "a".into(),
            proposed: Some("new".into()),
            ..Tool::default()
        };
        let mut call = json!({"kind":"edit","status":"pending","rawInput":{"filepath":path},"locations":[{"path":path}],
           "content":[{"type":"diff","path":path,"oldText":"old","newText":"new"}]});
        let check = |c: &Value| proposal(root.to_str().unwrap(), c, &tool).is_some();
        assert!(check(&call));
        call["content"][0]["newText"] = json!("spoof");
        assert!(!check(&call));
        call["content"][0]["newText"] = json!("new");
        call["locations"][0]["path"] = json!(root.join("b"));
        assert!(!check(&call));
        call["locations"][0]["path"] = json!(path);
        fs::write(&path, "bad").unwrap();
        assert!(!check(&call));
        fs::write(&path, "old").unwrap();
        let alias = root.join("alias");
        fs::hard_link(&path, &alias).unwrap();
        assert!(!check(&call));
        fs::remove_file(&path).unwrap();
        assert!(!check(&call));
        call["content"][0]["oldText"] = json!("");
        assert!(check(&call));
        assert!(!absent(&root.join("../missing")));
        fs::write(&path, "").unwrap();
        assert!(!absent(&path));
        fs::remove_file(&path).unwrap();
        std::os::unix::fs::symlink(&alias, &path).unwrap();
        assert!(!check(&call));
        fs::remove_file(&alias).unwrap();
        assert!(!check(&call));
        fs::remove_dir_all(root).unwrap();
        assert!(permission_options(Harness::Kimi, &json!([{"kind":"allow_always","optionId":"a"},{"kind":"reject_once","optionId":"d"}])).is_none());
        assert!(
            permission_options(
                Harness::Kimi,
                &json!([{"kind":"allow_once","optionId":"a"},{"kind":"reject_once","optionId":"a"}])
            )
            .is_none()
        );
    }
}
