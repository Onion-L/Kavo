use super::Result;
use crate::store::Transcript;
use serde_json::Value;

const CONFLICT: &str = "OpenCode 回放与本地记录不一致，已停止恢复，请核对原线程。";

pub(super) struct Replay<'a> {
    thread: &'a str,
    expected: Transcript,
    offset: usize,
}

impl<'a> Replay<'a> {
    pub(super) fn new(thread: &'a str, expected: Transcript) -> Self {
        Self {
            thread,
            expected,
            offset: 0,
        }
    }

    pub(super) fn observe(&mut self, msg: &Value) -> Result<()> {
        let params = &msg["params"];
        if msg["method"] != "session/update" || params["sessionId"] != self.thread {
            return Ok(());
        }
        let update = &params["update"];
        let id = match update["sessionUpdate"].as_str() {
            Some("agent_message_chunk") => Some(update["messageId"].as_str().ok_or(CONFLICT)?),
            Some("user_message_chunk") => None,
            _ => return Ok(()),
        };
        let (expected, body) = self.expected.front().ok_or(CONFLICT)?;
        let chunk = update["content"]["text"].as_str().ok_or(CONFLICT)?;
        if id != expected.as_deref()
            || update["content"]["type"] != "text"
            || !body[self.offset..].starts_with(chunk)
        {
            return Err(CONFLICT.into());
        }
        self.offset += chunk.len();
        if self.offset == body.len() {
            self.expected.pop_front();
            self.offset = 0;
        }
        Ok(())
    }

    pub(super) fn finish(self) -> Result<()> {
        if self.expected.is_empty() {
            Ok(())
        } else {
            Err(CONFLICT.into())
        }
    }
}

#[cfg(all(test, unix))]
#[tokio::test]
async fn load_only_checks_the_full_transcript_and_never_answers_old_approvals() {
    let home = std::env::temp_dir().join(format!("kavo replay {}", std::process::id()));
    std::fs::create_dir(&home).unwrap();
    std::fs::write(home.join("load-only"), "").unwrap();
    let exe =
        super::executable(concat!(env!("CARGO_MANIFEST_DIR"), "/../../tests/acp.py")).unwrap();
    let cwd = home.to_str().unwrap();
    for (sid, expected) in [
        ("ok", true),
        ("wrong-text", false),
        ("wrong-id", false),
        ("partial", false),
        ("missing", false),
        ("extra", false),
    ] {
        let mut conn = super::Connection::start(&exe, &home, cwd, crate::Mode::ReadOnly)
            .await
            .unwrap();
        let history = Transcript::from([
            (None, "问题".into()),
            (Some("native".into()), "答复".into()),
        ]);
        let result = conn.session(cwd, sid, Some(history)).await;
        assert_eq!(result.is_ok(), expected, "{sid}: {result:?}");
        conn.close().await;
    }
    std::fs::remove_dir_all(home).unwrap();
}
