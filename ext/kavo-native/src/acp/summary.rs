//! OpenCode 1.19.6 streams compaction text as ordinary ACP chunks. Its
//! assistant row is committed with summary=true before the first delta.
use super::Result;
use crate::{codex::Request, store};
use rusqlite::Connection;
use std::collections::HashSet;

pub(crate) const DATABASE: &str = "threads.sqlite3";

// Never classify by prose, token usage or the position of a reply.
const SUMMARY: &str = "SELECT id,
    json_extract(data, '$.finish') IS NOT NULL AND json_extract(data, '$.finish') != 'error'
    AND json_extract(data, '$.error') IS NULL
    FROM message WHERE session_id = ?1 AND json_extract(data, '$.role') = 'assistant'
    AND json_type(data, '$.summary') = 'true'";

// Older Kavo snapshots kept these as replies. Return just their identities
// for display, leaving the immutable transcript and replay checks untouched.
pub(crate) fn history<'a>(threads: impl Iterator<Item = &'a str>) -> Vec<(String, &'a str)> {
    let mut threads = threads.peekable();
    if threads.peek().is_none() {
        return vec![];
    }
    let Some(db) = store::opencode_messages() else {
        return vec![];
    };
    let Ok(mut query) = db.prepare(SUMMARY) else {
        return vec![];
    };
    let mut ids = Vec::new();
    for thread in threads {
        let Ok(rows) = query.query_map([thread], |row| row.get::<_, String>(0)) else {
            break;
        };
        for row in rows {
            let Ok(id) = row else { return ids };
            ids.push((id, thread));
        }
    }
    ids
}

pub(super) struct Filter<'a> {
    thread: &'a str,
    db: Option<Connection>,
    last: String,
    hidden: HashSet<String>,
    pending: bool,
}

impl<'a> Filter<'a> {
    pub(super) fn new(thread: &'a str) -> Self {
        Self {
            thread,
            db: None,
            last: String::new(),
            hidden: HashSet::new(),
            pending: false,
        }
    }

    // None means an ordinary message or unavailable metadata. In both cases
    // keep the reply. Only a completed summary can produce a timeline marker.
    fn summary(&self, id: &str) -> Option<bool> {
        self.db
            .as_ref()?
            .query_one(&format!("{SUMMARY} AND id = ?2"), [self.thread, id], |r| {
                r.get(1)
            })
            .ok()
    }

    pub(super) fn hide(&mut self, req: &mut Request, id: &str) -> Result<bool> {
        // /compact runs session.summarize only. Its end_turn is handled by
        // the normal manual completion path, even without a message ID.
        if req.compact() {
            return Ok(true);
        }
        if self.last != id {
            self.finish(req)?;
            self.last = id.to_owned();
            if self.db.is_none() && !id.is_empty() {
                self.db = store::opencode_messages();
            }
            self.pending =
                !id.is_empty() && self.summary(id).is_some() && self.hidden.insert(id.to_owned());
            if self.pending {
                req.flush_text()?;
                req.emit("compacting", id, "")?;
            }
        }
        Ok(self.hidden.contains(id))
    }

    pub(super) fn finish(&mut self, req: &Request) -> Result<()> {
        if self.pending && self.summary(&self.last) == Some(true) {
            req.emit("compacted", &self.last, "")?;
            self.pending = false;
        }
        Ok(())
    }
}
