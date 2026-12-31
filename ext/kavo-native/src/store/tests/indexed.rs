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

#[cfg(unix)]
#[test]
fn move_session_checks_destination_and_preserves_history_without_file_restore() {
    use std::os::unix::fs::MetadataExt;
    let root = Temp::new();
    let dir = &root.0;
    let (source, mut data) = worktree_turn(dir, "confirm");
    let destination = dir.join("destination");
    fs::create_dir(&destination).unwrap();
    let destination = destination.canonicalize().unwrap();
    let meta = destination.metadata().unwrap();
    let identity = format!("{}:{}", meta.dev(), meta.ino());
    data["projects"].as_array_mut().unwrap().push(json!({
        "id":"target", "path":destination, "identity":identity, "name":"destination"
    }));
    fs::write(source.join("tracked"), "settled").unwrap();
    finish_worktree_turn(dir, &mut data);
    let mut db = open(dir).unwrap();
    let checkpoints = || {
        open(dir)
            .unwrap()
            .query_one("SELECT count(*) FROM checkpoints", [], |r| {
                r.get::<_, i64>(0)
            })
            .unwrap()
    };
    let diff = records::checkpoints::turn_diff(&db, "s1", "t1").unwrap();
    assert_ne!(diff, "null");
    let mut next = data.clone();
    next["revision"] = json!(4);
    let row = &mut next["sessions"][0];
    row["projectId"] = json!("target");
    row["identity"] = json!(identity);
    row["draft"]["revision"] = json!(3);
    assert!(commit(dir, &next).is_err());
    next["moveSession"] = json!("s1");
    let mut bad = next.clone();
    bad["sessions"][0]["bindings"][0]["threadId"] = json!("");
    assert!(commit(dir, &bad).is_err());
    bad = next.clone();
    bad["sessions"][0]["retained"] = json!(1);
    assert!(commit(dir, &bad).is_err());
    bad = next.clone();
    bad["sessions"][0]["turns"][0]["items"][0]["text"] = json!("changed");
    assert!(commit(dir, &bad).is_err());
    bad = next.clone();
    bad["sessions"][0]["draft"]["settings"]["mode"] = json!("autoEdit");
    assert!(commit(dir, &bad).is_err());
    let mut patch: Value = serde_json::from_str(&changes(&next, 0, 1)).unwrap();
    patch["order"] = json!(["s2", "s1"]);
    let patch = patch.to_string();
    fs::rename(&destination, dir.join("original")).unwrap();
    fs::create_dir(&destination).unwrap();
    assert!(tables::save_changes(&mut db, &patch).is_err());
    assert_eq!(read(dir), Some(data));
    fs::remove_dir(&destination).unwrap();
    fs::rename(dir.join("original"), &destination).unwrap();
    assert_eq!(checkpoints(), 1);
    tables::save_changes(&mut db, &patch).unwrap();
    next.as_object_mut().unwrap().remove("moveSession");
    next["sessions"].as_array_mut().unwrap().reverse();
    assert_eq!(read(dir), Some(next.clone()));
    assert_eq!(checkpoints(), 0);
    assert_eq!(
        records::checkpoints::turn_diff(&db, "s1", "t1").unwrap(),
        diff
    );
    assert_eq!(
        fs::read_to_string(source.join("tracked")).unwrap(),
        "settled"
    );
    assert_eq!(destination.read_dir().unwrap().count(), 0);
    next["revision"] = json!(5);
    let row = &mut next["sessions"][1];
    let turn = json!({
        "key":"next", "turnId":"", "bindingId":"binding-s1", "status":"pending",
        "confirmedModel":"", "request":row["draft"]["settings"], "consumed":row["draft"],
        "items":[{"id":"next/0","nativeId":"","kind":"user","text":"继续"}]
    });
    row["draft"]["revision"] = json!(4);
    row["turns"].as_array_mut().unwrap().push(turn);
    tables::save_changes(&mut db, &changes(&next, 1, 1)).unwrap();
    let mut dispatch: Dispatch = serde_json::from_value(json!({
        "harness":"codex", "sessionId":"s1", "bindingId":"binding-s1", "turnKey":"next",
        "identity":identity, "files":[], "threadId":"same-native-id"
    }))
    .unwrap();
    dispatch.mode = crate::Mode::Confirm;
    let verify = |db: &mut Connection, d: &Dispatch| {
        records::receipts::verify(db, d, "codex", DispatchHistory::Replies)
    };
    let (prior, context, fork) = verify(&mut db, &dispatch).unwrap();
    assert!(prior.contains_key("turn") && fork.is_none() && context.is_none());
    dispatch.identity = next["projects"][0]["identity"].as_str().unwrap().to_owned();
    assert!(verify(&mut db, &dispatch).is_err());
    dispatch.identity = identity;
    dispatch.thread_id.clear();
    assert!(verify(&mut db, &dispatch).is_err());
}

#[test]
#[cfg(unix)]
fn moving_a_mixed_session_only_restarts_opencode() {
    use std::os::unix::fs::MetadataExt;
    let root = Temp::new();
    let dir = &root.0;
    let destination = dir.canonicalize().unwrap();
    let meta = destination.metadata().unwrap();
    let identity = format!("{}:{}", meta.dev(), meta.ino());
    let mut data = history(dir);
    data["projects"][1] = json!({
        "id":"p2", "path":destination, "identity":identity, "name":"destination"
    });
    data["sessions"].as_array_mut().unwrap().truncate(1);
    let bindings = data["sessions"][0]["bindings"].as_array_mut().unwrap();
    bindings.push(json!({"id":"acp","threadId":"old","command":"opencode","harness":"opencode","confirmedModel":"model"}));
    bindings.push(json!({"id":"other","threadId":"original","command":"claude","harness":"claude","confirmedModel":"model"}));
    commit(dir, &data).unwrap();
    let db = open(dir).unwrap();
    db.execute_batch(
        r#"CREATE TABLE cli_sources(session_id TEXT, binding_id TEXT, thread_id TEXT, source TEXT);
        INSERT INTO cli_sources VALUES ('s1','acp','old','opencode'),
        ('s1','other','original','["profile","cli",[1,2],"home","1:5"]');"#,
    )
    .unwrap();
    data["revision"] = json!(2);
    data["moveSession"] = json!("s1");
    let row = &mut data["sessions"][0];
    row["identity"] = json!(identity);
    row["projectId"] = json!("p2");
    row["draft"]["revision"] = json!(3);
    assert!(commit(dir, &data).is_err());
    let row = &mut data["sessions"][0];
    row["opencodeRetained"] = json!(1);
    row["bindings"][1]["threadId"] = json!("");
    row["bindings"][1]["confirmedModel"] = json!("");
    commit(dir, &data).unwrap();
    let saved = read(dir).unwrap();
    let session = &saved["sessions"][0];
    assert_eq!(session["bindings"][0]["threadId"], "same-native-id");
    assert!(session.get("retained").is_none());
    assert_eq!(session["opencodeRetained"], 1);
    let source = json!(["profile", "cli", [1, 2], "home", identity]).to_string();
    records::receipts::verify_source(&db, ["s1", "other", "original"], &source).unwrap();
    assert!(records::receipts::verify_source(&db, ["s1", "acp", "old"], "opencode").is_err());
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
fn full_read_keeps_different_session_ranges_separate() {
    let root = Temp::new();
    let mut data = perf::fixture(4);
    for (index, count) in [1, 0, 23, 2].into_iter().enumerate() {
        let row = &mut data["sessions"][index];
        row["turns"][0]["items"][2]["text"] = json!(format!("reply {index}"));
        perf::repeat_turn(row, count);
    }
    commit(&root.0, &data).unwrap();
    let mut db = open(&root.0).unwrap();
    assert_eq!(json_result(load(&mut db))["snapshot"], data);
    db.execute(
        "DELETE FROM messages WHERE session='s4' AND turn=1 AND ordinal=2",
        [],
    )
    .unwrap();
    assert!(matches!(load(&mut db), Err(StoreError::Incompatible)));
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
fn repeated_history_candidates_are_batched_in_order_without_crossing_ranges() {
    let root = Temp::new();
    let mut data = perf::fixture(2);
    data["sessions"][0]["turns"][3]["items"][0]["text"] = json!("/compact");
    data["sessions"][0]["turns"][4]["status"] = json!("notSent");
    commit(&root.0, &data).unwrap();
    let mut db = open(&root.0).unwrap();
    let hits = json_result(tables::search(
        &mut db,
        "已读",
        r#"[["s1",0,10],["s2",0,10]]"#,
    ));
    assert_eq!(hits.as_array().unwrap().len(), 2);
    let hits = json_result(tables::search(
        &mut db,
        "已读",
        r#"[["s1",3,7],["s2",8,10]]"#,
    ));
    let indices: Vec<_> = hits
        .as_array()
        .unwrap()
        .iter()
        .map(|r| json!([r[0], r[1], r[3]]))
        .collect();
    assert_eq!(
        json!(indices),
        json!([
            ["s1", 3, true],
            ["s1", 5, false],
            ["s1", 6, false],
            ["s2", 8, false],
            ["s2", 9, false]
        ])
    );
}

#[test]
fn search_reports_a_broken_turn_only_when_it_is_needed() {
    let root = Temp::new();
    commit(&root.0, &perf::fixture(1)).unwrap();
    let mut db = open(&root.0).unwrap();
    db.execute(
        "UPDATE messages SET payload=?1 WHERE session='s1' AND turn=2 AND ordinal=2",
        [r#"{"kind":"reply"}"#],
    )
    .unwrap();
    let hits = json_result(tables::search(&mut db, "已读", r#"[["s1",1,4]]"#));
    assert_eq!(hits.as_array().unwrap().len(), 1);
    assert_eq!(hits[0][1], 1);
    assert!(tables::search(&mut db, "已读", r#"[["s1",2,4]]"#).is_err());
}

#[test]
fn history_search_defers_oversized_turns_as_a_whole() {
    let root = Temp::new();
    let mut data = perf::fixture(1);
    let items = &mut data["sessions"][0]["turns"][2]["items"];
    items[0]["text"] = json!("已读");
    let long = "已读".repeat(50_000);
    items[2]["text"] = json!(long);
    commit(&root.0, &data).unwrap();
    let mut db = open(&root.0).unwrap();
    let early = json_result(tables::search(&mut db, "已读", r#"[["s1",1,4]]"#));
    assert_eq!(early.as_array().unwrap().len(), 1);
    assert_eq!(early[0][1], 1);
    let later = json_result(tables::search(&mut db, "已读", r#"[["s1",2,4]]"#));
    assert_eq!(later[0][1], 2);
    assert_eq!(later[0][4][0][1], "已读");
    assert_eq!(later[0][4][1][1], long);
    assert_eq!(later[1][1], 3);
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
fn switching_with_a_draft_reads_only_the_two_sessions_and_commits_together() {
    let root = Temp::new();
    let mut data = perf::fixture(400);
    for row in data["sessions"].as_array_mut().unwrap().iter_mut().skip(1) {
        row["turns"] = json!([]);
    }
    data["sessions"][1]["archived"] = json!(true);
    commit(&root.0, &data).unwrap();
    let mut db = open(&root.0).unwrap();
    drafts::save(&mut db, "s1", "draft-1", 2, 21, "first").unwrap();
    data["revision"] = json!(3);
    data["current"] = json!("s400");
    data["sessions"][0]["draft"]["revision"] = json!(22);
    data["sessions"][0]["draft"]["text"] = json!("second");
    for target in ["s2", "missing"] {
        let mut invalid = data.clone();
        invalid["current"] = json!(target);
        assert!(tables::save_changes(&mut db, &changes(&invalid, 0, 10)).is_err());
    }
    let mut stale = data.clone();
    stale["sessions"][0]["draft"]["revision"] = json!(21);
    assert!(matches!(
        tables::save_changes(&mut db, &changes(&stale, 0, 10)),
        Err(StoreError::StaleDraft)
    ));
    let old = json_result(load(&mut db));
    assert_eq!(old["snapshot"]["current"], "s1");
    assert_eq!(old["snapshot"]["sessions"][0]["draft"]["text"], "first");
    let patch = changes(&data, 0, 10);
    limited_read(&root.0, "switch with draft", |db| {
        tables::save_changes(db, &patch)
    });
    assert_eq!(json_result(load(&mut db))["snapshot"], data);
}

#[test]
fn background_writes_keep_selection_and_drafts_without_reading_the_whole_directory() {
    let root = Temp::new();
    let mut data = perf::fixture(400);
    for row in data["sessions"].as_array_mut().unwrap().iter_mut().skip(1) {
        row["turns"] = json!([]);
    }
    let last = &mut data["sessions"][0]["turns"][9];
    last["status"] = json!("pending");
    last["turnId"] = json!("");
    commit(&root.0, &data).unwrap();
    let mut db = open(&root.0).unwrap();
    select(&mut db, "s400", 2).unwrap();
    drafts::save(&mut db, "s400", "draft-400", 3, 21, "editing").unwrap();
    data["current"] = json!("s400");
    data["sessions"][399]["draft"]["revision"] = json!(21);
    data["sessions"][399]["draft"]["text"] = json!("editing");
    data["revision"] = json!(4);
    data["sessions"][1]["pinned"] = json!(true);
    let pin = changes(&data, 1, 0);
    limited_read(&root.0, "background pin", |db| {
        tables::save_changes(db, &pin)
    });
    data["revision"] = json!(5);
    data["sessions"][0]["turns"][9]["items"][2]["text"] = json!("partial");
    let stream = changes(&data, 0, 9);
    limited_read(&root.0, "background reply", |db| {
        tables::save_changes(db, &stream)
    });
    let mut forged = data.clone();
    forged["revision"] = json!(6);
    forged["current"] = json!("missing");
    assert!(tables::save_changes(&mut db, &changes(&forged, 0, 9)).is_err());
    assert_eq!(json_result(load(&mut db))["snapshot"], data);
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
