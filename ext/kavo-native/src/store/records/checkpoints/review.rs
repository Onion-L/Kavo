// Immutable review data is independent of rollback eligibility. A later
// writer may invalidate a checkpoint, but cannot change what the user saw.
use super::*;
use rusqlite::OptionalExtension;
use serde_json::{Value, json};

const FILE_LIMIT: usize = 128;
const SIDE_LIMIT: usize = 256 << 10;
const TEXT_LIMIT: usize = 1 << 20;

#[derive(Default)]
struct Review {
    files: Vec<Value>,
    omitted: usize,
    text_bytes: usize,
}

impl Review {
    fn push(&mut self, path: &str, mode: Option<u32>, before: &[u8], file: Option<&File>) {
        if self.files.len() >= FILE_LIMIT {
            self.omitted += 1;
            return;
        }
        let after = file.map_or(&[][..], |f| f.bytes.as_slice());
        let mut row = json!({"path": path, "oldMode": mode, "newMode": file.map(|f| f.mode)});
        if before.len().max(after.len()) > SIDE_LIMIT {
            row["reason"] = json!("large");
        } else if self.text_bytes + before.len() + after.len() > TEXT_LIMIT {
            row["reason"] = json!("limit");
        } else if let (Ok(old), Ok(new)) = (std::str::from_utf8(before), std::str::from_utf8(after))
            && !old.contains('\0')
            && !new.contains('\0')
        {
            self.text_bytes += before.len() + after.len();
            row["before"] = json!(old);
            row["after"] = json!(new);
        } else {
            row["reason"] = json!("binary");
        }
        self.files.push(row);
    }
}

fn compare(db: &Connection, project: &Project, session: &str, key: &str) -> StoreResult<String> {
    let (version, count) = stored(db, session, key)?;
    let root = verify(&project.path, &project.identity).map_err(|_| StoreError::Checkpoint)?;
    let current = revision(&root)?;
    // A new commit or a changed index is allowed on the same branch.
    if version.lines().nth(1) != current.lines().nth(1) || count > MAX_FILES {
        return Err(StoreError::Checkpoint);
    }
    let mut after = tree(&root)?;
    if revision(&root)? != current {
        return Err(StoreError::Checkpoint);
    }

    // Stream the old blobs instead of materializing a second full worktree.
    let mut review = Review::default();
    let mut stmt = db.prepare(
        "SELECT path, mode, hash, data FROM file_versions JOIN file_bytes USING(hash)
        WHERE session=?1 AND turn=?2 ORDER BY path",
    )?;
    let mut rows = stmt.query([session, key])?;
    let mut seen = 0;
    let mut ignore_changed = false;
    while let Some(row) = rows.next()? {
        seen += 1;
        let path: String = row.get(0)?;
        let mode: u32 = row.get(1)?;
        let old = row
            .get_ref(3)?
            .as_blob()
            .map_err(|_| StoreError::Checkpoint)?;
        let file = after.remove(&path);
        if file
            .as_ref()
            .is_some_and(|f| f.mode == mode && f.bytes == old)
        {
            continue;
        }
        if seen > count
            || mode > 0o777
            || old.len() as u64 > MAX_BYTES
            || Sha256::digest(old).as_slice()
                != row
                    .get_ref(2)?
                    .as_blob()
                    .map_err(|_| StoreError::Checkpoint)?
        {
            return Err(StoreError::Checkpoint);
        }
        // A now-ignored file at the old path is not a deletion.
        if file.is_none() && checked_path(&root, &path)?.try_exists()? {
            return Err(StoreError::Checkpoint);
        }
        ignore_changed |= Path::new(&path).ends_with(".gitignore");
        review.push(&path, Some(mode), old, file.as_ref());
    }
    if seen != count
        || (!after.is_empty()
            && (ignore_changed
                || after
                    .keys()
                    .any(|path| Path::new(path).ends_with(".gitignore"))))
    {
        return Err(StoreError::Checkpoint);
    }
    for (path, file) in after {
        review.push(&path, None, &[], Some(&file));
    }
    Ok(json!({"files": review.files, "omitted": review.omitted}).to_string())
}

// Invoked only while consuming the matching dispatch receipt. A missing
// checkpoint or an unsafe tree must never prevent a result from settling.
pub(in crate::store::records) fn capture_review(
    tx: &Transaction<'_>,
    old: &Snapshot,
    session: &Session,
    turn: &Turn,
) -> StoreResult<()> {
    if turn.request.mode == Mode::ReadOnly
        || !matches!(
            turn.status,
            Status::Completed | Status::Interrupted | Status::Failed
        )
    {
        return Ok(());
    }
    let Some(project) = old
        .projects
        .iter()
        .find(|p| p.id == session.project_id && !p.removed)
    else {
        return Ok(());
    };
    let Ok(data) = compare(tx, project, &session.id, &turn.key) else {
        return Ok(());
    };
    tx.execute_batch("SAVEPOINT capture_review")?;
    if tx
        .execute_batch(
            "CREATE TABLE IF NOT EXISTS turn_diffs (
        session TEXT, turn TEXT, data TEXT NOT NULL, PRIMARY KEY(session,turn))",
        )
        .and_then(|()| {
            tx.execute(
                "INSERT INTO turn_diffs VALUES (?1, ?2, ?3)",
                params![session.id, turn.key, data],
            )
        })
        .is_err()
    {
        tx.execute_batch("ROLLBACK TO capture_review")?;
    }
    tx.execute_batch("RELEASE capture_review")?;
    Ok(())
}

pub(in crate::store) fn turn_diff(
    db: &Connection,
    session: &str,
    key: &str,
) -> StoreResult<String> {
    if !db.table_exists(None, "turn_diffs")? {
        return Ok("null".into());
    }
    Ok(db
        .query_row(
            "SELECT data FROM turn_diffs WHERE session=?1 AND turn=?2",
            [session, key],
            |row| row.get(0),
        )
        .optional()?
        .unwrap_or_else(|| "null".into()))
}
