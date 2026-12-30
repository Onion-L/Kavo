use super::{INVALID, Mode, Pipe, Request, Result, START, Value, timeout};
use crate::{
    codex::ApprovalInfo,
    projects::edits::{absent, preview, unchanged},
};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};

const SOURCE: &str = include_str!("approval.mjs");
const LIMIT: usize = 65536;

pub(super) fn extension() -> Result<PathBuf> {
    use base64::prelude::*;
    use sha2::{Digest, Sha256};
    let dir = crate::store::data_directory()?.join("pi");
    fs::create_dir_all(&dir).map_err(|_| INVALID)?;
    let path = dir.join(format!(
        "approval-{}.mjs",
        BASE64_URL_SAFE_NO_PAD.encode(Sha256::digest(SOURCE))
    ));
    if !path.exists() {
        let mut file = fs::File::create_new(&path).map_err(|_| INVALID)?;
        file.write_all(SOURCE.as_bytes()).map_err(|_| INVALID)?;
    }
    if path.is_symlink() || fs::read(&path).map_err(|_| INVALID)? != SOURCE.as_bytes() {
        return Err("Pi 审批扩展已变更，已停止启动。".into());
    }
    Ok(path)
}

pub(super) async fn ready(pipe: &mut Pipe) -> Result<()> {
    let msg = timeout(START, pipe.read()).await.map_err(|_| INVALID)??;
    if msg["type"] != "extension_ui_request"
        || msg["method"] != "setStatus"
        || msg["statusKey"] != "kavo-gate"
        || msg["statusText"] != "ready"
    {
        return Err("Pi 审批扩展未就绪，本轮未发送。".into());
    }
    Ok(())
}

struct Proposal {
    target: String,
    file: Option<(PathBuf, Option<String>)>,
    detail: String,
}

impl Proposal {
    fn parse(cwd: &str, data: &Value) -> Option<Self> {
        if data["cwd"] != cwd {
            return None;
        }
        let args = &data["input"];
        let name = data["toolName"].as_str()?;
        if name == "bash" {
            let command = args["command"].as_str()?;
            if command.trim().is_empty()
                || command.len() > LIMIT
                || command
                    .chars()
                    .any(|c| c.is_control() && !matches!(c, '\n' | '\t'))
                || args
                    .as_object()?
                    .keys()
                    .any(|k| !matches!(k.as_str(), "command" | "timeout"))
            {
                return None;
            }
            return Some(Self {
                target: command.to_owned(),
                file: None,
                detail: String::new(),
            });
        }
        let raw = args["path"].as_str()?;
        let path = Path::new(cwd).join(raw);
        if raw.is_empty()
            || raw.starts_with(['~', '@'])
            || raw.starts_with("file://")
            || raw
                .chars()
                .any(|c| c.is_control() || (c != ' ' && c.is_whitespace()))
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
            let body = fs::read_to_string(&path).ok()?;
            if body.contains('\0') || !unchanged(&path, &body) {
                return None;
            }
            Some(body)
        };
        let new = match name {
            "write" => args["content"].as_str()?.to_owned(),
            "edit" => {
                let before = old.as_deref()?;
                let edits = match args.get("edits") {
                    Some(v) if args.get("oldText").is_none() && args.get("newText").is_none() => {
                        v.as_array()?.as_slice()
                    }
                    None => std::slice::from_ref(args),
                    _ => return None,
                };
                if edits.is_empty() || edits.len() > 64 {
                    return None;
                }
                let mut replacements = Vec::new();
                for edit in edits {
                    let find = edit["oldText"].as_str()?;
                    let start = before.find(find)?;
                    if find.is_empty() || before.rfind(find)? != start {
                        return None;
                    }
                    replacements.push((start, start + find.len(), edit["newText"].as_str()?));
                }
                replacements.sort_unstable();
                let mut body = String::new();
                let mut end = 0;
                for (start, next, text) in replacements {
                    body.push_str(before.get(end..start)?);
                    body.push_str(text);
                    end = next;
                }
                body.push_str(&before[end..]);
                body
            }
            _ => return None,
        };
        let before = old.as_deref().unwrap_or("");
        if new.contains('\0') || new.len() + before.len() > LIMIT || new == before {
            return None;
        }
        Some(Self {
            target: path.to_str()?.to_owned(),
            detail: preview(before, &new),
            file: Some((path, old)),
        })
    }

    fn valid(&self, req: &Request, cwd: &str) -> bool {
        req.dispatch
            .as_ref()
            .is_some_and(|d| crate::projects::verify(cwd, &d.identity).is_ok())
            && self.file.as_ref().is_none_or(|(path, old)| {
                old.as_ref()
                    .map_or_else(|| absent(path), |s| unchanged(path, s))
            })
    }
}

pub(super) async fn confirm(
    req: &mut Request,
    cwd: &str,
    msg: &Value,
    turn: &str,
    ordinal: usize,
    targets: &mut super::ToolTargets,
) -> Result<Option<bool>> {
    if !req.mode.asks() || msg["method"] != "confirm" || msg["title"] != "Kavo" {
        return Ok(Some(false));
    }
    let Some(data) = msg["message"]
        .as_str()
        .filter(|s| s.len() <= 131072)
        .and_then(|s| serde_json::from_str::<Value>(s).ok())
    else {
        return Ok(Some(false));
    };
    let Some(item) = data["toolCallId"]
        .as_str()
        .filter(|s| !s.is_empty() && s.len() <= 512)
    else {
        return Ok(Some(false));
    };
    let Some(invocation) = targets.0.get_mut(item) else {
        return Ok(Some(false));
    };
    if invocation.name != data["toolName"]
        || invocation.approval.take().as_ref() != Some(&data["input"])
    {
        return Ok(Some(false));
    }
    let Some(proposal) = Proposal::parse(cwd, &data) else {
        return Ok(Some(false));
    };
    if req.mode == Mode::AutoEdit && proposal.file.is_some() {
        return Ok(Some(
            proposal.valid(req, cwd) && !req.cancellation_pending(),
        ));
    }
    let token = format!("{turn}/pi/{ordinal}");
    req.flush_text()?;
    req.send(
        "approval",
        &token,
        "",
        None,
        Some(ApprovalInfo {
            item_id: item.into(),
            title: if proposal.file.is_some() {
                "修改文件"
            } else {
                "执行命令"
            }
            .into(),
            target: proposal.target.clone(),
            cwd: cwd.to_owned(),
            reason: proposal.detail.clone(),
            choices: vec!["deny".into(), "allow".into()],
        }),
    )?;
    let answer = loop {
        tokio::select! {
            biased;
            _=req.cancelled.recv()=>break None,
            answer=req.answers.recv()=>match answer {
                None=>break None,
                Some(a) if a.id==token=>break Some(a.choice=="allow"&&proposal.valid(req,cwd)&&!req.cancellation_pending()),
                _=>continue,
            }
        }
    };
    req.emit(
        "resolved",
        &token,
        match answer {
            Some(true) => "allow",
            Some(false) => "deny",
            None => "cancel",
        },
    )?;
    Ok(answer)
}

#[cfg(test)]
#[test]
fn pi_preview_rejects_ambiguous_paths_and_edits() {
    use serde_json::json;
    let dir = std::env::temp_dir()
        .canonicalize()
        .unwrap()
        .join(format!("pi-preview-{}", std::process::id()));
    fs::create_dir(&dir).unwrap();
    let cwd = dir.to_str().unwrap();
    let write = |path: &str| {
        Proposal::parse(
            cwd,
            &json!({"cwd":cwd,"toolName":"write","input":{"path":path,"content":"abc"}}),
        )
    };
    assert!(write("new.txt").is_some());
    for path in [
        "../new.txt",
        "~/new.txt",
        "@new.txt",
        "file:///tmp/new.txt",
        "new\u{a0}note.txt",
    ] {
        assert!(write(path).is_none());
    }
    fs::write(dir.join("note"), "a b a c").unwrap();
    let edit = |old: &str| {
        Proposal::parse(
            cwd,
            &json!({"cwd":cwd,"toolName":"edit","input":{"path":"note","edits":[{"oldText":old,"newText":"A"},{"oldText":"c","newText":"C"}]}}),
        )
    };
    assert!(edit("a").is_none());
    assert!(edit("a c").is_none());
    assert!(edit("b").unwrap().detail.contains("+a A a C"));
    fs::remove_dir_all(&dir).unwrap();
}
