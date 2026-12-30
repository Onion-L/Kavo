use super::{Provider, Record, Totals, now_ms};
use crate::{Harness, codex::Request, store};
use rusqlite::params;
use serde_json::Value;
use std::path::Path;

fn totals(h: Harness, v: &Value) -> Option<Totals> {
    let read = |k: &str| v[k].as_u64().filter(|n| *n < 1 << 48);
    let optional = |k: &str| if v[k].is_null() { Some(0) } else { read(k) };
    let pi = h == Harness::Pi;
    let input = read(if pi { "input" } else { "inputTokens" })?;
    let output = read(if pi { "output" } else { "outputTokens" })?;
    let cached_input = optional(if pi { "cacheRead" } else { "cachedReadTokens" })?;
    let cache_write = optional(if pi {
        "cacheWrite"
    } else {
        "cachedWriteTokens"
    })?;
    let total = read("totalTokens")?;
    let uncached_input = if !pi && total == input + output {
        input.checked_sub(cached_input + cache_write)?
    } else {
        input
    };
    let counts = Totals {
        uncached_input,
        cached_input,
        cache_write,
        output,
        reasoning: optional("thoughtTokens")?.min(output),
        cache_write_1h: 0,
    };
    (total != 0 && total == counts.total()).then_some(counts)
}

pub(crate) fn record(req: &Request, v: &Value, ordinal: i64) {
    let Some(d) = req.dispatch.as_ref() else {
        return;
    };
    let Some(t) = totals(d.harness, v) else {
        return;
    };
    let Ok(dir) = store::data_directory() else {
        return;
    };
    let Ok(db) = store::agent_usage(&dir, false) else {
        return;
    };
    let _ = save(
        &db,
        &Record {
            provider: Provider::Agent(d.harness),
            timestamp_ms: now_ms(),
            model: req.model.clone(),
            session_id: d.session_id.clone(),
            totals: t,
            reported_cost: None,
            dedupe_key: None,
        },
        &d.turn_key,
        ordinal,
    );
}

fn save(db: &rusqlite::Connection, r: &Record, turn: &str, ordinal: i64) -> rusqlite::Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS samples (
        provider TEXT, session TEXT, turn TEXT, ordinal INTEGER, timestamp INTEGER, model TEXT,
        input INTEGER, cached INTEGER, writes INTEGER, output INTEGER, reasoning INTEGER,
        PRIMARY KEY(provider,session,turn,ordinal));
        CREATE INDEX IF NOT EXISTS by_time ON samples(timestamp);",
    )?;
    let t = r.totals;
    db.execute(
        "INSERT OR IGNORE INTO samples VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        params![
            r.provider.as_str(),
            r.session_id,
            turn,
            ordinal,
            r.timestamp_ms,
            r.model,
            t.uncached_input as i64,
            t.cached_input as i64,
            t.cache_write as i64,
            t.output as i64,
            t.reasoning as i64
        ],
    )?;
    Ok(())
}

pub(super) fn scan(dir: &Path, start: i64, end: i64, out: &mut Vec<Record>) -> Result<(), String> {
    let db = store::agent_usage(dir, true)?;
    let mut statement = db
        .prepare(
            "SELECT provider,session,timestamp,model,input,cached,writes,output,reasoning
             FROM samples WHERE timestamp BETWEEN ? AND ?",
        )
        .map_err(|e| e.to_string())?;
    let rows = statement
        .query_map([start, end], |row| {
            let h = crate::agents::parse(&row.get::<_, String>(0)?)
                .map_err(|_| rusqlite::Error::InvalidQuery)?;
            let count = |column| {
                row.get::<_, i64>(column)?
                    .try_into()
                    .map_err(|_| rusqlite::Error::InvalidQuery)
            };
            Ok(Record {
                provider: Provider::Agent(h),
                session_id: row.get(1)?,
                timestamp_ms: row.get(2)?,
                model: row.get(3)?,
                totals: Totals {
                    uncached_input: count(4)?,
                    cached_input: count(5)?,
                    cache_write: count(6)?,
                    output: count(7)?,
                    reasoning: count(8)?,
                    cache_write_1h: 0,
                },
                reported_cost: None,
                dedupe_key: None,
            })
        })
        .map_err(|e| e.to_string())?;
    for row in rows {
        out.push(row.map_err(|e| e.to_string())?);
    }
    Ok(())
}

#[cfg(test)]
#[test]
fn counts_only_complete_usage_and_deduplicates_turns() {
    use serde_json::json;
    let dir = std::env::temp_dir().join(format!("kavo-usage-agents-{}", std::process::id()));
    let db = store::agent_usage(&dir, false).unwrap();
    assert!(totals(Harness::Kimi, &json!({"used":200,"size":1000})).is_none());
    let t = totals(
        Harness::Glm,
        &json!({"inputTokens":12,"cachedReadTokens":2,"outputTokens":4,"totalTokens":16}),
    )
    .unwrap();
    assert_eq!(t.uncached_input, 10);
    assert_eq!(
        totals(
            Harness::Pi,
            &json!({"input":10,"cacheRead":2,"output":4,"totalTokens":16})
        ),
        Some(t)
    );
    let r = Record {
        provider: Provider::Agent(Harness::Pi),
        session_id: "fake".into(),
        timestamp_ms: 150,
        model: "local/m".into(),
        totals: t,
        reported_cost: None,
        dedupe_key: None,
    };
    for n in [1, 1, 2] {
        save(&db, &r, "turn", n).unwrap();
    }
    drop(db);
    let mut out = vec![];
    scan(&dir, 100, 200, &mut out).unwrap();
    assert_eq!(out.len(), 2);
    assert_eq!(out[0].totals, t);
    std::fs::remove_dir_all(dir).unwrap();
}
