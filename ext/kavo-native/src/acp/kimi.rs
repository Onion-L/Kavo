use serde_json::Value;
use std::{
    fs::{self, File},
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    time::Duration,
};

pub(super) struct Outcome {
    sessions: PathBuf,
    id: String,
    before: Option<(PathBuf, u64)>,
}

fn wire(sessions: &Path, id: &str) -> Option<PathBuf> {
    let mut paths = fs::read_dir(sessions)
        .ok()?
        .flatten()
        .map(|entry| entry.path().join(id).join("agents/main/wire.jsonl"))
        .filter(|path| path.is_file() && path.canonicalize().ok().as_ref() == Some(path));
    let path = paths.next()?;
    paths.next().is_none().then_some(path)
}

impl Outcome {
    pub(super) fn watch(id: &str) -> Option<Self> {
        if id.is_empty()
            || id.len() > 256
            || !id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
        {
            return None;
        }
        let sessions = std::env::home_dir()?.join(".kimi-code/sessions");
        let before = match wire(&sessions, id) {
            Some(path) => Some((path.clone(), path.metadata().ok()?.len())),
            None => None,
        };
        Some(Self {
            sessions,
            id: id.into(),
            before,
        })
    }

    pub(super) async fn failure(self) -> Option<&'static str> {
        let (path, offset) = match self.before {
            Some(pair) => pair,
            None => (wire(&self.sessions, &self.id)?, 0),
        };
        if path.canonicalize().ok()? != path {
            return None;
        }
        let mut file = File::open(path).ok()?;
        let mut last = offset;
        for attempt in 0..=40 {
            if attempt > 0 {
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
            let size = file.metadata().ok()?.len();
            if size <= last {
                continue;
            }
            last = size;
            let start = offset.max(size.saturating_sub(1024 * 1024));
            file.seek(SeekFrom::Start(start)).ok()?;
            let mut buf = Vec::new();
            (&mut file).take(size - start).read_to_end(&mut buf).ok()?;
            if let Some(result) = outcome(&buf) {
                return result.err();
            }
        }
        None
    }
}

fn outcome(bytes: &[u8]) -> Option<Result<(), &'static str>> {
    bytes.rsplit(|b| *b == b'\n').find_map(|line| {
        let event: Value = serde_json::from_slice(line).ok()?;
        if event["type"] != "turn.ended" || event["agentId"] != "main" {
            return None;
        }
        if event["reason"].as_str()? != "failed" {
            return Some(Ok(()));
        }
        Some(Err(match event["error"]["code"].as_str() {
            Some("provider.rate_limit") => "Kimi Code 模型额度不足或限流，请稍后再试。",
            Some("provider.connection_error") => "Kimi Code 连接模型服务失败，请检查网络。",
            _ => "Kimi Code 本轮执行失败，请检查模型和登录状态。",
        }))
    })
}

#[cfg(test)]
#[test]
fn only_new_main_turns_determine_kimi_outcomes() {
    let failure=br#"{"type":"turn.ended","agentId":"main","reason":"failed","error":{"code":"provider.rate_limit","message":"hidden"}}
{"type":"turn.ended","agentId":"helper","reason":"done"}
"#;
    let done = br#"{"type":"turn.ended","agentId":"main","reason":"done"}"#;
    assert!(outcome(failure).unwrap().unwrap_err().contains("限流"));
    assert_eq!(outcome(&[failure.as_slice(), done].concat()), Some(Ok(())));
    assert!(Outcome::watch("../bad").is_none());
}

#[cfg(test)]
#[tokio::test]
async fn kimi_checks_only_appended_events_and_waits_for_late_failure() {
    use std::io::Write;
    let sessions = std::env::temp_dir()
        .canonicalize()
        .unwrap()
        .join(format!("kimi-wire-{}", std::process::id()));
    let dir = sessions.join("workspace/session/agents/main");
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("wire.jsonl");
    let mut file = File::create_new(&path).unwrap();
    writeln!(
        file,
        "{}",
        serde_json::json!({"type":"turn.ended","agentId":"main","reason":"done"})
    )
    .unwrap();
    let watch = Outcome {
        sessions: sessions.clone(),
        id: "session".into(),
        before: Some((path, file.metadata().unwrap().len())),
    };
    let append = async {
        tokio::time::sleep(Duration::from_millis(10)).await;
        writeln!(file,"{}",serde_json::json!({"type":"turn.ended","agentId":"main","reason":"failed","error":{"code":"provider.connection_error","message":"hidden"}})).unwrap();
    };
    let (error, ()) = tokio::join!(watch.failure(), append);
    assert_eq!(error, Some("Kimi Code 连接模型服务失败，请检查网络。"));
    fs::remove_dir_all(sessions).unwrap();
}
