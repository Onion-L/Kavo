use super::*;

fn legacy(dir: &Path) -> Value {
    let mut data = history(dir);
    data["preferences"]["favorites"] = json!(["one", "two"]);
    for (index, row) in data["sessions"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .enumerate()
    {
        let fields = row.as_object_mut().unwrap();
        fields.remove("activeBindingId");
        let bindings = fields.remove("bindings").unwrap();
        row["binding"] = if index == 0 {
            bindings[0].clone()
        } else {
            Value::Null
        };
        row["draft"].as_object_mut().unwrap().remove("harness");
    }
    let first = &mut data["sessions"][0];
    first["turns"][0]["consumed"]
        .as_object_mut()
        .unwrap()
        .remove("harness");
    let mut pending = first["turns"][0].clone();
    pending["status"] = json!("pending");
    pending["key"] = json!("t2");
    pending["turnId"] = json!("");
    pending["consumed"]["revision"] = json!(2);
    pending["items"].as_array_mut().unwrap().truncate(1);
    first["turns"].as_array_mut().unwrap().push(pending);
    first["draft"]["revision"] = json!(3);
    first["draft"]["text"] = json!("保留新草稿");
    data
}

fn create_v1(dir: &Path, data: &Value) -> Connection {
    let db = Connection::open(dir.join(DATABASE)).unwrap();
    db.execute_batch(
        "CREATE TABLE workspace (id INTEGER PRIMARY KEY CHECK(id=1), snapshot TEXT NOT NULL);
         CREATE TABLE receipts (
            session_id TEXT NOT NULL, binding_id TEXT NOT NULL, turn_key TEXT NOT NULL,
            identity TEXT NOT NULL, command TEXT NOT NULL, thread_id TEXT NOT NULL,
            phase TEXT NOT NULL CHECK(phase IN ('bound', 'possible')),
            PRIMARY KEY(session_id, binding_id, turn_key)
         );
         INSERT INTO receipts VALUES ('s1','binding-s1','t2','1:5','codex','same-native-id','possible');
         PRAGMA user_version = 1;",
    ).unwrap();
    db.pragma_update(None, "application_id", APPLICATION_ID)
        .unwrap();
    db.execute("INSERT INTO workspace VALUES(1, ?1)", [data.to_string()])
        .unwrap();
    db
}

fn assert_v1(dir: &Path, original: &Value) {
    let mut db = database(dir, DATABASE, true).unwrap();
    let tx = db.transaction().unwrap();
    assert_eq!(
        tx.query_one("PRAGMA user_version", [], |r| r.get::<_, i32>(0))
            .unwrap(),
        1
    );
    let raw = snapshot(&tx).unwrap().unwrap();
    assert_eq!(serde_json::from_str::<Value>(&raw).unwrap(), *original);
    assert!(tx.prepare("SELECT harness FROM receipts").is_err());
}

#[test]
fn v3_upgrade_preserves_selection_and_backs_up_single_bindings() {
    let root = Temp::new();
    let dir = &root.0;
    let mut data = history(dir);
    commit(dir, &data).unwrap();
    let mut db = open(dir).unwrap();
    select(&mut db, "s2", 2).unwrap();
    db.pragma_update(None, "user_version", 3).unwrap();
    drop(db);
    data["revision"] = json!(2);
    data["current"] = json!("s2");
    assert_eq!(persisted(dir)["snapshot"], data);
    let backup = database(&dir.join("daily-v3"), DATABASE, true).unwrap();
    assert_eq!(
        backup
            .query_one("PRAGMA user_version", [], |r| r.get::<_, i32>(0))
            .unwrap(),
        3
    );
    assert_eq!(persisted(dir)["snapshot"], data);
    assert!(!dir.join("daily-v3-2").exists());
}

#[test]
fn v2_upgrade_preserves_the_last_selection_draft_and_pending_receipt() {
    let root = Temp::new();
    let dir = &root.0;
    let mut data = super::receipts::pending(dir, "same-native-id");
    data["revision"] = json!(42);
    data["current"] = json!("s2");
    data["sessions"][1]["draft"]["text"] = json!("保留新草稿");
    let db = Connection::open(dir.join(DATABASE)).unwrap();
    db.execute_batch(
        "CREATE TABLE workspace (id INTEGER PRIMARY KEY CHECK(id=1), snapshot TEXT NOT NULL);
         CREATE TABLE receipts (
            session_id TEXT NOT NULL, binding_id TEXT NOT NULL, turn_key TEXT NOT NULL,
            identity TEXT NOT NULL, command TEXT NOT NULL, thread_id TEXT NOT NULL,
            phase TEXT NOT NULL CHECK(phase IN ('bound', 'possible')),
            harness TEXT NOT NULL CHECK(harness IN ('codex', 'opencode')),
            PRIMARY KEY(session_id, binding_id, turn_key)
         );
         INSERT INTO receipts VALUES ('s1','binding-s1','t1','1:5','codex','same-native-id','possible','codex');
         PRAGMA user_version = 2;",
    ).unwrap();
    db.pragma_update(None, "application_id", APPLICATION_ID)
        .unwrap();
    db.execute("INSERT INTO workspace VALUES(1, ?1)", [data.to_string()])
        .unwrap();
    drop(db);
    let original = fs::read(dir.join(DATABASE)).unwrap();
    let mut db = Connection::open(dir.join(DATABASE)).unwrap();
    let pages: i64 = db.query_one("PRAGMA page_count", [], |r| r.get(0)).unwrap();
    db.pragma_update(None, "max_page_count", pages).unwrap();
    assert_eq!(
        super::super::migration::upgrade(&mut db, dir),
        Err(StoreError::Unavailable)
    );
    drop(db);
    assert_eq!(fs::read(dir.join(DATABASE)).unwrap(), original);
    let loaded = persisted(dir);
    assert_eq!(loaded["snapshot"], data);
    assert_eq!(loaded["receipts"][0]["phase"], "possible");
    let backup = database(&dir.join("daily-v2"), DATABASE, true).unwrap();
    assert_eq!(
        backup
            .query_one("PRAGMA user_version", [], |r| r.get::<_, i32>(0))
            .unwrap(),
        2
    );
    assert!(backup.prepare("SELECT * FROM selection").is_err());
    assert_eq!(
        backup
            .query_one("SELECT snapshot FROM workspace", [], |r| r
                .get::<_, String>(0))
            .unwrap(),
        data.to_string()
    );
    select(&mut open(dir).unwrap(), "s1", 43).unwrap();
    data["revision"] = json!(43);
    data["current"] = json!("s1");
    let reopened = persisted(dir);
    assert_eq!(reopened["snapshot"], data);
    assert_eq!(reopened["receipts"], loaded["receipts"]);
    assert!(!dir.join("daily-v2-2").exists());
}

#[test]
fn v1_wal_backup_keeps_pending_receipts_order_and_unbound_drafts() {
    for phase in ["bound", "possible"] {
        let root = Temp::new();
        let dir = &root.0;
        let mut original = legacy(dir);
        let db = create_v1(dir, &original);
        db.pragma_update(None, "journal_mode", "WAL").unwrap();
        original["sessions"][1]["draft"]["text"] = json!("最近一次提交");
        db.execute("UPDATE workspace SET snapshot=?1", [original.to_string()])
            .unwrap();
        db.execute("UPDATE receipts SET phase=?1", [phase]).unwrap();

        let loaded = persisted(dir);
        let data = &loaded["snapshot"];
        let session = &data["sessions"][0];
        assert_eq!(session["bindings"][0], original["sessions"][0]["binding"]);
        assert_eq!(session["activeBindingId"], "binding-s1");
        assert_eq!(session["draft"]["harness"], "codex");
        assert_eq!(session["turns"][1]["consumed"]["harness"], "codex");
        assert_eq!(
            session["turns"][0]["items"],
            original["sessions"][0]["turns"][0]["items"]
        );
        assert_eq!(session["turns"][1]["status"], "pending");
        assert_eq!(data["sessions"][1]["bindings"], json!([]));
        assert_eq!(data["sessions"][1]["activeBindingId"], Value::Null);
        assert_eq!(data["sessions"][1]["draft"]["text"], "最近一次提交");
        assert_eq!(data["preferences"], original["preferences"]);
        assert_eq!(
            loaded["receipts"],
            json!([{
                "sessionId":"s1","bindingId":"binding-s1","turnKey":"t2","identity":"1:5",
                "harness":"codex","command":"codex","threadId":"same-native-id","phase":phase
            }])
        );
        assert_eq!(persisted(dir), loaded);
        assert!(!dir.join("daily-v1-1").exists());
        assert_v1(&dir.join("daily-v1"), &original);
        let copy = dir.join("restore");
        fs::create_dir(&copy).unwrap();
        fs::copy(dir.join("daily-v1").join(DATABASE), copy.join(DATABASE)).unwrap();
        assert_eq!(persisted(&copy), loaded);
    }
}

#[test]
fn incompatible_v1_never_changes_the_database_or_retries_a_backup() {
    for case in [
        "gemini", "opencode", "other", "orphan", "identity", "thread", "binding",
    ] {
        let root = Temp::new();
        let dir = &root.0;
        let mut data = legacy(dir);
        if matches!(case, "gemini" | "opencode" | "other") {
            data["sessions"][0]["binding"]["harness"] = json!(case);
        }
        let db = create_v1(dir, &data);
        let column = match case {
            "orphan" => "session_id",
            "identity" => "identity",
            "thread" => "thread_id",
            "binding" => "binding_id",
            _ => "",
        };
        if !column.is_empty() {
            db.execute(&format!("UPDATE receipts SET {column}='wrong'"), [])
                .unwrap();
        }
        drop(db);
        let bytes = fs::read(dir.join(DATABASE)).unwrap();
        let error = open(dir).unwrap_err();
        if case == "gemini" {
            assert_eq!(error.code(), "store.unsupportedGemini");
        } else {
            assert_eq!(error, StoreError::Incompatible);
        }
        assert_eq!(fs::read(dir.join(DATABASE)).unwrap(), bytes);
        assert!(!dir.join("daily-v1").exists());
    }
}

#[test]
fn interrupted_or_full_live_migration_rolls_back_and_preserves_earlier_backup() {
    for full in [false, true] {
        let root = Temp::new();
        let dir = &root.0;
        let data = legacy(dir);
        let mut db = create_v1(dir, &data);
        let bytes = fs::read(dir.join(DATABASE)).unwrap();
        if full {
            let pages: i64 = db.query_one("PRAGMA page_count", [], |r| r.get(0)).unwrap();
            db.pragma_update(None, "max_page_count", pages).unwrap();
            db.execute_batch(
                "CREATE TEMP TRIGGER fill_disk AFTER UPDATE ON workspace
                BEGIN UPDATE workspace SET snapshot = zeroblob(1048576); END;",
            )
            .unwrap();
        } else {
            db.execute_batch(
                "CREATE TEMP TRIGGER fail_upgrade AFTER UPDATE ON workspace
                BEGIN SELECT RAISE(ABORT, 'interrupted'); END;",
            )
            .unwrap();
        }
        assert_eq!(
            super::super::migration::upgrade(&mut db, dir),
            Err(StoreError::Unavailable)
        );
        drop(db);
        assert_eq!(fs::read(dir.join(DATABASE)).unwrap(), bytes);
        assert_v1(dir, &data);
        assert_v1(&dir.join("daily-v1"), &data);
        assert_eq!(persisted(dir)["receipts"][0]["phase"], "possible");
        assert_v1(&dir.join("daily-v1"), &data);
        assert_v1(&dir.join("daily-v1-1"), &data);
    }
}

#[test]
fn v5_upgrade_keeps_literal_dollars_and_backs_up_before_storing_skill_sources() {
    let root = Temp::new();
    let dir = &root.0;
    let mut data = history(dir);
    data["sessions"][0]["draft"]["text"] = json!("$check");
    commit(dir, &data).unwrap();
    open(dir)
        .unwrap()
        .pragma_update(None, "user_version", 5)
        .unwrap();
    assert_eq!(persisted(dir)["snapshot"], data);
    let backup = database(&dir.join("daily-v5"), DATABASE, true).unwrap();
    assert_eq!(
        backup
            .query_one("PRAGMA user_version", [], |r| r.get::<_, i32>(0))
            .unwrap(),
        5
    );
    data["revision"] = json!(2);
    data["sessions"][0]["draft"]["revision"] = json!(10);
    data["sessions"][0]["draft"]["skills"] =
        json!([{"name":"check", "key":"./.agents/skills/check/SKILL.md"}]);
    commit(dir, &data).unwrap();
    assert_eq!(persisted(dir)["snapshot"], data);
    assert!(!dir.join("daily-v5-1").exists());
}

#[test]
fn v6_upgrade_backs_up_and_persists_draft_quotes() {
    let root = Temp::new();
    let dir = &root.0;
    let mut data = history(dir);
    commit(dir, &data).unwrap();
    open(dir)
        .unwrap()
        .pragma_update(None, "user_version", 6)
        .unwrap();
    assert_eq!(persisted(dir)["snapshot"], data);
    let backup = database(&dir.join("daily-v6"), DATABASE, true).unwrap();
    assert_eq!(
        backup
            .query_one("PRAGMA user_version", [], |r| r.get::<_, i32>(0))
            .unwrap(),
        6
    );
    let quote = json!({
        "id": "q-1",
        "turnStart": 0,
        "messageIndex": 1,
        "text": "目标片段",
        "start": 10,
        "end": 14,
        "prefix": "前文",
        "suffix": "后文",
        "comment": "请解释",
    });
    data["revision"] = json!(2);
    data["sessions"][0]["draft"]["revision"] = json!(10);
    data["sessions"][0]["draft"]["quotes"] = json!([quote]);
    commit(dir, &data).unwrap();
    assert_eq!(persisted(dir)["snapshot"], data);
    assert!(!dir.join("daily-v6-1").exists());

    database(dir, DATABASE, false)
        .unwrap()
        .pragma_update(None, "user_version", 6)
        .unwrap();
    assert_eq!(open(dir).err(), Some(StoreError::Incompatible));

    for invalid in [
        json!([{"id": "", "turnStart": 0, "messageIndex": 1, "text": "x", "comment": ""}]),
        json!([{"id": "a", "turnStart": 0, "messageIndex": -2, "text": "x", "comment": ""}]),
        json!([{"id": "a", "turnStart": 0, "messageIndex": 1, "text": "x", "start": 5, "end": 2, "comment": ""}]),
        json!([{"id": "a", "turnStart": 0, "messageIndex": 1, "text": "x", "start": 5, "comment": ""}]),
        json!([{"id": "a", "turnStart": 0, "messageIndex": 1, "text": "x", "prefix": "p".repeat(513), "comment": ""}]),
        json!([
            {"id": "dup", "turnStart": 0, "messageIndex": 1, "text": "x", "comment": ""},
            {"id": "dup", "turnStart": 0, "messageIndex": 1, "text": "y", "comment": ""}
        ]),
    ] {
        let mut bad = data.clone();
        bad["sessions"][0]["draft"]["quotes"] = invalid;
        assert_eq!(Snapshot::parse(&bad.to_string()).err(), Some(StoreError::Invalid));
    }
}

#[test]
fn v7_upgrade_backs_up_and_persists_background_commands() {
    let root = Temp::new();
    let dir = &root.0;
    let mut data = history(dir);
    commit(dir, &data).unwrap();
    open(dir)
        .unwrap()
        .pragma_update(None, "user_version", 7)
        .unwrap();
    assert_eq!(persisted(dir)["snapshot"], data);
    let call = json!({
        "id": "toolu_1",
        "action": "Run",
        "target": "sleep 8 && echo BG_DONE",
        "invocation": "sleep 8 && echo BG_DONE",
        "cwd": "/example",
        "output": "BG_DONE",
        "state": "done",
        "background": {
            "taskId": "bdqirlcyw",
            "description": "Background sleep test",
            "startedAt": 1790285131896.0,
            "completedAt": 1790285141896.0,
            "outputFile": "/tmp/claude/tasks/bdqirlcyw.output",
        },
    });
    data["revision"] = json!(2);
    let turn = json!({
        "key": "t2", "turnId": "t2", "bindingId": "binding-s1",
        "request": data["sessions"][0]["draft"]["settings"],
        "confirmedModel": "model",
        "consumed": data["sessions"][0]["draft"],
        "status": "completed",
        "items": [{
            "kind": "tools", "id": "t2:1", "nativeId": "", "calls": [call],
        }],
    });
    data["sessions"][0]["turns"].as_array_mut().unwrap().push(turn.clone());
    commit(dir, &data).unwrap();
    assert_eq!(persisted(dir)["snapshot"], data);
    assert!(!dir.join("daily-v7-1").exists());
    let backup = database(&dir.join("daily-v7"), DATABASE, true).unwrap();
    assert_eq!(
        backup
            .query_one("PRAGMA user_version", [], |r| r.get::<_, i32>(0))
            .unwrap(),
        7
    );

    database(dir, DATABASE, false)
        .unwrap()
        .pragma_update(None, "user_version", 7)
        .unwrap();
    assert_eq!(open(dir).err(), Some(StoreError::Incompatible));

    let mut unknown = call.clone();
    unknown["background"]["pid"] = json!(42);
    let mut bad = history(dir);
    let mut turn = turn.clone();
    turn["items"][0]["calls"] = json!([unknown]);
    bad["sessions"][0]["turns"].as_array_mut().unwrap().push(turn);
    assert_eq!(Snapshot::parse(&bad.to_string()).err(), Some(StoreError::Invalid));
}

fn assert_v9_upgrade(dir: &Path, data: &Value) {
    open(dir)
        .unwrap()
        .pragma_update(None, "user_version", 9)
        .unwrap();
    assert_eq!(persisted(dir)["snapshot"], *data);
    let backup = database(&dir.join("daily-v9"), DATABASE, true).unwrap();
    assert_eq!(
        backup
            .query_one("PRAGMA user_version", [], |r| r.get::<_, i32>(0))
            .unwrap(),
        9
    );
    assert_eq!(
        open(dir)
            .unwrap()
            .query_one("PRAGMA user_version", [], |r| r.get::<_, i32>(0))
            .unwrap(),
        VERSION
    );
}

#[test]
fn v8_upgrade_keeps_undated_replies_and_round_trips_response_actions() {
    let root = Temp::new();
    let dir = &root.0;
    let mut data = history(dir);
    commit(dir, &data).unwrap();
    open(dir)
        .unwrap()
        .pragma_update(None, "user_version", 8)
        .unwrap();
    assert_eq!(persisted(dir)["snapshot"], data);
    let backup = database(&dir.join("daily-v8"), DATABASE, true).unwrap();
    assert_eq!(
        backup
            .query_one("PRAGMA user_version", [], |r| r.get::<_, i32>(0))
            .unwrap(),
        8
    );

    data["revision"] = json!(2);
    let mut branch = data["sessions"][0].clone();
    branch["id"] = json!("fork");
    branch["draft"]["id"] = json!("new");
    branch["bindings"][0]["id"] = json!("new");
    branch["activeBindingId"] = json!("new");
    branch["bindings"][0]["threadId"] = json!("child");
    branch["turns"][0]["bindingId"] = json!("new");
    branch["turns"][0]["items"][2]["updatedAt"] = json!(1798427700000_u64);
    branch["fork"] = json!({
        "sessionId": "s1", "turnKey": "t1",
        "messages": [{"kind":"user","text":"你好"}, {"kind":"reply","text":"已读。"}]
    });
    branch["draft"]["quotes"] = json!([{
        "id":"reply","turnStart":0,"messageIndex":1,"text":"已读。","comment":"","reply":true
    }]);
    data["sessions"].as_array_mut().unwrap().push(branch);
    commit(dir, &data).unwrap();
    assert_eq!(persisted(dir)["snapshot"], data);
    assert_v9_upgrade(dir, &data);
    data["revision"] = json!(3);
    data["sessions"][2]["fork"]["messages"][1]["text"] = json!("替换");
    assert_eq!(commit(dir, &data), Err(StoreError::Invalid));
    open(dir)
        .unwrap()
        .pragma_update(None, "user_version", 8)
        .unwrap();
    assert_eq!(open(dir).err(), Some(StoreError::Incompatible));
}

#[test]
fn v4_upgrade_keeps_open_code_sources_and_pending_receipts() {
    let root = Temp::new();
    let dir = &root.0;
    let original = super::receipts::pending(dir, "same-native-id");
    commit(dir, &original).unwrap();
    let db = open(dir).unwrap();
    db.execute_batch(
        "DROP TABLE receipts;
         CREATE TABLE receipts (
            session_id TEXT NOT NULL, binding_id TEXT NOT NULL, turn_key TEXT NOT NULL,
            identity TEXT NOT NULL, command TEXT NOT NULL, thread_id TEXT NOT NULL,
            phase TEXT NOT NULL CHECK(phase IN ('bound','possible')),
            harness TEXT NOT NULL CHECK(harness IN ('codex','opencode')),
            PRIMARY KEY(session_id, binding_id, turn_key)
         );
         INSERT INTO receipts VALUES ('s1','binding-s1','t1','1:5','codex','same-native-id','possible','codex');
         CREATE TABLE opencode_sources(session_id TEXT, binding_id TEXT, thread_id TEXT, source TEXT);
         INSERT INTO opencode_sources VALUES ('s2','binding-s2','same-native-id','old-source');
         PRAGMA user_version = 4;",
    ).unwrap();
    drop(db);
    let loaded = persisted(dir);
    assert_eq!(loaded["snapshot"], original);
    assert_eq!(loaded["receipts"][0]["phase"], "possible");
    let backup = database(&dir.join("daily-v4"), DATABASE, true).unwrap();
    assert!(backup.table_exists(None, "opencode_sources").unwrap());
    let db = open(dir).unwrap();
    records::receipts::verify_source(&db, ["s2", "binding-s2", "same-native-id"], "old-source")
        .unwrap();
    assert!(
        db.execute("UPDATE receipts SET harness = 'other'", [])
            .is_err()
    );
    db.execute("UPDATE receipts SET harness = 'claude'", [])
        .unwrap();
    assert_eq!(load(&mut open(dir).unwrap()), Err(StoreError::Incompatible));
    assert!(!dir.join("daily-v4-1").exists());
}

#[test]
fn v8_upgrade_keeps_untimed_history_and_freezes_timing() {
    let dir = Temp::new();
    let mut data = history(&dir.0);
    commit(&dir.0, &data).unwrap();
    open(&dir.0)
        .unwrap()
        .pragma_update(None, "user_version", 8)
        .unwrap();
    assert_eq!(persisted(&dir.0)["snapshot"], data);
    assert!(dir.0.join("daily-v8").join(DATABASE).is_file());
    let mut turn = data["sessions"][0]["turns"][0].clone();
    turn["key"] = json!("timed");
    turn["sentAt"] = json!(1790285131896_u64);
    turn["durationMs"] = json!(277000);
    data["revision"] = json!(2);
    data["sessions"][0]["turns"]
        .as_array_mut()
        .unwrap()
        .push(turn);
    commit(&dir.0, &data).unwrap();
    assert_eq!(persisted(&dir.0)["snapshot"], data);
    assert_v9_upgrade(&dir.0, &data);
    data["revision"] = json!(3);
    data["sessions"][0]["turns"][1]["durationMs"] = json!(1);
    assert_eq!(commit(&dir.0, &data), Err(StoreError::Invalid));
    open(&dir.0)
        .unwrap()
        .pragma_update(None, "user_version", 8)
        .unwrap();
    assert_eq!(open(&dir.0).err(), Some(StoreError::Incompatible));
}

#[test]
fn v10_upgrade_preserves_drafts_and_rejects_queued_data_in_older_formats() {
    let dir = Temp::new();
    let mut data = history(&dir.0);
    commit(&dir.0, &data).unwrap();
    open(&dir.0)
        .unwrap()
        .pragma_update(None, "user_version", 10)
        .unwrap();
    assert_eq!(persisted(&dir.0)["snapshot"], data);
    assert!(dir.0.join("daily-v10").join(DATABASE).is_file());
    data["revision"] = json!(2);
    let row = &mut data["sessions"][0];
    row["queued"] = row["draft"].clone();
    row["queued"]["text"] = json!("next");
    commit(&dir.0, &data).unwrap();
    assert_eq!(persisted(&dir.0)["snapshot"], data);
    data["sessions"][0]["queued"]["id"] = json!("unrelated");
    assert_eq!(
        Snapshot::parse(&data.to_string()).err(),
        Some(StoreError::Invalid)
    );
    open(&dir.0)
        .unwrap()
        .pragma_update(None, "user_version", 10)
        .unwrap();
    assert_eq!(open(&dir.0).err(), Some(StoreError::Incompatible));
}

#[test]
fn v11_upgrade_keeps_single_queued_draft_and_validates_ordered_entries() {
    let dir = Temp::new();
    let mut data = history(&dir.0);
    let mut draft = data["sessions"][0]["draft"].clone();
    draft["text"] = json!("待发一");
    data["sessions"][0]["queued"] = draft.clone();
    commit(&dir.0, &data).unwrap();
    open(&dir.0)
        .unwrap()
        .pragma_update(None, "user_version", 11)
        .unwrap();
    assert_eq!(persisted(&dir.0)["snapshot"], data);
    assert!(dir.0.join("daily-v11").join(DATABASE).is_file());
    data["revision"] = json!(2);
    let row = &mut data["sessions"][0];
    row.as_object_mut().unwrap().remove("queued");
    row["queue"] = json!([{"key":"a","draft":draft},{"key":"b","draft":draft}]);
    row["queue"][1]["draft"]["text"] = json!("待发二");
    row["queueEdit"] = json!({"key":"b","draft":draft});
    commit(&dir.0, &data).unwrap();
    assert_eq!(persisted(&dir.0)["snapshot"], data);
    for (field, invalid) in [
        ("/queue/1/key", json!("a")),
        ("/queueEdit/key", json!("c")),
        ("/queue/0/draft/id", json!("other")),
    ] {
        let mut bad = data.clone();
        *bad["sessions"][0].pointer_mut(field).unwrap() = invalid;
        assert_eq!(
            Snapshot::parse(&bad.to_string()).err(),
            Some(StoreError::Invalid)
        );
    }
    open(&dir.0)
        .unwrap()
        .pragma_update(None, "user_version", 11)
        .unwrap();
    assert_eq!(open(&dir.0).err(), Some(StoreError::Incompatible));
}

#[test]
fn v12_upgrade_backs_up_ordered_messages_before_storing_queue_targets() {
    let dir = Temp::new();
    let mut data = history(&dir.0);
    let draft = data["sessions"][0]["draft"].clone();
    data["sessions"][0]["queue"] = json!([{"key":"a","draft":draft},{"key":"b","draft":draft}]);
    commit(&dir.0, &data).unwrap();
    open(&dir.0)
        .unwrap()
        .pragma_update(None, "user_version", 12)
        .unwrap();
    assert_eq!(persisted(&dir.0)["snapshot"], data);
    assert!(dir.0.join("daily-v12").join(DATABASE).is_file());

    data["revision"] = json!(2);
    data["sessions"][0]["queue"][1]["target"] = json!({
        "harness":"claude", "model":"local/basic", "effort":"high",
        "source":"claude", "history":true
    });
    commit(&dir.0, &data).unwrap();
    assert_eq!(persisted(&dir.0)["snapshot"], data);
    for field in ["model", "source"] {
        let mut bad = data.clone();
        bad["sessions"][0]["queue"][1]["target"][field] = json!("");
        assert_eq!(
            Snapshot::parse(&bad.to_string()).err(),
            Some(StoreError::Invalid)
        );
    }
    open(&dir.0)
        .unwrap()
        .pragma_update(None, "user_version", 12)
        .unwrap();
    assert_eq!(open(&dir.0).err(), Some(StoreError::Incompatible));
}

#[test]
fn v14_keeps_drafts_and_validates_excerpt_sources_without_reading_files() {
    let dir = Temp::new();
    let mut data = history(&dir.0);
    commit(&dir.0, &data).unwrap();
    open(&dir.0)
        .unwrap()
        .pragma_update(None, "user_version", 14)
        .unwrap();
    assert_eq!(persisted(&dir.0)["snapshot"], data);
    assert!(dir.0.join("daily-v14").join(DATABASE).is_file());

    data["revision"] = json!(2);
    data["sessions"][0]["draft"]["revision"] = json!(10);
    data["sessions"][0]["draft"]["quotes"] = json!([
        {"id":"a","turnStart":-1,"messageIndex":-1,"text":"  a\nb","comment":"检查",
         "source":{"kind":"file","path":"src/gone.ts","line":5}},
        {"id":"b","turnStart":-1,"messageIndex":-1,"text":"error","comment":"",
         "source":{"kind":"terminal","number":2,"line":8}},
        {"id":"c","turnStart":-1,"messageIndex":-1,"text":"说明","comment":"",
         "source":{"kind":"markdown","path":"文档.md"}}
    ]);
    commit(&dir.0, &data).unwrap();
    assert_eq!(persisted(&dir.0)["snapshot"], data);
    for source in [
        json!({"kind":"file","path":"../secret","line":1}),
        json!({"kind":"file","path":"demo","line":0}),
        json!({"kind":"markdown","path":"/outside"}),
        json!({"kind":"terminal","number":0}),
        json!({"kind":"terminal","number":1,"line":0}),
    ] {
        let mut invalid = data.clone();
        invalid["sessions"][0]["draft"]["quotes"][0]["source"] = source;
        assert!(Snapshot::parse(&invalid.to_string()).is_err());
    }
    open(&dir.0)
        .unwrap()
        .pragma_update(None, "user_version", 14)
        .unwrap();
    assert_eq!(open(&dir.0).err(), Some(StoreError::Incompatible));
    assert!(!dir.0.join("daily-v14-1").exists());
}

#[test]
fn v13_keeps_history_and_saves_session_markers_without_editing_drafts() {
    let dir = Temp::new();
    let mut data = history(&dir.0);
    commit(&dir.0, &data).unwrap();
    open(&dir.0)
        .unwrap()
        .pragma_update(None, "user_version", 13)
        .unwrap();
    assert_eq!(persisted(&dir.0)["snapshot"], data);
    assert!(dir.0.join("daily-v13").join(DATABASE).is_file());
    data["revision"] = json!(2);
    data["sessions"][0]["pinned"] = json!(true);
    data["sessions"][0]["unread"] = json!(true);
    data["sessions"][1]["dismissedFailure"] = json!(true);
    commit(&dir.0, &data).unwrap();
    assert_eq!(persisted(&dir.0)["snapshot"], data);
    open(&dir.0)
        .unwrap()
        .pragma_update(None, "user_version", 13)
        .unwrap();
    assert_eq!(open(&dir.0).err(), Some(StoreError::Incompatible));
    assert!(!dir.0.join("daily-v13-1").exists());
}

#[test]
fn v12_rejects_new_inbox_and_review_data_before_migration() {
    for inbox in [false, true] {
        let dir = Temp::new();
        let mut data = history(&dir.0);
        let session = &mut data["sessions"][0];
        if inbox {
            session["pendingQuestions"] = json!([{
                "turnKey":"t1","nativeId":"r2","bindingId":"binding-s1","threadId":"same-native-id",
                "prompts":[{"question":"Where?"}]
            }]);
        } else {
            session["draft"]["reviews"] = json!([{
                "id":"rev","path":"a.ts","version":"abc","start":1,"end":1,"side":"new",
                "source":"worktree","location":"a.ts:1（未暂存 · 新 · abc）","code":"a","comment":"b"
            }]);
        }
        commit(&dir.0, &data).unwrap();
        open(&dir.0)
            .unwrap()
            .pragma_update(None, "user_version", 12)
            .unwrap();
        assert_eq!(open(&dir.0).err(), Some(StoreError::Incompatible));
        assert!(!dir.0.join("daily-v12").exists());
    }
}

fn legacy_receipts(db: &Connection, version: i32) {
    db.execute_batch(
        "DROP TABLE receipts;
         CREATE TABLE receipts (
            session_id TEXT NOT NULL, binding_id TEXT NOT NULL, turn_key TEXT NOT NULL,
            identity TEXT NOT NULL, command TEXT NOT NULL, thread_id TEXT NOT NULL,
            phase TEXT NOT NULL CHECK(phase IN ('bound', 'possible')),
            harness TEXT NOT NULL CHECK(harness IN ('codex','opencode','claude')),
            PRIMARY KEY(session_id,binding_id,turn_key));",
    )
    .unwrap();
    db.pragma_update(None, "user_version", version).unwrap();
}

#[test]
fn v15_preserves_history_and_expands_the_receipt_constraint() {
    let dir = Temp::new();
    let mut data = history(&dir.0);
    commit(&dir.0, &data).unwrap();
    let db = open(&dir.0).unwrap();
    legacy_receipts(&db, 15);
    let insert = "INSERT INTO receipts VALUES ('s','b','t','i','cli','thread','bound',?1)";
    assert!(db.execute(insert, ["pi"]).is_err());
    drop(db);
    assert_eq!(persisted(&dir.0)["snapshot"], data);
    assert!(dir.0.join("daily-v15").join(DATABASE).is_file());
    let mut db = open(&dir.0).unwrap();
    for h in crate::agents::EXTRA {
        let tx = db.transaction().unwrap();
        tx.execute(insert, [h.id()]).unwrap();
        tx.rollback().unwrap();
    }
    assert!(db.execute(insert, ["unknown"]).is_err());
    data["revision"] = json!(2);
    data["preferences"]["providers"] = json!({"pi":{"command":"/bin/pi","favorites":["local/x"]}});
    data["preferences"]["lastHarness"] = json!("pi");
    commit(&dir.0, &data).unwrap();
    assert_eq!(persisted(&dir.0)["snapshot"], data);
    db.pragma_update(None, "user_version", 15).unwrap();
    assert_eq!(open(&dir.0).err(), Some(StoreError::Incompatible));
}

#[test]
fn v15_preserves_the_selected_session_and_indexes_existing_drafts() {
    let root = Temp::new();
    let dir = &root.0;
    let mut data = history(dir);
    commit(dir, &data).unwrap();
    let mut db = open(dir).unwrap();
    select(&mut db, "s2", 2).unwrap();
    db.execute_batch("DROP TABLE draft_text; PRAGMA user_version = 15;")
        .unwrap();
    drop(db);
    data["revision"] = json!(2);
    data["current"] = json!("s2");
    assert_eq!(persisted(dir)["snapshot"], data);
    drafts::save(&mut open(dir).unwrap(), "s2", "draft-s2", 3, 2, "新版").unwrap();
    data["revision"] = json!(3);
    data["sessions"][1]["draft"]["revision"] = json!(2);
    data["sessions"][1]["draft"]["text"] = json!("新版");
    assert_eq!(persisted(dir)["snapshot"], data);
    let backup = database(&dir.join("daily-v15"), DATABASE, true).unwrap();
    assert!(!backup.table_exists(None, "draft_text").unwrap());
    assert_eq!(
        backup
            .query_one("PRAGMA user_version", [], |r| r.get::<_, i32>(0))
            .unwrap(),
        15
    );
}

#[test]
fn v16_agent_preferences_survive_draft_index_creation() {
    let root = Temp::new();
    let dir = &root.0;
    let mut data = history(dir);
    data["preferences"]["providers"] = json!({"pi":{"command":"/bin/pi","favorites":["local/x"]}});
    data["preferences"]["lastHarness"] = json!("pi");
    commit(dir, &data).unwrap();
    open(dir)
        .unwrap()
        .execute_batch("DROP TABLE draft_text; PRAGMA user_version=16;")
        .unwrap();
    assert_eq!(persisted(dir)["snapshot"], data);
    drafts::save(&mut open(dir).unwrap(), "s1", "draft-s1", 2, 3, "新草稿").unwrap();
    data["revision"] = json!(2);
    data["sessions"][0]["draft"]["revision"] = json!(3);
    data["sessions"][0]["draft"]["text"] = json!("新草稿");
    assert_eq!(persisted(dir)["snapshot"], data);
    assert!(dir.join("daily-v16").join(DATABASE).is_file());
}

#[test]
fn v16_incremental_drafts_survive_agent_receipt_upgrade() {
    let root = Temp::new();
    let dir = &root.0;
    let mut data = history(dir);
    commit(dir, &data).unwrap();
    let mut db = open(dir).unwrap();
    drafts::save(&mut db, "s1", "draft-s1", 2, 3, "独立保存").unwrap();
    select(&mut db, "s2", 3).unwrap();
    legacy_receipts(&db, 16);
    drop(db);
    data["revision"] = json!(3);
    data["current"] = json!("s2");
    data["sessions"][0]["draft"]["revision"] = json!(3);
    data["sessions"][0]["draft"]["text"] = json!("独立保存");
    assert_eq!(persisted(dir)["snapshot"], data);
    let mut db = open(dir).unwrap();
    let tx = db.transaction().unwrap();
    tx.execute(
        "INSERT INTO receipts VALUES ('s','b','t','i','cli','thread','bound','pi')",
        [],
    )
    .unwrap();
    tx.rollback().unwrap();
    assert!(dir.join("daily-v16").join(DATABASE).is_file());
}
