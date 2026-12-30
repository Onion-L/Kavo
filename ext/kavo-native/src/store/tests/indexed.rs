use super::*;

fn json_result(raw: StoreResult<String>) -> Value {
    serde_json::from_str(&raw.unwrap()).unwrap()
}

fn changes(data: &Value, index: usize, keep: usize) -> String {
    let mut snapshot = data.clone();
    let mut row = data["sessions"][index].clone();
    row["turns"].as_array_mut().unwrap().drain(..keep);
    snapshot["sessions"] = json!([row]);
    json!({"snapshot":snapshot,"prefixes":{(row["id"].as_str().unwrap()):keep}}).to_string()
}

#[test]
fn v17_snapshot_and_newer_selection_and_draft_survive_migration() {
    migrate(2);
}

#[test]
#[ignore = "exercise a ten thousand session upgrade in isolation"]
fn large_v17_upgrade() {
    migrate(10_000);
}

fn migrate(sessions: usize) {
    let root = Temp::new();
    let mut data = perf::fixture(sessions);
    let mut db = open(&root.0).unwrap();
    let tx = db.transaction().unwrap();
    tx.execute_batch("DROP TABLE sessions; DROP TABLE turns; DROP TABLE messages; DROP TABLE turn_files; PRAGMA user_version=17;").unwrap();
    let raw = data.to_string();
    let original = Snapshot::parse(&raw).unwrap();
    write_snapshot(&tx, &raw).unwrap();
    drop(raw);
    write_selection(&tx, &original, None).unwrap();
    original.index_drafts(&tx).unwrap();
    drop(original);
    tx.commit().unwrap();
    select(&mut db, "s2", 2).unwrap();
    drafts::save(&mut db, "s2", "draft-2", 3, 21, "未提交").unwrap();
    drop(db);

    data["revision"] = json!(3);
    data["current"] = json!("s2");
    data["sessions"][1]["draft"]["revision"] = json!(21);
    data["sessions"][1]["draft"]["text"] = json!("未提交");
    let started = std::time::Instant::now();
    let mut db = open(&root.0).unwrap();
    println!(
        "KAVO_UPGRADE {sessions} {:?} {}",
        started.elapsed(),
        fs::metadata(root.0.join(DATABASE)).unwrap().len()
    );
    assert_eq!(json_result(load(&mut db))["snapshot"], data);
    assert_eq!(
        json_result(recent(&mut db))["snapshot"]["sessions"][1],
        data["sessions"][1]
    );
    let count: u32 = db
        .query_one("SELECT COUNT(*) FROM messages", [], |r| r.get(0))
        .unwrap();
    assert_eq!(count as usize, sessions * 30);
    let mut backup = database(&root.0.join("daily-v17"), DATABASE, true).unwrap();
    assert!(!backup.table_exists(None, "sessions").unwrap());
    assert_eq!(
        backup
            .query_one("PRAGMA user_version", [], |r| r.get::<_, i32>(0))
            .unwrap(),
        17
    );
    assert_eq!(json_result(load(&mut backup))["snapshot"], data);
}

#[test]
fn reads_recent_then_older_without_gaps_and_rejects_stale_pages() {
    let root = Temp::new();
    let mut data = perf::fixture(2);
    perf::repeat_turn(&mut data["sessions"][0], 45);
    commit(&root.0, &data).unwrap();
    let mut db = open(&root.0).unwrap();
    let initial = json_result(recent(&mut db));
    assert_eq!(initial["deferred"][0]["before"], 25);
    assert_eq!(initial["deferred"][1]["before"], 10);
    let sessions = &initial["snapshot"]["sessions"];
    assert_eq!(sessions[1]["turns"], json!([]));
    let middle = json_result(tables::page(&mut db, "s1", 25, false, 1));
    let first = json_result(tables::page(&mut db, "s1", 5, false, 1));
    assert_eq!(middle["start"], 5);
    assert_eq!(first["start"], 0);
    let joined: Vec<_> = [&first, &middle, &sessions[0]]
        .into_iter()
        .flat_map(|r| r["turns"].as_array().unwrap())
        .collect();
    assert_eq!(json!(joined), data["sessions"][0]["turns"]);
    select(&mut db, "s2", 2).unwrap();
    assert!(matches!(
        tables::page(&mut db, "s1", 25, false, 1),
        Err(StoreError::StaleRevision)
    ));
    assert_eq!(
        json_result(recent(&mut db))["snapshot"]["sessions"][1],
        data["sessions"][1]
    );
    assert_eq!(
        json_result(tables::page(&mut db, "s1", 45, true, 2))["turns"],
        data["sessions"][0]["turns"]
    );
}

#[test]
fn metadata_updates_leave_unloaded_messages_untouched_and_failed_edits_roll_back() {
    let root = Temp::new();
    let mut data = perf::fixture(2);
    commit(&root.0, &data).unwrap();
    let mut db = open(&root.0).unwrap();
    db.execute_batch("CREATE TRIGGER immutable_history BEFORE DELETE ON messages BEGIN SELECT RAISE(ABORT,'immutable'); END;
        CREATE TRIGGER immutable_turns BEFORE UPDATE ON turns BEGIN SELECT RAISE(ABORT,'immutable'); END;").unwrap();
    data["revision"] = json!(2);
    data["sessions"][0]["title"] = json!("新标题");
    let patch = changes(&data, 0, 10);
    tables::save_changes(&mut db, &patch).unwrap();
    assert!(matches!(
        tables::save_changes(&mut db, &patch),
        Err(StoreError::StaleRevision)
    ));
    data["revision"] = json!(3);
    data["sessions"][1]["pinned"] = json!(true);
    tables::save_changes(&mut db, &changes(&data, 1, 10)).unwrap();
    let mut bad = data.clone();
    bad["revision"] = json!(4);
    bad["sessions"][0]["turns"][9]["items"][2]["text"] = json!("篡改");
    assert!(tables::save_changes(&mut db, &changes(&bad, 0, 9)).is_err());
    db.execute_batch("CREATE TRIGGER fail_selection BEFORE UPDATE ON selection BEGIN SELECT RAISE(ABORT,'full'); END;").unwrap();
    bad["sessions"][0]["title"] = json!("不会写入");
    assert!(tables::save_changes(&mut db, &changes(&bad, 0, 10)).is_err());
    assert_eq!(json_result(load(&mut db))["snapshot"], data);
}

#[test]
fn deferred_corruption_is_reported_when_opened_and_search_skips_tool_output() {
    let root = Temp::new();
    let mut data = perf::fixture(2);
    data["sessions"][1]["turns"][3]["items"][2]["text"] = json!("**Old** message");
    commit(&root.0, &data).unwrap();
    let mut db = open(&root.0).unwrap();
    let ranges = r#"[["s2",0,10]]"#;
    let hits = json_result(tables::search(&mut db, "old message", ranges));
    assert_eq!(hits[0][1], 3);
    assert_eq!(hits[0][4][0][1], "**Old** message");
    assert_eq!(
        json_result(tables::search(&mut db, "workspace.rs", ranges)),
        json!([])
    );
    db.execute(
        "DELETE FROM messages WHERE session='s2' AND turn=3 AND ordinal=1",
        [],
    )
    .unwrap();
    assert!(recent(&mut db).is_ok());
    assert!(matches!(
        tables::page(&mut db, "s2", 10, false, 1),
        Err(StoreError::Incompatible)
    ));
    assert!(load(&mut db).is_err());
}

#[test]
fn appending_and_settling_a_background_turn_preserves_the_prefix() {
    let root = Temp::new();
    let mut data = perf::fixture(2);
    commit(&root.0, &data).unwrap();
    let mut db = open(&root.0).unwrap();
    db.execute_batch("DROP INDEX turn_keys; DROP INDEX turn_history")
        .unwrap();
    let row = &mut data["sessions"][1];
    let mut turn = row["turns"][9].clone();
    turn["status"] = json!("pending");
    turn["key"] = json!("pending");
    turn["turnId"] = json!("");
    turn["consumed"] = row["draft"].clone();
    turn["items"].as_array_mut().unwrap().truncate(1);
    row["turns"].as_array_mut().unwrap().push(turn);
    row["draft"]["revision"] = json!(21);
    data["revision"] = json!(2);
    tables::save_changes(&mut db, &changes(&data, 1, 10)).unwrap();
    assert!(
        db.prepare("SELECT COUNT(*) FROM sqlite_schema WHERE type='index' AND name IN ('turn_keys','turn_history') HAVING COUNT(*)=2")
            .unwrap()
            .exists([])
            .unwrap()
    );
    assert_eq!(
        json_result(recent(&mut db))["snapshot"]["sessions"][1],
        data["sessions"][1]
    );
    db.execute_batch("CREATE TRIGGER protect_user BEFORE DELETE ON messages WHEN OLD.ordinal=0 BEGIN SELECT RAISE(ABORT,'user'); END;
    CREATE TRIGGER protect_edit BEFORE UPDATE ON messages WHEN OLD.ordinal=0 BEGIN SELECT RAISE(ABORT,'user'); END;").unwrap();
    let reply = json!({"id":"pending/1","kind":"reply","text":"streaming","nativeId":""});
    data["sessions"][1]["turns"][10]["items"]
        .as_array_mut()
        .unwrap()
        .push(reply);
    data["revision"] = json!(3);
    tables::save_changes(&mut db, &changes(&data, 1, 10)).unwrap();
    data["sessions"][1]["turns"][10]["items"][1]["text"] = json!("streaming update");
    data["revision"] = json!(4);
    tables::save_changes(&mut db, &changes(&data, 1, 10)).unwrap();
    data["sessions"][1]["turns"][10]["items"]
        .as_array_mut()
        .unwrap()
        .pop();
    data["sessions"][1]["turns"][10]["status"] = json!("notSent");
    data["revision"] = json!(5);
    tables::save_changes(&mut db, &changes(&data, 1, 10)).unwrap();
    assert_eq!(json_result(load(&mut db))["snapshot"], data);
}

#[test]
fn search_keeps_unicode_case_variants_for_the_display_matcher() {
    let root = Temp::new();
    let mut data = perf::fixture(1);
    data["sessions"][0]["turns"][4]["items"][2]["text"] = json!("ς ſ");
    commit(&root.0, &data).unwrap();
    let mut db = open(&root.0).unwrap();
    for query in ["σ", "s"] {
        let hits = json_result(tables::search(&mut db, query, r#"[["s1",4,5]]"#));
        assert_eq!(hits[0][4][0][1], "ς ſ");
    }
}

#[test]
fn streaming_replies_update_only_the_live_message_and_revision() {
    let root = Temp::new();
    let mut data = perf::fixture(1);
    let turn = &mut data["sessions"][0]["turns"][9];
    turn["turnId"] = json!("");
    turn["status"] = json!("pending");
    commit(&root.0, &data).unwrap();
    let mut db = open(&root.0).unwrap();
    db.execute_batch("CREATE TRIGGER protect_session BEFORE UPDATE ON sessions BEGIN SELECT RAISE(ABORT,'session'); END;
        CREATE TRIGGER protect_history BEFORE UPDATE ON messages WHEN OLD.turn<>9 OR OLD.ordinal<>2 BEGIN SELECT RAISE(ABORT,'history'); END;").unwrap();
    data["revision"] = json!(2);
    data["sessions"][0]["turns"][9]["items"][2]["text"] = json!("partial");
    let patch = changes(&data, 0, 9);
    tables::save_changes(&mut db, &patch).unwrap();
    assert!(matches!(
        tables::save_changes(&mut db, &patch),
        Err(StoreError::StaleRevision)
    ));
    db.execute_batch("DROP TRIGGER protect_session; DROP TRIGGER protect_history;")
        .unwrap();
    let mut forged = data.clone();
    forged["revision"] = json!(3);
    forged["sessions"][0]["turns"][9]["items"][0]["text"] = json!("changed prompt");
    assert!(tables::save_changes(&mut db, &changes(&forged, 0, 9)).is_err());
    db.execute_batch("CREATE TRIGGER fail_revision BEFORE UPDATE ON selection BEGIN SELECT RAISE(ABORT,'full'); END;").unwrap();
    let mut next = data.clone();
    next["revision"] = json!(3);
    next["sessions"][0]["turns"][9]["items"][2]["text"] = json!("later");
    assert!(tables::save_changes(&mut db, &changes(&next, 0, 9)).is_err());
    assert_eq!(json_result(load(&mut db))["snapshot"], data);
}

fn limited_read<T>(
    dir: &Path,
    operation: &str,
    action: impl FnOnce(&mut Connection) -> StoreResult<T>,
) -> T {
    use rusqlite::ffi;
    let mut db = open(dir).unwrap();
    let result = action(&mut db).unwrap();
    let pages: i32 = db.query_one("PRAGMA page_count", [], |r| r.get(0)).unwrap();
    let misses = db_status(&db, ffi::SQLITE_DBSTATUS_CACHE_MISS);
    assert!(
        misses < pages / 3,
        "{operation} read {misses} of {pages} pages"
    );
    result
}

#[test]
fn incremental_turn_lifecycle_reads_a_bounded_part_of_history() {
    let root = Temp::new();
    let mut data = perf::fixture(1);
    let count = 1024;
    perf::repeat_turn(&mut data["sessions"][0], count);
    commit(&root.0, &data).unwrap();
    drafts::save(&mut open(&root.0).unwrap(), "s1", "draft-1", 2, 2049, "new").unwrap();
    let row = &mut data["sessions"][0];
    let mut turn = row["turns"][0].clone();
    turn["status"] = json!("pending");
    turn["key"] = json!("live");
    turn["turnId"] = json!("");
    turn["consumed"] = row["draft"].clone();
    turn["consumed"]["revision"] = json!(2049);
    turn["consumed"]["text"] = json!("new");
    turn["items"].as_array_mut().unwrap().truncate(1);
    turn["items"][0]["text"] = json!("new");
    row["turns"].as_array_mut().unwrap().push(turn);
    row["draft"]["revision"] = json!(2050);
    data["revision"] = json!(3);
    let mut db = open(&root.0).unwrap();
    let mut invalid = data.clone();
    invalid["sessions"][0]["turns"][count]["key"] = json!("k1");
    assert!(tables::save_changes(&mut db, &changes(&invalid, 0, count)).is_err());
    invalid = data.clone();
    invalid["sessions"][0]["turns"][count]["consumed"]["text"] = json!("stale");
    assert!(matches!(
        tables::save_changes(&mut db, &changes(&invalid, 0, count)),
        Err(StoreError::StaleDraft)
    ));
    let write = |name, data: &Value| {
        let patch = changes(data, 0, count);
        limited_read(&root.0, name, |db| tables::save_changes(db, &patch));
    };
    write("start", &data);
    let mut dispatch: Dispatch = serde_json::from_value(json!({
        "harness":"codex","sessionId":"s1","bindingId":"binding-1","turnKey":"live",
        "identity":"1:5","files":[],"threadId":"thread-1"
    }))
    .unwrap();
    dispatch.mode = serde_json::from_value(json!("readOnly")).unwrap();
    let (prior, _, _) = limited_read(&root.0, "live", |db| {
        records::receipts::verify(db, &dispatch, "codex", DispatchHistory::Ids)
    });
    assert_eq!(prior.len(), count);
    assert!(prior.contains_key("turn0") && prior.contains_key("turn1023"));
    for phase in [Phase::Bound, Phase::Possible] {
        limited_read(&root.0, "receipt", |db| {
            records::receipts::change(db, &dispatch, "codex", "thread-1", Change::Record(phase))
        });
    }
    data["revision"] = json!(4);
    let turn = &mut data["sessions"][0]["turns"][count];
    turn["turnId"] = json!("new-id");
    turn["items"]
        .as_array_mut()
        .unwrap()
        .push(json!({"kind":"reply","id":"live/1","nativeId":"r","text":"partial"}));
    write("first", &data);
    let pending = json_result(load(&mut db));
    assert_eq!(pending["snapshot"], data);
    assert_eq!(pending["receipts"][0]["phase"], "possible");
    data["revision"] = json!(5);
    data["sessions"][0]["turns"][count]["items"][1]["text"] = json!("final");
    data["sessions"][0]["turns"][count]["status"] = json!("completed");
    db.execute_batch("CREATE TRIGGER fail_commit BEFORE UPDATE ON selection BEGIN SELECT RAISE(ABORT,'full'); END;").unwrap();
    assert!(tables::save_changes(&mut db, &changes(&data, 0, count)).is_err());
    assert_eq!(json_result(load(&mut db)), pending);
    db.execute_batch("DROP TRIGGER fail_commit;").unwrap();
    write("settle", &data);
    let saved = json_result(load(&mut db));
    assert_eq!(saved["receipts"], json!([]));
    assert_eq!(saved["snapshot"], data);
}
