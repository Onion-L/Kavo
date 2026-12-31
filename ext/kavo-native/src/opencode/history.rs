use super::{Api, INVALID, Result, STARTUP, id, read_json};
use crate::store::{ForkPoint, PriorTurns};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};

const MISMATCH: &str = "OpenCode 历史与本地记录不一致，请核对原线程。";

pub(super) fn text(message: &Value) -> String {
    message["parts"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|p| p["type"] == "text" && p["ignored"] != true && p["synthetic"] != true)
        .filter_map(|p| p["text"].as_str())
        .collect()
}

fn checked_session<'a>(s: &'a Value, cwd: &str) -> Result<&'a str> {
    if s["directory"] != cwd
        || !s["revert"].is_null()
        || s["permission"].as_array().is_some_and(|v| !v.is_empty())
        || (!s["permission"].is_null() && !s["permission"].is_array())
    {
        return Err("OpenCode 原会话目录或权限不匹配。".into());
    }
    id(&s["id"])
}

fn validate(messages: &[Value], prior: PriorTurns) -> Result<()> {
    let mut expected = HashMap::new();
    for replies in prior.into_values().flatten() {
        for (id, body) in replies {
            if expected.insert(id, body).is_some() {
                return Err(MISMATCH.into());
            }
        }
    }
    for message in messages {
        let info = &message["info"];
        if let Some(body) = expected.remove(id(&info["id"])?)
            && (info["role"] != "assistant" || text(message) != body)
        {
            return Err(MISMATCH.into());
        }
    }
    if !expected.is_empty() {
        return Err(MISMATCH.into());
    }
    Ok(())
}

fn message_ids(messages: &[Value]) -> Result<HashSet<String>> {
    messages
        .iter()
        .map(|m| id(&m["info"]["id"]).map(str::to_owned))
        .collect()
}

fn canonical(messages: &mut [Value]) -> Result<()> {
    let mut indices = HashMap::new();
    for (i, m) in messages.iter().enumerate() {
        indices.insert(id(&m["info"]["id"])?.to_owned(), i);
    }
    for m in messages {
        let info = m["info"].as_object_mut().ok_or(INVALID)?;
        info.remove("id");
        info.remove("sessionID");
        if let Some(parent) = info.get_mut("parentID") {
            *parent = json!(indices.get(id(parent)?).ok_or(MISMATCH)?);
        }
        for p in m["parts"].as_array_mut().ok_or(INVALID)? {
            let part = p.as_object_mut().ok_or(INVALID)?;
            for field in ["id", "sessionID", "messageID"] {
                part.remove(field);
            }
            if let Some(tail) = part.get_mut("tail_start_id") {
                *tail = json!(indices.get(id(tail)?).ok_or(MISMATCH)?);
            }
        }
    }
    Ok(())
}

pub(super) fn summary(messages: &[Value], before: &HashSet<String>) -> Result<()> {
    let [.., request, reply] = messages else {
        return Err(INVALID.into());
    };
    let info = &reply["info"];
    if request["info"]["role"] != "user"
        || before.contains(id(&request["info"]["id"])?)
        || !request["parts"].as_array().is_some_and(|a| {
            a.iter()
                .any(|p| p["type"] == "compaction" && p["auto"] == false)
        })
        || info["parentID"] != request["info"]["id"]
        || info["role"] != "assistant"
        || info["summary"] != true
        || before.contains(id(&info["id"])?)
        || !info["error"].is_null()
        || !info["time"]["completed"].is_u64()
        || info["finish"] != "stop"
        || text(reply).trim().is_empty()
    {
        return Err("OpenCode 未确认上下文压缩，请核对原线程。".into());
    }
    Ok(())
}

impl Api {
    pub(super) async fn messages(&self, cwd: &str, session: &str) -> Result<Vec<Value>> {
        let Value::Array(messages) = self
            .get(&format!("/session/{session}/message"), cwd)
            .await?
        else {
            return Err(INVALID.into());
        };
        let mut ids = HashSet::new();
        for m in &messages {
            if m["info"]["sessionID"] != session
                || !ids.insert(id(&m["info"]["id"])?)
                || !m["parts"].as_array().is_some_and(|a| {
                    a.iter()
                        .all(|p| p["sessionID"] == session && p["messageID"] == m["info"]["id"])
                })
            {
                return Err(MISMATCH.into());
            }
        }
        Ok(messages)
    }

    async fn original(&self, cwd: &str, session: &str) -> Result<Vec<Value>> {
        id(&json!(session))?;
        let s = self.get(&format!("/session/{session}"), cwd).await?;
        if checked_session(&s, cwd)? != session {
            return Err(MISMATCH.into());
        }
        self.messages(cwd, session).await
    }

    pub(super) async fn session(
        &self,
        cwd: &str,
        session: &str,
        (prior, fork): (PriorTurns, Option<ForkPoint>),
    ) -> Result<(String, HashSet<String>)> {
        if !session.is_empty() {
            let original = self.original(cwd, session).await?;
            validate(&original, prior)?;
            let status = self.get("/session/status", cwd).await?;
            if !status.is_object()
                || (!status[session].is_null() && status[session]["type"] != "idle")
            {
                return Err("OpenCode 原会话正在执行，已停止派发。".into());
            }
            return Ok((session.into(), message_ids(&original)?));
        }
        let Some(point) = fork else {
            let created =
                read_json(self.post("/session", cwd, &json!({})).timeout(STARTUP)).await?;
            return Ok((checked_session(&created, cwd)?.into(), HashSet::new()));
        };
        let origin = point.opencode.ok_or(INVALID)?;
        let mut messages = self.original(cwd, &point.thread).await?;
        let index = messages
            .iter()
            .position(|m| m["info"]["id"] == point.turn)
            .ok_or(MISMATCH)?;
        let last = &messages[index];
        if last["info"]["role"] != "assistant"
            || last["info"]["summary"] == true
            || !last["info"]["error"].is_null()
            || !last["info"]["time"]["completed"].is_u64()
            || text(last) != origin.answer
        {
            return Err(MISMATCH.into());
        }
        let body = messages
            .get(index + 1)
            .map_or_else(|| json!({}), |m| json!({"messageID":m["info"]["id"]}));
        let created = read_json(
            self.post(&format!("/session/{}/fork", point.thread), cwd, &body)
                .timeout(STARTUP),
        )
        .await?;
        let child = checked_session(&created, cwd)?;
        if child == point.thread {
            return Err(MISMATCH.into());
        }
        let mut copy = self.messages(cwd, child).await?;
        messages.truncate(index + 1);
        let previous = message_ids(&copy)?;
        canonical(&mut messages)?;
        canonical(&mut copy)?;
        if messages != copy {
            return Err("OpenCode 分叉内容与所选轮次不符，本轮未发送。".into());
        }
        Ok((child.into(), previous))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pair() -> Vec<Value> {
        vec![
            json!({"info":{"id":"u","role":"user"},"parts":[{"type":"compaction","auto":false}]}),
            json!({"info":{"id":"a","role":"assistant","parentID":"u","summary":true,"finish":"stop","time":{"completed":3}},"parts":[{"type":"text","text":"notes"}]}),
        ]
    }

    #[test]
    fn summarize_requires_a_new_complete_nonempty_summary_and_its_request() {
        let messages = pair();
        let empty = HashSet::new();
        assert!(summary(&messages, &empty).is_ok());
        for key in ["a", "u"] {
            assert!(summary(&messages, &HashSet::from([key.into()])).is_err());
        }
        for path in [
            "/0/parts/0/type",
            "/0/parts/0/auto",
            "/1/info/parentID",
            "/1/info/time/completed",
            "/1/info/finish",
            "/1/info/summary",
            "/1/parts/0/text",
        ] {
            let mut broken = json!(messages);
            *broken.pointer_mut(path).unwrap() = Value::Null;
            assert!(summary(broken.as_array().unwrap(), &empty).is_err());
        }
        let mut failed = messages;
        failed[1]["info"]["error"] = json!({"name":"UnknownError"});
        assert!(summary(&failed, &empty).is_err());
    }

    #[test]
    fn legacy_reply_must_still_belong_to_the_bound_session() {
        let mut original = pair();
        original[1]["info"]["summary"] = false.into();
        let prior = PriorTurns::from([(
            "old-acp-key".into(),
            Some(HashMap::from([("a".into(), "notes".into())])),
        )]);
        assert!(validate(&original, prior.clone()).is_ok());
        original[1]["info"]["summary"] = true.into();
        assert!(validate(&original, prior.clone()).is_ok());
        assert!(validate(&[], prior.clone()).is_err());
        original[1]["parts"][0]["text"] = json!("changed");
        assert!(validate(&original, prior.clone()).is_err());
        original[1]["parts"][0]["text"] = json!("notes");
        original[1]["info"]["id"] = json!("unrelated");
        assert!(validate(&original, prior).is_err());
    }

    #[test]
    fn fork_compares_regenerated_links_and_the_whole_retained_prefix() {
        let mut source = pair();
        let mut copy = source.clone();
        copy[0]["info"]["id"] = json!("other");
        copy[1]["info"]["parentID"] = json!("other");
        copy[1]["parts"][0]["id"] = json!("new-part");
        let mut stale = copy.clone();
        stale[1]["info"]["parentID"] = json!("u");
        assert!(canonical(&mut stale).is_err());
        canonical(&mut source).unwrap();
        canonical(&mut copy).unwrap();
        assert_eq!(source, copy);
        copy[0]["parts"][0]["type"] = json!("unexpected");
        assert_ne!(source, copy);
    }

    #[test]
    fn a_different_working_directory_or_session_grant_blocks_resume() {
        let mut s = json!({"id":"orig","directory":"/repo"});
        assert_eq!(checked_session(&s, "/repo").unwrap(), "orig");
        assert!(checked_session(&s, "/other").is_err());
        s["permission"] = json!([{"permission":"bash","action":"allow","pattern":"*"}]);
        assert!(checked_session(&s, "/repo").is_err());
    }
}
