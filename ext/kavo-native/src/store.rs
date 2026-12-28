mod attachments;
pub(crate) use attachments::Attachment;
mod migration;
mod records;

use crate::projects::Dispatch;
use nsh_core::prelude::{blocking, module};
pub(crate) use records::receipts::{ForkPoint, Phase, PriorTurns, Transcript};
use records::{
    Snapshot,
    receipts::{self, Change},
};
use rusqlite::{Connection, OpenFlags, OptionalExtension, Transaction, TransactionBehavior};
use serde_json::json;
use std::{
    env, fs, io,
    path::{Path, PathBuf},
};

#[cfg(unix)]
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};

const APPLICATION_ID: i32 = i32::from_be_bytes(*b"KAVO");
const VERSION: i32 = 11;
const DATABASE: &str = "daily.sqlite3";

#[derive(Debug, PartialEq)]
enum StoreError {
    Unavailable,
    Checkpoint,
    Incompatible,
    UnsupportedGemini,
    NewerVersion,
    ReadOnly,
    Invalid,
    StaleRevision,
    StaleDraft,
    WriterBusy(String),
}

impl StoreError {
    fn code(self) -> String {
        match self {
            Self::Checkpoint => "store.checkpoint",
            Self::Unavailable => "store.unavailable",
            Self::Incompatible => "store.incompatible",
            Self::UnsupportedGemini => "store.unsupportedGemini",
            Self::NewerVersion => "store.newerVersion",
            Self::ReadOnly => "store.readOnly",
            Self::Invalid => "store.invalid",
            Self::StaleRevision => "store.staleRevision",
            Self::WriterBusy(id) => return format!("store.writerBusy:{id}"),
            Self::StaleDraft => "store.staleDraft",
        }
        .to_owned()
    }
}

type StoreResult<T> = Result<T, StoreError>;

impl From<io::Error> for StoreError {
    fn from(_: io::Error) -> Self {
        Self::Unavailable
    }
}

impl From<rusqlite::Error> for StoreError {
    fn from(error: rusqlite::Error) -> Self {
        use rusqlite::ErrorCode;
        match error.sqlite_error_code() {
            Some(ErrorCode::ReadOnly) => Self::ReadOnly,
            Some(ErrorCode::DatabaseCorrupt | ErrorCode::NotADatabase) => Self::Incompatible,
            _ => Self::Unavailable,
        }
    }
}

fn directory(
    data: Option<PathBuf>,
    log: Option<PathBuf>,
    home: Option<PathBuf>,
) -> StoreResult<PathBuf> {
    let dir = if let Some(data) = data {
        data
    } else if let Some(log) = log {
        log.parent()
            .ok_or(StoreError::Unavailable)?
            .join("kavo-test")
    } else {
        home.ok_or(StoreError::Unavailable)?
            .join("Library/Application Support/Kavo")
    };
    if !dir.is_absolute() {
        return Err(StoreError::Unavailable);
    }
    Ok(dir)
}

fn open(dir: &Path) -> StoreResult<Connection> {
    connect(dir, false)
}

fn database(dir: &Path, name: &str, read_only: bool) -> StoreResult<Connection> {
    if !read_only {
        let mut builder = fs::DirBuilder::new();
        #[cfg(unix)]
        builder.mode(0o700);
        builder.recursive(true).create(dir)?;
    }
    let parent = dir.symlink_metadata()?;
    if !parent.is_dir() {
        return Err(StoreError::Unavailable);
    }
    let path = dir.canonicalize()?.join(name);
    if !read_only {
        let mut file = fs::OpenOptions::new();
        #[cfg(unix)]
        file.mode(0o600);
        if let Err(e) = file.create_new(true).write(true).open(&path)
            && e.kind() != io::ErrorKind::AlreadyExists
        {
            return Err(e.into());
        }
    }
    let metadata = path.symlink_metadata()?;
    if !metadata.is_file() {
        return Err(StoreError::Unavailable);
    }
    let access =
        if read_only || parent.permissions().readonly() || metadata.permissions().readonly() {
            OpenFlags::SQLITE_OPEN_READ_ONLY
        } else {
            OpenFlags::SQLITE_OPEN_READ_WRITE
        };
    Ok(Connection::open_with_flags(
        path,
        access | OpenFlags::SQLITE_OPEN_NOFOLLOW,
    )?)
}

pub(crate) fn model_cache(dir: &Path, read_only: bool) -> Result<Connection, String> {
    database(dir, "codex-models-v1.sqlite3", read_only).map_err(StoreError::code)
}

pub(crate) fn opencode_messages() -> Option<Connection> {
    let home = local_directory().ok()?.join("opencode");
    let db = database(&home, crate::acp::summary::DATABASE, true).ok()?;
    db.busy_timeout(std::time::Duration::from_millis(50)).ok()?;
    Some(db)
}

fn connect(dir: &Path, read_only: bool) -> StoreResult<Connection> {
    let mut db = database(dir, DATABASE, read_only)?;
    let version: i32 = db.query_one("PRAGMA user_version", [], |r| r.get(0))?;
    if (1..VERSION).contains(&version) {
        migration::upgrade(&mut db, dir)?;
        return Ok(db);
    }
    let tx = db.transaction()?;
    initialize(&tx)?;
    tx.commit()?;
    Ok(db)
}

fn initialize(tx: &Transaction<'_>) -> StoreResult<()> {
    let version: i32 = tx.query_one("PRAGMA user_version", [], |row| row.get(0))?;
    let app: i32 = tx.query_one("PRAGMA application_id", [], |row| row.get(0))?;
    if version > VERSION {
        return Err(StoreError::NewerVersion);
    }
    if (app, version) == (APPLICATION_ID, VERSION) {
        return Ok(());
    }
    let pages: i64 = tx.query_one("PRAGMA page_count", [], |row| row.get(0))?;
    if (app, version, pages) != (0, 0, 0) {
        return Err(StoreError::Incompatible);
    }
    // One UI snapshot preserves the order of projects, turns and items. Worker
    // receipts must survive even if a pending snapshot arrives after dispatch.
    tx.execute_batch(
        "CREATE TABLE workspace (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            snapshot TEXT NOT NULL
        );",
    )?;
    create_receipts(tx)?;
    create_selection(tx)?;
    tx.pragma_update(None, "application_id", APPLICATION_ID)?;
    tx.pragma_update(None, "user_version", VERSION)?;
    Ok(())
}

fn create_receipts(tx: &Transaction<'_>) -> StoreResult<()> {
    tx.execute_batch(
        "CREATE TABLE receipts (
            session_id TEXT NOT NULL,
            binding_id TEXT NOT NULL,
            turn_key TEXT NOT NULL,
            identity TEXT NOT NULL,
            command TEXT NOT NULL,
            thread_id TEXT NOT NULL,
            phase TEXT NOT NULL CHECK (phase IN ('bound', 'possible')),
            harness TEXT NOT NULL CHECK (harness IN ('codex', 'opencode', 'claude')),
            PRIMARY KEY (session_id, binding_id, turn_key)
        );",
    )?;
    Ok(())
}

fn create_selection(tx: &Transaction<'_>) -> StoreResult<()> {
    tx.execute_batch(
        "CREATE TABLE selection (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            revision INTEGER NOT NULL,
            current TEXT NOT NULL
        );
        CREATE TABLE session_ids (id TEXT PRIMARY KEY) WITHOUT ROWID;",
    )?;
    Ok(())
}

fn write_selection(
    tx: &Transaction<'_>,
    data: &Snapshot,
    old: Option<&Snapshot>,
) -> StoreResult<()> {
    // The fast selection path only indexes visible sessions.
    if old.is_none_or(|s| !s.session_ids().eq(data.session_ids())) {
        tx.execute("DELETE FROM session_ids", [])?;
        let mut insert = tx.prepare("INSERT OR IGNORE INTO session_ids VALUES (?1)")?;
        for id in data.session_ids() {
            insert.execute([id])?;
        }
    }
    tx.execute(
        "INSERT INTO selection (id, revision, current) VALUES (1, ?1, ?2)
         ON CONFLICT (id) DO UPDATE SET revision = excluded.revision, current = excluded.current",
        (data.revision as i64, &data.current),
    )?;
    Ok(())
}

fn snapshot(tx: &Transaction<'_>) -> StoreResult<Option<String>> {
    Ok(tx
        .query_row("SELECT snapshot FROM workspace WHERE id = 1", [], |row| {
            row.get(0)
        })
        .optional()?)
}

fn write_snapshot(tx: &Transaction<'_>, json: &str) -> StoreResult<()> {
    tx.execute(
        "INSERT INTO workspace (id, snapshot) VALUES (1, ?1)
         ON CONFLICT (id) DO UPDATE SET snapshot = excluded.snapshot",
        [json],
    )?;
    Ok(())
}

fn stored_snapshot(tx: &Transaction<'_>) -> StoreResult<Option<Snapshot>> {
    snapshot(tx)?
        .map(|json| Snapshot::parse(&json))
        .transpose()
        .map_err(|_| StoreError::Incompatible)
}

fn previous(tx: &Transaction<'_>) -> StoreResult<Option<Snapshot>> {
    let data = stored_snapshot(tx)?;
    let selection = tx
        .query_row(
            "SELECT revision, current FROM selection WHERE id = 1",
            [],
            |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
        )
        .optional()?;
    let (mut data, revision, current) = match (data, selection) {
        (None, None) => return Ok(None),
        (Some(data), Some((revision, current))) => (data, revision as u64, current),
        _ => return Err(StoreError::Incompatible),
    };
    if !(data.revision..=records::MAX_REVISION).contains(&revision)
        || (revision == data.revision && current != data.current)
        || (revision > data.revision && !data.session_ids().any(|id| id == current))
    {
        return Err(StoreError::Incompatible);
    }
    data.revision = revision;
    data.current = current;
    Ok(Some(data))
}

fn select(db: &mut Connection, current: &str, revision: u64) -> StoreResult<()> {
    if !(1..=records::MAX_REVISION).contains(&revision) {
        return Err(StoreError::Invalid);
    }
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    if !tx
        .prepare("SELECT 1 FROM session_ids WHERE id = ?1")?
        .exists([current])?
    {
        return Err(StoreError::Invalid);
    }
    if tx.execute(
        "UPDATE selection SET current = ?1, revision = ?2 WHERE id = 1 AND revision = ?2 - 1",
        (current, revision as i64),
    )? != 1
    {
        return Err(StoreError::StaleRevision);
    }
    tx.commit()?;
    Ok(())
}

fn load(db: &mut Connection) -> StoreResult<String> {
    let tx = db.transaction()?;
    let snapshot = previous(&tx)?;
    let receipts = receipts::read(&tx, snapshot.as_ref())?;
    tx.commit()?;
    let mut recovery = json!({"snapshot":snapshot, "receipts":receipts});
    if let Some(snapshot) = &snapshot {
        let summaries = crate::acp::summary::history(snapshot.opencode_threads());
        if !summaries.is_empty() {
            recovery["openCodeSummaries"] = json!(summaries);
        }
    }
    Ok(recovery.to_string())
}

fn save(db: &mut Connection, json: &str) -> StoreResult<()> {
    let mut incoming = Snapshot::parse(json)?;
    // Reserve the writer before comparing revisions, including across processes.
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let old = previous(&tx)?;
    incoming.sync_attachments(&tx, old.as_ref())?;
    incoming.check_update(old.as_ref())?;
    incoming.reserve_writers(old.as_ref())?;
    receipts::settle(&tx, old.as_ref(), &mut incoming)?;
    if let Some(id) = incoming
        .delete_session
        .as_ref()
        .or_else(|| incoming.rewind.as_ref().map(|r| &r.session_id))
        && tx.table_exists(None, "cli_sources")?
    {
        tx.execute("DELETE FROM cli_sources WHERE session_id=?1", [id])?;
    }
    let updated = serde_json::to_string(&incoming).map_err(|_| StoreError::Invalid)?;
    write_snapshot(&tx, &updated)?;
    write_selection(&tx, &incoming, old.as_ref())?;
    let restore = incoming.checkpoints(&tx, old.as_ref())?;
    tx.commit()?;
    restore.finish();
    Ok(())
}

fn local_directory() -> StoreResult<PathBuf> {
    if crate::isolation::active() && !LocalStore::is_test_store() {
        return Err(StoreError::Unavailable);
    }
    let root = directory(
        env::var_os("KAVO_DATA_DIR").map(PathBuf::from),
        env::var_os("KAVO_LAUNCH_LOG").map(PathBuf::from),
        env::home_dir(),
    )?;
    if LocalStore::is_test_store() && env::var_os("KAVO_TEST_PER_PROCESS").is_some() {
        return Ok(root.join(std::process::id().to_string()));
    }
    Ok(root)
}

fn local_db() -> StoreResult<Connection> {
    open(&local_directory()?)
}

pub(crate) fn data_directory() -> Result<PathBuf, String> {
    local_directory().map_err(StoreError::code)
}

pub(crate) fn attachment_content(
    files: &[Attachment],
) -> Result<Vec<(&Attachment, String)>, String> {
    use base64::prelude::*;
    if files.is_empty() {
        return Ok(Vec::new());
    }
    let db = local_directory()
        .and_then(|dir| connect(&dir, true))
        .map_err(StoreError::code)?;
    files
        .iter()
        .map(|file| {
            let bytes = file
                .read(&db)
                .map_err(|_| "附件缺失或已损坏，请移除后重新添加。")?;
            let data = if file.mime == "text/plain" {
                String::from_utf8(bytes).map_err(|_| "附件编码无效。")?
            } else {
                BASE64_STANDARD.encode(bytes)
            };
            Ok((file, data))
        })
        .collect()
}

// Before launch or resume, missing history must never create a replacement.
pub(crate) fn verify_dispatch(
    dispatch: &Dispatch,
    command: &str,
) -> Result<(PriorTurns, Option<String>, Option<ForkPoint>), String> {
    local_directory()
        .and_then(|dir| connect(&dir, true))
        .and_then(|mut db| receipts::verify(&mut db, dispatch, command))
        .map_err(StoreError::code)
}

pub(crate) fn opencode_transcript(d: &Dispatch, command: &str) -> Result<Transcript, String> {
    local_directory()
        .and_then(|dir| connect(&dir, true))
        .and_then(|mut db| receipts::transcript(&mut db, d, command))
        .map_err(|_| "无法核对 OpenCode 的原始记录，已停止恢复。".into())
}

pub(crate) fn verify_cli_source(
    label: &str,
    binding: [&str; 3],
    source: &str,
) -> Result<(), String> {
    let db = local_directory()
        .and_then(|dir| connect(&dir, true))
        .map_err(StoreError::code)?;
    receipts::verify_source(&db, binding, source)
        .map_err(|_| format!("原 {label} 程序或配置目录已变更，请恢复原环境或新建对话。"))
}

pub(crate) fn bind_source(
    d: &Dispatch,
    command: &str,
    thread: &str,
    source: &str,
) -> Result<(), String> {
    local_db()
        .and_then(|mut db| {
            receipts::change(&mut db, d, command, thread, Change::BindSource(source))
        })
        .map_err(StoreError::code)
}

// The Codex worker already runs off the UI thread. Its immediate SQLite
// transaction serializes each receipt with LocalStore.save across connections.
pub(crate) fn record_dispatch(
    dispatch: &Dispatch,
    command: &str,
    thread: &str,
    phase: Phase,
) -> Result<(), String> {
    local_db()
        .and_then(|mut db| {
            receipts::change(&mut db, dispatch, command, thread, Change::Record(phase))
        })
        .map_err(StoreError::code)
}

// Only the sending worker can prove that it cancelled before writing even
// the first turn/start byte. A failed retraction leaves delivery uncertain.
pub(crate) fn retract_possible(
    dispatch: &Dispatch,
    command: &str,
    thread: &str,
) -> Result<(), String> {
    local_db()
        .and_then(|mut db| {
            receipts::change(&mut db, dispatch, command, thread, Change::RetractPossible)
        })
        .map_err(StoreError::code)
}

async fn run<T: Send + 'static>(
    operation: impl FnOnce(&mut Connection) -> StoreResult<T> + Send + 'static,
) -> StoreResult<T> {
    static SERIAL: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let guard = SERIAL.lock().await;
    blocking(move || {
        let _guard = guard;
        operation(&mut local_db()?)
    })
    .await
    .map_err(|_| StoreError::Unavailable)?
}

/// Offline history and preferences. No harness or project lookup is needed.
#[module]
pub struct LocalStore;

#[module]
impl LocalStore {
    /// Tests must opt out of real storage unless the launch-log sandbox is in use.
    pub fn is_test_store() -> bool {
        env::var_os("KAVO_LAUNCH_LOG").is_some() && env::var_os("KAVO_DATA_DIR").is_none()
    }

    /// Returns the workspace and dispatch receipts from one read transaction.
    pub async fn load() -> Result<String, String> {
        run(load).await.map_err(StoreError::code)
    }

    /// Normalize only bytes explicitly pasted or selected by the user.
    pub async fn prepare_attachment(
        name: String,
        bytes: Vec<u8>,
        image: bool,
    ) -> Result<String, String> {
        static IMPORT: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
        let guard = IMPORT.lock().await;
        blocking(move || {
            let _guard = guard;
            attachments::prepare(&name, bytes, image)
        })
        .await
        .map_err(|_| "无法处理附件。")?
    }

    /// Load only visible attachments, verifying content before preview.
    pub async fn preview_attachment(metadata: String) -> Result<String, String> {
        let file: attachments::Attachment =
            serde_json::from_str(&metadata).map_err(|_| "附件无效。")?;
        run(move |db| file.preview(db))
            .await
            .map_err(|_| "附件不可用。".into())
    }

    /// Read only the saved versions. A missing record cannot be reconstructed from disk.
    pub async fn turn_diff(session: String, key: String) -> Result<String, String> {
        run(move |db| records::checkpoints::turn_diff(db, &session, &key))
            .await
            .map_err(StoreError::code)
    }

    /// Availability is advisory. The save rechecks the project and exact turn.
    pub async fn can_restore(session: String, key: String) -> Result<bool, String> {
        run(move |db| {
            let tx = db.transaction()?;
            Ok(previous(&tx)?.is_some_and(|s| s.can_restore(&tx, &session, &key)))
        })
        .await
        .map_err(StoreError::code)
    }

    /// Resolves only after the new revision has committed.
    pub async fn save(json: String) -> Result<(), String> {
        run(move |db| save(db, &json))
            .await
            .map_err(StoreError::code)
    }

    /// A navigation-only commit shares the revision sequence with full saves.
    pub async fn select(current: String, revision: u64) -> Result<(), String> {
        run(move |db| select(db, &current, revision))
            .await
            .map_err(StoreError::code)
    }
}

#[cfg(test)]
mod tests;
