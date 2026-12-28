// Keep file bytes in Kavo's private database, never in the project's Git
// index, object store or refs. Only a confirmed rewind can write them back.
mod review;
use super::*;
use crate::projects::{git, verify};
pub(super) use review::capture_review;
pub(in crate::store) use review::turn_diff;
use rusqlite::{Connection, Transaction, params};
use sha2::{Digest, Sha256};
#[cfg(unix)]
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::{
    collections::BTreeMap,
    fs,
    io::{self, Read, Write},
    path::PathBuf,
};

const MAX_BYTES: u64 = 128 << 20;
const MAX_FILES: usize = 20_000;

#[derive(PartialEq)]
struct File {
    bytes: Vec<u8>,
    mode: u32,
}
type Tree = BTreeMap<String, File>;

fn checked_path(root: &Path, name: &str) -> StoreResult<PathBuf> {
    if name.is_empty()
        || name.split('/').any(|part| {
            matches!(part, "" | "." | "..")
                || part.eq_ignore_ascii_case(".git")
                || part.starts_with(".kavo-rewind-")
        })
    {
        return Err(StoreError::Checkpoint);
    }
    let mut path = root.to_owned();
    for part in name.split('/') {
        path.push(part);
        match path.symlink_metadata() {
            Ok(meta) if meta.is_symlink() => return Err(StoreError::Checkpoint),
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e.into()),
            _ => {}
        }
    }
    Ok(path)
}

fn read(path: &Path, limit: u64) -> StoreResult<Option<File>> {
    let meta = match path.symlink_metadata() {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        other => other?,
    };
    if !meta.is_file() || meta.len() > limit {
        return Err(StoreError::Checkpoint);
    }
    let mut opts = fs::OpenOptions::new();
    #[cfg(unix)]
    opts.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    let mut bytes = Vec::new();
    opts.read(true)
        .open(path)?
        .take(limit + 1)
        .read_to_end(&mut bytes)?;
    if bytes.len() as u64 != meta.len() {
        return Err(StoreError::Checkpoint);
    }
    #[cfg(unix)]
    let mode = meta.permissions().mode() & 0o777;
    #[cfg(not(unix))]
    let mode = 0;
    Ok(Some(File { bytes, mode }))
}

fn revision(root: &Path) -> StoreResult<String> {
    let query = |args: &[&str]| git(root, args).map_err(|_| StoreError::Checkpoint);
    if root.join(".git").symlink_metadata()?.is_symlink() {
        return Err(StoreError::Checkpoint);
    }
    let head = query(&["rev-parse", "HEAD", "--symbolic-full-name", "HEAD"])?;
    let index = query(&["ls-files", "--stage", "-z"])?;
    // A detached head, an unmerged index or a submodule is not a whole,
    // reproducible worktree. Do not descend into a nested repository.
    if !head
        .lines()
        .nth(1)
        .is_some_and(|r| r.starts_with("refs/heads/"))
        || index.split_terminator('\0').any(|entry| {
            entry.starts_with("160000 ")
                || !entry
                    .split_once('\t')
                    .is_some_and(|(meta, _)| meta.ends_with(" 0"))
        })
    {
        return Err(StoreError::Checkpoint);
    }
    Ok(format!("{head}{:?}", Sha256::digest(index)))
}

fn tree(root: &Path) -> StoreResult<Tree> {
    let paths = git(
        root,
        &[
            "ls-files",
            "--cached",
            "--others",
            "--exclude-standard",
            "-z",
        ],
    )
    .map_err(|_| StoreError::Checkpoint)?;
    let mut files = Tree::new();
    let mut room = MAX_BYTES;
    for name in paths.split_terminator('\0') {
        let path = checked_path(root, name)?;
        if let Some(file) = read(&path, room)? {
            room -= file.bytes.len() as u64;
            if files.len() >= MAX_FILES {
                return Err(StoreError::Checkpoint);
            }
            files.insert(name.to_owned(), file);
        }
    }
    Ok(files)
}

fn capture(db: &Connection, project: &Project, session: &str, key: &str) -> StoreResult<()> {
    let root = verify(&project.path, &project.identity).map_err(|_| StoreError::Checkpoint)?;
    if db.path().is_none_or(|db| Path::new(db).starts_with(&root)) {
        return Err(StoreError::Checkpoint);
    }
    let version = revision(&root)?;
    let files = tree(&root)?;
    if version != revision(&root)? {
        return Err(StoreError::Checkpoint);
    }
    db.execute_batch("CREATE TABLE IF NOT EXISTS checkpoints (
        session TEXT, turn TEXT, revision TEXT, count INTEGER, PRIMARY KEY(session, turn));
        CREATE TABLE IF NOT EXISTS file_versions (
        session TEXT, turn TEXT, path TEXT, mode INTEGER, hash BLOB, PRIMARY KEY(session, turn, path));
        CREATE TABLE IF NOT EXISTS file_bytes (hash BLOB PRIMARY KEY, data BLOB) WITHOUT ROWID;")?;
    db.execute(
        "INSERT INTO checkpoints VALUES (?1, ?2, ?3, ?4)",
        params![session, key, version, files.len() as u32],
    )?;
    let mut blob = db.prepare("INSERT OR IGNORE INTO file_bytes VALUES (?1, ?2)")?;
    let mut entry = db.prepare("INSERT INTO file_versions VALUES (?1, ?2, ?3, ?4, ?5)")?;
    for (path, file) in files {
        let hash = Sha256::digest(&file.bytes);
        blob.execute(params![hash.as_slice(), file.bytes])?;
        entry.execute(params![session, key, path, file.mode, hash.as_slice()])?;
    }
    Ok(())
}

fn stored(db: &Connection, session: &str, key: &str) -> StoreResult<(String, usize)> {
    db.query_one(
        "SELECT revision, count FROM checkpoints WHERE session=?1 AND turn=?2",
        [session, key],
        |r| Ok((r.get(0)?, r.get::<_, u32>(1)? as usize)),
    )
    .map_err(|_| StoreError::Checkpoint)
}

fn load_tree(db: &Connection, session: &str, key: &str, count: usize) -> StoreResult<Tree> {
    let mut stmt = db.prepare(
        "SELECT path, mode, hash, data FROM file_versions JOIN file_bytes USING(hash)
        WHERE session=?1 AND turn=?2",
    )?;
    let mut rows = stmt.query([session, key])?;
    let mut files = Tree::new();
    let mut room = MAX_BYTES;
    while let Some(row) = rows.next()? {
        let bytes: Vec<u8> = row.get(3)?;
        let mode = row.get(1)?;
        if bytes.len() as u64 > room
            || mode > 0o777
            || files.len() >= MAX_FILES
            || Sha256::digest(&bytes).as_slice()
                != row
                    .get_ref(2)?
                    .as_blob()
                    .map_err(|_| StoreError::Checkpoint)?
        {
            return Err(StoreError::Checkpoint);
        }
        room -= bytes.len() as u64;
        files.insert(row.get(0)?, File { bytes, mode });
    }
    if count != files.len() {
        return Err(StoreError::Checkpoint);
    }
    Ok(files)
}

struct Change {
    path: PathBuf,
    backup: Option<PathBuf>,
    installed: bool,
}

#[derive(Default)]
pub(in crate::store) struct Restore {
    changes: Vec<Change>,
    committed: bool,
}

impl Restore {
    pub(in crate::store) fn finish(mut self) {
        self.committed = true;
    }

    fn apply(&mut self, root: &Path, current: &Tree, target: &Tree) -> StoreResult<()> {
        let names: std::collections::BTreeSet<_> = current
            .keys()
            .chain(target.keys())
            .filter(|name| current.get(*name) != target.get(*name))
            .collect();
        // A changed ignore rule can make a pre-existing private file look
        // like an addition. Do not infer deletions across that boundary.
        if names
            .iter()
            .any(|name| Path::new(name).ends_with(".gitignore"))
            && current.keys().any(|name| !target.contains_key(name))
        {
            return Err(StoreError::Checkpoint);
        }
        // Preflight the entire set before touching the first file. An ignored
        // file now occupying an old path is not part of the captured worktree.
        for name in &names {
            if read(&checked_path(root, name)?, MAX_BYTES)?.as_ref() != current.get(*name) {
                return Err(StoreError::Checkpoint);
            }
        }
        for name in names {
            let path = checked_path(root, name)?;
            let parent = path.parent().ok_or(StoreError::Checkpoint)?;
            fs::create_dir_all(parent)?;
            let backup = if let Some(before) = current.get(name) {
                let backup = parent.join(format!(
                    ".kavo-rewind-{}-{}",
                    std::process::id(),
                    self.changes.len()
                ));
                fs::hard_link(&path, &backup)?;
                if read(&backup, MAX_BYTES).ok().flatten().as_ref() != Some(before)
                    || fs::remove_file(&path).is_err()
                {
                    let _ = fs::remove_file(&backup);
                    return Err(StoreError::Checkpoint);
                }
                Some(backup)
            } else {
                None
            };
            self.changes.push(Change {
                path: path.clone(),
                backup,
                installed: false,
            });
            if let Some(after) = target.get(name) {
                let mut options = fs::OpenOptions::new();
                #[cfg(unix)]
                options.mode(0o600);
                let mut file = options.create_new(true).write(true).open(path)?;
                self.changes.last_mut().unwrap().installed = true;
                file.write_all(&after.bytes)?;
                #[cfg(unix)]
                file.set_permissions(fs::Permissions::from_mode(after.mode))?;
            }
        }
        Ok(())
    }
}

impl Drop for Restore {
    fn drop(&mut self) {
        for change in self.changes.iter().rev() {
            if !self.committed && change.installed {
                let _ = fs::remove_file(&change.path);
            }
            if let Some(backup) = &change.backup
                && (self.committed || fs::hard_link(backup, &change.path).is_ok())
            {
                let _ = fs::remove_file(backup);
            }
        }
    }
}

impl Snapshot {
    fn checkpoint_root(
        &self,
        db: &Connection,
        id: &str,
        key: &str,
    ) -> StoreResult<(PathBuf, usize)> {
        let (version, count) = stored(db, id, key)?;
        let s = self
            .sessions
            .iter()
            .find(|s| {
                s.id == id && !s.protected() && !s.archived && s.turns.iter().any(|t| t.key == key)
            })
            .ok_or(StoreError::Checkpoint)?;
        let p = self
            .projects
            .iter()
            .find(|p| p.id == s.project_id && !p.removed)
            .ok_or(StoreError::Checkpoint)?;
        let root = verify(&p.path, &p.identity).map_err(|_| StoreError::Checkpoint)?;
        if version != revision(&root)? {
            return Err(StoreError::Checkpoint);
        }
        Ok((root, count))
    }

    pub(in crate::store) fn can_restore(&self, db: &Connection, id: &str, key: &str) -> bool {
        self.checkpoint_root(db, id, key).is_ok()
    }

    pub(in crate::store) fn checkpoints(
        &self,
        tx: &Transaction<'_>,
        old: Option<&Self>,
    ) -> StoreResult<Restore> {
        let mut restore = Restore::default();
        let Some(old) = old else {
            return Ok(restore);
        };
        let mut remove = Vec::new();
        let mut prune = false;
        for session in &self.sessions {
            let Some(turn) = session
                .turns
                .last()
                .filter(|t| t.status == Status::Pending && t.sent_at.is_some())
            else {
                continue;
            };
            if !old
                .sessions
                .iter()
                .any(|s| s.id == session.id && session.turns.len() == s.turns.len() + 1)
            {
                continue;
            }
            let p = self
                .projects
                .iter()
                .find(|p| p.id == session.project_id)
                .ok_or(StoreError::Invalid)?;
            // A later writer in another conversation must never be undone
            // by this conversation's rewind, even after that writer exits.
            if turn.request.mode != Mode::ReadOnly && tx.table_exists(None, "checkpoints")? {
                for peer in &old.sessions {
                    if peer.id != session.id && old.overlaps(p, peer) {
                        prune |= remove_session(tx, &peer.id)?;
                    }
                }
            }
            if !Path::new(&p.path).join(".git").exists()
                || self
                    .sessions
                    .iter()
                    .any(|peer| peer.id != session.id && peer.protected() && self.overlaps(p, peer))
            {
                continue;
            }
            // Missing Git, unsupported files or a large tree must not block sending.
            tx.execute_batch("SAVEPOINT capture_files")?;
            if capture(tx, p, &session.id, &turn.key).is_err() {
                tx.execute_batch("ROLLBACK TO capture_files")?;
            }
            tx.execute_batch("RELEASE capture_files")?;
        }
        if let Some(action) = &self.rewind {
            let id = &action.session_id;
            let key = &action.turn_key;
            if action.restore_files {
                let (root, count) = old.checkpoint_root(tx, id, key)?;
                let target = load_tree(tx, id, key, count)?;
                let current = tree(&root)?;
                old.checkpoint_root(tx, id, key)?;
                restore
                    .apply(&root, &current, &target)
                    .map_err(|_| StoreError::Checkpoint)?;
            }
            let session = old
                .sessions
                .iter()
                .find(|s| s.id == *id)
                .ok_or(StoreError::Invalid)?;
            for turn in session.turns.iter().skip_while(|t| t.key != *key) {
                remove.push((id, &turn.key));
            }
        }
        if self.delete_session.is_some() || !remove.is_empty() {
            if tx.table_exists(None, "turn_diffs")? {
                if let Some(id) = &self.delete_session {
                    tx.execute("DELETE FROM turn_diffs WHERE session=?1", [id])?;
                }
                for (id, key) in &remove {
                    tx.execute(
                        "DELETE FROM turn_diffs WHERE session=?1 AND turn=?2",
                        [id, key],
                    )?;
                }
            }
            if !tx.table_exists(None, "checkpoints")? {
                return Ok(restore);
            }
            if let Some(id) = &self.delete_session {
                prune |= remove_session(tx, id)?;
            }
            for (id, key) in remove {
                if tx.execute(
                    "DELETE FROM checkpoints WHERE session=?1 AND turn=?2",
                    [id, key],
                )? > 0
                {
                    tx.execute(
                        "DELETE FROM file_versions WHERE session=?1 AND turn=?2",
                        [id, key],
                    )?;
                    prune = true;
                }
            }
        }
        if prune {
            tx.execute(
                "DELETE FROM file_bytes WHERE hash NOT IN (SELECT hash FROM file_versions)",
                [],
            )?;
        }
        Ok(restore)
    }
}

fn remove_session(db: &Connection, id: &str) -> StoreResult<bool> {
    if db.execute("DELETE FROM checkpoints WHERE session=?1", [id])? == 0 {
        return Ok(false);
    }
    db.execute("DELETE FROM file_versions WHERE session=?1", [id])?;
    Ok(true)
}
