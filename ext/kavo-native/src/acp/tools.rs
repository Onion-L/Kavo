use super::{Connection, INVALID, Result};
use crate::codex::{Answer, ApprovalInfo, Request, ToolInfo};
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    fs,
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
    state: String,
    allowed: bool,
}

impl Tool {
    fn consistent(&self, cwd: &str, u: &Value) -> bool {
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
                cwd: cwd.into(),
                state: self.state.clone(),
                invocation: if !self.patch.is_empty() {
                    self.patch.clone()
                } else {
                    self.title.clone()
                },
                output: output[..end].to_string(),
                exit_code: None,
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
    path: PathBuf,
    old: String,
    once: String,
    reject: String,
}

fn unchanged(path: &Path, old: &str) -> bool {
    if !path.is_absolute() || path.canonicalize().ok().as_deref() != Some(path) {
        return false;
    }
    let Ok(meta) = path.symlink_metadata() else {
        return false;
    };
    #[cfg(unix)]
    if std::os::unix::fs::MetadataExt::nlink(&meta) != 1 {
        return false;
    }
    meta.is_file()
        && meta.len() == old.len() as u64
        && fs::read(path).is_ok_and(|b| b == old.as_bytes())
}

fn options(input: &Value) -> Option<(String, String)> {
    let mut once = None;
    let mut reject = None;
    let mut ids = HashSet::new();
    for entry in input.as_array()? {
        let id = entry["optionId"].as_str()?;
        if id.is_empty() || !ids.insert(id) {
            return None;
        }
        match (entry["kind"].as_str()?, id) {
            ("allow_once", "once") => once = Some(id.to_owned()),
            ("reject_once", "reject") => reject = Some(id.to_owned()),
            ("allow_always", "always") => {}
            _ => return None,
        }
    }
    Some((once?, reject?))
}

fn proposal(cwd: &str, call: &Value, tool: &Tool) -> Option<(PathBuf, String, String)> {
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
    let old = diff["oldText"].as_str()?;
    let new = diff["newText"].as_str()?;
    if old == new
        || old.len() + new.len() > LIMIT
        || old.contains('\0')
        || new.contains('\0')
        || tool.proposed.as_ref().is_some_and(|s| s != new)
        || !unchanged(path, old)
    {
        return None;
    }
    Some((path.to_owned(), old.into(), new.into()))
}

// Derive the preview from the exact two versions supplied by the permission
// request. A title or an unverified raw diff cannot authorize an edit.
fn preview(old: &str, new: &str) -> String {
    let mut out = String::new();
    for (sign, body) in [('-', old), ('+', new)] {
        for line in body.split_inclusive('\n') {
            out.push(sign);
            out.push_str(line);
            if !line.ends_with('\n') {
                out.push_str("\n\\ No newline at end of file\n")
            }
        }
    }
    out
}

#[derive(Default)]
pub(super) struct Tools {
    calls: HashMap<String, Tool>,
    seen: HashSet<Value>,
    pending: Option<Pending>,
}

impl Tools {
    pub(super) fn update(&mut self, req: &mut Request, cwd: &str, u: &Value) -> Result<()> {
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
        if tool.allowed && !tool.consistent(cwd, u) {
            return Err("工具更新与批准的文件或内容不符，请核对实际修改。".into());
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
            if let Some(cmd) = input["command"].as_str() {
                tool.title = cmd.into()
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
            Some("completed") if tool.kind == "edit" && !tool.allowed => "unknown",
            Some("completed") => "done",
            Some("failed") => "failed",
            Some("pending" | "in_progress") | None => "running",
            _ => "unknown",
        }
        .into();
        req.flush_text()?;
        tool.emit(req, id, cwd, output)
    }

    pub(super) fn request(
        &mut self,
        req: &mut Request,
        cwd: &str,
        msg: &Value,
        turn: &str,
    ) -> Result<bool> {
        let rpc = &msg["id"];
        if self.pending.as_ref().is_some_and(|p| p.rpc == *rpc) {
            return Err("OpenCode 重复使用了待答请求编号。".into());
        }
        if self.pending.is_some()
            || !req.confirm
            || !(rpc.is_string() || rpc.is_i64())
            || self.seen.len() >= 512
            || rpc.as_str().is_some_and(|id| id.len() > 512)
            || !self.seen.insert(rpc.clone())
        {
            return Ok(false);
        }
        let p = &msg["params"];
        let call = &p["toolCall"];
        let Some(item) = call["toolCallId"].as_str() else {
            return Ok(false);
        };
        let Some(tool) = self.calls.get_mut(item) else {
            return Ok(false);
        };
        let Some((once, reject)) = options(&p["options"]) else {
            return Ok(false);
        };
        let Some((path, old, new)) = proposal(cwd, call, tool) else {
            return Ok(false);
        };
        let token = format!("{turn}/approval/{}", self.seen.len());
        tool.patch = preview(&old, &new);
        tool.proposed = Some(new);
        tool.target = path.to_string_lossy().into_owned();
        req.flush_text()?;
        tool.emit(req, item, cwd, String::new())?;
        req.send(
            "approval",
            &token,
            "",
            None,
            Some(ApprovalInfo {
                item_id: item.into(),
                title: "修改文件".into(),
                target: tool.target.clone(),
                cwd: cwd.into(),
                reason: String::new(),
                choices: vec!["deny".into(), "allow".into()],
            }),
        )?;
        self.pending = Some(Pending {
            rpc: rpc.clone(),
            token,
            item: item.into(),
            path,
            old,
            once,
            reject,
        });
        Ok(true)
    }

    pub(super) fn waiting(&self) -> bool {
        self.pending.is_some()
    }

    pub(super) async fn answer(
        &mut self,
        conn: &mut Connection,
        req: &Request,
        cwd: &str,
        answer: Option<Answer>,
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
            || (req.confirm
                && !req.cancellation_pending()
                && tool.state == "running"
                && tool.target == p.path.to_string_lossy()
                && req
                    .dispatch
                    .as_ref()
                    .is_some_and(|d| crate::projects::verify(cwd, &d.identity).is_ok())
                && unchanged(&p.path, &p.old));
        let outcome = match choice {
            "allow" if valid => json!({"outcome":"selected","optionId":p.once}),
            "deny" => json!({"outcome":"selected","optionId":p.reject}),
            _ => json!({"outcome":"cancelled"}),
        };
        conn.write(json!({"jsonrpc":"2.0","id":p.rpc,"result":{"outcome":outcome}}))
            .await?;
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
    #[test]
    fn acp_pins_wire_options_and_approved_edits() {
        for (allow, deny) in [
            ("always", "reject"),
            ("always", "once"),
            ("reject", "once"),
            ("once", "always"),
        ] {
            assert!(options(&json!([{"kind":"allow_once","optionId":allow},{"kind":"reject_once","optionId":deny}])).is_none());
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
        std::os::unix::fs::symlink(&alias, &path).unwrap();
        assert!(!check(&call));
        fs::remove_dir_all(root).unwrap();
        assert!(options(&json!([{"kind":"allow_always","optionId":"a"},{"kind":"reject_once","optionId":"d"}])).is_none());
        assert!(
            options(
                &json!([{"kind":"allow_once","optionId":"a"},{"kind":"reject_once","optionId":"a"}])
            )
            .is_none()
        );
    }
}
