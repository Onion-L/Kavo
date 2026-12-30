use super::*;
use rusqlite::ffi;
use std::{sync::Barrier, thread};

fn measure<T>(dir: &Path, name: &str, action: impl FnOnce(&mut Connection) -> StoreResult<T>) -> T {
    let start = Instant::now();
    let mut db = open(dir).unwrap();
    let result = action(&mut db).unwrap();
    let elapsed = start.elapsed();
    let pages = db_status(&db, ffi::SQLITE_DBSTATUS_CACHE_WRITE);
    println!("KAVO_PERF {name} {}", elapsed.as_secs_f64() * 1000.);
    if pages > 0 {
        let size: i64 = db.query_one("PRAGMA page_size", [], |r| r.get(0)).unwrap();
        println!("KAVO_PERF {name}Bytes {}", size * i64::from(pages));
    }
    result
}

fn size(dir: &Path) -> u64 {
    fs::metadata(dir.join(DATABASE)).unwrap().len()
}

fn check(raw: &str, expected: &Value) {
    let result: Value = serde_json::from_str(raw).unwrap();
    assert_eq!(result["receipts"], json!([]));
    assert!(result["snapshot"] == *expected);
}

fn patch(data: &Value) -> String {
    let first = &data["sessions"][0];
    let mut row: Value = first
        .as_object()
        .unwrap()
        .iter()
        .filter(|(key, _)| key.as_str() != "turns")
        .map(|(key, value)| (key.clone(), value.clone()))
        .collect();
    row["turns"] = json!([]);
    json!({
        "snapshot": {
            "revision":data["revision"], "projects": data["projects"], "preferences": data["preferences"],
            "current":data["current"], "sessions":[row]
        },
        "prefixes":{"s1":first["turns"].as_array().unwrap().len()}
    }).to_string()
}

fn check_recent(raw: &str, data: &Value) {
    let result: Value = serde_json::from_str(raw).unwrap();
    let view = &result["snapshot"];
    assert_eq!(result["receipts"], json!([]));
    for key in ["revision", "current", "projects", "preferences"] {
        assert_eq!(view[key], data[key]);
    }
    let rows = view["sessions"].as_array().unwrap();
    let expected = data["sessions"].as_array().unwrap();
    assert_eq!(rows.len(), expected.len());
    for (i, (row, full)) in rows.iter().zip(expected).enumerate() {
        for (k, v) in full.as_object().unwrap() {
            if k != "turns" {
                assert_eq!(&row[k], v);
            }
        }
        let turns = full["turns"].as_array().unwrap();
        let from = if i == 0 {
            turns.len().saturating_sub(20)
        } else {
            turns.len()
        };
        assert_eq!(row["turns"].as_array().unwrap(), &turns[from..]);
    }
}

fn history_scale(dir: &Path, count: usize, turns: usize, attachments: bool) {
    let mut data = fixture(count);
    if turns != 10 {
        repeat_turn(&mut data["sessions"][0], turns);
    }
    if attachments {
        for (i, session) in data["sessions"]
            .as_array_mut()
            .unwrap()
            .iter_mut()
            .enumerate()
        {
            let text = format!("{i:032768}");
            let file = attachments::prepare("sample.txt", text.into_bytes(), false).unwrap();
            session["draft"]["attachments"] =
                json!([serde_json::from_str::<Value>(&file).unwrap()]);
        }
    }
    let raw = data.to_string();
    measure(dir, "seed", |db| save(db, &raw));
    drop(raw);
    if attachments {
        let db = open(dir).unwrap();
        for session in data["sessions"].as_array_mut().unwrap() {
            let file = &mut session["draft"]["attachments"][0];
            file.as_object_mut().unwrap().remove("data");
            let entry: Attachment = serde_json::from_value(file.clone()).unwrap();
            entry.read(&db).unwrap();
        }
    }
    println!("KAVO_SIZE {} {}", data.to_string().len(), size(dir));
    let mut revision = 1;
    for i in 1..=23 {
        let draft = &mut data["sessions"][0]["draft"];
        let version = (2 * turns) as u64 + 2 * i;
        draft["revision"] = json!(version - 1);
        draft["text"] = json!(format!("a{i:02}"));
        revision += 1;
        data["revision"] = json!(revision);
        let raw = patch(&data);
        measure(dir, "save", |db| tables::save_changes(db, &raw));
        drop(raw);
        revision += 1;
        data["revision"] = json!(revision);
        data["sessions"][0]["title"] = json!(format!("你好{}", "x".repeat(i as usize)));
        let raw = patch(&data);
        measure(dir, "grow", |db| tables::save_changes(db, &raw));
        drop(raw);
        let loaded = measure(dir, "load", recent);
        let stored = measure(dir, "raw", |db| snapshot(&db.transaction()?)).unwrap();
        let header: Value = serde_json::from_str(&stored).unwrap();
        assert_eq!(header["count"], count);
        assert_eq!(header["base"]["revision"], revision);
        check_recent(&loaded, &data);
        if turns > 20 || count > 1 {
            let (id, index, before) = if count > 1 {
                ("s2", 1, turns)
            } else {
                ("s1", 0, turns - 20)
            };
            let page = measure(dir, "page", |db| {
                tables::page(db, id, before, false, revision)
            });
            let result: Value = serde_json::from_str(&page).unwrap();
            let start = before.saturating_sub(20);
            assert_eq!(result["start"], start);
            assert_eq!(
                result["turns"].as_array().unwrap(),
                &data["sessions"][index]["turns"].as_array().unwrap()[start..before]
            );
        }
        drop(loaded);

        let text = format!("b{i:02}");
        revision += 1;
        measure(dir, "draft", |db| {
            drafts::save(db, "s1", "draft-1", revision, version, &text)
        });
        data["sessions"][0]["draft"]["revision"] = json!(version);
        data["sessions"][0]["draft"]["text"] = json!(text);
        if count > 1 {
            let last = format!("s{count}");
            revision += 1;
            measure(dir, "select", |db| select(db, &last, revision));
            let db = open(dir).unwrap();
            let selected: String = db
                .query_one("SELECT current FROM selection WHERE id=1", [], |r| r.get(0))
                .unwrap();
            assert_eq!(selected, last);
            revision += 1;
            select(&mut open(dir).unwrap(), "s1", revision).unwrap();
        }
        data["revision"] = json!(revision);
    }
    check(&load(&mut open(dir).unwrap()).unwrap(), &data);
}

fn stream(dir: &Path, count: usize) {
    let mut data = fixture(1);
    repeat_turn(&mut data["sessions"][0], count);
    data["sessions"][0]["draft"]["text"] = json!("继续");
    let raw = data.to_string();
    measure(dir, "seed", |db| save(db, &raw));
    println!("KAVO_SIZE {} {}", raw.len(), size(dir));
    drop(raw);
    let mut history = data["sessions"][0]["turns"].take();
    let mut revision = 1;
    for n in count..count + 23 {
        let key = format!("live-{n}");
        let row = &mut data["sessions"][0];
        row["draft"]["text"] = json!("继续");
        row["draft"]["revision"] = json!(2 * n);
        row["turns"] = json!([{
            "key":key,"bindingId":"binding-1","turnId":"","status":"pending",
            "confirmedModel":"","sentAt":42,"consumed":row["draft"],"request":row["draft"]["settings"],
            "items":[{"id":"live/0","nativeId":"","kind":"user","text":"继续"}]
        }]);
        row["draft"]["revision"] = json!(2 * n + 1);
        row["draft"]["text"] = json!("");
        let mut write = |name, data: &mut Value| {
            revision += 1;
            data["revision"] = json!(revision);
            let raw = json!({"snapshot":data,"prefixes":{"s1":n}}).to_string();
            measure(dir, name, |db| tables::save_changes(db, &raw));
        };
        write("start", &mut data);
        let mut dispatch: Dispatch = serde_json::from_value(json!({
            "harness":"codex","sessionId":"s1","bindingId":"binding-1","turnKey":key,
            "identity":"1:5","files":[],"threadId":"thread-1"
        }))
        .unwrap();
        dispatch.mode = serde_json::from_value(json!("readOnly")).unwrap();
        for (name, mode) in [
            ("live", DispatchHistory::Ids),
            ("verify", DispatchHistory::Replies),
        ] {
            let (prior, prefix, fork) = measure(dir, name, |db| {
                records::receipts::verify(db, &dispatch, "codex", mode)
            });
            assert!(prefix.is_none() && fork.is_none());
            assert_eq!(prior.len(), n);
            assert!(prior.contains_key("turn0"));
            assert!(prior.contains_key(&format!("turn{}", count - 1)));
            if name == "verify" {
                assert_eq!(prior["turn0"].as_ref().unwrap()["r2"], "已读。");
                if n > count {
                    assert_eq!(
                        prior[&format!("live-{}", n - 1)].as_ref().unwrap()["answer"],
                        history[n - 1]["items"][1]["text"].as_str().unwrap()
                    );
                }
            }
        }
        for (name, phase) in [("bound", Phase::Bound), ("possible", Phase::Possible)] {
            measure(dir, name, |db| {
                records::receipts::change(db, &dispatch, "codex", "thread-1", Change::Record(phase))
            });
        }
        let turn = &mut data["sessions"][0]["turns"][0];
        turn["turnId"] = json!(key);
        turn["confirmedModel"] = json!("model");
        turn["items"].as_array_mut().unwrap().push(Value::Null);
        let mut text = String::new();
        let chunks = if n == count { 24 } else { 1 };
        for i in 0..chunks {
            text.push_str(&format!("{i:0256}"));
            data["sessions"][0]["turns"][0]["items"][1] = json!({
                "id":"live/1","nativeId":"answer","kind":"reply","text":text,"updatedAt":42+i
            });
            write(if i == 0 { "first" } else { "stream" }, &mut data);
            let db = open(dir).unwrap();
            let actual: String = db.query_one(
                "SELECT json_extract(payload,'$.text') FROM messages WHERE session='s1' AND turn=?1 AND ordinal=1",
                [n as i64], |r| r.get(0)
            ).unwrap();
            assert_eq!(actual, text);
        }
        let turn = &mut data["sessions"][0]["turns"][0];
        turn["status"] = json!("completed");
        turn["durationMs"] = json!(500);
        turn["items"][1]["text"] = json!(text + "。");
        write("settle", &mut data);
        history
            .as_array_mut()
            .unwrap()
            .append(data["sessions"][0]["turns"].as_array_mut().unwrap());
    }
    data["sessions"][0]["turns"] = history;
    check(&load(&mut open(dir).unwrap()).unwrap(), &data);
}

fn concurrent(dir: &Path) {
    let mut data = fixture(1000);
    commit(dir, &data).unwrap();
    let mut previous = recent(&mut open(dir).unwrap()).unwrap();
    for revision in 2..=24 {
        data["revision"] = json!(revision);
        data["sessions"][0]["draft"]["revision"] = json!(19 + revision);
        data["sessions"][0]["draft"]["text"] = json!(format!("a{revision:02}"));
        let raw = patch(&data);
        let start = Barrier::new(3);
        let reads = thread::scope(|scope| {
            let reader = |name| {
                start.wait();
                measure(dir, name, recent)
            };
            let a = scope.spawn(move || reader("reader1"));
            let b = scope.spawn(move || reader("reader2"));
            start.wait();
            measure(dir, "writer", |db| tables::save_changes(db, &raw));
            [a.join().unwrap(), b.join().unwrap()]
        });
        let current = recent(&mut open(dir).unwrap()).unwrap();
        check_recent(&current, &data);
        for read in reads {
            assert!(read == previous || read == current);
        }
        previous = current;
    }
    check(&load(&mut open(dir).unwrap()).unwrap(), &data);
}

fn checkpoint(dir: &Path) {
    let (repo, mut data) = worktree_turn(dir, "confirm");
    finish_worktree_turn(dir, &mut data);
    for i in 0..1024 {
        fs::write(repo.join(format!("file{i}")), format!("{i:016384}")).unwrap();
    }
    let before = size(dir);
    for i in 1..=23 {
        fs::write(repo.join("file0"), format!("{:016384}", 1024 + i)).unwrap();
        let session = &mut data["sessions"][0];
        let mut turn = session["turns"][0].clone();
        turn["key"] = json!(format!("k{i}"));
        turn["turnId"] = json!("");
        turn["status"] = json!("pending");
        turn["consumed"]["revision"] = json!(2 * i + 1);
        session["draft"]["revision"] = json!(2 * i + 2);
        session["turns"].as_array_mut().unwrap().push(turn);
        data["revision"] = json!(2 * i + 2);
        let raw = data.to_string();
        measure(dir, "capture", |db| save(db, &raw));
        let db = open(dir).unwrap();
        let count: u32 = db
            .query_one(
                "SELECT count FROM checkpoints WHERE turn=?1",
                [format!("k{i}")],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 1027);
        if i == 1 {
            println!("KAVO_SIZE {before} {}", size(dir));
        }
        data["revision"] = json!(2 * i + 3);
        data["sessions"][0]["turns"][i]["status"] = json!("notSent");
        commit(dir, &data).unwrap();
    }
    let db = open(dir).unwrap();
    let blobs: u32 = db
        .query_one("SELECT count(*) FROM file_bytes", [], |r| r.get(0))
        .unwrap();
    assert_eq!(blobs, 1027 + 22);
    check(&load(&mut open(dir).unwrap()).unwrap(), &data);
}

#[test]
#[ignore = "run with bun run perf:storage"]
fn storage_scale() {
    assert!(LocalStore::is_test_store());
    let dir = &local_directory().unwrap();
    fs::create_dir(dir).unwrap();
    println!("\nKAVO_SQLITE {}", rusqlite::version());
    match env::var("KAVO_STORAGE_CASE").unwrap().as_str() {
        "empty" => {
            for _ in 0..23 {
                let raw = measure(dir, "load", recent);
                check(&raw, &Value::Null);
            }
        }
        "long" => history_scale(dir, 1, 10000, false),
        "stream10" => stream(dir, 10),
        "stream10000" => stream(dir, 10000),
        "attachments" => history_scale(dir, 1000, 10, true),
        "concurrent" => concurrent(dir),
        "checkpoint" => checkpoint(dir),
        n => {
            let count = n.parse().unwrap();
            assert!([1, 200, 1000, 5000, 10000].contains(&count));
            history_scale(dir, count, 10, false);
        }
    }
    println!("KAVO_DB {}", size(dir));
}

#[test]
#[ignore = "measure one reopen in a fresh process"]
fn storage_reopen() {
    assert!(LocalStore::is_test_store());
    let mut db = connect(&local_directory().unwrap(), true).unwrap();
    let raw = recent(&mut db).unwrap();
    println!("\nKAVO_RECOVERY {}", raw.len());
}
