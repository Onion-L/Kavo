#[cfg(unix)]
mod scale;

use super::*;
use std::time::Instant;

pub(super) fn repeat_turn(row: &mut Value, count: usize) {
    let mut turn = row["turns"][0].clone();
    row["turns"] = (0..count)
        .map(|i| {
            turn["key"] = json!(format!("k{i}"));
            turn["turnId"] = json!(format!("turn{i}"));
            turn["consumed"]["revision"] = json!(2 * i + 1);
            turn.clone()
        })
        .collect();
    row["draft"]["revision"] = json!(2 * count);
}

pub(super) fn fixture(count: usize) -> Value {
    let mut data = history(Path::new("/perf"));
    let mut row = data["sessions"][0].clone();
    row["turns"][0]["items"][1]["calls"][0]["output"] =
        json!("src/workspace.rs 已读取\n".repeat(20));
    repeat_turn(&mut row, 10);
    data["sessions"] = (1..=count)
        .map(|i| {
            row["id"] = json!(format!("s{i}"));
            row["draft"]["id"] = json!(format!("draft-{i}"));
            row["activeBindingId"] = json!(format!("binding-{i}"));
            row["bindings"][0]["id"] = row["activeBindingId"].clone();
            row["bindings"][0]["threadId"] = json!(format!("thread-{i}"));
            for turn in row["turns"].as_array_mut().unwrap() {
                turn["bindingId"] = json!(format!("binding-{i}"));
                turn["consumed"]["id"] = json!(format!("draft-{i}"));
            }
            row.clone()
        })
        .collect();
    data
}

#[test]
#[ignore = "seed the isolated macOS performance test"]
fn perf_desktop() {
    assert!(LocalStore::is_test_store());
    let dir = local_directory().unwrap();
    assert!(!dir.exists());
    let mut data = fixture(2);
    let command = crate::isolation::default_cli().unwrap();
    for (index, count) in [100, 10].into_iter().enumerate() {
        let row = &mut data["sessions"][index];
        row["bindings"][0]["command"] = json!(command);
        let items = &mut row["turns"][0]["items"];
        items.as_array_mut().unwrap().remove(1);
        items[1]["text"] = json!("**检查结果**\n\n已读取 `workspace.rs`，文件内容正常。");
        repeat_turn(row, count);
    }
    commit(&dir, &data).unwrap();
}

#[test]
#[ignore = "compare two persistence paths with identical session switches"]
fn perf_selection() {
    let full = Temp::new();
    let small = Temp::new();
    let mut data = fixture(200);
    commit(&full.0, &data).unwrap();
    commit(&small.0, &data).unwrap();
    for revision in 2..=24 {
        let current = if revision % 2 == 0 { "s200" } else { "s1" };
        data["current"] = json!(current);
        data["revision"] = json!(revision);
        let raw = data.to_string();
        let start = Instant::now();
        save(&mut open(&full.0).unwrap(), &raw).unwrap();
        let full_ms = start.elapsed().as_secs_f64() * 1000.0;
        let start = Instant::now();
        select(&mut open(&small.0).unwrap(), current, revision).unwrap();
        let small_ms = start.elapsed().as_secs_f64() * 1000.0;
        println!("KAVO_PERF full200 {full_ms}");
        println!("KAVO_PERF select200 {small_ms}");
    }
    assert_eq!(read(&small.0).unwrap()["revision"], 1);
    assert_eq!(persisted(&full.0), persisted(&small.0));
}

#[test]
#[ignore = "run with bun run perf"]
fn perf_store() {
    println!("\nKAVO_INFO SQLite {}", rusqlite::version());
    for count in [1, 200] {
        let dir = Temp::new();
        let mut data = fixture(count);
        commit(&dir.0, &data).unwrap();
        let size = data.to_string().len();
        println!("KAVO_INFO {count} 条会话的初始快照 {size} 字节");
        for i in 1..=23 {
            data["revision"] = json!(i + 1);
            data["sessions"][0]["draft"]["revision"] = json!(20 + i);
            data["sessions"][0]["draft"]["text"] = json!(format!("草稿 {i:02}"));
            let raw = data.to_string();

            let start = Instant::now();
            save(&mut open(&dir.0).unwrap(), &raw).unwrap();
            let save_ms = start.elapsed().as_secs_f64() * 1000.0;
            let start = Instant::now();
            let loaded = load(&mut open(&dir.0).unwrap()).unwrap();
            let load_ms = start.elapsed().as_secs_f64() * 1000.0;

            let result: Value = serde_json::from_str(&loaded).unwrap();
            assert_eq!(result["receipts"], json!([]));
            assert!(result["snapshot"] == data);
            println!("KAVO_PERF save{count} {save_ms}");
            println!("KAVO_PERF load{count} {load_ms}");
        }
    }
}

#[test]
#[ignore = "run with bun run perf"]
fn perf_store_draft() {
    println!("\nKAVO_INFO 草稿文字保存后逐次核对完整快照");
    for count in [1, 200] {
        let dir = Temp::new();
        let mut data = fixture(count);
        commit(&dir.0, &data).unwrap();
        for i in 1..=23 {
            let text = format!("草稿 {i:02}");
            let start = Instant::now();
            drafts::save(
                &mut open(&dir.0).unwrap(),
                "s1",
                "draft-1",
                i + 1,
                20 + i,
                &text,
            )
            .unwrap();
            let elapsed = start.elapsed().as_secs_f64() * 1000.0;
            data["revision"] = json!(i + 1);
            data["sessions"][0]["draft"]["revision"] = json!(20 + i);
            data["sessions"][0]["draft"]["text"] = json!(text);
            assert!(persisted(&dir.0)["snapshot"] == data);
            println!("KAVO_PERF draft{count} {elapsed}");
        }
        assert_eq!(read(&dir.0).unwrap()["revision"], 1);
    }
}

#[test]
#[ignore = "run with bun run perf:score"]
fn perf_score_migration() {
    let data = fixture(200);
    let raw = data.to_string();
    let original = Snapshot::parse(&raw).unwrap();
    for _ in 0..23 {
        let dir = Temp::new();
        {
            let mut db = open(&dir.0).unwrap();
            let tx = db.transaction().unwrap();
            tx.execute_batch(
                "DROP TABLE draft_text; DROP TABLE sessions; DROP TABLE turns;
                 DROP TABLE messages; DROP TABLE turn_files; PRAGMA user_version=16;",
            )
            .unwrap();
            write_snapshot(&tx, &raw).unwrap();
            write_selection(&tx, &original, None).unwrap();
            tx.commit().unwrap();
        }
        let start = Instant::now();
        let db = open(&dir.0).unwrap();
        println!(
            "KAVO_PERF migrate {}",
            start.elapsed().as_secs_f64() * 1000.0
        );
        drop(db);
        let backup = Connection::open_with_flags(
            dir.0.join("daily-v16").join(DATABASE),
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
        )
        .unwrap();
        assert!(!backup.table_exists(None, "sessions").unwrap());
        let saved: String = backup
            .query_row("SELECT snapshot FROM workspace", [], |row| row.get(0))
            .unwrap();
        assert_eq!(saved, raw);
        assert!(persisted(&dir.0)["snapshot"] == data);
    }
}
