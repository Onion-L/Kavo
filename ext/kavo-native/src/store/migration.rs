use super::*;

pub(super) fn upgrade(db: &mut Connection, dir: &Path) -> StoreResult<()> {
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let version: i32 = tx.query_one("PRAGMA user_version", [], |row| row.get(0))?;
    if !(1..VERSION).contains(&version) {
        return initialize(&tx);
    }
    check_source(&tx, version)?;
    let expected = contents(&tx, version)?;
    let copy = backup(dir, version)?;
    let mut backup = database(&copy, DATABASE, false)?;
    let trial = backup.transaction()?;
    check_source(&trial, version)?;
    if contents(&trial, version)? != expected {
        return Err(StoreError::Incompatible);
    }
    convert(&trial, version, &expected)?;
    trial.rollback()?;
    convert(&tx, version, &expected)?;
    tx.commit()?;
    Ok(())
}

fn check_source(tx: &Transaction<'_>, expected: i32) -> StoreResult<()> {
    let app: i32 = tx.query_one("PRAGMA application_id", [], |r| r.get(0))?;
    let version: i32 = tx.query_one("PRAGMA user_version", [], |r| r.get(0))?;
    let integrity: String = tx.query_one("PRAGMA integrity_check", [], |r| r.get(0))?;
    if (app, version) != (APPLICATION_ID, expected) || integrity != "ok" {
        return Err(StoreError::Incompatible);
    }
    Ok(())
}

fn backup(dir: &Path, version: i32) -> StoreResult<PathBuf> {
    let mut builder = fs::DirBuilder::new();
    #[cfg(unix)]
    builder.mode(0o700);
    let mut target = dir.join(format!("daily-v{version}"));
    for index in 1.. {
        match builder.create(&target) {
            Ok(()) => break,
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {
                target = dir.join(format!("daily-v{version}-{index}"));
            }
            Err(e) => return Err(e.into()),
        }
    }
    let path = target.canonicalize()?.join(DATABASE);
    database(dir, DATABASE, true)?.execute(
        "VACUUM INTO ?1",
        [path.to_str().ok_or(StoreError::Unavailable)?],
    )?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600))?;
    }
    fs::File::open(&path)?.sync_all()?;
    Ok(target)
}

fn contents(tx: &Transaction<'_>, version: i32) -> StoreResult<(Option<String>, String)> {
    let data = match version {
        1 => snapshot(tx)?
            .as_deref()
            .map(Snapshot::from_v1)
            .transpose()?,
        2 => stored_snapshot(tx)?,
        3..=15 => selected_snapshot(tx)?,
        16 if !tx.table_exists(None, "draft_text")? => selected_snapshot(tx)?,
        _ => previous(tx)?,
    };
    if version < 4 && data.as_ref().is_some_and(|s| !s.legacy_bindings()) {
        return Err(StoreError::Incompatible);
    }
    if version < 5 && data.as_ref().is_some_and(Snapshot::has_claude) {
        return Err(StoreError::Incompatible);
    }
    if version < 6 && data.as_ref().is_some_and(Snapshot::has_skills) {
        return Err(StoreError::Incompatible);
    }
    if version < 7 && data.as_ref().is_some_and(Snapshot::has_quotes) {
        return Err(StoreError::Incompatible);
    }
    if version < 8 && data.as_ref().is_some_and(Snapshot::has_background) {
        return Err(StoreError::Incompatible);
    }
    if version < 9
        && data
            .as_ref()
            .is_some_and(|s| s.has_timeline() || s.has_response_actions())
    {
        return Err(StoreError::Incompatible);
    }
    if version < 11 && data.as_ref().is_some_and(Snapshot::has_queue) {
        return Err(StoreError::Incompatible);
    }
    if version < 12 && data.as_ref().is_some_and(Snapshot::has_ordered_queue) {
        return Err(StoreError::Incompatible);
    }
    if version < 13
        && data
            .as_ref()
            .is_some_and(|s| s.has_queue_targets() || s.has_reviews() || s.has_message_questions())
    {
        return Err(StoreError::Incompatible);
    }
    if version < 14 && data.as_ref().is_some_and(Snapshot::has_session_markers) {
        return Err(StoreError::Incompatible);
    }
    if version < 15 && data.as_ref().is_some_and(Snapshot::has_excerpts) {
        return Err(StoreError::Incompatible);
    }
    if version < 16 && data.as_ref().is_some_and(Snapshot::has_agents) {
        return Err(StoreError::Incompatible);
    }
    let receipts = receipts::read_version(tx, data.as_ref(), version == 1)?;
    let encoded = data
        .as_ref()
        .map(serde_json::to_string)
        .transpose()
        .map_err(|_| StoreError::Incompatible)?;
    Ok((encoded, serde_json::json!(receipts).to_string()))
}

fn convert(
    tx: &Transaction<'_>,
    version: i32,
    expected: &(Option<String>, String),
) -> StoreResult<()> {
    if version == 1 {
        tx.execute_batch(
            "ALTER TABLE receipts ADD COLUMN harness TEXT NOT NULL DEFAULT 'codex'
                          CHECK (harness IN ('codex', 'opencode'))",
        )?;
        if let Some(encoded) = &expected.0 {
            write_snapshot(tx, encoded)?;
        }
        tx.pragma_update(None, "user_version", 2)?;
        if &contents(tx, 2)? != expected {
            return Err(StoreError::Incompatible);
        }
    }
    if version <= 2 {
        create_selection(tx)?;
        if let Some(encoded) = &expected.0 {
            write_selection(tx, &Snapshot::parse(encoded)?, None)?;
        }
        tx.pragma_update(None, "user_version", 3)?;
        if &contents(tx, 3)? != expected {
            return Err(StoreError::Incompatible);
        }
    }
    if version < 4 {
        tx.pragma_update(None, "user_version", 4)?;
        if &contents(tx, 4)? != expected {
            return Err(StoreError::Incompatible);
        }
    }
    if version < 5 {
        tx.execute_batch("ALTER TABLE receipts RENAME TO old_receipts")?;
        create_receipts(tx)?;
        tx.execute_batch(
            "INSERT INTO receipts SELECT session_id, binding_id, turn_key, identity, command,
             thread_id, phase, harness FROM old_receipts;
             DROP TABLE old_receipts;",
        )?;
        if tx.table_exists(None, "opencode_sources")? {
            tx.execute_batch("ALTER TABLE opencode_sources RENAME TO cli_sources")?;
        }
        tx.pragma_update(None, "user_version", 5)?;
        if &contents(tx, 5)? != expected {
            return Err(StoreError::Incompatible);
        }
    }
    if version < 6 {
        tx.pragma_update(None, "user_version", 6)?;
        if &contents(tx, 6)? != expected {
            return Err(StoreError::Incompatible);
        }
    }
    if version < 7 {
        tx.pragma_update(None, "user_version", 7)?;
        if &contents(tx, 7)? != expected {
            return Err(StoreError::Incompatible);
        }
    }
    if version < 8 {
        tx.pragma_update(None, "user_version", 8)?;
        if &contents(tx, 8)? != expected {
            return Err(StoreError::Incompatible);
        }
    }
    if version < 9 {
        tx.pragma_update(None, "user_version", 9)?;
        if &contents(tx, 9)? != expected {
            return Err(StoreError::Incompatible);
        }
    }
    if version < 10 {
        tx.pragma_update(None, "user_version", 10)?;
        if &contents(tx, 10)? != expected {
            return Err(StoreError::Incompatible);
        }
    }
    if version < 11 {
        tx.pragma_update(None, "user_version", 11)?;
        if &contents(tx, 11)? != expected {
            return Err(StoreError::Incompatible);
        }
    }
    if version < 12 {
        tx.pragma_update(None, "user_version", 12)?;
        if &contents(tx, 12)? != expected {
            return Err(StoreError::Incompatible);
        }
    }
    if version < 13 {
        tx.pragma_update(None, "user_version", 13)?;
        if &contents(tx, 13)? != expected {
            return Err(StoreError::Incompatible);
        }
    }
    let has_draft_index = version == 16 && tx.table_exists(None, "draft_text")?;
    if version < 16 || has_draft_index {
        tx.execute_batch("ALTER TABLE receipts RENAME TO previous_receipts")?;
        create_receipts(tx)?;
        tx.execute_batch(
            "INSERT INTO receipts SELECT session_id, binding_id, turn_key, identity, command,
             thread_id, phase, harness FROM previous_receipts;
             DROP TABLE previous_receipts;",
        )?;
    }
    drafts::create(tx)?;
    let split = !tx.table_exists(None, "sessions")?;
    if split {
        tables::create(tx)?;
    }
    if let Some(raw) = &expected.0 {
        let mut data = Snapshot::parse(raw)?;
        if split {
            tables::write(tx, &mut data, None, None)?;
            write_selection(tx, &data, None)?;
        }
        if split || !has_draft_index {
            data.index_drafts(tx)?;
        }
    }
    tx.pragma_update(None, "user_version", VERSION)?;
    if &contents(tx, VERSION)? != expected {
        return Err(StoreError::Incompatible);
    }
    Ok(())
}
