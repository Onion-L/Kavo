use super::*;
use serde_json::{Value, json};
use std::sync::atomic::{AtomicUsize, Ordering};

mod indexed;
mod perf;

fn db_status(db: &Connection, counter: i32) -> i32 {
    let mut current = 0;
    let mut high = 0;
    let status = unsafe {
        rusqlite::ffi::sqlite3_db_status(db.handle(), counter, &mut current, &mut high, 0)
    };
    assert_eq!(status, rusqlite::ffi::SQLITE_OK);
    current
}

struct Temp(PathBuf);

impl Temp {
    fn new() -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let dir = std::env::temp_dir().join(format!(
            "kavo-store-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&dir).unwrap();
        Self(dir)
    }
}

impl Drop for Temp {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.0).unwrap();
    }
}

fn workspace(root: &Path) -> Value {
    let project = |id: &str, identity: &str| json!({"id": id, "path": root.join(id).join("示例"), "name": "示例", "identity": identity});
    let session = |id: &str, project: &str, identity: &str, harness: &str| {
        json!({
            "id": id, "projectId": project, "identity": identity,
            "title": "你好", "updated": 42, "turns": [], "needsReview": false,
            "draft": {
                "id": format!("draft-{id}"), "harness": harness, "revision": 1, "text": "你好", "files": [],
                "settings": {"model": "model", "effort": "", "mode": "readOnly"}
            },
            "activeBindingId": format!("binding-{id}"), "bindings": [{
                "id": format!("binding-{id}"), "harness": harness, "command": harness,
                "threadId": "same-native-id", "confirmedModel": ""
            }]
        })
    };
    json!({
        "revision": 1,
        "projects": [project("p1", "1:5"), project("p2", "1:6")],
        "sessions": [session("s1", "p1", "1:5", "codex"), session("s2", "p2", "1:6", "opencode")],
        "current": "s1",
        "preferences": {
            "left": true, "right": false, "leftWidth": 200, "rightWidth": 400,
            "command": "codex", "favorites": []
        }
    })
}

fn read(dir: &Path) -> Option<Value> {
    let mut db = open(dir).unwrap();
    let tx = db.transaction().unwrap();
    let raw: Value = serde_json::from_str(&snapshot(&tx).unwrap()?).unwrap();
    if raw.get("base").is_some() {
        Some(serde_json::to_value(stored_snapshot(&tx).unwrap()?).unwrap())
    } else {
        Some(raw)
    }
}

fn write(dir: &Path, value: &Value) -> StoreResult<()> {
    let mut db = open(dir)?;
    let tx = db.transaction()?;
    write_snapshot(&tx, &value.to_string())?;
    tx.commit()?;
    Ok(())
}

#[test]
fn test_paths_do_not_fall_back_to_the_real_library() {
    let home = Some(PathBuf::from("/home"));
    let log = Some(PathBuf::from("/tmp/run/starts"));
    assert_eq!(
        directory(None, None, home.clone()).unwrap(),
        Path::new("/home/Library/Application Support/Kavo")
    );
    assert_eq!(
        directory(None, log.clone(), home.clone()).unwrap(),
        Path::new("/tmp/run/kavo-test")
    );
    assert_eq!(
        directory(Some("/tmp/other".into()), log, home.clone()).unwrap(),
        Path::new("/tmp/other")
    );
    assert!(directory(Some("".into()), None, home.clone()).is_err());
    assert!(directory(None, Some("starts".into()), home).is_err());
}

#[test]
fn v2_rejects_unavailable_harness_even_in_the_first_snapshot() {
    let root = Temp::new();
    let mut data = workspace(&root.0);
    data["sessions"][0]["bindings"][0]["harness"] = json!("gemini");
    data["sessions"][0]["draft"]["harness"] = json!("gemini");
    assert_eq!(commit(&root.0, &data), Err(StoreError::Invalid));
    assert_eq!(read(&root.0), None);
}

#[test]
fn empty_then_reopen_and_restore_closed_copy_preserves_distinct_bindings() {
    let root = Temp::new();
    let dir = root.0.join("store");
    let copy = root.0.join("copy");
    let data = workspace(&root.0);
    let mut files = Vec::new();
    for project in data["projects"].as_array().unwrap() {
        let path = Path::new(project["path"].as_str().unwrap());
        fs::create_dir_all(path).unwrap();
        let file = path.join("untouched");
        fs::write(&file, "原样保留").unwrap();
        files.push(file);
    }
    assert_eq!(read(&dir), None);
    commit(&dir, &data).unwrap();
    assert_eq!(read(&dir), Some(data.clone()));
    fs::create_dir(&copy).unwrap();
    fs::copy(dir.join(DATABASE), copy.join(DATABASE)).unwrap();
    let mut next = data.clone();
    next["revision"] = json!(2);
    next["current"] = json!("s2");
    commit(&dir, &next).unwrap();
    assert_eq!(read(&copy), Some(data));
    assert_eq!(read(&dir), Some(next));
    for file in files {
        assert_eq!(fs::read_to_string(&file).unwrap(), "原样保留");
        assert_eq!(file.parent().unwrap().read_dir().unwrap().count(), 1);
    }
}

#[test]
fn interrupted_creation_and_interrupted_update_roll_back() {
    let dir = Temp::new();
    let path = dir.0.join(DATABASE);
    {
        let mut db = Connection::open(&path).unwrap();
        let tx = db.transaction().unwrap();
        initialize(&tx).unwrap();
    }
    let db = Connection::open(&path).unwrap();
    for sql in [
        "PRAGMA user_version",
        "PRAGMA application_id",
        "SELECT count(*) FROM sqlite_master",
    ] {
        assert_eq!(
            db.query_one(sql, [], |row| row.get::<_, i64>(0)).unwrap(),
            0
        );
    }
    drop(db);
    let data = workspace(&dir.0);
    write(&dir.0, &data).unwrap();
    {
        let mut db = open(&dir.0).unwrap();
        let tx = db.transaction().unwrap();
        write_snapshot(&tx, "{}").unwrap();
    }
    assert_eq!(read(&dir.0), Some(data));
}

#[test]
fn refuses_newer_and_foreign_databases_without_rewriting_them() {
    let dir = Temp::new();
    let path = dir.0.join(DATABASE);
    write(&dir.0, &workspace(&dir.0)).unwrap();
    open(&dir.0)
        .unwrap()
        .pragma_update(None, "user_version", VERSION + 1)
        .unwrap();
    let bytes = fs::read(&path).unwrap();
    assert_eq!(open(&dir.0).unwrap_err(), StoreError::NewerVersion);
    assert_eq!(fs::read(&path).unwrap(), bytes);

    let other = Temp::new();
    let path = other.0.join(DATABASE);
    Connection::open(&path)
        .unwrap()
        .execute_batch("CREATE TABLE unrelated (id INTEGER)")
        .unwrap();
    let bytes = fs::read(&path).unwrap();
    assert_eq!(open(&other.0).unwrap_err(), StoreError::Incompatible);
    assert_eq!(fs::read(&path).unwrap(), bytes);
    fs::write(&path, b"not a database").unwrap();
    assert!(open(&other.0).is_err());
    assert_eq!(fs::read(&path).unwrap(), b"not a database");
}

#[cfg(unix)]
#[test]
fn private_creation_and_read_only_failure_leave_the_original_untouched() {
    use std::os::unix::fs::{PermissionsExt, symlink};
    let root = Temp::new();
    let dir = root.0.join("private");
    let file = dir.join(DATABASE);
    let data = workspace(&root.0);
    commit(&dir, &data).unwrap();
    for path in [&dir, &file] {
        assert_eq!(path.metadata().unwrap().permissions().mode() & 0o077, 0);
    }
    let bytes = fs::read(&file).unwrap();
    fs::set_permissions(&file, fs::Permissions::from_mode(0o400)).unwrap();
    let mut next = data.clone();
    next["revision"] = json!(2);
    assert_eq!(commit(&dir, &next), Err(StoreError::ReadOnly));
    assert_eq!(
        select(&mut open(&dir).unwrap(), "s2", 2),
        Err(StoreError::ReadOnly)
    );
    assert_eq!(fs::read(&file).unwrap(), bytes);
    assert_eq!(read(&dir), Some(data));
    symlink(&file, root.0.join(DATABASE)).unwrap();
    assert!(open(&root.0).is_err());
    assert_eq!(fs::read(&file).unwrap(), bytes);
}

fn persisted(dir: &Path) -> Value {
    let raw = load(&mut open(dir).unwrap()).unwrap();
    serde_json::from_str(&raw).unwrap()
}

fn commit(dir: &Path, data: &Value) -> StoreResult<()> {
    save(&mut open(dir)?, &data.to_string())
}

#[test]
fn navigation_commits_only_the_selection_and_serializes_with_draft_writes() {
    let root = Temp::new();
    let dir = &root.0;
    let mut data = history(dir);
    let second = data["sessions"].as_array_mut().unwrap().pop().unwrap();
    commit(dir, &data).unwrap();
    let mut db = open(dir).unwrap();
    assert_eq!(select(&mut db, "s2", 2), Err(StoreError::Invalid));
    data["sessions"].as_array_mut().unwrap().push(second);
    data["revision"] = json!(2);
    commit(dir, &data).unwrap();
    db.execute_batch(
        "CREATE TEMP TRIGGER no_snapshot BEFORE UPDATE ON workspace
         BEGIN SELECT RAISE(ABORT, 'unexpected snapshot write'); END;",
    )
    .unwrap();
    select(&mut db, "s2", 3).unwrap();
    assert_eq!(select(&mut db, "s1", 3), Err(StoreError::StaleRevision));
    assert_eq!(select(&mut db, "s1", 5), Err(StoreError::StaleRevision));
    assert_eq!(
        select(&mut db, "s1", records::MAX_REVISION + 1),
        Err(StoreError::Invalid)
    );
    assert_eq!(read(dir).unwrap(), data);
    data["revision"] = json!(3);
    assert_eq!(commit(dir, &data), Err(StoreError::StaleRevision));
    data["current"] = json!("s2");
    assert_eq!(persisted(dir)["snapshot"], data);
    data["revision"] = json!(4);
    data["sessions"][1]["draft"]["text"] = json!("新草稿");
    data["sessions"][1]["draft"]["revision"] = json!(2);
    commit(dir, &data).unwrap();
    assert_eq!(select(&mut db, "s1", 4), Err(StoreError::StaleRevision));
    select(&mut db, "s1", 5).unwrap();
    data["revision"] = json!(5);
    data["current"] = json!("s1");
    assert_eq!(persisted(dir)["snapshot"], data);
}

fn history(root: &Path) -> Value {
    let mut data = workspace(root);
    let session = &mut data["sessions"][0];
    session["turns"] = json!([{
        "key":"t1", "turnId":"same-native-id", "bindingId":"binding-s1",
        "request":session["draft"]["settings"], "confirmedModel":"model",
        "consumed":session["draft"], "status":"completed",
        "items":[
            {"kind":"user", "id":"t1:1", "nativeId":"", "text":"你好"},
            {"kind":"tools", "id":"t1:2", "nativeId":"", "calls":[{
                "id":"5","action":"Read","target":"文件","invocation":"","cwd":"/tmp/project",
                "output":"示例","state":"done","exitCode":0,"verdict":"once","truncated":true
            }]},
            {"kind":"reply","id":"t1:3","nativeId":"r2","text":"已读。"}
        ]
    }]);
    session["draft"]["revision"] = json!(2);
    session["draft"]["text"] = json!("");
    data
}

#[test]
fn message_questions_belong_to_a_completed_reply_on_the_same_thread() {
    let root = Temp::new();
    let mut data = history(&root.0);
    data["sessions"][0]["pendingQuestions"] = json!([{
        "turnKey":"t1", "nativeId":"r2", "bindingId":"binding-s1", "threadId":"same-native-id",
        "prompts":[{"question":"Where?"}]
    }]);
    assert!(records::Snapshot::parse(&data.to_string()).is_ok());
    for (key, value) in [
        ("threadId", json!("other")),
        ("turnKey", json!("other")),
        ("nativeId", json!("other")),
        ("bindingId", json!("binding-s2")),
        ("respondingTurn", json!("t1")),
        (
            "prompts",
            json!([{"question":"Password?", "isSecret":true}]),
        ),
        ("prompts", json!([{"question":"Where?", "id":"raw-handle"}])),
        ("prompts", json!([{"question":"Where?", "approval":true}])),
    ] {
        let mut bad = data.clone();
        bad["sessions"][0]["pendingQuestions"][0][key] = value;
        assert!(records::Snapshot::parse(&bad.to_string()).is_err(), "{key}");
    }
}

#[test]
fn offline_alternating_drafts_reopen_with_ordered_items_and_preferences() {
    let root = Temp::new();
    let dir = &root.0;
    assert_eq!(persisted(dir), json!({"snapshot":null,"receipts":[]}));
    let mut data = history(dir);
    commit(dir, &data).unwrap();
    for (index, id, revision) in [(0, "s1", 4), (1, "s2", 3), (0, "s1", 8)] {
        data["revision"] = json!(data["revision"].as_u64().unwrap() + 1);
        data["current"] = json!(id);
        let session = &mut data["sessions"][index];
        session["draft"]["text"] = json!(format!("问题 {id} {revision}"));
        session["draft"]["revision"] = json!(revision);
        session["draft"]["settings"]["effort"] = json!("high");
        session["draft"]["files"] = json!(["src/文 件.rs"]);
        session["title"] = json!(format!("已改名 {id}"));
        data["preferences"]["rightWidth"] = json!(345.5);
        data["preferences"]["favorites"] = json!(["x", "model"]);
        commit(dir, &data).unwrap();
        assert_eq!(persisted(dir), json!({"snapshot":data, "receipts":[]}));
    }
    assert!(!Path::new(data["projects"][0]["path"].as_str().unwrap()).exists());
}

#[test]
#[cfg(unix)]
fn history_owner_excludes_other_instances_until_exit() {
    if let Some(expected) = env::var_os("KAVO_HISTORY_OWNER_PROBE") {
        assert!(LocalStore::is_test_store());
        if expected == "busy" {
            assert_eq!(local_db().unwrap_err().code(), "store.inUse");
        } else {
            drop(local_db().unwrap());
            drop(local_db().unwrap());
            let dir = fs::File::open(local_directory().unwrap()).unwrap();
            assert!(matches!(dir.try_lock(), Err(fs::TryLockError::WouldBlock)));
        }
        return;
    }
    let root = Temp::new();
    let path = root.0.join("kavo-test");
    fs::create_dir(&path).unwrap();
    let run = |expected: &str| {
        let output = std::process::Command::new(env::current_exe().unwrap())
            .args([
                "--exact",
                "store::tests::history_owner_excludes_other_instances_until_exit",
            ])
            .env("KAVO_HISTORY_OWNER_PROBE", expected)
            .env("KAVO_LAUNCH_LOG", root.0.join("starts"))
            .env_remove("KAVO_DATA_DIR")
            .env_remove("KAVO_TEST_PER_PROCESS")
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stdout)
        );
    };
    let owner = fs::File::open(&path).unwrap();
    owner.try_lock().unwrap();
    run("busy");
    assert!(!path.join(DATABASE).exists());
    drop(owner);
    run("open");
    fs::File::open(path).unwrap().try_lock().unwrap();
}

#[test]
fn competing_writes_and_late_drafts_cannot_overwrite_the_current_text() {
    let root = Temp::new();
    let dir = &root.0;
    let mut first = workspace(dir);
    first["revision"] = json!(2);
    assert_eq!(commit(dir, &first), Err(StoreError::StaleRevision));
    first["revision"] = json!(1);
    commit(dir, &first).unwrap();
    let mut next = first.clone();
    next["revision"] = json!(2);
    next["sessions"][0]["draft"]["revision"] = json!(8);
    let mut other = next.clone();
    next["sessions"][0]["draft"]["text"] = json!("甲");
    other["sessions"][0]["draft"]["text"] = json!("乙");
    let winner = std::thread::scope(|scope| {
        let a = scope.spawn(|| commit(dir, &next));
        let b = scope.spawn(|| commit(dir, &other));
        match (a.join().unwrap(), b.join().unwrap()) {
            (Ok(()), Err(StoreError::StaleRevision)) => &next,
            (Err(StoreError::StaleRevision), Ok(())) => &other,
            pair => panic!("Expected one commit: {pair:?}"),
        }
    });
    assert_eq!(commit(dir, &first), Err(StoreError::StaleRevision));
    let mut late = winner.clone();
    late["revision"] = json!(3);
    for (key, value) in [
        ("revision", json!(7)),
        ("text", json!("迟到")),
        ("files", json!(["file.rs"])),
        (
            "settings",
            json!({"mode":"confirm","model":"other","effort":""}),
        ),
    ] {
        let mut attempt = late.clone();
        attempt["sessions"][0]["draft"][key] = value;
        assert_eq!(commit(dir, &attempt), Err(StoreError::StaleDraft));
    }
    assert_eq!(persisted(dir)["snapshot"], *winner);
    late["sessions"][1]["title"] = json!("仅改标题");
    commit(dir, &late).unwrap();
}

#[test]
fn failed_commit_preserves_the_previous_version_and_allows_a_retry() {
    let root = Temp::new();
    let dir = &root.0;
    let first = workspace(dir);
    commit(dir, &first).unwrap();
    let mut next = first.clone();
    next["revision"] = json!(2);
    next["sessions"][1]["draft"]["text"] = json!("新文字");
    next["sessions"][1]["draft"]["revision"] = json!(9);
    let mut db = open(dir).unwrap();
    db.execute_batch(
        "CREATE TEMP TRIGGER stop_write AFTER UPDATE ON workspace
        BEGIN SELECT RAISE(ABORT, 'simulated save failure'); END;",
    )
    .unwrap();
    let error = save(&mut db, &next.to_string()).unwrap_err();
    assert_eq!(error.code(), "store.unavailable");
    assert_eq!(persisted(dir)["snapshot"], first);
    commit(dir, &next).unwrap();
    assert_eq!(persisted(dir)["snapshot"], next);
}

#[test]
fn message_ids_must_be_nonempty_and_unique_on_short_and_long_turns() {
    for count in [2usize, 4, 5, 64] {
        let mut data = history(Path::new("/perf"));
        let items = &mut data["sessions"][0]["turns"][0]["items"];
        *items = (0..count)
            .map(|i| json!({"id":i.to_string(), "kind":"reply", "nativeId":"", "text":"ok"}))
            .collect();
        assert!(Snapshot::parse(&data.to_string()).is_ok());
        for id in ["", "0"] {
            data["sessions"][0]["turns"][0]["items"][count - 1]["id"] = json!(id);
            assert!(matches!(
                Snapshot::parse(&data.to_string()),
                Err(StoreError::Invalid)
            ));
        }
    }
}

#[test]
fn rejects_unrecognized_fields_and_changes_of_owner() {
    let root = Temp::new();
    let dir = &root.0;
    let first = history(dir);
    commit(dir, &first).unwrap();
    for path in [
        "/sessions/0/turns/0/items/1/calls/0",
        "/sessions/0/turns/0/items/0",
        "/sessions/1/draft",
        "/preferences",
    ] {
        let mut next = first.clone();
        next["revision"] = json!(2);
        next.pointer_mut(path).unwrap()["approvalToken"] = json!("dummy");
        assert_eq!(commit(dir, &next), Err(StoreError::Invalid));
    }
    for (path, value) in [
        ("/projects/0/path", json!("/different")),
        ("/sessions/0/identity", json!("1:333")),
        ("/sessions/0/bindings/0/command", json!("other")),
        ("/sessions/0/bindings/0/threadId", json!("replacement")),
        ("/sessions/0/draft/id", json!("draft-s2")),
        ("/sessions/0/draft/files", json!(["../outside"])),
        ("/sessions/0/turns/0/bindingId", json!("binding-s2")),
        ("/sessions/0/turns", json!([])),
        ("/sessions/0/turns/0/consumed/text", json!("changed")),
        ("/sessions/0/turns/0/key", json!("changed")),
        ("/sessions/0/turns/0/items/0/id", json!("t1:2")),
        ("/sessions/1/id", json!("s1")),
        ("/sessions", json!([])),
        ("/current", json!("missing")),
    ] {
        let mut next = first.clone();
        next["revision"] = json!(2);
        *next.pointer_mut(path).unwrap() = value;
        assert_eq!(commit(dir, &next), Err(StoreError::Invalid));
    }
    assert_eq!(persisted(dir)["snapshot"], first);
}

#[test]
fn unbound_drafts_and_repairing_a_missing_command_need_no_session_restart() {
    let root = Temp::new();
    let dir = &root.0;
    let mut data = workspace(dir);
    data["sessions"][0]["bindings"] = json!([]);
    data["sessions"][0]["activeBindingId"] = Value::Null;
    data["sessions"][0]["draft"]["revision"] = json!(0);
    commit(dir, &data).unwrap();
    assert_eq!(persisted(dir)["snapshot"], data);
    let mut attempted = history(dir);
    attempted["revision"] = json!(2);
    let row = &mut attempted["sessions"][0];
    row["bindings"][0]["threadId"] = json!("");
    row["bindings"][0]["command"] = json!("missing");
    row["turns"][0]["turnId"] = json!("");
    row["turns"][0]["status"] = json!("notSent");
    row["turns"][0]["items"].as_array_mut().unwrap().truncate(1);
    commit(dir, &attempted).unwrap();
    attempted["revision"] = json!(3);
    attempted["sessions"][0]["bindings"][0]["command"] = json!("fixed");
    commit(dir, &attempted).unwrap();
    assert_eq!(persisted(dir)["snapshot"], attempted);
    attempted["revision"] = json!(4);
    attempted["sessions"][0]["bindings"][0]["threadId"] = json!("thread");
    commit(dir, &attempted).unwrap();
    attempted["revision"] = json!(5);
    attempted["sessions"][0]["bindings"][0]["command"] = json!("other");
    assert_eq!(commit(dir, &attempted), Err(StoreError::Invalid));
}

#[test]
fn malformed_existing_records_are_never_overwritten() {
    let root = Temp::new();
    let dir = &root.0;
    write(dir, &json!({"revision":0})).unwrap();
    assert_eq!(load(&mut open(dir).unwrap()), Err(StoreError::Incompatible));
    assert_eq!(commit(dir, &workspace(dir)), Err(StoreError::Incompatible));
    assert_eq!(read(dir), Some(json!({"revision":0})));
}

#[test]
fn terminal_turns_are_immutable_even_with_a_newer_snapshot() {
    for status in ["completed", "interrupted", "notSent", "failed", "unknown"] {
        let root = Temp::new();
        let dir = &root.0;
        let mut original = history(dir);
        original["sessions"][0]["turns"][0]["status"] = json!(status);
        commit(dir, &original).unwrap();

        let mut reordered = original["sessions"][0]["turns"][0]["items"].clone();
        reordered.as_array_mut().unwrap().swap(1, 2);
        for (path, value) in [
            ("/items", json!([])),
            ("/items", reordered),
            ("/items/0/id", json!("renamed")),
            ("/items/1/calls/0/id", json!("renamed")),
            ("/items/2/text", json!("changed")),
            ("/status", json!("pending")),
        ] {
            let mut next = original.clone();
            next["revision"] = json!(2);
            *next["sessions"][0]["turns"][0].pointer_mut(path).unwrap() = value;
            assert_eq!(
                commit(dir, &next),
                Err(StoreError::Invalid),
                "{status} {path}"
            );
            assert_eq!(persisted(dir)["snapshot"], original);
        }
    }
}

mod migration;
mod receipts;

#[test]
fn first_snapshot_checks_active_binding_and_the_source_of_every_draft() {
    let root = Temp::new();
    let data = history(&root.0);
    let bindings = &data["sessions"][0]["bindings"];
    for (field, value) in [
        ("/activeBindingId", Value::Null),
        ("/activeBindingId", json!("binding-s2")),
        ("/bindings", json!([])),
        ("/bindings", json!([bindings[0], bindings[0]])),
        ("/draft/harness", json!("opencode")),
        ("/turns/0/consumed/harness", json!("opencode")),
    ] {
        let mut bad = data.clone();
        *bad["sessions"][0].pointer_mut(field).unwrap() = value;
        assert_eq!(commit(&root.0, &bad), Err(StoreError::Invalid));
    }
    let mut defaults = data.clone();
    let row = &mut defaults["sessions"][0];
    row["draft"].as_object_mut().unwrap().remove("harness");
    row["turns"][0]["consumed"]
        .as_object_mut()
        .unwrap()
        .remove("harness");
    commit(&root.0, &defaults).unwrap();
    assert_eq!(persisted(&root.0)["snapshot"], data);
}

#[test]
fn lifecycle_changes_selection_and_only_deletes_the_named_idle_session() {
    let root = Temp::new();
    let mut db = open(&root.0).unwrap();
    let mut data = workspace(&root.0);
    save(&mut db, &data.to_string()).unwrap();
    data["revision"] = json!(2);
    data["sessions"][1]["archived"] = json!(true);
    save(&mut db, &data.to_string()).unwrap();
    assert_eq!(select(&mut db, "s2", 3), Err(StoreError::Invalid));
    data["revision"] = json!(3);
    data["sessions"][1]["archived"] = json!(false);
    data["projects"][1]["removed"] = json!(true);
    save(&mut db, &data.to_string()).unwrap();
    assert_eq!(select(&mut db, "s2", 4), Err(StoreError::Invalid));
    data["revision"] = json!(4);
    data["projects"][1]["removed"] = json!(false);
    save(&mut db, &data.to_string()).unwrap();
    select(&mut db, "s2", 5).unwrap();
    data["revision"] = json!(6);
    data["sessions"].as_array_mut().unwrap().pop();
    assert_eq!(save(&mut db, &data.to_string()), Err(StoreError::Invalid));
    data["deleteSession"] = json!("s1");
    assert_eq!(save(&mut db, &data.to_string()), Err(StoreError::Invalid));
    data["deleteSession"] = json!("s2");
    save(&mut db, &data.to_string()).unwrap();
    assert_eq!(select(&mut db, "s2", 7), Err(StoreError::Invalid));
    assert!(read(&root.0).unwrap().get("deleteSession").is_none());
}

#[test]
fn lifecycle_never_hides_an_unresolved_session() {
    let root = Temp::new();
    let mut data = workspace(&root.0);
    data["sessions"][1]["needsReview"] = json!(true);
    commit(&root.0, &data).unwrap();
    data["revision"] = json!(2);
    data["sessions"][1]["needsReview"] = json!(false);
    data["sessions"][1]["archived"] = json!(true);
    assert_eq!(commit(&root.0, &data), Err(StoreError::Invalid));
    data["sessions"].as_array_mut().unwrap().pop();
    data["deleteSession"] = json!("s2");
    assert_eq!(commit(&root.0, &data), Err(StoreError::Invalid));
}

#[test]
fn v5_three_providers_can_share_native_ids_but_never_repeat_a_provider() {
    let root = Temp::new();
    let mut data = workspace(&root.0);
    let b = data["sessions"][0]["bindings"][0].clone();
    let mut second = b.clone();
    second["id"] = json!("open");
    second["harness"] = json!("opencode");
    let mut third = b.clone();
    third["id"] = json!("third");
    data["sessions"][0]["bindings"] = json!([b, second, third]);
    assert_eq!(commit(&root.0, &data), Err(StoreError::Invalid));
    data["sessions"][0]["bindings"][2]["harness"] = json!("claude");
    commit(&root.0, &data).unwrap();
    assert_eq!(persisted(&root.0)["snapshot"], data);
}

#[test]
fn attachment_blobs_are_shared_and_removed_only_with_the_last_reference() {
    let root = Temp::new();
    let mut db = open(&root.0).unwrap();
    let text = "示例\n".as_bytes().to_vec();
    let mut file: Value =
        serde_json::from_str(&attachments::prepare("sample.txt", text.clone(), false).unwrap())
            .unwrap();
    let mut data = workspace(&root.0);
    data["sessions"][0]["draft"]["attachments"] = json!([file]);
    data["sessions"][1]["draft"]["attachments"] = json!([file]);
    save(&mut db, &data.to_string()).unwrap();
    let count = |db: &Connection| {
        db.query_one("SELECT COUNT(*) FROM attachments", [], |r| {
            r.get::<_, i64>(0)
        })
        .unwrap()
    };
    assert_eq!(count(&db), 1);
    file.as_object_mut().unwrap().remove("data");
    data = persisted(&root.0)["snapshot"].take();
    assert_eq!(data["sessions"][0]["draft"]["attachments"], json!([file]));
    let entry = serde_json::from_value::<attachments::Attachment>(file.clone()).unwrap();
    assert_eq!(entry.read(&db).unwrap(), text);
    data["revision"] = json!(2);
    data["sessions"][0]["draft"]["attachments"] = json!([]);
    assert_eq!(
        save(&mut db, &data.to_string()),
        Err(StoreError::StaleDraft)
    );
    data["sessions"][0]["draft"]["revision"] = json!(2);
    save(&mut db, &data.to_string()).unwrap();
    assert_eq!(count(&db), 1);
    db.execute("UPDATE attachments SET data = zeroblob(length(data))", [])
        .unwrap();
    assert!(entry.read(&db).is_err());
    data["revision"] = json!(3);
    data["sessions"][1]["draft"]["attachments"] = json!([]);
    data["sessions"][1]["draft"]["revision"] = json!(2);
    save(&mut db, &data.to_string()).unwrap();
    assert_eq!(count(&db), 0);
    data["revision"] = json!(4);
    data["sessions"][1]["draft"]["attachments"] = json!([file]);
    data["sessions"][1]["draft"]["revision"] = json!(3);
    assert!(save(&mut db, &data.to_string()).is_err());
    assert_eq!(persisted(&root.0)["snapshot"]["revision"], 3);
}

#[test]
fn attachment_import_limits_input_and_reencodes_images() {
    use image::{DynamicImage, ImageFormat};
    for (name, data, image) in [
        ("fake.png", b"bad".to_vec(), true),
        ("../other", vec![1], false),
        ("raw.dat", vec![0, 1], false),
        ("large.log", vec![b'a'; 32769], false),
        ("invalid.txt", vec![0xff], false),
    ] {
        assert!(attachments::prepare(name, data, image).is_err());
    }
    let mut bytes = io::Cursor::new(Vec::new());
    DynamicImage::new_rgb8(2150, 25)
        .write_to(&mut bytes, ImageFormat::Png)
        .unwrap();
    let mut bytes = bytes.into_inner();
    bytes.extend_from_slice(b"hidden tail");
    let mut img: attachments::Attachment =
        serde_json::from_str(&attachments::prepare("截图.png", bytes, true).unwrap()).unwrap();
    let db = Connection::open_in_memory().unwrap();
    img.save(&db).unwrap();
    assert!(img.data.is_none());
    let decoded = img.read(&db).unwrap();
    assert!(!decoded.ends_with(b"hidden tail"));
    let items: Vec<_> = (0..6)
        .map(|i| {
            serde_json::from_str::<attachments::Attachment>(
                &attachments::prepare(&format!("item-{i}.txt"), vec![b'a' + i], false).unwrap(),
            )
            .unwrap()
        })
        .collect();
    assert!(attachments::valid(&items));
    assert_eq!(image::load_from_memory(&decoded).unwrap().width(), 1920);
    assert!(
        img.preview(&db)
            .unwrap()
            .starts_with("data:image/png;base64,")
    );
}

#[test]
fn project_logo_validates_format_and_scales_to_icon_bounds() {
    use base64::prelude::*;
    use image::{DynamicImage, ImageFormat, Rgba, RgbaImage};
    for data in [
        Vec::new(),
        b"not an image".to_vec(),
        b"<html><body>hi</body></html>".to_vec(),
        b"<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>".to_vec(),
        b"<svg xmlns='http://www.w3.org/2000/svg'><foreignObject/></svg>".to_vec(),
        b"<!DOCTYPE svg [<!ENTITY x 'y'>]><svg xmlns='http://www.w3.org/2000/svg'/>".to_vec(),
        b"<?xml-stylesheet href='https://evil.example/a.css'?><svg xmlns='http://www.w3.org/2000/svg'/>".to_vec(),
        b"<svg xmlns='http://www.w3.org/2000/svg' xml:base='https://evil.example'/>".to_vec(),
        b"<svg xmlns='http://www.w3.org/2000/svg'><style>@import 'https://evil.example';</style></svg>".to_vec(),
        b"<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>".to_vec(),
        b"<svg xmlns='http://www.w3.org/2000/svg'><use href='https://evil.example/a.svg#x'/></svg>".to_vec(),
        b"<svg xmlns='http://www.w3.org/2000/svg' xmlns:xlink='http://www.w3.org/1999/xlink'><use xlink:href='file:///etc/passwd'/></svg>".to_vec(),
        b"<svg xmlns='http://www.w3.org/2000/svg'><rect fill='url(https://evil.example/g)'/></svg>".to_vec(),
        b"<svg xmlns='http://www.w3.org/2000/svg'><image href='#x'/></svg>".to_vec(),
        format!("<svg xmlns='http://www.w3.org/2000/svg'>{}</svg>", "a".repeat(65 * 1024)).into_bytes(),
    ] {
        assert!(attachments::prepare_logo(data).is_err());
    }
    let clean_svg = br##"<?xml version="1.0" encoding="UTF-8"?>
<!-- logo -->
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 24 24">
  <defs><linearGradient id="g"><stop stop-color="#fff"/></linearGradient><rect id="r" width="24" height="24"/></defs>
  <use xlink:href="#r" fill="url(#g)"/>
</svg>"##;
    let svg_url = attachments::prepare_logo(clean_svg.to_vec()).unwrap();
    let svg_b64 = svg_url.strip_prefix("data:image/svg+xml;base64,").unwrap();
    assert_eq!(BASE64_STANDARD.decode(svg_b64).unwrap(), clean_svg);
    let make_png = |size: u32| {
        let mut out = io::Cursor::new(Vec::new());
        DynamicImage::new_rgba8(size, size)
            .write_to(&mut out, ImageFormat::Png)
            .unwrap();
        out.into_inner()
    };
    let make_icns = |entries: &[(&[u8; 4], &[u8])]| {
        let total: usize = 8 + entries.iter().map(|(_, data)| 8 + data.len()).sum::<usize>();
        let mut buf = Vec::with_capacity(total);
        buf.extend_from_slice(b"icns");
        buf.extend_from_slice(&(total as u32).to_be_bytes());
        for (kind, data) in entries {
            buf.extend_from_slice(*kind);
            buf.extend_from_slice(&((8 + data.len()) as u32).to_be_bytes());
            buf.extend_from_slice(data);
        }
        buf
    };
    let icns = make_icns(&[
        (b"icp5", &make_png(32)),
        (b"ic08", &make_png(256)),
        (b"ic07", &make_png(128)),
    ]);
    let icns_url = attachments::prepare_logo(icns).unwrap();
    let icns_payload = icns_url.strip_prefix("data:image/png;base64,").unwrap();
    let icns_decoded = BASE64_STANDARD.decode(icns_payload).unwrap();
    assert_eq!(image::load_from_memory(&icns_decoded).unwrap().width(), 128);
    let small_icns = make_icns(&[(b"icp6", &make_png(64))]);
    let small_url = attachments::prepare_logo(small_icns).unwrap();
    let small_decoded = BASE64_STANDARD
        .decode(small_url.strip_prefix("data:image/png;base64,").unwrap())
        .unwrap();
    assert_eq!(image::load_from_memory(&small_decoded).unwrap().width(), 64);
    assert!(attachments::prepare_logo(make_icns(&[(b"ic07", b"not-png")])).is_err());
    assert!(attachments::prepare_logo(b"icns\x00\x00\x00\x10ic07\x00\x00\x00\x04".to_vec()).is_err());
    let mut img = RgbaImage::new(320, 160);
    img.put_pixel(0, 0, Rgba([0, 0, 0, 0]));
    img.put_pixel(160, 80, Rgba([31, 111, 235, 255]));
    let mut bytes = io::Cursor::new(Vec::new());
    DynamicImage::ImageRgba8(img)
        .write_to(&mut bytes, ImageFormat::Png)
        .unwrap();
    let encoded = attachments::prepare_logo(bytes.into_inner()).unwrap();
    let payload = encoded.strip_prefix("data:image/png;base64,").unwrap();
    let decoded = BASE64_STANDARD.decode(payload).unwrap();
    assert!(decoded.len() <= 64 * 1024);
    let result = image::load_from_memory(&decoded).unwrap();
    assert_eq!((result.width(), result.height()), (128, 64));
    assert_eq!(result.to_rgba8().get_pixel(0, 0)[3], 0);
    let mut jpeg = io::Cursor::new(Vec::new());
    DynamicImage::new_rgb8(256, 256)
        .write_to(&mut jpeg, ImageFormat::Jpeg)
        .unwrap();
    let jpeg_url = attachments::prepare_logo(jpeg.into_inner()).unwrap();
    assert!(jpeg_url.starts_with("data:image/png;base64,") || jpeg_url.starts_with("data:image/jpeg;base64,"));
    let mut webp = io::Cursor::new(Vec::new());
    DynamicImage::new_rgba8(200, 200)
        .write_to(&mut webp, ImageFormat::WebP)
        .unwrap();
    let webp_url = attachments::prepare_logo(webp.into_inner()).unwrap();
    let webp_payload = webp_url
        .strip_prefix("data:image/png;base64,")
        .or_else(|| webp_url.strip_prefix("data:image/jpeg;base64,"))
        .unwrap();
    let webp_decoded = BASE64_STANDARD.decode(webp_payload).unwrap();
    let webp_result = image::load_from_memory(&webp_decoded).unwrap();
    assert_eq!((webp_result.width(), webp_result.height()), (128, 128));
    assert!(attachments::prepare_logo(vec![0; (12 << 20) + 1]).is_err());
    let mut noisy = RgbaImage::new(128, 128);
    let mut seed: u32 = 0x1234_5678;
    for p in noisy.pixels_mut() {
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        let r = (seed >> 24) as u8;
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        let g = (seed >> 24) as u8;
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        let b = (seed >> 24) as u8;
        *p = Rgba([r, g, b, 255]);
    }
    let mut noisy_bytes = io::Cursor::new(Vec::new());
    DynamicImage::ImageRgba8(noisy)
        .write_to(&mut noisy_bytes, ImageFormat::Png)
        .unwrap();
    let noisy_url = attachments::prepare_logo(noisy_bytes.into_inner()).unwrap();
    let noisy_payload = noisy_url
        .strip_prefix("data:image/png;base64,")
        .or_else(|| noisy_url.strip_prefix("data:image/jpeg;base64,"))
        .unwrap();
    assert!(BASE64_STANDARD.decode(noisy_payload).unwrap().len() <= 64 * 1024);
}

#[test]
fn lifecycle_delete_atomically_cleans_the_target_blob_and_source_pin() {
    let root = Temp::new();
    let mut db = open(&root.0).unwrap();
    let mut data = workspace(&root.0);
    let file: Value =
        serde_json::from_str(&attachments::prepare("sample.txt", vec![65], false).unwrap())
            .unwrap();
    data["sessions"][1]["draft"]["attachments"] = json!([file]);
    save(&mut db, &data.to_string()).unwrap();
    db.execute_batch(
        "CREATE TABLE cli_sources(session_id TEXT PRIMARY KEY);
        INSERT INTO cli_sources VALUES ('s1'), ('s2');
        CREATE TRIGGER deny_removal BEFORE DELETE ON cli_sources
        BEGIN SELECT RAISE(ABORT,'busy'); END;",
    )
    .unwrap();
    data["revision"] = json!(2);
    data["deleteSession"] = json!("s2");
    data["sessions"].as_array_mut().unwrap().pop();
    let counts = |db: &Connection| {
        db.query_one(
            "SELECT (SELECT count(*) FROM attachments),
        (SELECT count(*) FROM cli_sources), (SELECT count(*) FROM session_ids)",
            [],
            |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, i64>(2)?,
                ))
            },
        )
        .unwrap()
    };
    assert!(save(&mut db, &data.to_string()).is_err());
    assert_eq!(counts(&db), (1, 2, 2));
    db.execute_batch("DROP TRIGGER deny_removal").unwrap();
    save(&mut db, &data.to_string()).unwrap();
    assert_eq!(counts(&db), (0, 1, 1));
    assert!(
        db.prepare("SELECT 1 FROM cli_sources WHERE session_id='s1'")
            .unwrap()
            .exists([])
            .unwrap()
    );
}

#[cfg(unix)]
fn repo_git(repo: &Path, args: &[&str]) {
    assert!(
        std::process::Command::new("git")
            .current_dir(repo)
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .args(args)
            .status()
            .unwrap()
            .success()
    );
}

#[cfg(unix)]
fn worktree_turn(dir: &Path, mode: &str) -> (PathBuf, Value) {
    use std::os::unix::fs::MetadataExt;
    let repo = dir.join("project");
    fs::create_dir(&repo).unwrap();
    let repo = repo.canonicalize().unwrap();
    repo_git(&repo, &["init", "--quiet", "--template=", "-b", "main"]);
    fs::write(repo.join(".gitignore"), "ignored\n").unwrap();
    fs::write(repo.join("tracked"), "index").unwrap();
    repo_git(&repo, &["add", "tracked", ".gitignore"]);
    repo_git(
        &repo,
        &[
            "-c",
            "user.name=Test",
            "-c",
            "user.email=test@example.invalid",
            "commit",
            "-qm",
            "base",
        ],
    );
    fs::write(repo.join("tracked"), "unstaged").unwrap();
    fs::write(repo.join("draft"), "untracked").unwrap();
    let meta = repo.metadata().unwrap();
    let mut data = workspace(dir);
    data["projects"][0]["path"] = json!(repo);
    data["projects"][0]["identity"] = json!(format!("{}:{}", meta.dev(), meta.ino()));
    data["sessions"][0]["identity"] = data["projects"][0]["identity"].clone();
    data["sessions"][0]["draft"]["settings"]["mode"] = json!(mode);
    commit(dir, &data).unwrap();
    data["revision"] = json!(2);
    let session = &mut data["sessions"][0];
    session["turns"] = history(dir)["sessions"][0]["turns"].clone();
    session["draft"]["revision"] = json!(2);
    session["draft"]["text"] = json!("");
    let target = &mut session["turns"][0];
    target["request"]["mode"] = json!(mode);
    target["consumed"]["settings"]["mode"] = json!(mode);
    target["turnId"] = json!("");
    target["status"] = json!("pending");
    target["sentAt"] = json!(42);
    target["items"].as_array_mut().unwrap().truncate(1);
    commit(dir, &data).unwrap();
    (repo, data)
}

#[cfg(unix)]
fn finish_worktree_turn(dir: &Path, data: &mut Value) {
    let session = &data["sessions"][0];
    let mut dispatch: Dispatch = serde_json::from_value(json!({
        "harness":"codex", "sessionId":"s1", "bindingId":"binding-s1", "turnKey":"t1",
        "identity":session["identity"], "files":[], "threadId":"same-native-id"
    }))
    .unwrap();
    let mut db = open(dir).unwrap();
    dispatch.mode = serde_json::from_value(session["turns"][0]["request"]["mode"].clone()).unwrap();
    for phase in [Phase::Bound, Phase::Possible] {
        records::receipts::change(
            &mut db,
            &dispatch,
            "codex",
            "same-native-id",
            Change::Record(phase),
        )
        .unwrap();
    }
    data["revision"] = json!(3);
    data["sessions"][0]["turns"][0]["status"] = json!("completed");
    data["sessions"][0]["turns"][0]["turnId"] = json!("turn");
    commit(dir, data).unwrap();
}

#[cfg(unix)]
#[test]
fn turn_diff_is_frozen_at_settlement_and_independent_of_rewind_availability() {
    let root = Temp::new();
    let dir = &root.0;
    let (repo, mut data) = worktree_turn(dir, "confirm");
    let lookup = || records::checkpoints::turn_diff(&open(dir).unwrap(), "s1", "t1").unwrap();
    assert_eq!(lookup(), "null");
    fs::write(repo.join("tracked"), "settled").unwrap();
    fs::write(repo.join("added"), "new").unwrap();
    fs::write(repo.join("ignored"), "private").unwrap();
    fs::write(repo.join("binary"), b"\0binary").unwrap();
    fs::write(repo.join("large"), vec![b'x'; (256 << 10) + 1]).unwrap();
    fs::remove_file(repo.join("draft")).unwrap();
    repo_git(&repo, &["add", "tracked"]);
    finish_worktree_turn(dir, &mut data);
    fs::write(repo.join("tracked"), "later").unwrap();
    open(dir)
        .unwrap()
        .execute("DELETE FROM checkpoints", [])
        .unwrap();
    let frozen = lookup();
    let review: Value = serde_json::from_str(&frozen).unwrap();
    let files = review["files"].as_array().unwrap();
    assert_eq!(files.len(), 5);
    let file = |name: &str| files.iter().find(|f| f["path"] == name).unwrap();
    assert_eq!(file("tracked")["before"], "unstaged");
    assert_eq!(file("tracked")["after"], "settled");
    assert_eq!(file("added")["oldMode"], Value::Null);
    assert_eq!(file("added")["after"], "new");
    assert_eq!(file("draft")["before"], "untracked");
    assert_eq!(file("draft")["newMode"], Value::Null);
    assert_eq!(file("binary")["reason"], "binary");
    assert_eq!(file("large")["reason"], "large");
    assert!(!frozen.contains("private"));
    assert_eq!(fs::read(repo.join("tracked")).unwrap(), b"later");
    assert_eq!(
        records::checkpoints::turn_diff(&open(dir).unwrap(), "s2", "t1").unwrap(),
        "null"
    );
    data["revision"] = json!(4);
    data["deleteSession"] = json!("s1");
    data["current"] = json!("s2");
    data["sessions"].as_array_mut().unwrap().remove(0);
    commit(dir, &data).unwrap();
    assert_eq!(lookup(), "null");
}

#[cfg(unix)]
#[test]
fn turn_diff_skips_unsafe_trees_and_read_only_turns_without_blocking_save() {
    for mode in ["readOnly", "confirm"] {
        let root = Temp::new();
        let dir = &root.0;
        let (repo, mut data) = worktree_turn(dir, mode);
        fs::write(repo.join("tracked"), "edit").unwrap();
        if mode == "confirm" {
            std::os::unix::fs::symlink(repo.join("ignored"), repo.join("unsafe")).unwrap();
        }
        finish_worktree_turn(dir, &mut data);
        assert_eq!(
            records::checkpoints::turn_diff(&open(dir).unwrap(), "s1", "t1").unwrap(),
            "null"
        );
        assert_eq!(persisted(dir)["snapshot"], data);
    }
}

#[cfg(unix)]
#[test]
fn turn_diff_bounds_text_and_file_count_and_rewind_discards_it() {
    let root = Temp::new();
    let dir = &root.0;
    let (repo, mut data) = worktree_turn(dir, "confirm");
    for i in 0..130 {
        let size = if i < 4 { 256 << 10 } else { 1 };
        fs::write(repo.join(format!("add-{i:03}")), vec![b'x'; size]).unwrap();
    }
    finish_worktree_turn(dir, &mut data);
    let lookup = || records::checkpoints::turn_diff(&open(dir).unwrap(), "s1", "t1").unwrap();
    let diff: Value = serde_json::from_str(&lookup()).unwrap();
    assert_eq!(diff["omitted"], 2);
    assert_eq!(diff["files"].as_array().unwrap().len(), 128);
    assert_eq!(diff["files"][4]["reason"], "limit");
    assert!(diff["files"][4].get("after").is_none());
    data["revision"] = json!(4);
    data["rewind"] = json!({"sessionId":"s1", "turnKey":"t1","restoreFiles":false});
    let row = &mut data["sessions"][0];
    row["turns"] = json!([]);
    row["draft"]["revision"] = json!(3);
    row["draft"]["text"] = json!("你好");
    row["bindings"] = json!([]);
    row["activeBindingId"] = Value::Null;
    commit(dir, &data).unwrap();
    assert_eq!(lookup(), "null");
    assert!(repo.join("add-000").exists());
}

#[cfg(unix)]
#[test]
fn checkpoints_require_the_original_branch_head_and_index() {
    let root = Temp::new();
    let dir = &root.0;
    let (repo, mut data) = worktree_turn(dir, "confirm");
    finish_worktree_turn(dir, &mut data);
    let snapshot = Snapshot::parse(&data.to_string()).unwrap();
    let db = open(dir).unwrap();
    let available = || snapshot.can_restore(&db, "s1", "t1");
    let git = |args: &[&str]| repo_git(&repo, args);
    assert!(available());
    git(&["switch", "-q", "-c", "peer"]);
    assert!(!available());
    git(&["switch", "-q", "main"]);
    assert!(available());
    git(&["add", "draft"]);
    assert!(!available());
    git(&["restore", "--staged", "draft"]);
    assert!(available());
    git(&[
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.invalid",
        "commit",
        "-qm",
        "next",
        "--allow-empty",
    ]);
    assert!(!available());
    assert_eq!(fs::read(repo.join("tracked")).unwrap(), b"unstaged");
    assert_eq!(fs::read(repo.join("draft")).unwrap(), b"untracked");
}

#[cfg(unix)]
#[test]
fn rewind_is_explicit_and_restores_only_the_captured_worktree() {
    use std::os::unix::fs::symlink;
    let root = Temp::new();
    let dir = &root.0;
    let (repo, mut data) = worktree_turn(dir, "readOnly");
    let git = |args: &[&str]| repo_git(&repo, args);
    data["revision"] = json!(3);
    data["sessions"][0]["turns"][0]["status"] = json!("failed");
    commit(dir, &data).unwrap();
    fs::write(repo.join("tracked"), "later").unwrap();
    fs::write(repo.join("added"), "new").unwrap();
    fs::write(repo.join("ignored"), "keep").unwrap();
    fs::remove_file(repo.join("draft")).unwrap();

    let mut next = data.clone();
    next["revision"] = json!(4);
    let row = &mut next["sessions"][0];
    row["turns"] = json!([]);
    row["draft"]["revision"] = json!(3);
    row["draft"]["text"] = json!("你好");
    row["bindings"] = json!([]);
    row["activeBindingId"] = Value::Null;
    assert_eq!(commit(dir, &next), Err(StoreError::Invalid));
    next["rewind"] = json!({"sessionId":"s1", "turnKey":"other","restoreFiles":true});
    assert!(commit(dir, &next).is_err());
    next["rewind"]["turnKey"] = json!("t1");
    let mut busy = next.clone();
    busy["sessions"][0]["needsReview"] = json!(true);
    assert!(commit(dir, &busy).is_err());
    symlink(repo.join("ignored"), repo.join("draft")).unwrap();
    assert!(commit(dir, &next).is_err());
    assert_eq!(persisted(dir)["snapshot"], data);
    assert_eq!(fs::read(repo.join("tracked")).unwrap(), b"later");
    fs::remove_file(repo.join("draft")).unwrap();
    let mut db = open(dir).unwrap();
    db.execute_batch(
        "CREATE TEMP TRIGGER refuse_rewind BEFORE DELETE ON checkpoints
        BEGIN SELECT RAISE(ABORT, 'test'); END;",
    )
    .unwrap();
    assert!(save(&mut db, &next.to_string()).is_err());
    assert_eq!(persisted(dir)["snapshot"], data);
    assert_eq!(fs::read(repo.join("tracked")).unwrap(), b"later");
    assert_eq!(fs::read(repo.join("added")).unwrap(), b"new");
    assert!(!repo.join("draft").exists());
    fs::write(repo.join(".gitignore"), "").unwrap();
    assert!(commit(dir, &next).is_err());
    assert_eq!(fs::read(repo.join("ignored")).unwrap(), b"keep");
    fs::write(repo.join(".gitignore"), "ignored\n").unwrap();
    git(&["add", "tracked"]);
    assert!(commit(dir, &next).is_err());
    git(&["restore", "--staged", "tracked"]);
    commit(dir, &next).unwrap();
    next.as_object_mut().unwrap().remove("rewind");
    assert_eq!(persisted(dir)["snapshot"], next);
    assert_eq!(fs::read(repo.join("tracked")).unwrap(), b"unstaged");
    assert_eq!(fs::read(repo.join("draft")).unwrap(), b"untracked");
    assert_eq!(fs::read(repo.join("ignored")).unwrap(), b"keep");
    assert!(!repo.join("added").exists());
    git(&["diff", "--cached", "--quiet"]);
    assert_eq!(
        db.query_one("SELECT COUNT(*) FROM file_bytes", [], |r| r
            .get::<_, u32>(0))
            .unwrap(),
        0
    );

    let mut more = data.clone();
    more["revision"] = json!(5);
    let mut sender = more["sessions"][0].clone();
    sender["turns"][0]["status"] = json!("pending");
    sender["turns"][0]["consumed"] = next["sessions"][0]["draft"].clone();
    sender["draft"]["revision"] = json!(4);
    more["sessions"][0] = sender.clone();
    commit(dir, &more).unwrap();
    more["revision"] = json!(6);
    more["sessions"][0]["turns"][0]["status"] = json!("failed");
    commit(dir, &more).unwrap();
    assert!(
        Snapshot::parse(&more.to_string())
            .unwrap()
            .can_restore(&db, "s1", "t1")
    );
    more["revision"] = json!(7);
    sender["id"] = json!("other");
    sender["activeBindingId"] = json!("other-id");
    sender["bindings"][0]["id"] = json!("other-id");
    sender["draft"]["id"] = json!("other-draft");
    sender["turns"] = json!([]);
    more["sessions"]
        .as_array_mut()
        .unwrap()
        .push(sender.clone());
    commit(dir, &more).unwrap();
    more["revision"] = json!(8);
    let mut pending = more["sessions"][0]["turns"][0].clone();
    pending["consumed"] = sender["draft"].clone();
    pending["bindingId"] = json!("other-id");
    pending["request"]["mode"] = json!("confirm");
    pending["status"] = json!("pending");
    more["sessions"][2]["turns"] = json!([pending]);
    more["sessions"][2]["draft"]["revision"] = json!(5);
    commit(dir, &more).unwrap();
    assert!(
        !Snapshot::parse(&more.to_string())
            .unwrap()
            .can_restore(&db, "s1", "t1")
    );
}

#[test]
fn draft_text_is_atomic_with_navigation_reopen_and_full_writes() {
    let root = Temp::new();
    let dir = &root.0;
    let mut data = history(dir);
    commit(dir, &data).unwrap();
    let mut db = open(dir).unwrap();
    db.execute_batch(
        "CREATE TEMP TRIGGER no_snapshot BEFORE UPDATE ON workspace
         BEGIN SELECT RAISE(ABORT, 'unexpected snapshot write'); END;",
    )
    .unwrap();
    assert_eq!(
        drafts::save(&mut db, "s2", "draft-s2", 2, 2, "wrong"),
        Err(StoreError::StaleRevision)
    );
    assert_eq!(
        drafts::save(&mut db, "s1", "draft-s2", 2, 3, "wrong"),
        Err(StoreError::StaleDraft)
    );
    assert_eq!(
        drafts::save(&mut db, "s1", "draft-s1", 2, 2, "old"),
        Err(StoreError::StaleDraft)
    );
    assert_eq!(
        drafts::save(&mut db, "s1", "draft-s1", 2, records::MAX_REVISION + 1, ""),
        Err(StoreError::Invalid)
    );
    drafts::save(&mut db, "s1", "draft-s1", 2, 3, "first").unwrap();
    assert_eq!(
        drafts::save(&mut db, "s1", "draft-s1", 2, 4, "late"),
        Err(StoreError::StaleRevision)
    );
    select(&mut db, "s2", 3).unwrap();
    drafts::save(&mut db, "s2", "draft-s2", 4, 2, "").unwrap();
    select(&mut db, "s1", 5).unwrap();
    drafts::save(&mut db, "s1", "draft-s1", 6, 4, "最后一稿").unwrap();
    drop(db);
    assert_eq!(read(dir).unwrap(), data);
    data["revision"] = json!(7);
    assert_eq!(commit(dir, &data), Err(StoreError::StaleDraft));
    data["revision"] = json!(6);
    data["sessions"][0]["draft"]["revision"] = json!(4);
    data["sessions"][0]["draft"]["text"] = json!("最后一稿");
    data["sessions"][1]["draft"]["revision"] = json!(2);
    data["sessions"][1]["draft"]["text"] = json!("");
    assert_eq!(persisted(dir)["snapshot"], data);
    data["revision"] = json!(7);
    data["sessions"][0]["title"] = json!("改标题");
    commit(dir, &data).unwrap();
    assert_eq!(read(dir).unwrap(), data);
    assert_eq!(persisted(dir)["snapshot"], data);
}

#[test]
fn invalid_draft_overlay_cannot_replace_another_sessions_text() {
    let root = Temp::new();
    commit(&root.0, &history(&root.0)).unwrap();
    let mut db = open(&root.0).unwrap();
    db.execute(
        "UPDATE draft_text SET draft_id='draft-s2', text='wrong', revision=5 WHERE session_id='s1'",
        [],
    )
    .unwrap();
    assert_eq!(load(&mut db), Err(StoreError::Incompatible));
}

#[test]
fn text_only_writes_cannot_invalidate_skill_references() {
    let root = Temp::new();
    let mut data = history(&root.0);
    let draft = &mut data["sessions"][0]["draft"];
    draft["text"] = json!("$check file");
    draft["skills"] = json!([{"name":"check","key":"./.agents/skills/check/SKILL.md"}]);
    commit(&root.0, &data).unwrap();
    assert_eq!(
        drafts::save(&mut open(&root.0).unwrap(), "s1", "draft-s1", 2, 3, ""),
        Err(StoreError::StaleDraft)
    );
    assert_eq!(persisted(&root.0)["snapshot"], data);
}
