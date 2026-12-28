use super::*;

// An IMMEDIATE transaction reserves the writer, but permits a second connection
// to produce a consistent SQLite snapshot, including any committed WAL pages.
pub(super) fn upgrade(db: &mut Connection, dir: &Path) -> StoreResult<()> {
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let version: i32 = tx.query_one("PRAGMA user_version", [], |row| row.get(0))?;
    if !(1..VERSION).contains(&version) {
        // Another process may have upgraded the database while we waited.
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
    // Leave the verified backup usable by the previous release.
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

// Comparing the complete normalized state includes order, ownership and all
// pending delivery phases. Neither the live DB nor the backup may lose a row.
fn contents(tx: &Transaction<'_>, version: i32) -> StoreResult<(Option<String>, String)> {
    let data = match version {
        1 => snapshot(tx)?
            .as_deref()
            .map(Snapshot::from_v1)
            .transpose()?,
        2 => stored_snapshot(tx)?,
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
        && data.as_ref().is_some_and(|s| {
            s.has_queue_targets() || s.has_reviews() || s.has_message_questions()
        })
    {
        return Err(StoreError::Incompatible);
    }
    let receipts = receipts::read_version(tx, data.as_ref(), version == 1)?;
    let encoded = data
        .as_ref()
        .map(serde_json::to_string)
        .transpose()
        .map_err(|_| StoreError::Incompatible)?;
    Ok((encoded, json!(receipts).to_string()))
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
    // v4 extends the JSON snapshot. Old snapshots are already valid v4.
    // Guard older readers from opening a workspace once it has multiple bindings.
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
    // v6 records explicit skill selections. Never infer them from old plain text.
    if version < 6 {
        tx.pragma_update(None, "user_version", 6)?;
        if &contents(tx, 6)? != expected {
            return Err(StoreError::Incompatible);
        }
    }
    // v7 persists staged selection quotes with optional comments and context anchors.
    if version < 7 {
        tx.pragma_update(None, "user_version", 7)?;
        if &contents(tx, 7)? != expected {
            return Err(StoreError::Incompatible);
        }
    }
    // v8 records background commands on their tool records.
    if version < 8 {
        tx.pragma_update(None, "user_version", 8)?;
        if &contents(tx, 8)? != expected {
            return Err(StoreError::Incompatible);
        }
    }
    // The two v9 writers recorded either turn timing and rewind or reply actions.
    if version < 9 {
        tx.pragma_update(None, "user_version", 9)?;
        if &contents(tx, 9)? != expected {
            return Err(StoreError::Incompatible);
        }
    }
    // v10 can preserve both sets of fields. Neither v9 reader can do that.
    if version < 10 {
        tx.pragma_update(None, "user_version", 10)?;
        if &contents(tx, 10)? != expected {
            return Err(StoreError::Incompatible);
        }
    }
    // v11 adds a per-session draft, independent of the editor.
    if version < 11 {
        tx.pragma_update(None, "user_version", 11)?;
        if &contents(tx, 11)? != expected {
            return Err(StoreError::Incompatible);
        }
    }
    // The v12 reader also accepts an untouched v11 draft. The next editor
    // snapshot writes it as the only entry of an ordered queue.
    if version < 12 {
        tx.pragma_update(None, "user_version", 12)?;
        if &contents(tx, 12)? != expected {
            return Err(StoreError::Incompatible);
        }
    }
    tx.pragma_update(None, "user_version", VERSION)?;
    if &contents(tx, VERSION)? != expected {
        return Err(StoreError::Incompatible);
    }
    Ok(())
}
