use super::{Api, INVALID, Result, id};
use crate::{
    acp::tools::{Permission, Tools},
    codex::{
        Answer, Interaction, Request,
        interaction::{Question, parse_questions, valid_answers},
    },
    projects::edits::{absent, unchanged},
};
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    path::Path,
};

#[derive(Default)]
pub(super) struct Actions {
    tools: Tools,
    inputs: HashMap<String, (String, Value)>,
    requests: HashSet<String>,
    questions: HashMap<String, (String, Vec<Question>)>,
}

fn edit(input: &Value, meta: &Value, cwd: &str) -> Option<Value> {
    let path = Path::new(meta["filepath"].as_str()?);
    let requested = Path::new(cwd).join(input["filePath"].as_str()?);
    if path != requested || !path.starts_with(cwd) {
        return None;
    }
    let old = if absent(path) {
        String::new()
    } else {
        if path.canonicalize().ok()?.as_path() != path || path.metadata().ok()?.len() > 65536 {
            return None;
        }
        let old = std::fs::read_to_string(path).ok()?;
        if !unchanged(path, &old) {
            return None;
        }
        old
    };
    let new = if let Some(content) = input["content"].as_str() {
        content.to_owned()
    } else {
        let from = input["oldString"].as_str()?;
        let to = input["newString"].as_str()?;
        if from.is_empty() || !old.contains(from) {
            return None;
        }
        if input["replaceAll"] == true {
            old.replace(from, to)
        } else if old.matches(from).count() == 1 {
            old.replacen(from, to, 1)
        } else {
            return None;
        }
    };
    if let Some(diff) = meta["filediff"].as_object()
        && (diff.get("before")?.as_str()? != old || diff.get("after")?.as_str()? != new)
    {
        return None;
    }
    Some(
        json!({"rawInput":{"filepath":path},"locations":[{"path":path}],"content":[{"type":"diff","path":path,"oldText":old,"newText":new}]}),
    )
}

impl Actions {
    pub(super) fn waiting(&self) -> bool {
        self.tools.waiting() || !self.questions.is_empty()
    }

    pub(super) fn tool(&mut self, req: &mut Request, cwd: &str, part: &Value) -> Result<()> {
        let call = part["callID"]
            .as_str()
            .filter(|s| !s.is_empty() && s.len() <= 512)
            .ok_or(INVALID)?;
        let message = id(&part["messageID"])?;
        let state = &part["state"];
        let status = match state["status"].as_str() {
            Some("pending") => return Ok(()),
            Some("running") => "in_progress",
            Some("completed") => "completed",
            Some("error") => "failed",
            _ => return Err(INVALID.into()),
        };
        let kind = match part["tool"].as_str() {
            Some("edit" | "write") => "edit",
            Some("bash") => "execute",
            Some("read") => "read",
            Some("glob" | "grep") => "search",
            _ => "other",
        };
        let mut input = state["input"].clone();
        if kind == "execute" && input.get("workdir").is_none() && input.get("cwd").is_none() {
            input
                .as_object_mut()
                .ok_or(INVALID)?
                .insert("cwd".into(), json!(cwd));
        }
        let mut update = json!({"kind":kind,"title":state["title"],"toolCallId":call,"status":status,"rawInput":input});
        if let Some((owner, original)) = self.inputs.get(call)
            && (owner != message || original["kind"] != kind || original["rawInput"] != input)
        {
            return Err(INVALID.into());
        }
        if status == "in_progress" {
            self.inputs
                .insert(call.to_owned(), (message.to_owned(), update.clone()));
        } else {
            self.inputs.remove(call);
            let output = state["output"]
                .as_str()
                .or(state["error"].as_str())
                .unwrap_or("");
            update["content"] = json!([{"content":{"text":output}}]);
        }
        self.tools.update(req, cwd, &update)
    }

    fn approval(&self, p: &Value, cwd: &str) -> Option<Value> {
        let call = p["tool"]["callID"].as_str()?;
        let (message, update) = self.inputs.get(call)?;
        if p["tool"]["messageID"] != *message {
            return None;
        }
        let meta = &p["metadata"];
        let input = &update["rawInput"];
        let mut request = match (p["permission"].as_str()?, update["kind"].as_str()?) {
            ("edit", "edit") => edit(input, meta, cwd)?,
            ("bash", "execute") => {
                if meta.get("command").is_some_and(|v| *v != input["command"])
                    || meta
                        .get("cwd")
                        .is_some_and(|v| *v != input["cwd"] && *v != input["workdir"])
                {
                    return None;
                }
                json!({"rawInput":input})
            }
            _ => return None,
        };
        request["kind"] = update["kind"].clone();
        request["toolCallId"] = json!(call);
        request["status"] = json!("pending");
        Some(request)
    }

    fn questions(p: &Value) -> Option<Vec<Question>> {
        let raw = p["questions"]
            .as_array()?
            .iter()
            .enumerate()
            .map(|(i, q)| {
                json!({
                    "id":i.to_string(), "header":q["header"], "question":q["question"],
                    "multiSelect":q["multiple"]==true, "isSecret":q["isSecret"]==true,
                    "isOther":q["custom"]!=false, "options":q["options"]
                })
            })
            .collect();
        parse_questions(&Value::Array(raw))
    }

    pub(super) async fn ask(
        &mut self,
        ctx: &super::events::Turn<'_>,
        req: &mut Request,
        kind: &str,
        p: &Value,
        stopping: bool,
    ) -> Result<()> {
        let key = id(&p["id"])?;
        if self.requests.len() >= 512 || !self.requests.insert(key.to_owned()) {
            return Err(INVALID.into());
        }
        if kind == "permission.asked" {
            if !stopping
                && let Some(call) = self.approval(p, ctx.cwd)
                && self.tools.request(
                    req,
                    ctx.cwd,
                    Permission::Opencode {
                        id: &p["id"],
                        call: &call,
                    },
                    ctx.turn,
                    self.requests.len(),
                )?
            {
                return Ok(());
            }
            ctx.api
                .confirm(
                    &format!("/permission/{key}/reply"),
                    ctx.cwd,
                    &json!({"reply":"reject"}),
                )
                .await
        } else {
            if !stopping
                && self.questions.len() < 8
                && let Some(questions) = Self::questions(p)
            {
                let token = format!("{}/question/{}", ctx.turn, self.requests.len());
                req.flush_text()?;
                req.emit(
                    "question",
                    &token,
                    &serde_json::to_string(&questions).map_err(|_| INVALID)?,
                )?;
                self.questions.insert(token, (key.into(), questions));
                return Ok(());
            }
            ctx.api
                .confirm(&format!("/question/{key}/reject"), ctx.cwd, &Value::Null)
                .await
        }
    }

    pub(super) async fn decide(
        &mut self,
        api: &Api,
        cwd: &str,
        req: &Request,
        answer: Option<Answer>,
    ) -> Result<()> {
        self.tools
            .resolve(req, cwd, answer, |key, result| async move {
                let key = id(&key)?;
                let reply = if result.as_deref() == Some("once") {
                    "once"
                } else {
                    "reject"
                };
                api.confirm(
                    &format!("/permission/{key}/reply"),
                    cwd,
                    &json!({"reply":reply}),
                )
                .await
            })
            .await
    }

    pub(super) async fn respond(
        &mut self,
        api: &Api,
        cwd: &str,
        req: &Request,
        interaction: Interaction,
    ) -> Result<()> {
        let Interaction::Respond { id: token, answers } = interaction else {
            return Ok(());
        };
        let Some((key, questions)) = self.questions.get(&token) else {
            return Ok(());
        };
        if req.cancellation_pending() {
            return Ok(());
        }
        if answers.is_empty() {
            api.confirm(&format!("/question/{key}/reject"), cwd, &Value::Null)
                .await?;
        } else if valid_answers(questions, &answers) {
            api.confirm(
                &format!("/question/{key}/reply"),
                cwd,
                &json!({"answers":answers}),
            )
            .await?;
        } else {
            return req.emit("answerRejected", &token, "");
        }
        self.questions.remove(&token);
        req.emit("resolved", &token, "")
    }
}
