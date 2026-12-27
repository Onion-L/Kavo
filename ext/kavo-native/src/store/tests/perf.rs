use super::*;
use std::time::Instant;

fn repeat_turn(row: &mut Value, count: usize) {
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

// Reuse the offline recovery fixture, including a tool result in every turn.
fn fixture(count: usize) -> Value {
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
#[ignore = "run with bun run perf"]
fn perf_store() {
    println!("KAVO_INFO SQLite {}", rusqlite::version());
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
