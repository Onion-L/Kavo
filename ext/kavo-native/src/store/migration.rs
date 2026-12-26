use super::*;

// An IMMEDIATE transaction reserves the writer, but permits a second connection
// to produce a consistent SQLite snapshot, including any committed WAL pages.
pub(super) fn upgrade(db: &mut Connection, dir: &Path) -> StoreResult<()> {
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let version: i32 = tx.query_one("PRAGMA user_version", [], |row| row.get(0))?;
    if version != 1 {
        // Another process may have upgraded the database while we waited.
        return initialize(&tx);
    }
    check_v1(&tx)?;
    let expected = contents(&tx, true)?;
    let copy = backup(dir)?;
    let mut backup = database(&copy, DATABASE, false)?;
    let trial = backup.transaction()?;
    check_v1(&trial)?;
    if contents(&trial, true)? != expected {
        return Err(StoreError::Incompatible);
    }
    convert(&trial, &expected)?;
    // Leave the verified backup usable by the previous release.
    trial.rollback()?;
    convert(&tx, &expected)?;
    tx.commit()?;
    Ok(())
}

fn check_v1(tx: &Transaction<'_>) -> StoreResult<()> {
    let app: i32 = tx.query_one("PRAGMA application_id", [], |r| r.get(0))?;
    let version: i32 = tx.query_one("PRAGMA user_version", [], |r| r.get(0))?;
    let integrity: String = tx.query_one("PRAGMA integrity_check", [], |r| r.get(0))?;
    if (app, version) != (APPLICATION_ID, 1) || integrity != "ok" {
        return Err(StoreError::Incompatible);
    }
    Ok(())
}

fn backup(dir: &Path) -> StoreResult<PathBuf> {
    let mut builder = fs::DirBuilder::new();
    #[cfg(unix)]
    builder.mode(0o700);
    let mut target = dir.join("daily-v1");
    for index in 1.. {
        match builder.create(&target) {
            Ok(()) => break,
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {
                target = dir.join(format!("daily-v1-{index}"));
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
fn contents(tx: &Transaction<'_>, legacy: bool) -> StoreResult<(Option<String>, String)> {
    let data = if legacy {
        snapshot(tx)?
            .as_deref()
            .map(Snapshot::from_v1)
            .transpose()?
    } else {
        previous(tx)?
    };
    let receipts = receipts::read_version(tx, data.as_ref(), legacy)?;
    let encoded = data
        .as_ref()
        .map(serde_json::to_string)
        .transpose()
        .map_err(|_| StoreError::Incompatible)?;
    Ok((encoded, json!(receipts).to_string()))
}

fn convert(tx: &Transaction<'_>, expected: &(Option<String>, String)) -> StoreResult<()> {
    tx.execute_batch(
        "ALTER TABLE receipts ADD COLUMN harness TEXT NOT NULL DEFAULT 'codex'
                      CHECK (harness IN ('codex', 'opencode'))",
    )?;
    if let Some(encoded) = &expected.0 {
        write_snapshot(tx, encoded)?;
    }
    tx.pragma_update(None, "user_version", VERSION)?;
    if &contents(tx, false)? != expected {
        return Err(StoreError::Incompatible);
    }
    Ok(())
}
