use super::*;
use crate::projects::Dispatch;
use records::receipts::change;

fn verify(
    db: &mut Connection,
    dispatch: &Dispatch,
    command: &str,
) -> StoreResult<(PriorTurns, Option<String>, Option<ForkPoint>)> {
    records::receipts::verify(db, dispatch, command, DispatchHistory::Replies)
}

fn record(
    db: &mut Connection,
    dispatch: &Dispatch,
    command: &str,
    thread: &str,
    phase: Phase,
) -> StoreResult<()> {
    change(db, dispatch, command, thread, Change::Record(phase))
}

pub(super) fn pending(root: &Path, thread: &str) -> Value {
    let mut data = history(root);
    let row = &mut data["sessions"][0];
    row["bindings"][0]["threadId"] = json!(thread);
    let turn = &mut row["turns"][0];
    turn["turnId"] = json!("");
    turn["status"] = json!("pending");
    turn["consumed"]["files"] = json!(["src/文件.rs"]);
    turn["items"].as_array_mut().unwrap().truncate(1);
    turn["items"][0]["text"] = json!("@src/文件.rs\n你好");
    data
}

fn dispatch(row: &Value) -> Dispatch {
    let turn = &row["turns"][0];
    serde_json::from_value(json!({
        "harness":"codex","sessionId":row["id"], "bindingId":row["bindings"][0]["id"], "turnKey":turn["key"],
        "identity":row["identity"], "files":turn["consumed"]["files"],
        "threadId":row["bindings"][0]["threadId"],
    }))
    .unwrap()
}

fn save_data(db: &mut Connection, data: &Value) -> StoreResult<()> {
    save(db, &data.to_string())
}

fn review() -> Value {
    json!({
        "id":"review-1", "path":"src/文件.rs", "source":"turn", "version":"t0",
        "side":"new", "start":7, "end":8,
        "location":"src/文件.rs:7-8（第 1 轮 · 修改 · 新 · t0）",
        "code":"use a;\nuse b;", "comment":"能合并吗？"
    })
}

#[test]
fn review_comments_are_validated_and_sent_from_the_consumed_snapshot_only() {
    let root = Temp::new();
    let mut db = open(&root.0).unwrap();
    let mut data = pending(&root.0, "thread");
    data["sessions"][0]["turns"][0]["consumed"]["reviews"] = json!([review()]);
    let mut later = review();
    later["comment"] = json!("later draft");
    data["sessions"][0]["draft"]["reviews"] = json!([later]);
    let request = dispatch(&data["sessions"][0]);
    for (field, value) in [
        ("source", json!("other")),
        ("side", json!("both")),
        ("path", json!("../secret")),
        ("location", json!("wrong file")),
        ("version", json!("other")),
        ("start", json!(0)),
        ("end", json!(6)),
        ("code", json!("single line")),
        ("code", json!(format!("{}\nb", "x".repeat(4096)))),
        ("comment", json!(" ")),
        ("comment", json!("字".repeat(5334))),
    ] {
        let mut invalid = data.clone();
        invalid["sessions"][0]["turns"][0]["consumed"]["reviews"][0][field] = value;
        assert!(save_data(&mut db, &invalid).is_err(), "{field}");
    }
    let mut duplicate = data.clone();
    duplicate["sessions"][0]["draft"]["reviews"] = json!([review(), review()]);
    assert!(save_data(&mut db, &duplicate).is_err());
    save_data(&mut db, &data).unwrap();
    let (_, prefix, _) = verify(&mut db, &request, "codex").unwrap();
    assert_eq!(
        prefix.unwrap(),
        "审查 src/文件.rs:7-8（第 1 轮 · 修改 · 新 · t0）\n> use a;\n> use b;\n批注：能合并吗？\n\n"
    );
}

#[test]
fn fresh_context_requires_a_new_pending_turn_and_excludes_the_old_thread() {
    let root = Temp::new();
    let mut db = open(&root.0).unwrap();
    let mut data = history(&root.0);
    save_data(&mut db, &data).unwrap();
    data["revision"] = json!(2);
    data["freshSession"] = json!("s1");
    let row = &mut data["sessions"][0];
    row["contextStarts"] = json!([1]);
    row["retained"] = json!(1);
    row["bindings"][0]["threadId"] = json!("");
    row["bindings"][0]["confirmedModel"] = json!("");
    assert!(save_data(&mut db, &data).is_err());
    let row = &mut data["sessions"][0];
    let pending = pending(&root.0, "");
    let mut next = pending["sessions"][0]["turns"][0].clone();
    next["key"] = json!("next");
    next["items"][0]["id"] = json!("next/0");
    next["consumed"]["revision"] = json!(3);
    row["draft"]["revision"] = json!(4);
    row["turns"].as_array_mut().unwrap().push(next);
    let mut request = dispatch(&pending["sessions"][0]);
    request.turn_key = "next".into();
    let mut forged = data.clone();
    forged["freshSession"] = Value::Null;
    assert!(save_data(&mut db, &forged).is_err());
    let mut reused = data.clone();
    reused["sessions"][0]["bindings"][0]["threadId"] = json!("same-native-id");
    assert!(save_data(&mut db, &reused).is_err());
    save_data(&mut db, &data).unwrap();
    let (prior, prefix, fork) = verify(&mut db, &request, "codex").unwrap();
    assert!(prior.is_empty() && prefix.is_none() && fork.is_none());
}

fn fork_fixture(root: &Path) -> (Value, Dispatch) {
    let mut data = history(root);
    let mut child = pending(root, "")["sessions"][0].clone();
    child["id"] = json!("child");
    child["bindings"][0]["id"] = json!("branch");
    child["activeBindingId"] = json!("branch");
    child["turns"][0]["bindingId"] = json!("branch");
    child["draft"]["id"] = json!("branch-draft");
    child["turns"][0]["consumed"]["id"] = json!("branch-draft");
    child["fork"] = json!({
        "sessionId": "s1", "turnKey": "t1",
        "messages": [{"kind":"user","text":"你好"}, {"kind":"reply","text":"已读。"}]
    });
    let mut later = data["sessions"][0]["turns"][0].clone();
    later["key"] = json!("t2");
    later["turnId"] = json!("later");
    later["items"][2]["text"] = json!("之后的消息");
    data["sessions"][0]["turns"]
        .as_array_mut()
        .unwrap()
        .push(later);
    let request = dispatch(&child);
    data["sessions"].as_array_mut().unwrap().push(child);
    (data, request)
}

#[test]
fn opencode_forks_use_reply_ids_only_in_the_current_workspace() {
    let root = Temp::new();
    let (mut data, mut request) = fork_fixture(&root.0);
    request.harness = crate::Harness::Opencode;
    for index in [0, 2] {
        let row = &mut data["sessions"][index];
        row["bindings"][0]["harness"] = json!("opencode");
        row["bindings"][0]["command"] = json!("opencode");
        row["draft"]["harness"] = json!("opencode");
        for turn in row["turns"].as_array_mut().unwrap() {
            turn["consumed"]["harness"] = json!("opencode");
        }
    }
    for moved in [false, true] {
        let isolated = Temp::new();
        let mut db = open(&isolated.0).unwrap();
        if moved {
            data["sessions"][0]["opencodeRetained"] = json!(1);
        }
        save_data(&mut db, &data).unwrap();
        let (_, prefix, point) = verify(&mut db, &request, "opencode").unwrap();
        if moved {
            assert!(point.is_none());
            assert!(prefix.unwrap().contains("已读。"));
        } else {
            let point = point.unwrap();
            assert_eq!(point.turn, "r2");
            assert_eq!(point.opencode.unwrap().answer, "已读。");
            assert!(prefix.is_none());
        }
    }
}

#[test]
fn busy_fork_uses_only_a_verified_completed_boundary() {
    let root = Temp::new();
    let (mut data, request) = fork_fixture(&root.0);
    data["sessions"][0]["turns"][1]["status"] = json!("pending");
    for (field, value, native) in [
        ("status", json!("completed"), true),
        ("turnId", json!(""), false),
        ("status", json!("interrupted"), false),
    ] {
        let mut candidate = data.clone();
        candidate["sessions"][0]["turns"][0][field] = value;
        let isolated = Temp::new();
        let mut db = open(&isolated.0).unwrap();
        save_data(&mut db, &candidate).unwrap();
        let (_, prefix, point) = verify(&mut db, &request, "codex").unwrap();
        assert_eq!(point.is_some(), native);
        assert_eq!(prefix.is_none(), native);
        if let Some(point) = point {
            assert_eq!(point.turn, "same-native-id");
        }
    }
    data["sessions"][0]["needsReview"] = json!(true);
    data["sessions"][0]["turns"][1]["status"] = json!("unknown");
    let mut db = open(&root.0).unwrap();
    save_data(&mut db, &data).unwrap();
    let (_, _, point) = verify(&mut db, &request, "codex").unwrap();
    assert!(point.is_none());
}

#[test]
fn only_a_side_chat_can_start_from_an_activity_digest_without_a_turn() {
    let root = Temp::new();
    let (mut data, request) = fork_fixture(&root.0);
    let index = 2;
    data["sessions"][index]["fork"] = json!({
        "sessionId":"s1", "side":true, "activity":"当前任务", "messages":[]
    });
    for (field, value) in [
        ("side", json!(false)),
        ("turnKey", json!("t1")),
        ("activity", json!(" ")),
        ("activity", json!("界".repeat(8_001))),
    ] {
        let mut invalid = data.clone();
        invalid["sessions"][index]["fork"][field] = value;
        assert!(records::Snapshot::parse(&invalid.to_string()).is_err());
    }
    let mut db = open(&root.0).unwrap();
    save_data(&mut db, &data).unwrap();
    let (prior, prefix, point) = verify(&mut db, &request, "codex").unwrap();
    assert!(prior.is_empty() && point.is_none());
    let prefix = prefix.unwrap();
    assert!(prefix.contains("当前任务") && !prefix.contains("已读。"));
}

#[test]
fn fork_starts_at_the_selected_native_turn_or_carries_only_quoted_history() {
    let root = Temp::new();
    let (mut data, request) = fork_fixture(&root.0);
    let mut db = open(&root.0).unwrap();
    save_data(&mut db, &data).unwrap();
    let (_, prefix, fork) = verify(&mut db, &request, "codex").unwrap();
    assert!(prefix.is_none());
    let fork = fork.unwrap();
    assert_eq!(fork.thread, "same-native-id");
    assert_eq!(fork.turn, "same-native-id");
    let mut mismatch = data.clone();
    mismatch["sessions"][2]["fork"]["turnKey"] = json!("t2");
    let isolated = Temp::new();
    let mut other = open(&isolated.0).unwrap();
    save_data(&mut other, &mismatch).unwrap();
    let (_, prefix, fork) = verify(&mut other, &request, "codex").unwrap();
    assert!(fork.is_none());
    assert!(!prefix.unwrap().contains("之后的消息"));

    let mut rewound = data.clone();
    rewound["sessions"][0]["retained"] = json!(1);
    rewound["sessions"][0]["bindings"][0]["threadId"] = json!("after-rewind");
    let isolated = Temp::new();
    let mut other = open(&isolated.0).unwrap();
    save_data(&mut other, &rewound).unwrap();
    let (_, prefix, fork) = verify(&mut other, &request, "codex").unwrap();
    assert!(fork.is_none());
    assert!(prefix.unwrap().contains("已读。"));

    data["revision"] = json!(2);
    data["deleteSession"] = json!("s1");
    data["current"] = json!("child");
    data["sessions"].as_array_mut().unwrap().remove(0);
    save_data(&mut db, &data).unwrap();
    let (_, prefix, fork) = verify(&mut db, &request, "codex").unwrap();
    assert!(fork.is_none());
    let prefix = prefix.unwrap();
    assert!(prefix.contains("你好") && prefix.contains("已读。"));
    assert!(!prefix.contains("之后的消息") && !prefix.contains("文件"));
}

#[test]
fn a_dispatch_cannot_add_a_skill_to_a_plain_pending_message() {
    let root = Temp::new();
    let mut db = open(&root.0).unwrap();
    let data = pending(&root.0, "thread");
    save_data(&mut db, &data).unwrap();
    let mut request = dispatch(&data["sessions"][0]);
    request.skills = serde_json::from_value(json!([{
        "name":"check","key":"./.agents/skills/check/SKILL.md"
    }]))
    .unwrap();
    assert_eq!(verify(&mut db, &request, "codex"), Err(StoreError::Invalid));
}

#[test]
fn every_transition_requires_the_original_pending_request_and_thread() {
    let root = Temp::new();
    let dir = &root.0;
    let mut db = open(dir).unwrap();
    let data = pending(dir, "thread");
    let row = &data["sessions"][0];
    let request = dispatch(row);
    let invalid = Err(StoreError::Invalid);
    assert_eq!(
        record(&mut db, &request, "codex", "thread", Phase::Bound),
        invalid
    );
    save_data(&mut db, &data).unwrap();
    assert_eq!(
        record(&mut db, &request, "codex", "thread", Phase::Possible),
        invalid
    );
    for operation in [
        Change::Record(Phase::Bound),
        Change::Record(Phase::Possible),
        Change::RetractPossible,
    ] {
        let before = persisted(dir);
        for n in 0..7 {
            let mut bad = dispatch(row);
            match n {
                0 => bad.session_id = "s2".into(),
                1 => bad.binding_id = "binding-s2".into(),
                2 => bad.turn_key = "t2".into(),
                3 => bad.identity = "1:6".into(),
                4 => bad.files.clear(),
                5 => bad.harness = crate::Harness::Opencode,
                _ => bad.thread_id = "other".into(),
            }
            assert_eq!(change(&mut db, &bad, "codex", "thread", operation), invalid);
        }
        assert_eq!(
            change(&mut db, &request, "different", "thread", operation),
            invalid
        );
        assert_eq!(change(&mut db, &request, "codex", "", operation), invalid);
        assert_eq!(
            change(&mut db, &request, "codex", "other", operation),
            invalid
        );
        assert_eq!(persisted(dir), before);
        change(&mut db, &request, "codex", "thread", operation).unwrap();
        assert_eq!(
            change(&mut db, &request, "codex", "thread", operation),
            invalid
        );
    }
    assert_eq!(persisted(dir)["receipts"][0]["phase"], "bound");
}

#[test]
fn stale_ui_cannot_erase_receipts_or_downgrade_a_possible_delivery() {
    let root = Temp::new();
    let dir = &root.0;
    let mut db = open(dir).unwrap();
    let mut data = pending(dir, "");
    let mut second = data["sessions"][0].clone();
    second["id"] = json!("s2");
    second["draft"]["id"] = json!("draft-s2");
    second["bindings"][0]["id"] = json!("binding-s2");
    second["activeBindingId"] = json!("binding-s2");
    second["turns"][0]["bindingId"] = json!("binding-s2");
    second["turns"][0]["consumed"]["id"] = json!("draft-s2");
    data["sessions"][1] = second;
    let first = dispatch(&data["sessions"][0]);
    let second = dispatch(&data["sessions"][1]);
    save_data(&mut db, &data).unwrap();
    record(&mut db, &first, "codex", "a", Phase::Bound).unwrap();
    record(&mut db, &second, "codex", "b", Phase::Bound).unwrap();
    assert_eq!(
        record(&mut db, &first, "codex", "b", Phase::Possible),
        Err(StoreError::Invalid)
    );
    record(&mut db, &first, "codex", "a", Phase::Possible).unwrap();

    let before = persisted(dir);
    data["revision"] = json!(2);
    data["sessions"][0]["draft"]["revision"] = json!(9);
    data["sessions"][0]["draft"]["text"] = json!("后来输入");
    save_data(&mut db, &data).unwrap();
    assert_eq!(persisted(dir)["receipts"], before["receipts"]);
    let mut terminal = data.clone();
    terminal["revision"] = json!(3);
    let row = &mut terminal["sessions"][0];
    row["turns"][0]["status"] = json!("notSent");
    assert_eq!(save_data(&mut db, &terminal), Err(StoreError::Invalid));
    terminal["sessions"][0]["turns"][0]["status"] = json!("unknown");
    assert_eq!(save_data(&mut db, &terminal), Err(StoreError::Invalid));
    terminal["sessions"][0]["needsReview"] = json!(true);
    terminal["sessions"][0]["bindings"][0]["threadId"] = json!("b");
    assert_eq!(save_data(&mut db, &terminal), Err(StoreError::Invalid));
    assert_eq!(persisted(dir)["receipts"], before["receipts"]);

    terminal["sessions"][0]["bindings"][0]["threadId"] = json!("");
    save_data(&mut db, &terminal).unwrap();
    let recovered = persisted(dir);
    assert_eq!(recovered["receipts"], json!([before["receipts"][1]]));
    let row = &recovered["snapshot"]["sessions"][0];
    assert_eq!(row["bindings"][0]["threadId"], "a");
    assert_eq!(row["turns"][0]["status"], "unknown");
    assert_eq!(row["draft"]["text"], "后来输入");
    assert_eq!(
        record(&mut db, &first, "codex", "a", Phase::Bound),
        Err(StoreError::Invalid)
    );

    let mut remaining = recovered["snapshot"].clone();
    remaining["revision"] = json!(4);
    remaining["sessions"][1]["turns"][0]["status"] = json!("completed");
    assert_eq!(save_data(&mut db, &remaining), Err(StoreError::Invalid));
    remaining["sessions"][1]["turns"][0]["status"] = json!("notSent");
    save_data(&mut db, &remaining).unwrap();
    let recovered = persisted(dir);
    assert_eq!(recovered["receipts"], json!([]));
    assert_eq!(
        recovered["snapshot"]["sessions"][1]["bindings"][0]["threadId"],
        "b"
    );
}

#[test]
fn receipt_and_terminal_write_failures_leave_the_last_consistent_snapshot() {
    let root = Temp::new();
    let dir = &root.0;
    let mut db = open(dir).unwrap();
    let mut data = pending(dir, "");
    let request = dispatch(&data["sessions"][0]);
    save_data(&mut db, &data).unwrap();
    db.execute_batch(
        "CREATE TEMP TRIGGER fail_bound AFTER INSERT ON receipts
        BEGIN SELECT RAISE(ABORT, 'simulated bound failure'); END;",
    )
    .unwrap();
    assert_eq!(
        record(&mut db, &request, "codex", "thread", Phase::Bound),
        Err(StoreError::Unavailable)
    );
    assert_eq!(persisted(dir), json!({"snapshot":data,"receipts":[]}));
    assert_eq!(
        record(&mut db, &request, "codex", "thread", Phase::Possible),
        Err(StoreError::Invalid)
    );
    db.execute_batch("DROP TRIGGER fail_bound").unwrap();
    record(&mut db, &request, "codex", "thread", Phase::Bound).unwrap();
    let bound = persisted(dir);
    db.execute_batch(
        "CREATE TEMP TRIGGER fail_receipt AFTER UPDATE ON receipts
        BEGIN SELECT RAISE(ABORT, 'simulated possible failure'); END;",
    )
    .unwrap();
    assert_eq!(
        record(&mut db, &request, "codex", "thread", Phase::Possible),
        Err(StoreError::Unavailable)
    );
    assert_eq!(persisted(dir), bound);
    db.execute_batch("DROP TRIGGER fail_receipt").unwrap();
    record(&mut db, &request, "codex", "thread", Phase::Possible).unwrap();
    data["revision"] = json!(2);
    data["sessions"][0]["bindings"][0]["threadId"] = json!("thread");
    let turn = &mut data["sessions"][0]["turns"][0];
    turn["turnId"] = json!("native-turn");
    turn["items"]
        .as_array_mut()
        .unwrap()
        .push(json!({"kind":"reply","id":"t1:2","nativeId":"r2","text":"部分"}));
    save_data(&mut db, &data).unwrap();
    let possible = persisted(dir);
    data["revision"] = json!(3);
    let turn = &mut data["sessions"][0]["turns"][0];
    turn["items"][1]["text"] = json!("完整回复");
    turn["status"] = json!("completed");
    db.execute_batch(
        "CREATE TEMP TRIGGER fail_final AFTER UPDATE ON workspace
        BEGIN SELECT RAISE(ABORT, 'simulated final failure'); END;",
    )
    .unwrap();
    assert_eq!(save_data(&mut db, &data), Err(StoreError::Unavailable));
    assert_eq!(persisted(dir), possible);
    drop(db);
    save_data(&mut open(dir).unwrap(), &data).unwrap();
    assert_eq!(persisted(dir), json!({"snapshot":data,"receipts":[]}));
}

#[test]
fn a_late_worker_cannot_dispatch_a_settled_or_unrelated_turn() {
    let root = Temp::new();
    let dir = &root.0;
    let mut db = open(dir).unwrap();
    let mut data = pending(dir, "");
    let request = dispatch(&data["sessions"][0]);
    save_data(&mut db, &data).unwrap();
    record(&mut db, &request, "codex", "thread", Phase::Bound).unwrap();

    data["revision"] = json!(2);
    data["sessions"][0]["bindings"][0]["threadId"] = json!("thread");
    save_data(&mut db, &data).unwrap();
    data["revision"] = json!(3);
    data["sessions"][0]["turns"][0]["status"] = json!("notSent");
    save_data(&mut db, &data).unwrap();
    for phase in [Phase::Bound, Phase::Possible] {
        assert_eq!(
            record(&mut db, &request, "codex", "thread", phase),
            Err(StoreError::Invalid)
        );
    }
    assert_eq!(persisted(dir), json!({"snapshot":data,"receipts":[]}));
}

#[test]
fn snapshot_refresh_does_not_replace_worker_receipts() {
    let root = Temp::new();
    let dir = &root.0;
    let mut db = open(dir).unwrap();
    let mut data = pending(dir, "");
    let request = dispatch(&data["sessions"][0]);
    save_data(&mut db, &data).unwrap();
    record(&mut db, &request, "codex", "thread", Phase::Bound).unwrap();
    let before = persisted(dir);
    select(&mut db, "s2", 2).unwrap();
    assert_eq!(persisted(dir)["receipts"], before["receipts"]);
    assert_eq!(read(dir).unwrap(), before["snapshot"]);
    data["revision"] = json!(3);
    data["current"] = json!("s2");
    save_data(&mut db, &data).unwrap();
    assert_eq!(
        persisted(dir)["receipts"],
        json!([{
            "sessionId":"s1", "bindingId":"binding-s1","turnKey":"t1","harness":"codex",
            "identity":"1:5", "command":"codex", "threadId":"thread", "phase":"bound"
        }])
    );
}

#[test]
fn pending_reply_can_be_extended_then_finalized() {
    let root = Temp::new();
    let dir = &root.0;
    let mut db = open(dir).unwrap();
    let mut data = pending(dir, "thread");
    let request = dispatch(&data["sessions"][0]);
    save_data(&mut db, &data).unwrap();
    let mut premature = data.clone();
    premature["revision"] = json!(2);
    premature["sessions"][0]["turns"][0]["status"] = json!("completed");
    assert_eq!(save_data(&mut db, &premature), Err(StoreError::Invalid));
    record(&mut db, &request, "codex", "thread", Phase::Bound).unwrap();
    record(&mut db, &request, "codex", "thread", Phase::Possible).unwrap();

    data["revision"] = json!(2);
    let turn = &mut data["sessions"][0]["turns"][0];
    turn["turnId"] = json!("native");
    turn["items"]
        .as_array_mut()
        .unwrap()
        .push(json!({"kind":"reply","id":"t1:2","nativeId":"r2","text":"已读。继续"}));
    save_data(&mut db, &data).unwrap();
    data["revision"] = json!(3);
    data["sessions"][0]["turns"][0]["status"] = json!("completed");
    data["sessions"][0]["turns"][0]["items"][1]["text"] = json!("完成。");
    save_data(&mut db, &data).unwrap();
    assert_eq!(persisted(dir), json!({"snapshot":data,"receipts":[]}));
}

#[test]
fn mismatched_receipts_block_read_and_write_without_destroying_history() {
    let root = Temp::new();
    let dir = &root.0;
    let mut db = open(dir).unwrap();
    let mut data = pending(dir, "thread");
    let request = dispatch(&data["sessions"][0]);
    save_data(&mut db, &data).unwrap();
    record(&mut db, &request, "codex", "thread", Phase::Bound).unwrap();
    let original = persisted(dir);
    data["revision"] = json!(2);
    for name in [
        "session_id",
        "binding_id",
        "turn_key",
        "identity",
        "command",
        "thread_id",
    ] {
        db.execute(&format!("UPDATE receipts SET {name} = 'wrong'"), [])
            .unwrap();
        assert_eq!(load(&mut db), Err(StoreError::Incompatible));
        assert_eq!(save_data(&mut db, &data), Err(StoreError::Incompatible));
        assert_eq!(
            record(&mut db, &request, "codex", "thread", Phase::Possible),
            Err(StoreError::Incompatible)
        );
        assert_eq!(read(dir).unwrap(), original["snapshot"]);
        db.execute("DELETE FROM receipts", []).unwrap();
        record(&mut db, &request, "codex", "thread", Phase::Bound).unwrap();
    }
    assert_eq!(persisted(dir), original);
}

#[test]
fn pending_consumes_only_the_original_draft_and_keeps_the_user_item() {
    let root = Temp::new();
    let dir = &root.0;
    let mut data = pending(dir, "");
    let mut db = open(dir).unwrap();
    let mut original = data.clone();
    let row = &mut original["sessions"][0];
    row["draft"] = row["turns"][0]["consumed"].clone();
    row["bindings"] = json!([]);
    row["activeBindingId"] = Value::Null;
    row["turns"] = json!([]);
    save_data(&mut db, &original).unwrap();
    data["revision"] = json!(2);
    for (path, value, error) in [
        ("/consumed/revision", json!(0), StoreError::StaleDraft),
        ("/consumed/id", json!("other"), StoreError::Invalid),
        ("/consumed/text", json!("different"), StoreError::StaleDraft),
        ("/items", json!([]), StoreError::Invalid),
        ("/items/0/kind", json!("reply"), StoreError::Invalid),
    ] {
        let mut bad = data.clone();
        *bad["sessions"][0]["turns"][0].pointer_mut(path).unwrap() = value;
        assert_eq!(save_data(&mut db, &bad), Err(error));
    }
    assert_eq!(persisted(dir)["snapshot"], original);
    save_data(&mut db, &data).unwrap();
    let mut changed = data.clone();
    changed["revision"] = json!(3);
    changed["sessions"][0]["turns"][0]["items"][0]["text"] = json!("changed");
    assert_eq!(save_data(&mut db, &changed), Err(StoreError::Invalid));
    assert_eq!(persisted(dir)["snapshot"], data);
}

#[test]
fn preflight_does_not_create_a_database_or_accept_a_changed_thread_or_replay() {
    let root = Temp::new();
    let dir = root.0.join("missing");
    assert!(connect(&dir, true).is_err());
    assert!(!dir.exists());
    fs::create_dir(&dir).unwrap();
    assert!(connect(&dir, true).is_err());
    assert!(!dir.join(DATABASE).exists());

    for (folder, thread) in [("new", ""), ("resume", "thread")] {
        let dir = dir.join(folder);
        let mut db = open(&dir).unwrap();
        let data = pending(&dir, thread);
        let row = &data["sessions"][0];
        let request = dispatch(row);
        let mut reader = connect(&dir, true).unwrap();
        assert_eq!(
            verify(&mut reader, &request, "codex"),
            Err(StoreError::Invalid)
        );
        save_data(&mut db, &data).unwrap();
        let before = fs::read(dir.join(DATABASE)).unwrap();
        verify(&mut reader, &request, "codex").unwrap();
        assert_eq!(
            verify(&mut reader, &request, "other"),
            Err(StoreError::Invalid)
        );
        let mut wrong = dispatch(row);
        wrong.thread_id = if thread.is_empty() {
            "other".into()
        } else {
            String::new()
        };
        assert_eq!(
            verify(&mut reader, &wrong, "codex"),
            Err(StoreError::Invalid)
        );
        assert_eq!(fs::read(dir.join(DATABASE)).unwrap(), before);
        for phase in [Phase::Bound, Phase::Possible] {
            record(&mut db, &request, "codex", "thread", phase).unwrap();
            assert_eq!(
                verify(&mut reader, &request, "codex"),
                Err(StoreError::Invalid)
            );
        }
    }
}

#[test]
fn cancelling_before_the_first_byte_preserves_the_thread_and_the_newer_draft() {
    let root = Temp::new();
    let dir = &root.0;
    let mut db = open(dir).unwrap();
    let mut data = pending(dir, "");
    let request = dispatch(&data["sessions"][0]);
    save_data(&mut db, &data).unwrap();
    let retract =
        |db: &mut Connection| change(db, &request, "codex", "thread", Change::RetractPossible);
    assert_eq!(retract(&mut db), Err(StoreError::Invalid));
    record(&mut db, &request, "codex", "thread", Phase::Bound).unwrap();
    assert_eq!(retract(&mut db), Err(StoreError::Invalid));
    record(&mut db, &request, "codex", "thread", Phase::Possible).unwrap();
    data["revision"] = json!(2);
    let row = &mut data["sessions"][0];
    row["bindings"][0]["threadId"] = json!("thread");
    row["draft"]["text"] = json!("另起一稿");
    row["draft"]["revision"] = json!(9);
    save_data(&mut db, &data).unwrap();
    retract(&mut db).unwrap();
    let recovered = persisted(dir);
    assert_eq!(recovered["snapshot"], data);
    assert_eq!(recovered["receipts"][0]["phase"], "bound");
    assert_eq!(verify(&mut db, &request, "codex"), Err(StoreError::Invalid));
    data["revision"] = json!(3);
    data["sessions"][0]["turns"][0]["status"] = json!("notSent");
    let mut stale = data.clone();
    stale["sessions"][0]["draft"] = data["sessions"][0]["turns"][0]["consumed"].clone();
    assert_eq!(save_data(&mut db, &stale), Err(StoreError::StaleDraft));
    save_data(&mut db, &data).unwrap();
    assert_eq!(retract(&mut db), Err(StoreError::Invalid));
    assert_eq!(persisted(dir), json!({"snapshot":data,"receipts":[]}));
}

#[test]
fn failed_first_save_and_failed_draft_consumption_block_dispatch() {
    let root = Temp::new();
    let dir = &root.0;
    let mut db = open(dir).unwrap();
    let mut data = pending(dir, "");
    let request = dispatch(&data["sessions"][0]);
    db.execute_batch(
        "CREATE TEMP TRIGGER fail_first AFTER INSERT ON workspace
        BEGIN SELECT RAISE(ABORT, 'simulated insert failure'); END;",
    )
    .unwrap();
    assert_eq!(save_data(&mut db, &data), Err(StoreError::Unavailable));
    assert_eq!(persisted(dir), json!({"snapshot":null,"receipts":[]}));
    assert_eq!(verify(&mut db, &request, "codex"), Err(StoreError::Invalid));

    db.execute_batch("DROP TRIGGER fail_first").unwrap();
    let mut before = data.clone();
    let row = &mut before["sessions"][0];
    row["draft"] = row["turns"][0]["consumed"].clone();
    row["bindings"] = json!([]);
    row["activeBindingId"] = Value::Null;
    row["turns"] = json!([]);
    save_data(&mut db, &before).unwrap();
    data["revision"] = json!(2);
    db.execute_batch(
        "CREATE TEMP TRIGGER fail_consume AFTER UPDATE ON workspace
        BEGIN SELECT RAISE(ABORT, 'simulated draft failure'); END;",
    )
    .unwrap();
    assert_eq!(save_data(&mut db, &data), Err(StoreError::Unavailable));
    assert_eq!(verify(&mut db, &request, "codex"), Err(StoreError::Invalid));
    assert_eq!(
        record(&mut db, &request, "codex", "thread", Phase::Bound),
        Err(StoreError::Invalid)
    );
    assert_eq!(persisted(dir), json!({"snapshot":before,"receipts":[]}));
}

#[test]
fn handoff_is_scoped_to_one_binding_and_keeps_the_edited_prefix_only_on_first_send() {
    let root = Temp::new();
    let mut db = open(&root.0).unwrap();
    let mut data = pending(&root.0, "same-native-id");
    let row = &mut data["sessions"][0];
    let mut request = dispatch(row);
    request.harness = crate::Harness::Opencode;
    let prior = history(&root.0)["sessions"][0]["turns"][0].clone();
    let mut other = row["bindings"][0].clone();
    other["id"] = json!("other");
    row["bindings"][0]["harness"] = json!("opencode");
    row["bindings"][0]["command"] = json!("opencode");
    row["bindings"].as_array_mut().unwrap().push(other);
    row["draft"]["harness"] = json!("opencode");
    let mut source = prior.clone();
    source["bindingId"] = json!("other");
    source["key"] = json!("source");
    source["items"][2]["text"] = json!("private");
    let mut switched = prior;
    switched["key"] = json!("switched");
    switched["consumed"]["reviews"] = json!([review()]);
    switched["consumed"]["handoff"] = json!({
        "target":"opencode", "settings":switched["request"], "context":"edited\nonly"
    });
    let mut last = row["turns"][0].clone();
    last["consumed"]["harness"] = json!("opencode");
    row["turns"] = json!([source, switched, last]);
    save_data(&mut db, &data).unwrap();
    let (history, prefix, _) = verify(&mut db, &request, "opencode").unwrap();
    assert!(prefix.is_none());
    let (context, _, _) =
        records::receipts::verify(&mut db, &request, "opencode", DispatchHistory::Context).unwrap();
    assert!(context.is_empty());
    assert_eq!(history["same-native-id"].as_ref().unwrap()["r2"], "已读。");
    assert_eq!(history.len(), 1);
    let row = &mut data["sessions"][0];
    row["turns"][2]["consumed"]["harness"] = json!("codex");
    row["turns"][2]["consumed"]["reviews"] = row["turns"][1]["consumed"]["reviews"].take();
    row["turns"][2]["consumed"]["handoff"] = row["turns"][1]["consumed"]["handoff"].take();
    row["turns"].as_array_mut().unwrap().remove(1);
    let isolated = Temp::new();
    let mut db = open(&isolated.0).unwrap();
    save_data(&mut db, &data).unwrap();
    let (history, prefix, _) = verify(&mut db, &request, "opencode").unwrap();
    assert!(history.is_empty());
    let prefix = prefix.unwrap();
    assert!(!prefix.contains("private"));
    assert!(prefix.ends_with("\"edited\\nonly\"\n\nCurrent user request:\n审查 src/文件.rs:7-8（第 1 轮 · 修改 · 新 · t0）\n> use a;\n> use b;\n批注：能合并吗？\n\n"));
}

#[test]
fn preflight_returns_only_prior_nonempty_turn_ids_in_the_same_session() {
    let root = Temp::new();
    let mut db = open(&root.0).unwrap();
    let mut data = pending(&root.0, "thread");
    let request = dispatch(&data["sessions"][0]);
    let mut previous = history(&root.0)["sessions"][0]["turns"][0].clone();
    previous["key"] = json!("older");
    previous["turnId"] = json!("own");
    let mut unsent = previous.clone();
    unsent["key"] = json!("cancelled");
    unsent["status"] = json!("notSent");
    unsent["turnId"] = json!("");
    let mut unrelated = previous.clone();
    unrelated["bindingId"] = json!("binding-s2");
    unrelated["consumed"]["harness"] = json!("opencode");
    unrelated["turnId"] = json!("unrelated");
    data["sessions"][1]["turns"] = json!([unrelated]);
    let active = data["sessions"][0]["turns"][0].clone();
    data["sessions"][0]["turns"] = json!([previous, unsent, active]);
    save_data(&mut db, &data).unwrap();
    let (prior, _, _) = verify(&mut db, &request, "codex").unwrap();
    assert_eq!(prior.len(), 1);
    assert_eq!(prior["own"].as_ref().unwrap()["r2"], "已读。");
}

#[test]
fn indexed_preflight_rejects_history_gaps_and_mismatched_requests() {
    let root = Temp::new();
    let mut db = open(&root.0).unwrap();
    let mut data = pending(&root.0, "thread");
    let row = &mut data["sessions"][0];
    let request = dispatch(row);
    let mut old = history(&root.0)["sessions"][0]["turns"][0].clone();
    old["key"] = json!("first");
    row["turns"].as_array_mut().unwrap().insert(0, old);
    save_data(&mut db, &data).unwrap();
    let mut wrong = dispatch(&pending(&root.0, "other")["sessions"][0]);
    for mode in [
        DispatchHistory::Ids,
        DispatchHistory::Replies,
        DispatchHistory::Context,
    ] {
        assert!(records::receipts::verify(&mut db, &wrong, "codex", mode).is_err());
        assert!(records::receipts::verify(&mut db, &request, "other", mode).is_err());
    }
    wrong.thread_id = request.thread_id.clone();
    wrong.files.clear();
    assert!(records::receipts::verify(&mut db, &wrong, "codex", DispatchHistory::Ids).is_err());
    let damaged_messages = [
        "DELETE FROM messages WHERE turn=0 AND ordinal=2",
        "UPDATE messages SET payload='[]' WHERE turn=0 AND ordinal=2",
        "UPDATE messages SET payload=json_set(payload,'$.id','t1:1') WHERE turn=0 AND ordinal=2",
    ];
    let damaged_turns = [
        "UPDATE turns SET payload=json_set(payload,'$.bindingId','missing') WHERE ordinal=0",
        "UPDATE turns SET payload=json_set(payload,'$.status','pending') WHERE ordinal=0",
        "DELETE FROM turns WHERE ordinal=0",
    ];
    for sql in damaged_messages.into_iter().chain(damaged_turns) {
        let temp = Temp::new();
        let mut damaged = open(&temp.0).unwrap();
        save_data(&mut damaged, &data).unwrap();
        damaged.execute_batch(sql).unwrap();
        assert!(verify(&mut damaged, &request, "codex").is_err(), "{sql}");
        if damaged_turns.contains(&sql) {
            assert!(
                records::receipts::verify(&mut damaged, &request, "codex", DispatchHistory::Ids)
                    .is_err()
            );
        }
    }
    assert_eq!(
        verify(&mut db, &request, "codex").unwrap().0["same-native-id"]
            .as_ref()
            .unwrap()["r2"],
        "已读。"
    );
}

#[test]
fn failed_retraction_and_disconnected_approval_require_a_persisted_review() {
    for started in [false, true] {
        let root = Temp::new();
        let dir = &root.0;
        let mut db = open(dir).unwrap();
        let mut data = pending(dir, "thread");
        let request = dispatch(&data["sessions"][0]);
        save_data(&mut db, &data).unwrap();
        record(&mut db, &request, "codex", "thread", Phase::Bound).unwrap();
        record(&mut db, &request, "codex", "thread", Phase::Possible).unwrap();
        let retract =
            |db: &mut Connection| change(db, &request, "codex", "thread", Change::RetractPossible);
        if started {
            data["revision"] = json!(2);
            let turn = &mut data["sessions"][0]["turns"][0];
            turn["turnId"] = json!("turn");
            turn["items"].as_array_mut().unwrap().push(json!({
                "id":"t1:2", "kind":"tools", "nativeId":"", "calls":[{
                    "id":"5","action":"Permission","target":"文件","invocation":"",
                    "cwd":"/tmp/example","output":"","state":"running"
                }]
            }));
            save_data(&mut db, &data).unwrap();
            assert_eq!(retract(&mut db), Err(StoreError::Invalid));
        } else {
            db.execute_batch(
                "CREATE TEMP TRIGGER fail_cancel AFTER UPDATE ON receipts
                BEGIN SELECT RAISE(ABORT, 'simulated rollback failure'); END;",
            )
            .unwrap();
            assert_eq!(retract(&mut db), Err(StoreError::Unavailable));
        }
        drop(db);
        let recovered = persisted(dir);
        assert_eq!(recovered["receipts"][0]["phase"], "possible");
        assert_eq!(recovered["snapshot"], data);
        let mut db = open(dir).unwrap();
        assert_eq!(verify(&mut db, &request, "codex"), Err(StoreError::Invalid));
        data["revision"] = json!(data["revision"].as_u64().unwrap() + 1);
        let row = &mut data["sessions"][0];
        row["needsReview"] = json!(true);
        row["turns"][0]["status"] = json!("unknown");
        if started {
            row["turns"][0]["items"][1]["calls"][0]["state"] = json!("unknown");
        }
        save_data(&mut db, &data).unwrap();
        let frozen = persisted(dir);
        assert_eq!(frozen, json!({"snapshot":data,"receipts":[]}));
        data["revision"] = json!(data["revision"].as_u64().unwrap() + 1);
        data["sessions"][0]["needsReview"] = json!(false);
        db.execute_batch(
            "CREATE TEMP TRIGGER fail_review AFTER UPDATE ON workspace
            BEGIN SELECT RAISE(ABORT, 'simulated review failure'); END;",
        )
        .unwrap();
        assert_eq!(save_data(&mut db, &data), Err(StoreError::Unavailable));
        assert_eq!(persisted(dir), frozen);
        drop(db);
        commit(dir, &data).unwrap();
        assert_eq!(persisted(dir), json!({"snapshot":data,"receipts":[]}));
        assert_eq!(
            verify(&mut open(dir).unwrap(), &request, "codex"),
            Err(StoreError::Invalid)
        );
    }
}

#[test]
fn replay_uses_only_complete_unambiguous_replies_but_reserves_every_turn_id() {
    let root = Temp::new();
    let mut db = open(&root.0).unwrap();
    let mut data = pending(&root.0, "thread");
    let request = dispatch(&data["sessions"][0]);
    let active = data["sessions"][0]["turns"][0].clone();
    let sample = history(&root.0)["sessions"][0]["turns"][0].clone();
    let prior = |id: &str| {
        let mut turn = sample.clone();
        turn["key"] = json!(id);
        turn["turnId"] = json!(id);
        turn
    };

    let mut finished = prior("finished");
    finished["items"].as_array_mut().unwrap().push(json!({
        "id":"local-last", "nativeId":"r3", "kind":"reply", "text":" 第二段\n"
    }));
    let mut other = prior("other");
    other["items"][2]["text"] = json!("同一条目编号，不同轮次");
    let mut empty = prior("no-reply");
    empty["items"].as_array_mut().unwrap().truncate(2);
    let mut missing = prior("missing-item-id");
    let mut ambiguous = prior("repeated-item-id");
    for (turn, id) in [(&mut missing, ""), (&mut ambiguous, "r2")] {
        turn["items"].as_array_mut().unwrap().push(json!({
            "id":"local-next", "nativeId":id, "kind":"reply", "text":"额外片段"
        }));
    }
    let mut duplicate = prior("different-key");
    duplicate["turnId"] = json!("same-id");
    let mut turns = vec![
        finished,
        other,
        empty,
        missing,
        ambiguous,
        prior("same-id"),
        duplicate,
    ];
    for status in ["unknown", "interrupted", "failed", "notSent"] {
        let mut turn = prior(status);
        turn["status"] = json!(status);
        turns.push(turn);
    }
    turns.push(active);
    data["sessions"][0]["turns"] = json!(turns);
    save_data(&mut db, &data).unwrap();

    let (history, _, _) = verify(&mut db, &request, "codex").unwrap();
    let (ids, _, _) =
        records::receipts::verify(&mut db, &request, "codex", DispatchHistory::Ids).unwrap();
    assert_eq!(ids.len(), history.len());
    assert!(
        ids.iter()
            .all(|(id, value)| history.contains_key(id) && value.is_none())
    );
    db.execute_batch("DROP INDEX turn_history").unwrap();
    assert_eq!(verify(&mut db, &request, "codex").unwrap().0, history);
    assert_eq!(history.len(), 10);
    assert_eq!(
        history["other"].as_ref().unwrap()["r2"],
        "同一条目编号，不同轮次"
    );
    let replies = history["finished"].as_ref().unwrap();
    assert_eq!(replies.len(), 2);
    assert_eq!(replies["r2"], "已读。");
    assert_eq!(replies["r3"], " 第二段\n");
    for id in [
        "no-reply",
        "missing-item-id",
        "repeated-item-id",
        "same-id",
        "unknown",
        "interrupted",
        "failed",
        "notSent",
    ] {
        assert_eq!(history.get(id), Some(&None), "{id}");
    }
}

#[test]
fn opencode_receipt_requires_its_own_harness_even_for_identical_commands_and_ids() {
    let root = Temp::new();
    let mut db = open(&root.0).unwrap();
    let mut data = pending(&root.0, "thread");
    data["preferences"]["lastHarness"] = json!("codex");
    data["preferences"]["opencodeCommand"] = json!("/local/opencode");
    data["preferences"]["opencodeFavorites"] = json!(["same-model"]);
    let row = &mut data["sessions"][0];
    row["draft"]["harness"] = json!("opencode");
    row["bindings"][0]["harness"] = json!("opencode");
    row["turns"][0]["consumed"]["harness"] = json!("opencode");
    let mut request = dispatch(row);
    save_data(&mut db, &data).unwrap();
    assert_eq!(verify(&mut db, &request, "codex"), Err(StoreError::Invalid));
    request.harness = crate::Harness::Opencode;
    verify(&mut db, &request, "codex").unwrap();
    record(&mut db, &request, "codex", "thread", Phase::Bound).unwrap();
    record(&mut db, &request, "codex", "thread", Phase::Possible).unwrap();
    let loaded = persisted(&root.0);
    assert_eq!(loaded["snapshot"], data);
    assert_eq!(loaded["receipts"][0]["harness"], "opencode");
    db.execute("UPDATE receipts SET harness = 'codex'", [])
        .unwrap();
    assert_eq!(load(&mut db), Err(StoreError::Incompatible));
    assert_eq!(
        change(
            &mut db,
            &request,
            "codex",
            "thread",
            Change::RetractPossible
        ),
        Err(StoreError::Incompatible)
    );
}

#[test]
fn reservations_follow_the_workspace_and_survive_reopening_until_reviewed() {
    let root = Temp::new();
    let dir = &root.0;
    let mut data = pending(dir, "");
    data["sessions"][0]["turns"][0]["request"]["mode"] = json!("confirm");
    let mut next = data["sessions"][0].clone();
    next["id"] = json!("s2");
    next["draft"]["id"] = json!("draft-s2");
    next["bindings"][0]["id"] = json!("binding-s2");
    next["activeBindingId"] = json!("binding-s2");
    next["turns"][0]["bindingId"] = json!("binding-s2");
    next["turns"][0]["consumed"]["id"] = json!("draft-s2");
    next["bindings"][0]["harness"] = json!("opencode");
    next["draft"]["harness"] = json!("opencode");
    next["turns"][0]["consumed"]["harness"] = json!("opencode");
    data["sessions"][1] = next;
    let mut both = data.clone();
    for mode in ["confirm", "autoEdit", "fullAccess"] {
        both["sessions"][1]["turns"][0]["request"]["mode"] = json!(mode);
        assert!(matches!(commit(dir, &both), Err(StoreError::WriterBusy(_))));
    }
    both["sessions"][1]["turns"][0]["request"]["mode"] = json!("readOnly");
    assert!(
        Snapshot::parse(&both.to_string())
            .unwrap()
            .reserve_writers(None)
            .is_ok()
    );
    let path = data["projects"][0]["path"].as_str().unwrap();
    let mut others = data.clone();
    others["sessions"][1]["projectId"] = json!("p2");
    others["sessions"][1]["identity"] = json!("1:6");
    for (suffix, blocked) in [("/sub", true), ("", true), ("-other", false)] {
        others["projects"][1]["path"] = json!(format!("{path}{suffix}"));
        let state = Snapshot::parse(&others.to_string()).unwrap();
        assert_eq!(state.reserve_writers(None).is_err(), blocked);
    }
    others["sessions"][1]["identity"] = json!("1:5");
    others["projects"][1]["identity"] = json!("1:5");
    assert!(
        Snapshot::parse(&others.to_string())
            .unwrap()
            .reserve_writers(None)
            .is_err()
    );

    let second = data["sessions"].as_array_mut().unwrap().pop().unwrap();
    commit(dir, &data).unwrap();
    let mut req = dispatch(&data["sessions"][0]);
    for mode in [
        crate::Mode::ReadOnly,
        crate::Mode::AutoEdit,
        crate::Mode::FullAccess,
    ] {
        req.mode = mode;
        assert!(verify(&mut open(dir).unwrap(), &req, "codex").is_err());
    }
    req.mode = crate::Mode::Confirm;
    let mut db = open(dir).unwrap();
    record(&mut db, &req, "codex", "first", Phase::Bound).unwrap();
    record(&mut db, &req, "codex", "first", Phase::Possible).unwrap();
    drop(db);
    data["revision"] = json!(2);
    data["sessions"]
        .as_array_mut()
        .unwrap()
        .push(second.clone());
    assert_eq!(commit(dir, &data), Err(StoreError::WriterBusy("s1".into())));
    data["sessions"].as_array_mut().unwrap().pop();
    data["sessions"][0]["needsReview"] = json!(true);
    data["sessions"][0]["turns"][0]["status"] = json!("unknown");
    commit(dir, &data).unwrap();
    let mut recovered = read(dir).unwrap();
    recovered["revision"] = json!(3);
    recovered["sessions"]
        .as_array_mut()
        .unwrap()
        .push(second.clone());
    assert_eq!(
        commit(dir, &recovered),
        Err(StoreError::WriterBusy("s1".into()))
    );
    recovered["sessions"].as_array_mut().unwrap().pop();
    recovered["sessions"][0]["needsReview"] = json!(false);
    commit(dir, &recovered).unwrap();
    recovered["revision"] = json!(4);
    recovered["sessions"].as_array_mut().unwrap().push(second);
    commit(dir, &recovered).unwrap();
    assert!(persisted(dir)["receipts"].as_array().unwrap().is_empty());
}

#[test]
fn opencode_source_and_binding_commit_together_and_cannot_be_redirected() {
    let root = Temp::new();
    let mut db = open(&root.0).unwrap();
    let mut data = pending(&root.0, "");
    let row = &mut data["sessions"][0];
    row["draft"]["harness"] = json!("opencode");
    row["bindings"][0]["harness"] = json!("opencode");
    row["turns"][0]["consumed"]["harness"] = json!("opencode");
    let mut request = dispatch(row);
    request.harness = crate::Harness::Opencode;
    save_data(&mut db, &data).unwrap();
    db.execute_batch("CREATE TEMP TRIGGER reject_receipt AFTER INSERT ON receipts BEGIN SELECT RAISE(ABORT, 'fail'); END;").unwrap();
    let bind = |db: &mut Connection, stamp| {
        change(db, &request, "codex", "abc", Change::BindSource(stamp))
    };
    assert!(bind(&mut db, "old").is_err());
    db.execute_batch("DROP TRIGGER reject_receipt").unwrap();
    bind(&mut db, "original").unwrap();
    drop(db);
    let db = open(&root.0).unwrap();
    request.thread_id = "abc".into();
    records::receipts::verify_source(&db, request.binding(), "original").unwrap();
    assert!(records::receipts::verify_source(&db, request.binding(), "replacement").is_err());
    request.thread_id = "other".into();
    assert!(records::receipts::verify_source(&db, request.binding(), "original").is_err());
}

#[test]
fn attachment_mismatch_prevents_dispatch_and_receipt_creation() {
    let root = Temp::new();
    let mut db = open(&root.0).unwrap();
    let mut data = pending(&root.0, "thread");
    let mut file: Value = serde_json::from_str(
        &attachments::prepare("example.txt", b"content".to_vec(), false).unwrap(),
    )
    .unwrap();
    data["sessions"][0]["turns"][0]["consumed"]["attachments"] = json!([file]);
    save_data(&mut db, &data).unwrap();
    file.as_object_mut().unwrap().remove("data");
    let mut request = dispatch(&data["sessions"][0]);
    assert!(verify(&mut db, &request, "codex").is_err());
    request.attachments = serde_json::from_value(json!([file])).unwrap();
    assert!(verify(&mut db, &request, "codex").is_ok());
    request.attachments[0].name = "substitute.txt".into();
    assert!(record(&mut db, &request, "codex", "thread", Phase::Possible).is_err());
    assert_eq!(persisted(&root.0)["receipts"], json!([]));
}
