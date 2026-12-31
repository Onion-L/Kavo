use crate::store;

pub(crate) const DATABASE: &str = "threads.sqlite3";

const SUMMARY: &str =
    "SELECT id FROM message WHERE session_id = ?1 AND json_extract(data, '$.role') = 'assistant'
    AND json_type(data, '$.summary') = 'true'";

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
