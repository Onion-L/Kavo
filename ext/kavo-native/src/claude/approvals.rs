use super::{Connection, INVALID, Result};
use crate::{
    Mode,
    codex::{
        Answer, ApprovalInfo, BackgroundInfo, Interaction, Request, ToolInfo,
        interaction::{Question, parse_questions, valid_answers},
    },
    projects::edits::{absent, preview, unchanged},
};
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
};

const LIMIT: usize = 64 * 1024;

pub(super) struct Call {
    pub info: ToolInfo,
    input: Value,
    edit: Option<Edit>,
    authorized: bool,
}

struct Edit {
    path: PathBuf,
    before: Option<String>,
    after: String,
}

impl Edit {
    fn parse(cwd: &str, name: &str, input: &Value) -> Option<Self> {
        let file = input["file_path"].as_str()?;
        let path = PathBuf::from(file);
        let relative = path.strip_prefix(cwd).ok()?;
        if file.chars().any(char::is_control)
            || relative
                .components()
                .any(|part| !matches!(part, std::path::Component::Normal(_)))
        {
            return None;
        }
        let before = if absent(&path) {
            None
        } else {
            let meta = path.symlink_metadata().ok()?;
            if !meta.is_file() || meta.len() > LIMIT as u64 || path.canonicalize().ok()? != path {
                return None;
            }
            #[cfg(unix)]
            if std::os::unix::fs::MetadataExt::nlink(&meta) != 1 {
                return None;
            }
            let text = fs::read_to_string(&path).ok()?;
            if text.contains('\0') || text.len() > LIMIT {
                return None;
            }
            Some(text)
        };
        let after = match name {
            "Write" => input["content"].as_str()?.to_owned(),
            "Edit" => {
                let text = before.as_deref()?;
                let from = input["old_string"].as_str()?;
                let to = input["new_string"].as_str()?;
                let all = input
                    .get("replace_all")
                    .map_or(Some(false), Value::as_bool)?;
                if from.is_empty() {
                    return None;
                }
                let count = text.matches(from).count();
                if count == 0 || (!all && count != 1) || count.saturating_mul(to.len()) > LIMIT {
                    return None;
                }
                text.replace(from, to)
            }
            _ => return None,
        };
        if before.as_deref() == Some(&after)
            || after.contains('\0')
            || before.as_ref().map_or(0, String::len) + after.len() > LIMIT
        {
            return None;
        }
        Some(Self {
            path,
            before,
            after,
        })
    }

    fn valid(&self) -> bool {
        self.before
            .as_ref()
            .map_or_else(|| absent(&self.path), |old| unchanged(&self.path, old))
    }
}

impl Call {
    pub(super) fn new(cwd: &str, name: &str, mut input: Value) -> Self {
        let (action, target) = match name {
            "Edit" | "Write" => {
                if let Some(file) = input["file_path"].as_str() {
                    // The CLI expands relative file names in its control request.
                    input["file_path"] = json!(Path::new(cwd).join(file));
                }
                ("Patch", input["file_path"].as_str())
            }
            "Bash" => ("Run", input["command"].as_str()),
            "Read" => ("Read", input["file_path"].as_str()),
            "Glob" | "Grep" => ("Search", input["pattern"].as_str()),
            "TodoWrite" => ("Tool", Some("TodoWrite")),
            _ => ("Tool", None),
        };
        // The launch of a background command is confirmed by its tool result,
        // which names the CLI task; the task's own events then report its end.
        let background = (name == "Bash" && input["run_in_background"] == true).then(|| {
            BackgroundInfo {
                description: input["description"].as_str().map(str::to_owned),
                ..Default::default()
            }
        });
        let info = ToolInfo {
            action: action.into(),
            target: target.unwrap_or(name).into(),
            invocation: name.into(),
            cwd: cwd.into(),
            output: if name == "TodoWrite" {
                input.to_string()
            } else {
                String::new()
            },
            state: "running".into(),
            exit_code: None,
            background,
        };
        Self {
            info,
            input,
            edit: None,
            authorized: false,
        }
    }

    pub(super) fn emit(&self, req: &Request, key: &str) -> Result<()> {
        req.send("tool", key, "", Some(self.info.clone()), None)
    }

    fn prepare(&mut self, request: &Value) -> Option<&'static str> {
        if request["input"] != self.input || request["tool_name"] != self.info.invocation {
            return None;
        }
        let fields = self.input.as_object()?;
        let permitted = |names: &[&str]| fields.keys().all(|k| names.contains(&k.as_str()));
        let name = self.info.invocation.as_str();
        match name {
            "Bash" if permitted(&["command", "timeout", "description", "run_in_background"]) => {
                let command = self.input["command"].as_str()?;
                if command.trim().is_empty()
                    || command.len() > LIMIT
                    || command.chars().any(|c| c.is_control() && !matches!(c, '\n' | '\t'))
                    || self.input.get("description").is_some_and(|d| !d.is_string())
                    || self
                        .input
                        .get("run_in_background")
                        .is_some_and(|b| !b.is_boolean())
                    || (self.input["run_in_background"] == true
                        && self.info.background.is_none())
                {
                    return None;
                }
                self.info.invocation = command.to_owned();
                Some(if self.info.background.is_some() {
                    "后台执行命令"
                } else {
                    "执行命令"
                })
            }
            "Edit" | "Write" => {
                let keys: &[&str] = if name == "Write" {
                    &["file_path", "content"]
                } else {
                    &["file_path", "old_string", "new_string", "replace_all"]
                };
                if !permitted(keys) {
                    return None;
                }
                let edit = Edit::parse(&self.info.cwd, name, &self.input)?;
                self.info.invocation = preview(edit.before.as_deref().unwrap_or(""), &edit.after);
                let create = edit.before.is_none();
                self.edit = Some(edit);
                Some(if create {
                    "新建文件"
                } else {
                    "修改文件"
                })
            }
            _ => None,
        }
    }

    pub(super) fn verify_result(&self) -> Result<()> {
        if matches!(self.info.action.as_str(), "Run" | "Patch")
            && (!self.authorized
                || self
                    .edit
                    .as_ref()
                    .is_some_and(|e| !unchanged(&e.path, &e.after)))
        {
            return Err("Claude Code 工具结果与已确认的操作不一致，请核对原线程与文件。".into());
        }
        Ok(())
    }
}

struct Pending {
    rpc: String,
    item: String,
    questions: Option<Vec<Question>>,
}

// The SDK indexes answers by exact question text. Never accept a pre-filled
// answer or use this branch for an arbitrary can_use_tool control frame.
fn ask_user(call: &Call, request: &Value) -> Option<Vec<Question>> {
    if call.info.invocation != "AskUserQuestion"
        || request["tool_name"] != "AskUserQuestion"
        || request["input"] != call.input
        || call.input.get("answers").is_some()
    {
        return None;
    }
    let mut raw = call.input["questions"].clone();
    for q in raw.as_array_mut()? {
        let id = q["question"].as_str()?.to_owned();
        q["id"] = json!(id);
        q["isOther"] = json!(true);
        if let Some(choices) = q["options"].as_array_mut() {
            for choice in choices {
                if let Some(preview) = choice.as_object_mut()?.remove("preview") {
                    let description = choice["description"].as_str().unwrap_or("");
                    choice["description"] = json!(format!("{description}\n{}", preview.as_str()?));
                }
            }
        }
    }
    parse_questions(&raw)
}

#[derive(Default)]
pub(super) struct Actions {
    pub calls: HashMap<String, Call>,
    pub seen: HashSet<String>,
    asked: HashSet<String>,
    pending: HashMap<String, Pending>,
}

impl Actions {
    pub fn waiting(&self) -> bool {
        !self.pending.is_empty()
    }

    pub async fn request(
        &mut self,
        conn: &mut Connection,
        req: &mut Request,
        msg: &Value,
        turn: &str,
    ) -> Result<()> {
        let request = &msg["request"];
        let rpc = msg["request_id"]
            .as_str()
            .filter(|s| !s.is_empty() && s.len() <= 512 && !matches!(*s, "stop" | "init"))
            .ok_or(INVALID)?;
        if (req.mode != Mode::Confirm && request["tool_name"] != "AskUserQuestion")
            || request["subtype"] != "can_use_tool"
            || self.seen.len() >= 512
            || !self.seen.insert(rpc.to_owned())
        {
            return Err(INVALID.into());
        }
        let item = request["tool_use_id"].as_str().ok_or(INVALID)?;
        if !self.asked.insert(item.to_owned()) {
            return Err(INVALID.into());
        }
        let call = self.calls.get_mut(item).ok_or(INVALID)?;
        if let Some(questions) = ask_user(call, request) {
            let token = format!("{turn}/question/{}", self.seen.len());
            req.flush_text()?;
            req.emit(
                "question",
                &token,
                &serde_json::to_string(&questions).map_err(|_| INVALID)?,
            )?;
            self.pending.insert(
                token,
                Pending {
                    rpc: rpc.into(),
                    item: item.into(),
                    questions: Some(questions),
                },
            );
            return Ok(());
        }
        let Some(title) = call.prepare(request) else {
            return conn
                .reply(rpc, None, "Kavo 无法核对这次操作，已拒绝。")
                .await;
        };
        let token = format!("{turn}/approval/{}", self.seen.len());
        req.flush_text()?;
        call.emit(req, item)?;
        req.send(
            "approval",
            &token,
            "",
            None,
            Some(ApprovalInfo {
                item_id: item.into(),
                title: title.into(),
                target: call.info.target.clone(),
                cwd: call.info.cwd.clone(),
                reason: if title == "执行命令" {
                    "命令以当前用户身份运行，可访问项目外文件和网络。".into()
                } else if title == "后台执行命令" {
                    "命令在后台运行，本轮结束后仍会继续；对话的停止不会结束它。".into()
                } else {
                    String::new()
                },
                choices: vec!["deny".into(), "allow".into()],
            }),
        )?;
        self.pending.insert(
            token,
            Pending {
                rpc: rpc.to_owned(),
                item: item.to_owned(),
                questions: None,
            },
        );
        Ok(())
    }

    pub fn cancel(&mut self, req: &Request, rpc: &str) -> Result<()> {
        if let Some((token, _)) = self.pending.iter().find(|(_, p)| p.rpc == rpc) {
            req.emit("resolved", token, "cancel")?;
            self.pending.remove(&token.clone());
        }
        Ok(())
    }

    pub fn finish_question(&mut self, req: &Request, item: &str) -> Result<()> {
        if let Some((token, _)) = self
            .pending
            .iter()
            .find(|(_, p)| p.item == item && p.questions.is_some())
        {
            req.emit("resolved", token, "cancel")?;
            self.pending.remove(&token.clone());
        }
        Ok(())
    }

    pub async fn respond(
        &mut self,
        conn: &mut Connection,
        req: &Request,
        reply: Interaction,
    ) -> Result<()> {
        let Interaction::Respond { id, answers } = reply else {
            return Ok(());
        };
        let Some(p) = self.pending.get(&id) else {
            return Ok(());
        };
        let Some(fields) = &p.questions else {
            return Ok(());
        };
        if req.cancellation_pending() {
            return Ok(());
        }
        if answers.is_empty() {
            conn.reply(&p.rpc, None, "User skipped this question.")
                .await?;
        } else {
            if !valid_answers(fields, &answers) {
                return req.emit("answerRejected", &id, "");
            }
            let call = self.calls.get(&p.item).ok_or(INVALID)?;
            let mut updated = json!({"questions":call.input["questions"],"answers":{}});
            for (field, selected) in fields.iter().zip(answers) {
                updated["answers"][&field.id] = json!(selected.join(", "));
            }
            conn.reply(&p.rpc, Some(&updated), "").await?;
        }
        self.pending.remove(&id);
        req.emit("resolved", &id, "")
    }

    pub async fn answer(
        &mut self,
        conn: &mut Connection,
        req: &Request,
        cwd: &str,
        a: Answer,
    ) -> Result<()> {
        if !matches!(a.choice.as_str(), "allow" | "deny")
            || self
                .pending
                .get(&a.id)
                .is_some_and(|p| p.questions.is_some())
        {
            return Ok(());
        }
        let Some(p) = self.pending.remove(&a.id) else {
            return Ok(());
        };
        let call = self.calls.get_mut(&p.item).ok_or(INVALID)?;
        let allow = a.choice == "allow";
        let valid = !allow
            || (req.mode == Mode::Confirm
                && !req.cancellation_pending()
                && req
                    .dispatch
                    .as_ref()
                    .is_some_and(|d| crate::projects::verify(cwd, &d.identity).is_ok())
                && call.edit.as_ref().is_none_or(Edit::valid));
        let grant = allow && valid;
        conn.reply(&p.rpc, grant.then_some(&call.input), "Permission denied")
            .await?;
        call.authorized = grant;
        req.emit("resolved", &a.id, if valid { &a.choice } else { "cancel" })?;
        if !valid {
            return Err("审批期间项目或文件已变化，已取消授权，请核对。".into());
        }
        Ok(())
    }
}

impl Connection {
    async fn reply(&mut self, rpc: &str, input: Option<&Value>, reason: &str) -> Result<()> {
        let decision = match input {
            Some(input) => json!({"behavior":"allow","updatedInput":input}),
            None => json!({"behavior":"deny","message":reason}),
        };
        let mut bytes = serde_json::to_vec(&json!({"type":"control_response","response":{
            "request_id":rpc,"subtype":"success","response":decision
        }}))
        .map_err(|_| INVALID)?;
        bytes.push(b'\n');
        self.write(&bytes).await
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[test]
    fn claude_questions_require_the_original_tool_and_input() {
        let input = json!({"questions":[{"question":"Which?", "options":[{"label":"A"}]}]});
        let call = Call::new("/", "AskUserQuestion", input.clone());
        let mut req = json!({"tool_name":"AskUserQuestion","input":input});
        assert!(ask_user(&call, &req).is_some());
        assert!(ask_user(&Call::new("/", "Bash", input.clone()), &req).is_none());
        req["tool_name"] = json!("Bash");
        assert!(ask_user(&call, &req).is_none());
        req["tool_name"] = json!("AskUserQuestion");
        req["input"]["questions"][0]["question"] = json!("Other?");
        assert!(ask_user(&call, &req).is_none());
        req["input"]["answers"] = json!({"Other?":"A"});
        let prefilled = Call::new("/", "AskUserQuestion", req["input"].clone());
        assert!(ask_user(&prefilled, &req).is_none());
    }

    #[test]
    fn claude_previews_only_exact_project_edits_and_rechecks_both_versions() {
        let dir = std::env::temp_dir()
            .canonicalize()
            .unwrap()
            .join(format!("kavo-claude-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let cwd = dir.to_str().unwrap();
        let file = dir.join("file");
        let mut call = Call::new(
            cwd,
            "Write",
            json!({"file_path":"file","content":"one one"}),
        );
        let request = json!({"tool_name":"Write","input":{"file_path":file,"content":"one one"}});
        assert_eq!(call.prepare(&request), Some("新建文件"));
        assert!(call.edit.as_ref().unwrap().valid());
        assert!(call.info.invocation.contains("+one one"));
        fs::write(&file, "one one").unwrap();
        assert!(!call.edit.as_ref().unwrap().valid());
        assert!(call.verify_result().is_err());
        call.authorized = true;
        call.verify_result().unwrap();
        let mut edit = json!({"file_path":file,"old_string":"one","new_string":"two"});
        assert!(Edit::parse(cwd, "Edit", &edit).is_none());
        edit["replace_all"] = json!(true);
        let patch = Edit::parse(cwd, "Edit", &edit).unwrap();
        assert_eq!(patch.after, "two two");
        fs::write(&file, "stale").unwrap();
        assert!(!patch.valid());
        assert!(call.verify_result().is_err());
        std::os::unix::fs::symlink(&file, dir.join("link")).unwrap();
        fs::hard_link(&file, dir.join("hard")).unwrap();
        for path in ["../escape", "file", "link", "hard", "missing/new"] {
            assert!(
                Edit::parse(
                    cwd,
                    "Write",
                    &json!({"file_path":dir.join(path),"content":"x"})
                )
                .is_none()
            );
        }
        for content in ["\0".to_string(), "x".repeat(LIMIT + 1)] {
            assert!(
                Edit::parse(
                    cwd,
                    "Write",
                    &json!({"file_path":dir.join("new"),"content":content})
                )
                .is_none()
            );
        }
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn claude_rejects_substituted_commands_and_unsupported_options() {
        for input in [
            json!({"command":"pwd","run_in_background":"yes"}),
            json!({"command":"pwd","description":7}),
            json!({"command":"pwd","dangerouslyDisableSandbox":true}),
            json!({"command":"pwd\rhidden"}),
        ] {
            let mut call = Call::new("/tmp", "Bash", input.clone());
            assert!(
                call.prepare(&json!({"tool_name":"Bash","input":input}))
                    .is_none()
            );
        }
        let mut call = Call::new("/tmp", "Bash", json!({"command":"pwd"}));
        assert!(
            call.prepare(&json!({"tool_name":"Bash","input":{"command":"ls"}}))
                .is_none()
        );
        assert!(
            call.prepare(&json!({"tool_name":"Edit","input":{"command":"pwd"}}))
                .is_none()
        );
        assert_eq!(
            call.prepare(&json!({"tool_name":"Bash","input":{"command":"pwd"}})),
            Some("执行命令")
        );
        assert!(call.verify_result().is_err());
    }

    #[test]
    fn claude_permits_background_bash_and_names_it_in_the_approval() {
        let input = json!({"command":"sleep 8","description":"Background sleep test","run_in_background":true});
        let mut call = Call::new("/tmp", "Bash", input.clone());
        assert_eq!(
            call.info.background.as_ref().map(|b| b.description.as_deref()),
            Some(Some("Background sleep test"))
        );
        assert_eq!(call.info.state, "running");
        assert_eq!(
            call.prepare(&json!({"tool_name":"Bash","input":input})),
            Some("后台执行命令")
        );
        assert_eq!(call.info.invocation, "sleep 8");
        let mut plain = Call::new("/tmp", "Bash", json!({"command":"sleep 8","run_in_background":false}));
        assert!(plain.info.background.is_none());
        assert_eq!(
            plain.prepare(&json!({"tool_name":"Bash","input":{"command":"sleep 8","run_in_background":false}})),
            Some("执行命令")
        );
        let read = Call::new("/tmp", "Read", json!({"file_path":"README.md","run_in_background":true}));
        assert!(read.info.background.is_none());
    }
}
