use super::{MAX_REVISION, Snapshot, StoreError, StoreResult};
use rusqlite::{Connection, Transaction, TransactionBehavior};
use std::collections::HashMap;

pub(in crate::store) fn create(tx: &Transaction<'_>) -> StoreResult<()> {
    tx.execute_batch(
        "CREATE TABLE IF NOT EXISTS draft_text (
            session_id TEXT PRIMARY KEY,
            draft_id TEXT NOT NULL,
            revision INTEGER NOT NULL,
            text TEXT
        ) WITHOUT ROWID;",
    )?;
    Ok(())
}

impl Snapshot {
    pub(in crate::store) fn index_drafts(&self, tx: &Transaction<'_>) -> StoreResult<()> {
        self.update_drafts(tx, None)
    }

    pub(in crate::store) fn update_drafts(
        &self,
        tx: &Transaction<'_>,
        changed: Option<&std::collections::HashSet<String>>,
    ) -> StoreResult<()> {
        if let Some(ids) = changed {
            let mut delete = tx.prepare("DELETE FROM draft_text WHERE session_id=?1")?;
            for id in ids {
                delete.execute([id])?;
            }
        } else {
            tx.execute("DELETE FROM draft_text", [])?;
        }
        let mut insert = tx.prepare(
            "INSERT INTO draft_text (session_id, draft_id, revision) VALUES (?1, ?2, ?3)",
        )?;
        for s in &self.sessions {
            if s.draft.skills.is_empty() && changed.is_none_or(|ids| ids.contains(&s.id)) {
                insert.execute((&s.id, &s.draft.id, s.draft.revision as i64))?;
            }
        }
        Ok(())
    }

    pub(in crate::store) fn restore_drafts(&mut self, tx: &Transaction<'_>) -> StoreResult<()> {
        let mut stmt = tx.prepare(
            "SELECT session_id, draft_id, revision, text FROM draft_text WHERE text IS NOT NULL",
        )?;
        let mut rows = stmt.query([])?;
        let mut edits = HashMap::new();
        while let Some(row) = rows.next()? {
            let session: String = row.get(0)?;
            let id: String = row.get(1)?;
            let revision = row.get::<_, i64>(2)? as u64;
            let text: String = row.get(3)?;
            if edits.insert(session, (id, revision, text)).is_some() {
                return Err(StoreError::Incompatible);
            }
        }
        for session in &mut self.sessions {
            if edits.is_empty() {
                break;
            }
            let Some((id, revision, text)) = edits.remove(&session.id) else {
                continue;
            };
            let draft = &mut session.draft;
            if draft.id != id
                || !draft.skills.is_empty()
                || revision <= draft.revision
                || revision > MAX_REVISION
            {
                return Err(StoreError::Incompatible);
            }
            draft.revision = revision;
            draft.text = text;
        }
        if !edits.is_empty() {
            return Err(StoreError::Incompatible);
        }
        Ok(())
    }
}

pub(in crate::store) fn save(
    db: &mut Connection,
    session: &str,
    id: &str,
    revision: u64,
    draft_revision: u64,
    text: &str,
) -> StoreResult<()> {
    if !(1..=MAX_REVISION).contains(&revision) || !(1..=MAX_REVISION).contains(&draft_revision) {
        return Err(StoreError::Invalid);
    }
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    if tx.execute(
        "UPDATE selection SET revision = ?1 WHERE id = 1 AND current = ?2 AND revision = ?1 - 1",
        (revision as i64, session),
    )? != 1
    {
        return Err(StoreError::StaleRevision);
    }
    if tx.execute(
        "UPDATE draft_text SET revision = ?1, text = ?2
         WHERE session_id = ?3 AND draft_id = ?4 AND revision < ?1",
        (draft_revision as i64, text, session, id),
    )? != 1
    {
        return Err(StoreError::StaleDraft);
    }
    tx.commit()?;
    Ok(())
}
