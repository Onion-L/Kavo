use super::*;
use serde_json::json;
use std::sync::atomic::{AtomicUsize, Ordering};

struct Temp(PathBuf);

impl Temp {
    fn new() -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let dir = std::env::temp_dir().join(format!(
            "kavo-usage-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&dir).expect("create temp usage dir");
        Self(dir)
    }

    fn sub(&self, name: &str) -> PathBuf {
        let p = self.0.join(name);
        fs::create_dir_all(&p).expect("create sub dir");
        p
    }
}

impl Drop for Temp {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn iso_z(ms: i64) -> String {
    let days = ms.div_euclid(DAY_MS);
    let rem = ms.rem_euclid(DAY_MS);
    let (y, m, d) = civil_from_days(days);
    let hh = rem / HOUR_MS;
    let mm = (rem % HOUR_MS) / MINUTE_MS;
    let ss = (rem % MINUTE_MS) / 1_000;
    format!(
        "{y:04}-{m:02}-{d:02}T{hh:02}:{mm:02}:{ss:02}.{:03}Z",
        rem % 1_000
    )
}

fn write_jsonl(dir: &Path, name: &str, lines: &[String], mtime_ms: i64) -> PathBuf {
    fs::create_dir_all(dir).expect("create jsonl dir");
    let path = dir.join(name);
    fs::write(&path, lines.join("\n") + "\n").expect("write jsonl");
    let file = fs::OpenOptions::new()
        .write(true)
        .open(&path)
        .expect("open for mtime");
    file.set_modified(UNIX_EPOCH + Duration::from_millis(mtime_ms.max(0) as u64))
        .expect("set mtime");
    path
}

fn local_today_at(now: i64, hh: u32, mm: u32) -> i64 {
    let (y, m, d, _, _) = local_parts(now);
    local_civil_to_ms(y, m, d, hh, mm)
}

fn empty_roots() -> ScanRoots {
    ScanRoots {
        agent_dir: None,
        codex_dirs: Vec::new(),
        claude_dirs: Vec::new(),
        opencode_dbs: Vec::new(),
    }
}

fn sum_field(summary: &Value, field: &str) -> u64 {
    summary["buckets"]
        .as_array()
        .expect("buckets array")
        .iter()
        .map(|b| b[field].as_u64().unwrap_or(0))
        .sum()
}

#[test]
fn iso_timestamp_parses_offsets_and_rejects_bad_dates() {
    let utc = parse_iso_ms("2026-12-28T00:00:00Z").expect("utc");
    let cn = parse_iso_ms("2026-12-28T08:00:00+08:00").expect("cn");
    let us = parse_iso_ms("2026-12-27T19:00:00.500-05:00").expect("us");
    assert_eq!(utc, cn);
    assert_eq!(us - utc, 500);
    assert_eq!(parse_iso_ms("2026-02-30T00:00:00Z"), None);
    assert_eq!(parse_iso_ms("2026-13-01T00:00:00Z"), None);
    assert_eq!(parse_iso_ms("2026-12-28T25:00:00Z"), None);
    assert_eq!(
        value_timestamp_ms(&json!(1_800_000_000)),
        Some(1_800_000_000_000)
    );
    assert_eq!(
        value_timestamp_ms(&json!(1_800_000_000_000i64)),
        Some(1_800_000_000_000)
    );
}

#[test]
fn codex_counts_cumulative_deltas_resets_and_rate_limits() {
    let temp = Temp::new();
    let base = 1_800_000_000_000i64;
    let ts = |offset: i64| iso_z(base + offset);
    let usage = |input: u64, cached: u64, output: u64, reasoning: u64| {
        json!({
            "input_tokens": input,
            "cached_input_tokens": cached,
            "cache_write_input_tokens": 0,
            "output_tokens": output,
            "reasoning_output_tokens": reasoning,
            "total_tokens": input + output,
        })
    };
    let line = |t: &str, last: Value, cum: Option<Value>| {
        let mut info = json!({ "last_token_usage": last, "model_context_window": 200000 });
        if let Some(c) = cum {
            info["total_token_usage"] = c;
        }
        json!({
            "type": "event_msg",
            "timestamp": t,
            "payload": {
                "type": "token_count",
                "info": info,
                "rate_limits": {
                    "limit_id": "codex",
                    "plan_type": "pro",
                    "primary": { "used_percent": 12.5, "window_minutes": 300, "resets_at": 1_800_000_000i64 },
                    "secondary": null,
                    "credits": { "has_credits": true, "unlimited": false, "balance": "0" }
                }
            }
        })
        .to_string()
    };
    let lines = vec![
        json!({"type":"session_meta","timestamp":ts(0),"payload":{"id":"s-codex"}}).to_string(),
        json!({"type":"turn_context","timestamp":ts(10),"payload":{"model":"gpt-5.2"}}).to_string(),
        line(
            &ts(20),
            usage(1_000, 600, 100, 40),
            Some(usage(1_000, 600, 100, 40)),
        ),
        line(
            &ts(21),
            usage(1_000, 600, 100, 40),
            Some(usage(1_000, 600, 100, 40)),
        ),
        line(
            &ts(40),
            usage(700, 300, 80, 10),
            Some(usage(2_200, 1_400, 300, 90)),
        ),
        line(
            &ts(60),
            usage(500, 100, 50, 5),
            Some(usage(500, 100, 50, 5)),
        ),
        line(&ts(61), usage(0, 0, 0, 0), Some(usage(0, 0, 0, 0))),
    ];
    let now = local_today_at(base, 15, 30).max(base + 3_600_000);
    write_jsonl(
        &temp.sub("codex/sessions/2026/12/28"),
        "rollout-a.jsonl",
        &lines,
        now,
    );
    let roots = ScanRoots {
        codex_dirs: vec![temp.0.join("codex/sessions")],
        ..empty_roots()
    };
    let summary = build_summary(7, "{}", &roots, now, false);
    assert_eq!(sum_field(&summary, "cachedInput"), 600 + 800 + 100);
    assert_eq!(sum_field(&summary, "uncachedInput"), 400 + 400 + 400);
    assert_eq!(sum_field(&summary, "output"), 100 + 200 + 50);
    assert_eq!(sum_field(&summary, "reasoning"), 40 + 50 + 5);
    assert_eq!(summary["buckets"][0]["model"], "gpt-5.2");
    assert_eq!(summary["limits"].as_array().expect("limits").len(), 1);
    assert_eq!(summary["limits"][0]["planType"], "pro");
    assert_eq!(summary["limits"][0]["primary"]["usedPercent"], 12.5);
    assert_eq!(summary["sources"][0]["status"], "ok");
}

#[test]
fn codex_fork_copy_burst_is_not_double_counted() {
    let temp = Temp::new();
    let base = 1_800_000_000_000i64;
    let ts = |offset: i64| iso_z(base + offset);
    let usage = |input: u64, output: u64| json!({"input_tokens": input, "cached_input_tokens": 0, "output_tokens": output, "total_tokens": input + output});
    let lines = vec![
        json!({"type":"session_meta","timestamp":ts(0),"payload":{"id":"child","forked_from_id":"parent"}}).to_string(),
        json!({"type":"turn_context","timestamp":ts(10),"payload":{"model":"gpt-5.2"}}).to_string(),
        json!({"type":"event_msg","timestamp":ts(100),"payload":{"type":"token_count","info":{"last_token_usage":usage(100_000, 1_000),"total_token_usage":usage(100_000, 1_000)}}}).to_string(),
        json!({"type":"event_msg","timestamp":ts(5_000),"payload":{"type":"token_count","info":{"last_token_usage":usage(500, 20),"total_token_usage":usage(100_500, 1_020)}}}).to_string(),
    ];
    write_jsonl(&temp.sub("codex"), "fork.jsonl", &lines, base + 60_000);
    let roots = ScanRoots {
        codex_dirs: vec![temp.0.clone()],
        ..empty_roots()
    };
    let summary = build_summary(7, "{}", &roots, base + 60_000, false);
    assert_eq!(sum_field(&summary, "total"), 520);
}

#[test]
fn claude_merges_stream_copies_by_max_channel_and_skips_synthetic() {
    let temp = Temp::new();
    let base = 1_800_000_000_000i64;
    let now = local_today_at(base, 15, 0).max(base + 7_200_000);
    let ts = iso_z(now - 10 * MINUTE_MS);
    let assistant = |id: &str, model: &str, usage: Value| {
        json!({
            "type": "assistant",
            "timestamp": ts,
            "requestId": format!("req-{id}"),
            "sessionId": "sess-claude",
            "message": { "id": id, "model": model, "usage": usage }
        })
        .to_string()
    };
    let lines = vec![
        assistant(
            "m1",
            "claude-sonnet-4-5",
            json!({"input_tokens": 50, "output_tokens": 10}),
        ),
        assistant(
            "m1",
            "claude-sonnet-4-5",
            json!({
                "input_tokens": 80, "output_tokens": 120, "cache_read_input_tokens": 1_000,
                "cache_creation_input_tokens": 50, "output_tokens_details": { "thinking_tokens": 30 }
            }),
        ),
        assistant(
            "m2",
            "<synthetic>",
            json!({"input_tokens": 999, "output_tokens": 999}),
        ),
        json!({"type":"user","timestamp":ts,"message":{"role":"user"}}).to_string(),
        assistant(
            "m3",
            "claude-opus-4-5",
            json!({"input_tokens": 20, "output_tokens": 5}),
        ),
    ];
    write_jsonl(&temp.sub("projects/p"), "s.jsonl", &lines, now);
    let roots = ScanRoots {
        claude_dirs: vec![temp.0.join("projects")],
        ..empty_roots()
    };
    let summary = build_summary(7, "{}", &roots, now, false);
    assert_eq!(sum_field(&summary, "uncachedInput"), 100);
    assert_eq!(sum_field(&summary, "cachedInput"), 1_000);
    assert_eq!(sum_field(&summary, "cacheWrite"), 50);
    assert_eq!(sum_field(&summary, "output"), 125);
    assert_eq!(sum_field(&summary, "reasoning"), 30);
    let bucket = summary["buckets"]
        .as_array()
        .expect("buckets")
        .iter()
        .find(|b| b["model"] == "claude-sonnet-4-5")
        .expect("sonnet bucket");
    assert_eq!(bucket["records"], 1);
}

#[test]
fn opencode_fork_counts_only_turns_created_in_the_child() {
    let temp = Temp::new();
    let path = temp.0.join("threads.sqlite3");
    let db = Connection::open(&path).unwrap();
    db.execute_batch(
        "CREATE TABLE session (id TEXT PRIMARY KEY, time_created INTEGER NOT NULL);
         CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, data TEXT);
         INSERT INTO session VALUES ('main', 1000), ('fork', 2000);",
    ).unwrap();
    let data = json!({"role":"assistant","modelID":"local","tokens":{"input":100,"output":10,"reasoning":0}});
    for (id, session, created) in [
        ("orig", "main", 1500),
        ("copy", "fork", 1500),
        ("new", "fork", 2000),
    ] {
        db.execute(
            "INSERT INTO message VALUES (?1,?2,?3,?4)",
            rusqlite::params![id, session, created, data.to_string()],
        )
        .unwrap();
    }
    drop(db);
    let (rows, _) = scan_opencode_db(&path, 0).unwrap();
    assert_eq!(rows.len(), 2);
    assert_eq!(rows.iter().filter(|r| r.session_id == "fork").count(), 1);
    assert!(
        rows.iter()
            .any(|r| r.dedupe_key.as_deref() == Some("opencode:new"))
    );
}

#[test]
fn opencode_sqlite_normalizes_reasoning_and_prices_reported_cost() {
    let temp = Temp::new();
    let db_path = temp.0.join("threads.sqlite3");
    {
        let db = Connection::open(&db_path).expect("open temp db");
        db.execute_batch(
            "CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, time_created INTEGER NOT NULL, data TEXT NOT NULL);",
        )
        .expect("create message table");
    }
    let now = local_today_at(1_800_000_000_000, 15, 0).max(1_800_000_000_000);
    let tc = now - 10 * MINUTE_MS;
    {
        let db = Connection::open(&db_path).expect("open temp db");
        let insert = |id: &str, data: Value| {
            db.execute(
                "INSERT INTO message (id, session_id, time_created, data) VALUES (?1, 's1', ?2, ?3)",
                rusqlite::params![id, tc, data.to_string()],
            )
            .expect("insert row");
        };
        insert(
            "a1",
            json!({
                "role": "assistant", "modelID": "gpt-5.2", "providerID": "openai", "cost": 0.5,
                "time": { "created": tc },
                "tokens": { "input": 100, "output": 30, "reasoning": 40, "cache": { "read": 500, "write": 20 }, "total": 690 }
            }),
        );
        insert(
            "a2",
            json!({
                "role": "assistant", "modelID": "free-thing", "providerID": "opencode", "cost": 0,
                "time": { "created": tc },
                "tokens": { "input": 50, "output": 200, "reasoning": 60, "cache": { "read": 0, "write": 0 }, "total": 250 }
            }),
        );
        insert(
            "a3",
            json!({
                "role": "assistant", "modelID": "unknown-model-xyz", "providerID": "other", "cost": 0,
                "time": { "created": tc },
                "tokens": { "input": 100, "output": 10, "reasoning": 0, "cache": { "read": 0, "write": 0 }, "total": 110 }
            }),
        );
        insert(
            "u1",
            json!({"role": "user", "tokens": {"input": 50, "output": 0}}),
        );
    }
    let roots = ScanRoots {
        opencode_dbs: vec![db_path.clone(), db_path],
        ..empty_roots()
    };
    let summary = build_summary(7, "{}", &roots, now, false);
    let buckets = summary["buckets"].as_array().expect("buckets");
    let gpt = buckets
        .iter()
        .find(|b| b["model"] == "gpt-5.2")
        .expect("gpt bucket");
    assert_eq!(gpt["output"], 70);
    assert_eq!(gpt["reasoning"], 40);
    assert_eq!(gpt["total"], 690);
    assert!((gpt["costUsd"].as_f64().expect("cost") - 0.5).abs() < 1e-9);

    let free = buckets
        .iter()
        .find(|b| b["model"] == "free-thing")
        .expect("free bucket");
    assert_eq!(free["output"], 200);
    assert_eq!(free["reasoning"], 60);
    assert_eq!(free["unpricedRecords"], 0);
    assert_eq!(free["costUsd"], 0.0);

    let unknown = buckets
        .iter()
        .find(|b| b["model"] == "unknown-model-xyz")
        .expect("unknown bucket");
    assert_eq!(unknown["unpricedRecords"], 1);
    assert_eq!(unknown["unpricedTokens"], 110);
}

#[test]
fn pricing_litellm_aliases_dated_names_tiers_and_savings() {
    let doc = json!({
        "openai/gpt-x": {
            "input_cost_per_token": 1e-6, "output_cost_per_token": 4e-6,
            "cache_read_input_token_cost": 1e-7, "cache_creation_input_token_cost": 1.25e-6,
            "litellm_provider": "openai", "mode": "chat"
        },
        "gpt-tiered": {
            "input_cost_per_token": 1e-6, "output_cost_per_token": 2e-6,
            "input_cost_per_token_above_200k_tokens": 2e-6, "output_cost_per_token_above_200k_tokens": 4e-6
        },
        "text-embed": {
            "input_cost_per_token": 1e-7, "output_cost_per_token": 0.0, "mode": "embedding"
        }
    })
    .to_string();
    let table = parse_rate_table(&doc);
    assert!(
        lookup_rate(&table, "gpt-x").is_some(),
        "bare alias from first party"
    );
    assert!(lookup_rate(&table, "openai/gpt-x").is_some());
    assert!(
        lookup_rate(&table, "gpt-x-2026-01-15").is_some(),
        "dated suffix falls back"
    );
    assert!(lookup_rate(&table, "sonnet").is_none());
    assert!(
        lookup_rate(&table, "text-embed").is_none(),
        "embedding mode skipped"
    );

    let rec = Record {
        provider: Provider::Codex,
        timestamp_ms: 0,
        model: "gpt-x".into(),
        session_id: "s".into(),
        totals: Totals {
            uncached_input: 500,
            cached_input: 1_000,
            cache_write: 0,
            output: 100,
            reasoning: 0,
            cache_write_1h: 0,
        },
        reported_cost: None,
        dedupe_key: None,
    };
    let p = price_record(&table, &rec);
    assert!((p.cost - 0.001).abs() < 1e-12);
    assert!((p.cache_savings - 0.0009).abs() < 1e-12);
    assert!(p.savings_known && !p.unpriced);

    let tiered = Record {
        model: "gpt-tiered".into(),
        totals: Totals {
            uncached_input: 250_000,
            output: 10_000,
            ..Totals::default()
        },
        ..rec
    };
    let tp = price_record(&table, &tiered);
    assert!((tp.cost - (250_000.0 * 2e-6 + 10_000.0 * 4e-6)).abs() < 1e-9);
}

#[test]
fn windows_select_hourly_24h_and_calendar_days() {
    let base = local_today_at(1_800_000_000_000, 15, 30);
    let now = base;
    let dirs = Temp::new();
    let mk = |id: &str, ts: i64| {
        json!({
            "type": "assistant", "timestamp": iso_z(ts), "sessionId": id, "requestId": format!("r-{id}"),
            "message": { "id": id, "model": "claude-sonnet-4-5", "usage": { "input_tokens": 10, "output_tokens": 5 } }
        })
        .to_string()
    };
    let lines = vec![
        mk("h1", now - 2 * HOUR_MS),
        mk("h2", now - 23 * HOUR_MS - 30 * MINUTE_MS),
        mk("d5", now - 5 * DAY_MS),
        mk("d40", now - 40 * DAY_MS),
    ];
    write_jsonl(&dirs.sub("projects"), "w.jsonl", &lines, now);
    let roots = ScanRoots {
        claude_dirs: vec![dirs.0.join("projects")],
        ..empty_roots()
    };
    let h = build_summary(1, "{}", &roots, now, false);
    assert_eq!(h["resolution"], "hour");
    assert_eq!(h["periods"].as_array().expect("periods").len(), 24);
    assert_eq!(
        sum_field(&h, "output"),
        10,
        "only records within the 24 local hour buckets"
    );

    let d7 = build_summary(7, "{}", &roots, now, false);
    assert_eq!(d7["resolution"], "day");
    assert_eq!(d7["periods"].as_array().expect("periods").len(), 7);
    assert_eq!(sum_field(&d7, "output"), 15);

    let d90 = build_summary(90, "{}", &roots, now, false);
    assert_eq!(sum_field(&d90, "output"), 20);
}

#[test]
fn rate_limits_skip_windowless_entries_and_replace_older_snapshots() {
    let ts = 1_800_000_000i64;
    let empty = json!({ "rate_limits": { "limit_id": "premium", "plan_type": "pro", "primary": null, "secondary": null } });
    assert!(rate_limit_snapshot(&empty, ts).is_none());

    let full = json!({
        "rate_limits": {
            "limit_id": "codex", "plan_type": "pro",
            "primary": { "used_percent": 20.0, "window_minutes": 10_080, "resets_at": 1_800_010_000i64 },
            "secondary": { "used_percent": 10.0, "window_minutes": 300, "resets_at": 1_800_001_000i64 }
        }
    });
    let newer = json!({
        "rate_limits": {
            "limit_id": "codex", "plan_type": "pro",
            "primary": { "used_percent": 35.0, "window_minutes": 10_080, "resets_at": 1_800_010_000i64 },
            "secondary": null
        }
    });
    let mut map = HashMap::new();
    merge_limit(&mut map, rate_limit_snapshot(&full, ts).expect("full snap"));
    merge_limit(
        &mut map,
        rate_limit_snapshot(&newer, ts + 60).expect("newer snap"),
    );
    merge_limit(
        &mut map,
        rate_limit_snapshot(&full, ts - 10).expect("older snap"),
    );
    assert_eq!(map.len(), 1);
    let held = map.get("codex").expect("codex limit");
    assert_eq!(held.primary.as_ref().map(|w| w.used_percent), Some(35.0));
    assert_eq!(
        held.secondary, None,
        "null secondary on latest snapshot is authoritative"
    );
}
