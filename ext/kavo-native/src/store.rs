mod attachments;
pub(crate) use attachments::Attachment;
mod migration;
mod records;

use crate::projects::Dispatch;
use nsh_core::prelude::{blocking, module};
pub(crate) use records::receipts::{DispatchHistory, ForkPoint, Phase, PriorTurns};
use records::{
    Snapshot, drafts,
    receipts::{self, Change},
    tables,
};
use rusqlite::{Connection, OpenFlags, OptionalExtension, Transaction, TransactionBehavior};
use serde::Serialize;
use std::{
    env, fs, io,
    path::{Path, PathBuf},
};

#[cfg(unix)]
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};

const APPLICATION_ID: i32 = i32::from_be_bytes(*b"KAVO");
const VERSION: i32 = 18;
const DATABASE: &str = "daily.sqlite3";

#[derive(Debug, PartialEq)]
enum StoreError {
    Unavailable,
    InUse,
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
            Self::InUse => "store.inUse",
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

fn prepare_directory(dir: &Path, read_only: bool) -> StoreResult<fs::Metadata> {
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
    Ok(parent)
}

fn database(dir: &Path, name: &str, read_only: bool) -> StoreResult<Connection> {
    let parent = prepare_directory(dir, read_only)?;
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

pub(crate) fn agent_usage(dir: &Path, read_only: bool) -> Result<Connection, String> {
    database(dir, "agent-usage-v1.sqlite3", read_only).map_err(StoreError::code)
}

pub(crate) fn model_cache(dir: &Path, read_only: bool) -> Result<Connection, String> {
    database(dir, "codex-models-v1.sqlite3", read_only).map_err(StoreError::code)
}

pub(crate) fn opencode_messages() -> Option<Connection> {
    let home = local_directory().ok()?.join("opencode");
    let db = database(&home, crate::opencode::legacy::DATABASE, true).ok()?;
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
    tx.execute_batch(
        "CREATE TABLE workspace (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            snapshot TEXT NOT NULL
        );",
    )?;
    create_receipts(tx)?;
    create_selection(tx)?;
    drafts::create(tx)?;
    tables::create(tx)?;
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
            harness TEXT NOT NULL CHECK (harness IN ('codex', 'opencode', 'claude', 'glm', 'kimi', 'antigravity', 'grok', 'pi')),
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
    if tx.table_exists(None, "sessions")? {
        return tables::read(tx, tables::View::Full, &mut Vec::new());
    }
    let mut statement = tx.prepare("SELECT snapshot FROM workspace WHERE id = 1")?;
    let mut rows = statement.query([])?;
    let Some(row) = rows.next()? else {
        return Ok(None);
    };
    let json = row
        .get_ref(0)?
        .as_str()
        .map_err(|_| StoreError::Unavailable)?;
    Snapshot::parse(json)
        .map(Some)
        .map_err(|_| StoreError::Incompatible)
}

fn previous(tx: &Transaction<'_>) -> StoreResult<Option<Snapshot>> {
    let mut data = selected_snapshot(tx)?;
    if let Some(data) = &mut data {
        data.restore_drafts(tx)?;
    }
    Ok(data)
}

fn selected_snapshot(tx: &Transaction<'_>) -> StoreResult<Option<Snapshot>> {
    selected(tx, stored_snapshot(tx)?)
}

fn selected(tx: &Transaction<'_>, data: Option<Snapshot>) -> StoreResult<Option<Snapshot>> {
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
    recovery(tx, snapshot, None)
}

fn recent(db: &mut Connection) -> StoreResult<String> {
    let tx = db.transaction()?;
    let mut deferred = Vec::new();
    let mut snapshot = selected(&tx, tables::read(&tx, tables::View::Recent, &mut deferred)?)?;
    if let Some(data) = &mut snapshot {
        data.restore_drafts(&tx)?;
    }
    recovery(tx, snapshot, Some(deferred))
}

fn recovery(
    tx: Transaction<'_>,
    snapshot: Option<Snapshot>,
    deferred: Option<Vec<tables::Deferred>>,
) -> StoreResult<String> {
    let receipts = receipts::read(&tx, snapshot.as_ref())?;
    tx.commit()?;
    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct Recovery<'a> {
        snapshot: &'a Option<Snapshot>,
        #[serde(skip_serializing_if = "Option::is_none")]
        deferred: Option<Vec<tables::Deferred>>,
        receipts: Vec<receipts::Receipt>,
        #[serde(skip_serializing_if = "Vec::is_empty")]
        open_code_summaries: Vec<(String, &'a str)>,
    }
    let open_code_summaries = snapshot.as_ref().map_or_else(Vec::new, |s| {
        crate::opencode::legacy::history(s.opencode_threads())
    });
    serde_json::to_string(&Recovery {
        snapshot: &snapshot,
        deferred,
        receipts,
        open_code_summaries,
    })
    .map_err(|_| StoreError::Invalid)
}

fn save(db: &mut Connection, json: &str) -> StoreResult<()> {
    let incoming = Snapshot::parse(json)?;
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let old = previous(&tx)?;
    persist(tx, incoming, old, None)
}

fn persist(
    tx: Transaction<'_>,
    mut incoming: Snapshot,
    old: Option<Snapshot>,
    changed: Option<&std::collections::HashSet<String>>,
) -> StoreResult<()> {
    let removed = incoming.sync_attachments(&tx, old.as_ref())?;
    incoming.check_update(old.as_ref())?;
    incoming.reserve_writers(old.as_ref())?;
    receipts::settle(&tx, old.as_ref(), &mut incoming)?;
    if let Some(id) = &incoming.move_session {
        receipts::move_sources(&tx, old.as_ref().ok_or(StoreError::Invalid)?, &incoming, id)?;
    }
    if let Some(id) = incoming
        .delete_session
        .as_ref()
        .or(incoming.fresh_session.as_ref())
        .or_else(|| incoming.rewind.as_ref().map(|r| &r.session_id))
        && tx.table_exists(None, "cli_sources")?
    {
        tx.execute("DELETE FROM cli_sources WHERE session_id=?1", [id])?;
    }
    tables::write(&tx, &mut incoming, old.as_ref(), changed)?;
    for id in removed {
        tx.execute("DELETE FROM attachments WHERE id=?1 AND NOT EXISTS (SELECT 1 FROM turn_files WHERE attachment=?1)",[id])?;
    }
    write_selection(&tx, &incoming, old.as_ref())?;
    incoming.update_drafts(&tx, changed)?;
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
    let dir = local_directory()?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        use std::sync::Mutex;

        static OWNER: Mutex<Option<fs::File>> = Mutex::new(None);
        let mut owner = OWNER.lock().map_err(|_| StoreError::Unavailable)?;
        if let Some(file) = owner.as_ref() {
            let locked = file.metadata()?;
            let current = dir.symlink_metadata()?;
            if (locked.dev(), locked.ino()) != (current.dev(), current.ino()) {
                return Err(StoreError::Unavailable);
            }
        } else {
            prepare_directory(&dir, false)?;
            let file = fs::File::options()
                .read(true)
                .custom_flags(libc::O_DIRECTORY | libc::O_NOFOLLOW)
                .open(&dir)?;
            file.try_lock().map_err(|error| match error {
                fs::TryLockError::WouldBlock => StoreError::InUse,
                fs::TryLockError::Error(_) => StoreError::Unavailable,
            })?;
            let db = open(&dir)?;
            *owner = Some(file);
            return Ok(db);
        }
    }
    open(&dir)
}

pub(crate) fn data_directory() -> Result<PathBuf, String> {
    local_directory().map_err(StoreError::code)
}

pub(crate) fn prepare_project_logo(bytes: Vec<u8>) -> Result<String, String> {
    attachments::prepare_logo(bytes)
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

pub(crate) fn verify_dispatch(
    dispatch: &Dispatch,
    command: &str,
    history: DispatchHistory,
) -> Result<(PriorTurns, Option<String>, Option<ForkPoint>), String> {
    local_directory()
        .and_then(|dir| connect(&dir, true))
        .and_then(|mut db| receipts::verify(&mut db, dispatch, command, history))
        .map_err(StoreError::code)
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

#[module]
pub struct LocalStore;

#[module]
impl LocalStore {
    pub fn is_test_store() -> bool {
        env::var_os("KAVO_LAUNCH_LOG").is_some() && env::var_os("KAVO_DATA_DIR").is_none()
    }

    pub async fn load() -> Result<String, String> {
        run(recent).await.map_err(StoreError::code)
    }

    pub async fn export_history() -> Result<String, String> {
        run(load).await.map_err(StoreError::code)
    }

    pub async fn page(
        session: String,
        before: u32,
        all: bool,
        revision: u64,
    ) -> Result<String, String> {
        run(move |db| tables::page(db, &session, before as usize, all, revision))
            .await
            .map_err(StoreError::code)
    }

    pub async fn search_history(query: String, ranges: String) -> Result<String, String> {
        run(move |db| tables::search(db, &query, &ranges))
            .await
            .map_err(StoreError::code)
    }

    pub async fn save_changes(json: String) -> Result<(), String> {
        run(move |db| tables::save_changes(db, &json))
            .await
            .map_err(StoreError::code)
    }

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

    pub async fn prepare_project_logo(bytes: Vec<u8>) -> Result<String, String> {
        static IMPORT: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
        let guard = IMPORT.lock().await;
        blocking(move || {
            let _guard = guard;
            attachments::prepare_logo(bytes)
        })
        .await
        .map_err(|_| "无法处理项目图标。")?
    }

    pub async fn preview_attachment(metadata: String) -> Result<String, String> {
        let file: attachments::Attachment =
            serde_json::from_str(&metadata).map_err(|_| "附件无效。")?;
        run(move |db| file.preview(db))
            .await
            .map_err(|_| "附件不可用。".into())
    }

    pub async fn turn_diff(session: String, key: String) -> Result<String, String> {
        run(move |db| records::checkpoints::turn_diff(db, &session, &key))
            .await
            .map_err(StoreError::code)
    }

    pub async fn can_restore(session: String, key: String) -> Result<bool, String> {
        run(move |db| {
            let tx = db.transaction()?;
            Ok(tables::for_session(&tx, &session)?
                .is_some_and(|s| s.can_restore(&tx, &session, &key)))
        })
        .await
        .map_err(StoreError::code)
    }

    pub async fn save(json: String) -> Result<(), String> {
        run(move |db| save(db, &json))
            .await
            .map_err(StoreError::code)
    }

    pub async fn save_draft(
        session: String,
        id: String,
        revision: u64,
        draft_revision: u64,
        text: String,
    ) -> Result<(), String> {
        run(move |db| drafts::save(db, &session, &id, revision, draft_revision, &text))
            .await
            .map_err(StoreError::code)
    }

    pub async fn select(current: String, revision: u64) -> Result<(), String> {
        run(move |db| select(db, &current, revision))
            .await
            .map_err(StoreError::code)
    }
}

#[cfg(test)]
mod tests;
