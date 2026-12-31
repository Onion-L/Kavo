mod agents;
#[cfg(test)]
mod tests;
pub(crate) use agents::record;

use nsh_core::prelude::{blocking, module};
use rusqlite::{Connection, OpenFlags, OptionalExtension};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet, HashMap, HashSet},
    env, fs,
    io::{BufRead, BufReader, Write},
    path::{Path, PathBuf},
    sync::{Arc, Mutex, OnceLock},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

const DAY_MS: i64 = 86_400_000;
const HOUR_MS: i64 = 3_600_000;
const MINUTE_MS: i64 = 60_000;
const MTIME_SLACK_MS: i64 = 36 * HOUR_MS;
const MAX_CACHED_AGE_MS: i64 = 91 * DAY_MS;
const MAX_LINE_BYTES: usize = 16 * 1024 * 1024;
const MAX_PRICING_BYTES: usize = 64 * 1024 * 1024;
const PRICING_CACHE_FILE: &str = "usage-pricing-v1.json";
const KAVO_OPENCODE_DB: &str = "threads.sqlite3";
const FORK_COPY_MAX_GAP_MS: i64 = 1_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
enum Provider {
    Codex,
    Claude,
    Opencode,
    Agent(crate::Harness),
}

impl Provider {
    fn as_str(self) -> &'static str {
        match self {
            Self::Codex => "codex",
            Self::Claude => "claude",
            Self::Opencode => "opencode",
            Self::Agent(h) => h.id(),
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
struct Totals {
    uncached_input: u64,
    cached_input: u64,
    cache_write: u64,
    output: u64,
    reasoning: u64,
    cache_write_1h: u64,
}

impl Totals {
    fn total(&self) -> u64 {
        self.prompt().saturating_add(self.output)
    }

    fn prompt(&self) -> u64 {
        self.uncached_input
            .saturating_add(self.cached_input)
            .saturating_add(self.cache_write)
    }

    fn max_with(&self, other: &Self) -> Self {
        let mut out = Self {
            uncached_input: self.uncached_input.max(other.uncached_input),
            cached_input: self.cached_input.max(other.cached_input),
            cache_write: self.cache_write.max(other.cache_write),
            output: self.output.max(other.output),
            reasoning: self.reasoning.max(other.reasoning),
            cache_write_1h: self.cache_write_1h.max(other.cache_write_1h),
        };
        out.reasoning = out.reasoning.min(out.output);
        out.cache_write_1h = out.cache_write_1h.min(out.cache_write);
        out
    }
}

#[derive(Debug, Clone)]
struct Record {
    provider: Provider,
    timestamp_ms: i64,
    model: String,
    session_id: String,
    totals: Totals,
    reported_cost: Option<f64>,
    dedupe_key: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
struct RateWindow {
    used_percent: f64,
    window_minutes: u64,
    resets_at_ms: Option<i64>,
}

#[derive(Debug, Clone, PartialEq)]
struct LimitSnapshot {
    provider: Provider,
    id: String,
    name: Option<String>,
    plan_type: Option<String>,
    primary: Option<RateWindow>,
    secondary: Option<RateWindow>,
    credits: Option<Value>,
    updated_at_ms: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum FileKind {
    Codex,
    Claude,
}

#[derive(Debug, Clone)]
struct CachedScan {
    mtime_ms: i64,
    len: u64,
    records: Vec<Record>,
    limits: Vec<LimitSnapshot>,
}

fn scan_cache() -> &'static Mutex<HashMap<String, Arc<CachedScan>>> {
    static CACHE: OnceLock<Mutex<HashMap<String, Arc<CachedScan>>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis().min(i64::MAX as u128) as i64)
        .unwrap_or(0)
}

fn days_from_civil(y: i32, m: u32, d: u32) -> i64 {
    let y = if m <= 2 { y - 1 } else { y } as i64;
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = ((m + 9) % 12) as i64;
    let doy = (153 * mp + 2) / 5 + d as i64 - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

fn civil_from_days(z: i64) -> (i32, u32, u32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = (if mp < 10 { mp + 3 } else { mp - 9 }) as u32;
    ((if m <= 2 { y + 1 } else { y }) as i32, m, d)
}

fn civil_epoch_ms(y: i32, m: u32, d: u32, hh: u32, mm: u32, ss: u32) -> i64 {
    (days_from_civil(y, m, d) * 86_400 + hh as i64 * 3_600 + mm as i64 * 60 + ss as i64) * 1_000
}

fn local_offset_ms(ms: i64) -> i64 {
    #[cfg(unix)]
    {
        let secs = ms.div_euclid(1_000);
        let mut tm: libc::tm = unsafe { std::mem::zeroed() };
        let input = secs as libc::time_t;
        let ptr = unsafe { libc::localtime_r(&input, &mut tm) };
        if ptr.is_null() {
            return 0;
        }
        let local_as_utc = civil_epoch_ms(
            (tm.tm_year + 1900) as i32,
            (tm.tm_mon + 1) as u32,
            tm.tm_mday as u32,
            tm.tm_hour as u32,
            tm.tm_min as u32,
            tm.tm_sec as u32,
        );
        local_as_utc - ms.div_euclid(1_000) * 1_000
    }
    #[cfg(not(unix))]
    {
        let _ = ms;
        0
    }
}

fn local_parts(ms: i64) -> (i32, u32, u32, u32, u32) {
    let shifted = ms.saturating_add(local_offset_ms(ms));
    let days = shifted.div_euclid(DAY_MS);
    let rem = shifted.rem_euclid(DAY_MS);
    let (y, m, d) = civil_from_days(days);
    (
        y,
        m,
        d,
        (rem / HOUR_MS) as u32,
        ((rem % HOUR_MS) / MINUTE_MS) as u32,
    )
}

fn local_civil_to_ms(y: i32, m: u32, d: u32, hh: u32, mm: u32) -> i64 {
    let guess = civil_epoch_ms(y, m, d, hh, mm, 0);
    let t1 = guess - local_offset_ms(guess);
    guess - local_offset_ms(t1)
}

fn parse_fixed_digits(bytes: &[u8]) -> Option<u32> {
    if !bytes.is_empty() && bytes.iter().all(|b| b.is_ascii_digit()) {
        Some(
            bytes
                .iter()
                .fold(0u32, |acc, b| acc * 10 + u32::from(b - b'0')),
        )
    } else {
        None
    }
}

fn days_in_month(y: i32, m: u32) -> u32 {
    match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if (y % 4 == 0 && y % 100 != 0) || y % 400 == 0 => 29,
        _ => 28,
    }
}

fn parse_iso_ms(text: &str) -> Option<i64> {
    let b = text.as_bytes();
    if b.len() < 20
        || b.get(4) != Some(&b'-')
        || b.get(7) != Some(&b'-')
        || !matches!(b.get(10), Some(b'T' | b't' | b' '))
        || b.get(13) != Some(&b':')
        || b.get(16) != Some(&b':')
    {
        return None;
    }
    let y = parse_fixed_digits(&b[0..4])? as i32;
    let m = parse_fixed_digits(&b[5..7])?;
    let d = parse_fixed_digits(&b[8..10])?;
    let hh = parse_fixed_digits(&b[11..13])?;
    let mm = parse_fixed_digits(&b[14..16])?;
    let ss = parse_fixed_digits(&b[17..19])?;
    if !(1..=12).contains(&m) || d < 1 || d > days_in_month(y, m) || hh > 23 || mm > 59 || ss > 60 {
        return None;
    }
    let mut pos = 19;
    let mut millis = 0i64;
    if b.get(pos) == Some(&b'.') {
        pos += 1;
        let start = pos;
        while pos < b.len() && b[pos].is_ascii_digit() {
            pos += 1;
        }
        if pos == start {
            return None;
        }
        let mut digits = 0;
        for byte in &b[start..pos.min(start + 3)] {
            millis = millis * 10 + i64::from(byte - b'0');
            digits += 1;
        }
        while digits < 3 {
            millis *= 10;
            digits += 1;
        }
    }
    let offset_ms = match b.get(pos)? {
        b'Z' | b'z' if pos + 1 == b.len() => 0,
        sign @ (b'+' | b'-') if pos + 6 == b.len() && b[pos + 3] == b':' => {
            let oh = parse_fixed_digits(&b[pos + 1..pos + 3])?;
            let om = parse_fixed_digits(&b[pos + 4..pos + 6])?;
            if oh > 23 || om > 59 {
                return None;
            }
            let v = (oh as i64 * 60 + om as i64) * MINUTE_MS;
            if *sign == b'-' { -v } else { v }
        }
        sign @ (b'+' | b'-') if pos + 5 == b.len() => {
            let oh = parse_fixed_digits(&b[pos + 1..pos + 3])?;
            let om = parse_fixed_digits(&b[pos + 3..pos + 5])?;
            if oh > 23 || om > 59 {
                return None;
            }
            let v = (oh as i64 * 60 + om as i64) * MINUTE_MS;
            if *sign == b'-' { -v } else { v }
        }
        _ => return None,
    };
    Some(civil_epoch_ms(y, m, d, hh, mm, ss.min(59)) + millis - offset_ms)
}

fn value_timestamp_ms(v: &Value) -> Option<i64> {
    if let Some(s) = v.as_str() {
        return parse_iso_ms(s);
    }
    let n = v.as_f64()?;
    if !n.is_finite() || n <= 0.0 {
        return None;
    }
    Some(if n < 100_000_000_000.0 {
        (n * 1_000.0) as i64
    } else {
        n as i64
    })
}

fn nonneg_u64(v: &Value) -> u64 {
    if let Some(n) = v.as_u64() {
        n
    } else if let Some(f) = v.as_f64().filter(|f| f.is_finite() && *f >= 0.0) {
        f as u64
    } else {
        0
    }
}

fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() {
        return Some(0);
    }
    if haystack.len() < needle.len() {
        return None;
    }
    let mut skip = [needle.len(); 256];
    for (i, &b) in needle[..needle.len() - 1].iter().enumerate() {
        skip[usize::from(b)] = needle.len() - 1 - i;
    }
    let mut i = 0;
    while i + needle.len() <= haystack.len() {
        if haystack[i + needle.len() - 1] == needle[needle.len() - 1]
            && &haystack[i..i + needle.len()] == needle
        {
            return Some(i);
        }
        i += skip[usize::from(haystack[i + needle.len() - 1])];
    }
    None
}

fn modified_ms(meta: &fs::Metadata) -> Option<i64> {
    meta.modified()
        .ok()?
        .duration_since(UNIX_EPOCH)
        .ok()
        .map(|d| d.as_millis().min(i64::MAX as u128) as i64)
}

fn jsonl_files(root: &Path, min_mtime_ms: i64) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            let path = entry.path();
            if kind.is_dir() {
                stack.push(path);
            } else if kind.is_file()
                && path.extension().is_some_and(|ext| ext == "jsonl")
                && let Ok(meta) = entry.metadata()
                && modified_ms(&meta).is_some_and(|m| m >= min_mtime_ms)
                && meta.len() > 0
            {
                out.push(path);
            }
        }
    }
    out.sort();
    out
}

fn file_stem(path: &Path) -> String {
    path.file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "session".into())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct CodexUsage {
    input: u64,
    cached: u64,
    cache_write: u64,
    output: u64,
    reasoning: u64,
}

impl CodexUsage {
    fn from_value(v: &Value) -> Option<Self> {
        let obj = v.as_object()?;
        let input = obj.get("input_tokens")?.as_u64()?;
        let output = obj.get("output_tokens")?.as_u64()?;
        let cached = obj.get("cached_input_tokens").map(nonneg_u64).unwrap_or(0);
        let cache_write = obj
            .get("cache_write_input_tokens")
            .map(nonneg_u64)
            .unwrap_or(0);
        let reasoning = obj
            .get("reasoning_output_tokens")
            .map(nonneg_u64)
            .unwrap_or(0);
        if cached.saturating_add(cache_write) > input || reasoning > output {
            return None;
        }
        Some(Self {
            input,
            cached,
            cache_write,
            output,
            reasoning,
        })
    }

    fn to_totals(self) -> Totals {
        Totals {
            uncached_input: self.input - self.cached - self.cache_write,
            cached_input: self.cached,
            cache_write: self.cache_write,
            output: self.output,
            reasoning: self.reasoning.min(self.output),
            cache_write_1h: 0,
        }
    }

    fn components(self) -> UsageSig {
        (
            self.input,
            self.cached,
            self.cache_write,
            self.output,
            self.reasoning,
        )
    }

    fn checked_delta(self, prev: Self) -> Option<Self> {
        let delta = Self {
            input: self.input.checked_sub(prev.input)?,
            cached: self.cached.checked_sub(prev.cached)?,
            cache_write: self.cache_write.checked_sub(prev.cache_write)?,
            output: self.output.checked_sub(prev.output)?,
            reasoning: self.reasoning.checked_sub(prev.reasoning)?,
        };
        (delta.cached.saturating_add(delta.cache_write) <= delta.input
            && delta.reasoning <= delta.output)
            .then_some(delta)
    }
}

fn read_window(v: &Value) -> Option<RateWindow> {
    let obj = v.as_object()?;
    let used = obj.get("used_percent")?.as_f64()?;
    let minutes = obj.get("window_minutes")?.as_u64()?;
    if !used.is_finite() || used < 0.0 {
        return None;
    }
    let resets_at_ms = obj
        .get("resets_at")
        .and_then(Value::as_f64)
        .filter(|n| n.is_finite() && *n > 0.0)
        .map(|s| (s * 1_000.0) as i64);
    Some(RateWindow {
        used_percent: used.clamp(0.0, 100.0),
        window_minutes: minutes,
        resets_at_ms,
    })
}

fn rate_limit_snapshot(payload: &Value, ts: i64) -> Option<LimitSnapshot> {
    let rl = payload.get("rate_limits")?.as_object()?;
    if rl.is_empty() {
        return None;
    }
    let primary = rl.get("primary").and_then(read_window);
    let secondary = rl.get("secondary").and_then(read_window);
    if primary.is_none() && secondary.is_none() {
        return None;
    }
    let id = rl
        .get("limit_id")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .unwrap_or("codex")
        .to_owned();
    let credits = rl.get("credits").and_then(Value::as_object).map(|c| {
        json!({
            "hasCredits": c.get("has_credits").and_then(Value::as_bool).unwrap_or(false),
            "unlimited": c.get("unlimited").and_then(Value::as_bool).unwrap_or(false),
            "balance": c.get("balance").and_then(|b| b.as_str().map(str::to_owned).or_else(|| b.as_f64().map(|n| n.to_string()))),
        })
    });
    Some(LimitSnapshot {
        provider: Provider::Codex,
        id,
        name: rl
            .get("limit_name")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
            .map(str::to_owned),
        plan_type: rl
            .get("plan_type")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
            .map(str::to_owned),
        primary,
        secondary,
        credits,
        updated_at_ms: ts,
    })
}

fn merge_limit(into: &mut HashMap<String, LimitSnapshot>, snap: LimitSnapshot) {
    if into
        .get(&snap.id)
        .is_none_or(|existing| snap.updated_at_ms >= existing.updated_at_ms)
    {
        into.insert(snap.id.clone(), snap);
    }
}

fn is_fork_session(payload: &Value) -> bool {
    if payload.get("forked_from_id").is_some_and(Value::is_string) {
        return true;
    }
    payload
        .get("source")
        .and_then(|s| s.get("subagent"))
        .and_then(|s| s.get("thread_spawn"))
        .and_then(|s| s.get("parent_thread_id"))
        .is_some_and(Value::is_string)
}

type UsageSig = (u64, u64, u64, u64, u64);
type LastEmitted = (i64, UsageSig);

struct CodexScanState {
    model: String,
    session_id: String,
    saw_meta: bool,
    suppress_fork: bool,
    fork_anchor_ms: i64,
    prev_cum: Option<CodexUsage>,
    prev_last_sig: Option<UsageSig>,
    last_emitted: Option<LastEmitted>,
}

impl CodexScanState {
    fn new(path: &Path) -> Self {
        Self {
            model: String::new(),
            session_id: file_stem(path),
            saw_meta: false,
            suppress_fork: false,
            fork_anchor_ms: 0,
            prev_cum: None,
            prev_last_sig: None,
            last_emitted: None,
        }
    }

    fn push(&self, u: CodexUsage, ts: i64, out: &mut Vec<Record>) {
        out.push(Record {
            provider: Provider::Codex,
            timestamp_ms: ts,
            model: self.model.clone(),
            session_id: self.session_id.clone(),
            totals: u.to_totals(),
            reported_cost: None,
            dedupe_key: None,
        });
    }

    fn token_count(&mut self, payload: &Value, ts: i64, out: &mut Vec<Record>) {
        let Some(info) = payload.get("info").and_then(Value::as_object) else {
            return;
        };
        let last = info
            .get("last_token_usage")
            .and_then(CodexUsage::from_value);
        let cum = info
            .get("total_token_usage")
            .filter(|v| v.is_object())
            .and_then(CodexUsage::from_value);

        if self.suppress_fork {
            if ts.saturating_sub(self.fork_anchor_ms) < FORK_COPY_MAX_GAP_MS {
                self.fork_anchor_ms = ts;
                if cum.is_some() {
                    self.prev_cum = cum;
                }
                return;
            }
            self.suppress_fork = false;
            self.prev_last_sig = None;
            self.last_emitted = None;
        }

        let Some(last) = last else {
            if cum.is_some() {
                self.prev_cum = cum;
            }
            return;
        };
        if last.input + last.output == 0 {
            self.prev_last_sig = None;
            if cum.is_some() {
                self.prev_cum = cum;
            }
            return;
        }
        if self.model.is_empty() {
            if cum.is_some() {
                self.prev_cum = cum;
            }
            return;
        }

        if let (Some(c), Some(p)) = (cum, self.prev_cum) {
            if c == p {
                return;
            }
            let delta = c.checked_delta(p).filter(|d| d.input + d.output > 0);
            self.prev_cum = Some(c);
            self.prev_last_sig = Some(last.components());
            match delta {
                Some(d) => {
                    self.push(d, ts, out);
                    self.last_emitted = Some((ts, d.components()));
                }
                None => {
                    let sig = last.components();
                    if self.last_emitted != Some((ts, sig)) {
                        self.push(last, ts, out);
                        self.last_emitted = Some((ts, sig));
                    }
                }
            }
            return;
        }

        if cum.is_some() {
            self.prev_cum = cum;
        }
        let sig = last.components();
        if self.prev_last_sig == Some(sig) {
            return;
        }
        self.push(last, ts, out);
        self.prev_last_sig = Some(sig);
        self.last_emitted = Some((ts, sig));
    }
}

fn claude_usage(usage: &Value) -> Totals {
    let output = nonneg_u64(&usage["output_tokens"]);
    let cache_write = nonneg_u64(&usage["cache_creation_input_tokens"]);
    let thinking = usage
        .get("output_tokens_details")
        .and_then(|d| d.get("thinking_tokens"))
        .map(nonneg_u64)
        .unwrap_or(0);
    let one_h = usage
        .get("cache_creation")
        .and_then(|c| c.get("ephemeral_1h_input_tokens"))
        .map(nonneg_u64)
        .unwrap_or(0)
        .min(cache_write);
    Totals {
        uncached_input: nonneg_u64(&usage["input_tokens"]),
        cached_input: nonneg_u64(&usage["cache_read_input_tokens"]),
        cache_write,
        output,
        reasoning: thinking.min(output),
        cache_write_1h: one_h,
    }
}

fn read_file_scan(path: &Path, kind: FileKind, min_ts: i64) -> std::io::Result<CachedScan> {
    let meta = fs::metadata(path)?;
    let mtime_ms = modified_ms(&meta).unwrap_or(0);
    let len = meta.len();
    let file = fs::File::open(path)?;
    let mut reader = BufReader::with_capacity(256 * 1024, file);
    let mut buf = Vec::with_capacity(64 * 1024);
    let mut records = Vec::new();
    let mut limits: HashMap<String, LimitSnapshot> = HashMap::new();
    let mut state = (kind == FileKind::Codex).then(|| CodexScanState::new(path));

    loop {
        buf.clear();
        let n = reader.read_until(b'\n', &mut buf)?;
        if n == 0 {
            break;
        }
        if buf.len() > MAX_LINE_BYTES {
            continue;
        }
        match (kind, &mut state) {
            (FileKind::Codex, Some(st)) => {
                if find_subslice(&buf, b"\"token_count\"").is_none()
                    && find_subslice(&buf, b"\"turn_context\"").is_none()
                    && find_subslice(&buf, b"\"session_meta\"").is_none()
                {
                    continue;
                }
                let Ok(value) = serde_json::from_slice::<Value>(&buf) else {
                    continue;
                };
                let Some(payload_value) = value.get("payload") else {
                    continue;
                };
                let Some(payload) = payload_value.as_object() else {
                    continue;
                };
                match value.get("type").and_then(Value::as_str).unwrap_or("") {
                    "session_meta" if !st.saw_meta => {
                        st.saw_meta = true;
                        if let Some(id) = payload
                            .get("id")
                            .or_else(|| payload.get("session_id"))
                            .and_then(Value::as_str)
                            .filter(|s| !s.is_empty())
                        {
                            st.session_id = id.to_owned();
                        }
                        if let Some(ts) = value.get("timestamp").and_then(value_timestamp_ms)
                            && is_fork_session(payload_value)
                        {
                            st.suppress_fork = true;
                            st.fork_anchor_ms = ts;
                        }
                    }
                    "turn_context" => {
                        if let Some(model) = payload
                            .get("model")
                            .and_then(Value::as_str)
                            .filter(|s| !s.is_empty())
                        {
                            st.model = model.to_owned();
                        }
                    }
                    "event_msg"
                        if payload.get("type").and_then(Value::as_str) == Some("token_count") =>
                    {
                        let Some(ts) = value.get("timestamp").and_then(value_timestamp_ms) else {
                            continue;
                        };
                        if let Some(snap) = rate_limit_snapshot(payload_value, ts) {
                            merge_limit(&mut limits, snap);
                        }
                        st.token_count(payload_value, ts, &mut records);
                    }
                    _ => {}
                }
            }
            (FileKind::Claude, _) => {
                if find_subslice(&buf, b"\"usage\"").is_none() {
                    continue;
                }
                if let Some(rec) = parse_claude_line(&buf, path) {
                    records.push(rec);
                }
            }
            _ => {}
        }
    }
    records.retain(|r| r.timestamp_ms >= min_ts);
    Ok(CachedScan {
        mtime_ms,
        len,
        records,
        limits: limits.into_values().collect(),
    })
}

fn parse_claude_line(line: &[u8], path: &Path) -> Option<Record> {
    let value = serde_json::from_slice::<Value>(line).ok()?;
    if value.get("type").and_then(Value::as_str) != Some("assistant") {
        return None;
    }
    let message = value.get("message")?.as_object()?;
    let usage = message.get("usage")?;
    if !usage.is_object() {
        return None;
    }
    let model = message.get("model").and_then(Value::as_str).unwrap_or("");
    if model.is_empty() || model == "<synthetic>" {
        return None;
    }
    let ts = value.get("timestamp").and_then(value_timestamp_ms)?;
    let totals = claude_usage(usage);
    if totals.total() == 0 {
        return None;
    }
    let msg_id = message
        .get("id")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty());
    let req_id = value
        .get("requestId")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty());
    let dedupe_key = if msg_id.is_some() || req_id.is_some() {
        Some(format!(
            "claude:{}:{}",
            msg_id.unwrap_or(""),
            req_id.unwrap_or("")
        ))
    } else {
        None
    };
    let reported_cost = value
        .get("costUSD")
        .and_then(Value::as_f64)
        .filter(|c| c.is_finite() && *c >= 0.0);
    let session_id = value
        .get("sessionId")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .unwrap_or_else(|| file_stem(path));
    Some(Record {
        provider: Provider::Claude,
        timestamp_ms: ts,
        model: model.to_owned(),
        session_id,
        totals,
        reported_cost,
        dedupe_key,
    })
}

fn open_readonly_db(path: &Path) -> rusqlite::Result<Connection> {
    let db = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    db.busy_timeout(Duration::from_millis(100))?;
    Ok(db)
}

fn scan_opencode_db(path: &Path, min_ts: i64) -> rusqlite::Result<(Vec<Record>, usize)> {
    let db = open_readonly_db(path)?;
    let has_message: bool = db
        .query_row(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'message'",
            [],
            |_| Ok(true),
        )
        .optional()?
        .unwrap_or(false);
    if !has_message {
        return Ok((Vec::new(), 0));
    }
    let session_times = db.query_row(
        "SELECT count(*) = 2 FROM pragma_table_info('session') WHERE name IN ('id', 'time_created')",
        [],
        |row| row.get::<_, bool>(0),
    )?;
    let mut stmt = db.prepare(if session_times {
        "SELECT m.id, m.session_id, m.time_created, m.data FROM message m
         LEFT JOIN session s ON s.id = m.session_id
         WHERE m.time_created >= ?1 AND (s.time_created IS NULL OR m.time_created >= s.time_created)"
    } else {
        "SELECT id, session_id, time_created, data FROM message WHERE time_created >= ?1"
    })?;
    let rows = stmt.query_map([min_ts], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, i64>(2)?,
            row.get::<_, String>(3)?,
        ))
    })?;
    let mut out = Vec::new();
    for row in rows.flatten() {
        let (id, session_id, time_created, data) = row;
        if let Some(rec) = parse_opencode_row(&id, &session_id, time_created, &data) {
            out.push(rec);
        }
    }
    Ok((out, 1))
}

fn parse_opencode_row(id: &str, session_id: &str, time_created: i64, raw: &str) -> Option<Record> {
    let data: Value = serde_json::from_str(raw).ok()?;
    if data.get("role").and_then(Value::as_str) != Some("assistant") {
        return None;
    }
    let tokens = data.get("tokens")?.as_object()?;
    let i = nonneg_u64(&tokens["input"]);
    let o = nonneg_u64(&tokens["output"]);
    let r = nonneg_u64(&tokens["reasoning"]);
    let cache = tokens.get("cache").and_then(Value::as_object);
    let cr = cache.map(|c| nonneg_u64(&c["read"])).unwrap_or(0);
    let cw = cache.map(|c| nonneg_u64(&c["write"])).unwrap_or(0);
    let total = tokens.get("total").map(nonneg_u64);
    let output = if total.is_some_and(|t| {
        t == i
            .saturating_add(o)
            .saturating_add(r)
            .saturating_add(cr)
            .saturating_add(cw)
    }) {
        o.saturating_add(r)
    } else {
        o
    };
    let totals = Totals {
        uncached_input: i,
        cached_input: cr,
        cache_write: cw,
        output,
        reasoning: r.min(output),
        cache_write_1h: 0,
    };
    if totals.total() == 0 {
        return None;
    }
    let model = data.get("modelID").and_then(Value::as_str).unwrap_or("");
    if model.is_empty() {
        return None;
    }
    let ts = data
        .get("time")
        .and_then(|t| t.get("created"))
        .and_then(value_timestamp_ms)
        .unwrap_or_else(|| {
            if time_created > 0 && time_created < 100_000_000_000 {
                time_created * 1_000
            } else {
                time_created
            }
        });
    if ts <= 0 {
        return None;
    }
    let cost = data
        .get("cost")
        .and_then(Value::as_f64)
        .filter(|c| c.is_finite() && *c >= 0.0);
    let provider_id = data.get("providerID").and_then(Value::as_str).unwrap_or("");
    let reported_cost = cost.filter(|c| *c > 0.0);
    let free_hint = cost == Some(0.0) && (provider_id == "opencode" || model.ends_with("-free"));
    let session = if session_id.is_empty() {
        id
    } else {
        session_id
    };
    Some(Record {
        provider: Provider::Opencode,
        timestamp_ms: ts,
        model: model.to_owned(),
        session_id: session.to_owned(),
        totals,
        reported_cost: if free_hint { Some(0.0) } else { reported_cost },
        dedupe_key: Some(format!("opencode:{id}")),
    })
}

#[derive(Debug, Clone, Copy, PartialEq)]
struct Rate {
    input: f64,
    output: f64,
    cache_read: Option<f64>,
    cache_write: f64,
    cache_write_1h: f64,
}

#[derive(Debug, Clone)]
struct ModelRate {
    base: Rate,
    tiers: Vec<(u64, Rate)>,
}

struct RateTable {
    map: HashMap<String, ModelRate>,
    known_models: usize,
    from_document: bool,
}

fn rate_field(entry: &Value, key: &str) -> Option<f64> {
    entry
        .get(key)
        .and_then(Value::as_f64)
        .filter(|n| n.is_finite() && *n >= 0.0)
}

fn text_mode(entry: &Value) -> bool {
    !matches!(
        entry.get("mode").and_then(Value::as_str),
        Some(
            "embedding"
                | "image_generation"
                | "audio_transcription"
                | "audio_speech"
                | "rerank"
                | "moderation"
        )
    )
}

fn base_rate(entry: &Value) -> Option<Rate> {
    if !text_mode(entry) {
        return None;
    }
    let input = rate_field(entry, "input_cost_per_token")?;
    let output = rate_field(entry, "output_cost_per_token")?;
    let cache_write = rate_field(entry, "cache_creation_input_token_cost").unwrap_or(input);
    Some(Rate {
        input,
        output,
        cache_read: rate_field(entry, "cache_read_input_token_cost"),
        cache_write,
        cache_write_1h: rate_field(entry, "cache_creation_input_token_cost_above_1hr")
            .unwrap_or(cache_write),
    })
}

fn tier_rate(entry: &Value, suffix: &str, base: &Rate) -> Option<Rate> {
    let input = rate_field(entry, &format!("input_cost_per_token{suffix}"))?;
    let output = rate_field(entry, &format!("output_cost_per_token{suffix}"))?;
    let scale = |r: f64| {
        if base.input > 0.0 {
            (r / base.input) * input
        } else {
            r
        }
    };
    let cache_write = rate_field(entry, &format!("cache_creation_input_token_cost{suffix}"))
        .unwrap_or_else(|| scale(base.cache_write));
    Some(Rate {
        input,
        output,
        cache_read: rate_field(entry, &format!("cache_read_input_token_cost{suffix}"))
            .or_else(|| base.cache_read.map(scale)),
        cache_write,
        cache_write_1h: rate_field(
            entry,
            &format!("cache_creation_input_token_cost_above_1hr{suffix}"),
        )
        .unwrap_or(cache_write),
    })
}

fn context_tiers(entry: &Value, base: &Rate) -> Vec<(u64, Rate)> {
    let Some(obj) = entry.as_object() else {
        return Vec::new();
    };
    let mut thresholds: BTreeSet<u64> = BTreeSet::new();
    for key in obj.keys() {
        if let Some(rest) = key.strip_prefix("input_cost_per_token_above_")
            && let Some(num) = rest.strip_suffix("k_tokens")
            && let Ok(k) = num.parse::<u64>()
        {
            thresholds.insert(k * 1_000);
        }
    }
    let mut tiers: Vec<(u64, Rate)> = thresholds
        .into_iter()
        .filter_map(|threshold| {
            let k = threshold / 1_000;
            let suffix = format!("_above_{k}k_tokens");
            tier_rate(entry, &suffix, base).map(|rate| (threshold, rate))
        })
        .collect();
    tiers.sort_by_key(|t| std::cmp::Reverse(t.0));
    tiers
}

fn normalize_key(model: &str) -> String {
    let trimmed = model.trim().to_lowercase();
    match trimmed.find('[') {
        Some(idx) => trimmed[..idx].to_owned(),
        None => trimmed,
    }
}

fn bare_name(key: &str) -> &str {
    match key.rfind('/') {
        Some(idx) => &key[idx + 1..],
        None => key,
    }
}

fn is_first_party(key: &str) -> bool {
    const FIRST_PARTY: &[&str] = &[
        "anthropic",
        "deepseek",
        "gemini",
        "meta",
        "minimax",
        "mistral",
        "moonshot",
        "openai",
        "xai",
        "zai",
    ];
    key.find('/')
        .is_some_and(|slash| FIRST_PARTY.contains(&&key[..slash]))
}

const UNPRICEABLE: &[&str] = &[
    "<synthetic>",
    "synthetic",
    "opus",
    "sonnet",
    "haiku",
    "fable",
];

fn with_bare_aliases(map: &mut HashMap<String, ModelRate>) {
    let mut keys: Vec<&String> = map.keys().collect();
    keys.sort();
    let mut candidates: HashMap<String, (ModelRate, bool)> = HashMap::new();
    for key in keys {
        let Some(slash) = key.find('/') else { continue };
        let alias = &key[slash + 1..];
        if alias.is_empty() || map.contains_key(alias) {
            continue;
        }
        let Some(rate) = map.get(key).cloned() else {
            continue;
        };
        let first = is_first_party(key);
        match candidates.get(alias) {
            None => {
                candidates.insert(alias.to_owned(), (rate, first));
            }
            Some((_, held_first)) if first && !*held_first => {
                candidates.insert(alias.to_owned(), (rate, first));
            }
            _ => {}
        }
    }
    for (alias, (rate, _)) in candidates {
        map.entry(alias).or_insert(rate);
    }
}

const FALLBACK_RATES: &[(&str, f64, f64, f64, f64)] = &[
    ("gpt-5", 1.25, 10.0, 0.125, 1.25),
    ("gpt-5.1", 1.25, 10.0, 0.125, 1.25),
    ("gpt-5.2", 1.75, 14.0, 0.175, 1.75),
    ("gpt-5.3-codex", 1.75, 14.0, 0.175, 1.75),
    ("gpt-5-codex", 1.25, 10.0, 0.125, 1.25),
    ("gpt-4.1", 2.0, 8.0, 0.5, 2.0),
    ("gpt-4o", 2.5, 10.0, 1.25, 2.5),
    ("o3", 2.0, 8.0, 0.5, 2.0),
    ("o4-mini", 1.1, 4.4, 0.275, 1.1),
    ("claude-sonnet-4-5", 3.0, 15.0, 0.3, 3.75),
    ("claude-sonnet-4", 3.0, 15.0, 0.3, 3.75),
    ("claude-3-7-sonnet", 3.0, 15.0, 0.3, 3.75),
    ("claude-3-5-sonnet", 3.0, 15.0, 0.3, 3.75),
    ("claude-opus-4-5", 5.0, 25.0, 0.5, 6.25),
    ("claude-opus-4", 15.0, 75.0, 1.5, 18.75),
    ("claude-haiku-4-5", 1.0, 5.0, 0.1, 1.25),
    ("claude-3-5-haiku", 0.8, 4.0, 0.08, 1.0),
];

struct CachedRateTable {
    document: String,
    table: Arc<RateTable>,
}

fn rate_table_for(document: &str, use_cache: bool) -> Arc<RateTable> {
    static CACHE: OnceLock<Mutex<Option<CachedRateTable>>> = OnceLock::new();
    let slot = CACHE.get_or_init(|| Mutex::new(None));
    if use_cache
        && let Ok(guard) = slot.lock()
        && let Some(entry) = guard.as_ref()
        && entry.document == document
    {
        return Arc::clone(&entry.table);
    }
    let table = Arc::new(parse_rate_table(document));
    if use_cache && let Ok(mut guard) = slot.lock() {
        *guard = Some(CachedRateTable {
            document: document.to_owned(),
            table: Arc::clone(&table),
        });
    }
    table
}

fn parse_rate_table(document: &str) -> RateTable {
    let parsed: Option<Value> = serde_json::from_str(document).ok();
    let obj = parsed.as_ref().and_then(Value::as_object);
    let mut map: HashMap<String, ModelRate> = HashMap::new();
    let mut alias_targets: HashMap<String, String> = HashMap::new();
    if let Some(obj) = obj {
        let mut keys: Vec<&String> = obj.keys().collect();
        keys.sort();
        for key in keys {
            let norm = normalize_key(key);
            if norm.is_empty() {
                continue;
            }
            let Some(entry) = obj.get(key) else { continue };
            if let Some(base) = base_rate(entry) {
                let tiers = context_tiers(entry, &base);
                map.insert(norm, ModelRate { base, tiers });
            } else if let Some(target) = entry.get("alias_of").and_then(Value::as_str) {
                alias_targets.insert(norm, normalize_key(target));
            }
        }
    }
    with_bare_aliases(&mut map);
    let mut alias_keys: Vec<&String> = alias_targets.keys().collect();
    alias_keys.sort();
    for key in alias_keys {
        if map.contains_key(key) {
            continue;
        }
        let mut next = alias_targets.get(key).cloned();
        for _ in 0..=alias_targets.len() {
            let Some(cur) = next else { break };
            if let Some(rate) = map.get(&cur).cloned() {
                map.insert(key.clone(), rate);
                break;
            }
            next = alias_targets.get(&cur).cloned();
        }
    }
    for (name, input, output, cr, cw) in FALLBACK_RATES {
        let input = input / 1_000_000.0;
        map.entry((*name).to_owned()).or_insert(ModelRate {
            base: Rate {
                input,
                output: output / 1_000_000.0,
                cache_read: Some(cr / 1_000_000.0),
                cache_write: cw / 1_000_000.0,
                cache_write_1h: (cw / 1_000_000.0) * 1.6,
            },
            tiers: Vec::new(),
        });
    }
    with_bare_aliases(&mut map);
    let known_models = map.len();
    RateTable {
        map,
        known_models,
        from_document: obj.is_some_and(|o| !o.is_empty()),
    }
}

fn strip_date_suffix(key: &str) -> Option<&str> {
    let bytes = key.as_bytes();
    if bytes.len() > 9 {
        let tail = &bytes[bytes.len() - 9..];
        if tail[0] == b'-' && tail[1..].iter().all(|b| b.is_ascii_digit()) {
            return key.get(..bytes.len() - 9);
        }
    }
    if bytes.len() > 11 {
        let tail = &bytes[bytes.len() - 11..];
        if tail[0] == b'-' && tail[5] == b'-' && tail[8] == b'-' {
            let digits = |s: &[u8]| s.iter().all(|b| b.is_ascii_digit());
            if digits(&tail[1..5]) && digits(&tail[6..8]) && digits(&tail[9..11]) {
                return key.get(..bytes.len() - 11);
            }
        }
    }
    None
}

fn lookup_rate<'a>(table: &'a RateTable, model: &str) -> Option<&'a ModelRate> {
    let key = normalize_key(model);
    let bare = bare_name(&key);
    if UNPRICEABLE.contains(&bare) || bare.is_empty() {
        return None;
    }
    let mut candidates = vec![key.clone(), bare.to_owned()];
    if let Some(stripped) = strip_date_suffix(&key) {
        candidates.push(stripped.to_owned());
    }
    if let Some(stripped) = strip_date_suffix(bare) {
        candidates.push(stripped.to_owned());
    }
    for candidate in candidates {
        if UNPRICEABLE.contains(&bare_name(&candidate)) {
            continue;
        }
        if let Some(rate) = table.map.get(&candidate) {
            return Some(rate);
        }
    }
    None
}

fn effective_rate(model: &ModelRate, prompt_tokens: u64) -> Rate {
    model
        .tiers
        .iter()
        .find(|(threshold, _)| prompt_tokens > *threshold)
        .map(|(_, r)| *r)
        .unwrap_or(model.base)
}

#[derive(Debug)]
struct Priced {
    cost: f64,
    cat_input: f64,
    cat_cache_read: f64,
    cat_cache_write: f64,
    cat_output: f64,
    cache_savings: f64,
    savings_known: bool,
    unpriced: bool,
}

fn cost_by_cat(totals: &Totals, r: Rate) -> (f64, f64, f64, f64) {
    let one_h = totals.cache_write_1h.min(totals.cache_write);
    let input = totals.uncached_input as f64 * r.input;
    let cache_read = totals.cached_input as f64 * r.cache_read.unwrap_or(r.input);
    let cache_write =
        (totals.cache_write - one_h) as f64 * r.cache_write + one_h as f64 * r.cache_write_1h;
    let output = totals.output as f64 * r.output;
    (input, cache_read, cache_write, output)
}

#[cfg(test)]
fn price_record(table: &RateTable, record: &Record) -> Priced {
    price_with_rate(lookup_rate(table, &record.model), record)
}

fn price_with_rate(mr_opt: Option<&ModelRate>, record: &Record) -> Priced {
    let reported = record.reported_cost.filter(|c| c.is_finite() && *c >= 0.0);
    if let Some(mr) = mr_opt {
        let r = effective_rate(mr, record.totals.prompt());
        let (ci, ccr, ccw, co) = cost_by_cat(&record.totals, r);
        let list_cost = ci + ccr + ccw + co;
        let savings = r
            .cache_read
            .map(|cr| record.totals.cached_input as f64 * (r.input - cr));
        if list_cost > 0.0 {
            if let Some(rc) = reported {
                let k = rc / list_cost;
                return Priced {
                    cost: rc,
                    cat_input: ci * k,
                    cat_cache_read: ccr * k,
                    cat_cache_write: ccw * k,
                    cat_output: co * k,
                    cache_savings: savings.unwrap_or(0.0),
                    savings_known: savings.is_some(),
                    unpriced: false,
                };
            }
            return Priced {
                cost: list_cost,
                cat_input: ci,
                cat_cache_read: ccr,
                cat_cache_write: ccw,
                cat_output: co,
                cache_savings: savings.unwrap_or(0.0),
                savings_known: savings.is_some(),
                unpriced: false,
            };
        }
        if let Some(rc) = reported {
            return Priced {
                cost: rc,
                cat_input: 0.0,
                cat_cache_read: 0.0,
                cat_cache_write: 0.0,
                cat_output: 0.0,
                cache_savings: savings.unwrap_or(0.0),
                savings_known: savings.is_some(),
                unpriced: false,
            };
        }
        return Priced {
            cost: 0.0,
            cat_input: 0.0,
            cat_cache_read: 0.0,
            cat_cache_write: 0.0,
            cat_output: 0.0,
            cache_savings: savings.unwrap_or(0.0),
            savings_known: savings.is_some(),
            unpriced: false,
        };
    }
    if let Some(rc) = reported {
        return Priced {
            cost: rc,
            cat_input: 0.0,
            cat_cache_read: 0.0,
            cat_cache_write: 0.0,
            cat_output: 0.0,
            cache_savings: 0.0,
            savings_known: false,
            unpriced: false,
        };
    }
    Priced {
        cost: 0.0,
        cat_input: 0.0,
        cat_cache_read: 0.0,
        cat_cache_write: 0.0,
        cat_output: 0.0,
        cache_savings: 0.0,
        savings_known: false,
        unpriced: true,
    }
}

struct ScanRoots {
    agent_dir: Option<PathBuf>,
    codex_dirs: Vec<PathBuf>,
    claude_dirs: Vec<PathBuf>,
    opencode_dbs: Vec<PathBuf>,
}

fn default_roots() -> ScanRoots {
    let home = env::home_dir();
    let absolute_env = |name: &str| {
        env::var_os(name)
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
    };
    let mut codex_dirs = Vec::new();
    let codex_home = absolute_env("CODEX_HOME").or_else(|| home.as_ref().map(|h| h.join(".codex")));
    if let Some(base) = codex_home {
        codex_dirs.push(base.join("sessions"));
        codex_dirs.push(base.join("archived_sessions"));
    }
    let mut claude_dirs = Vec::new();
    let claude_home =
        absolute_env("CLAUDE_CONFIG_DIR").or_else(|| home.as_ref().map(|h| h.join(".claude")));
    if let Some(base) = claude_home {
        claude_dirs.push(base.join("projects"));
    }
    let mut opencode_dbs = Vec::new();
    if let Some(db) = absolute_env("OPENCODE_DB") {
        opencode_dbs.push(db);
    }
    if let Ok(data_dir) = crate::store::data_directory() {
        opencode_dbs.push(data_dir.join("opencode").join(KAVO_OPENCODE_DB));
    }
    let xdg =
        absolute_env("XDG_DATA_HOME").or_else(|| home.as_ref().map(|h| h.join(".local/share")));
    if let Some(xdg) = xdg {
        opencode_dbs.push(xdg.join("opencode").join("opencode.db"));
    }
    ScanRoots {
        agent_dir: crate::store::data_directory().ok(),
        codex_dirs,
        claude_dirs,
        opencode_dbs,
    }
}

fn cached_file_scan(
    path: &Path,
    kind: FileKind,
    cache_since: i64,
    use_cache: bool,
    seen: &mut HashSet<String>,
) -> Option<Arc<CachedScan>> {
    let key = path.to_string_lossy().into_owned();
    seen.insert(key.clone());
    let meta = fs::metadata(path).ok()?;
    let mtime_ms = modified_ms(&meta).unwrap_or(0);
    let len = meta.len();
    if use_cache
        && let Ok(map) = scan_cache().lock()
        && let Some(entry) = map.get(&key)
        && entry.mtime_ms == mtime_ms
        && entry.len == len
    {
        return Some(Arc::clone(entry));
    }
    let mut scan = read_file_scan(path, kind, cache_since).ok()?;
    scan.mtime_ms = mtime_ms;
    scan.len = len;
    let arc = Arc::new(scan);
    if use_cache && let Ok(mut map) = scan_cache().lock() {
        map.insert(key, Arc::clone(&arc));
    }
    Some(arc)
}

struct Period {
    key: String,
    start_ms: i64,
}

fn build_periods(days: u32, now_ms: i64) -> (Vec<Period>, bool) {
    if days == 1 {
        let mut periods: Vec<Period> = Vec::new();
        for back in (0..24i64).rev() {
            let (y, m, d, hh, _) = local_parts(now_ms - back * HOUR_MS);
            let key = format!("{y:04}-{m:02}-{d:02}T{hh:02}");
            if periods.last().is_some_and(|p: &Period| p.key == key) {
                continue;
            }
            let start_ms = local_civil_to_ms(y, m, d, hh, 0);
            periods.push(Period { key, start_ms });
        }
        (periods, true)
    } else {
        let count = i64::from(days.max(1));
        let (y, m, d, _, _) = local_parts(now_ms);
        let today = days_from_civil(y, m, d);
        let mut periods = Vec::new();
        for back in (0..count).rev() {
            let (py, pm, pd) = civil_from_days(today - back);
            periods.push(Period {
                key: format!("{py:04}-{pm:02}-{pd:02}"),
                start_ms: local_civil_to_ms(py, pm, pd, 0, 0),
            });
        }
        (periods, false)
    }
}

fn dedupe_records(records: Vec<Record>) -> Vec<Record> {
    let mut unkeyed = Vec::new();
    let mut keyed: HashMap<String, Record> = HashMap::new();
    for record in records {
        if let Some(key) = &record.dedupe_key {
            if let Some(held) = keyed.get_mut(key) {
                held.totals = held.totals.max_with(&record.totals);
                held.timestamp_ms = held.timestamp_ms.min(record.timestamp_ms);
                held.reported_cost = match (held.reported_cost, record.reported_cost) {
                    (Some(a), Some(b)) => Some(a.max(b)),
                    (a, b) => a.or(b),
                };
            } else {
                keyed.insert(key.clone(), record);
            }
        } else {
            unkeyed.push(record);
        }
    }
    let mut out = unkeyed;
    let mut keyed_list: Vec<Record> = keyed.into_values().collect();
    keyed_list.sort_by(|a, b| {
        a.timestamp_ms
            .cmp(&b.timestamp_ms)
            .then_with(|| a.dedupe_key.cmp(&b.dedupe_key))
    });
    out.extend(keyed_list);
    out.sort_by_key(|r| r.timestamp_ms);
    out
}

#[derive(Default)]
struct BucketAcc {
    totals: Totals,
    cost_usd: f64,
    cat_input: f64,
    cat_cache_read: f64,
    cat_cache_write: f64,
    cat_output: f64,
    cache_savings_usd: f64,
    priced_cached_input: u64,
    records: u64,
    unpriced_records: u64,
    unpriced_tokens: u64,
    sessions: BTreeSet<u32>,
}

fn window_number(v: &RateWindow) -> Value {
    json!({
        "usedPercent": v.used_percent,
        "windowMinutes": v.window_minutes,
        "resetsAtMs": v.resets_at_ms,
    })
}

fn limit_json(snap: &LimitSnapshot) -> Value {
    json!({
        "provider": snap.provider.as_str(),
        "id": snap.id,
        "name": snap.name,
        "planType": snap.plan_type,
        "primary": snap.primary.as_ref().map(window_number),
        "secondary": snap.secondary.as_ref().map(window_number),
        "credits": snap.credits,
        "updatedAtMs": snap.updated_at_ms,
    })
}

fn build_summary(
    days: u32,
    pricing_document: &str,
    roots: &ScanRoots,
    now_ms: i64,
    use_cache: bool,
) -> Value {
    let table = rate_table_for(pricing_document, use_cache);
    let (periods, hourly) = build_periods(days, now_ms);
    let since_ms = periods.first().map(|p| p.start_ms).unwrap_or(now_ms);
    let until_ms = now_ms;
    let min_mtime = since_ms - MTIME_SLACK_MS;
    let mut limits: HashMap<String, LimitSnapshot> = HashMap::new();
    let mut seen_paths: HashSet<String> = HashSet::new();
    let mut held_scans: Vec<Arc<CachedScan>> = Vec::new();

    let mut codex_files = 0usize;
    let mut codex_errors = 0usize;
    let mut codex_roots_seen = false;
    for dir in &roots.codex_dirs {
        if dir.is_dir() {
            codex_roots_seen = true;
        }
        for path in jsonl_files(dir, min_mtime) {
            codex_files += 1;
            match cached_file_scan(
                &path,
                FileKind::Codex,
                now_ms - MAX_CACHED_AGE_MS,
                use_cache,
                &mut seen_paths,
            ) {
                Some(scan) => held_scans.push(scan),
                None => codex_errors += 1,
            }
        }
    }

    let mut claude_files = 0usize;
    let mut claude_errors = 0usize;
    let mut claude_roots_seen = false;
    for dir in &roots.claude_dirs {
        if dir.is_dir() {
            claude_roots_seen = true;
        }
        for path in jsonl_files(dir, min_mtime) {
            claude_files += 1;
            match cached_file_scan(
                &path,
                FileKind::Claude,
                now_ms - MAX_CACHED_AGE_MS,
                use_cache,
                &mut seen_paths,
            ) {
                Some(scan) => held_scans.push(scan),
                None => claude_errors += 1,
            }
        }
    }

    if use_cache && let Ok(mut map) = scan_cache().lock() {
        map.retain(|key, _| seen_paths.contains(key));
    }

    let mut opencode_dbs_scanned = 0usize;
    let mut opencode_errors = 0usize;
    let mut opencode_paths_seen = false;
    let mut seen_dbs: HashSet<PathBuf> = HashSet::new();
    let mut opencode_records: Vec<Record> = Vec::new();
    for db_path in &roots.opencode_dbs {
        if !db_path.is_file() {
            continue;
        }
        opencode_paths_seen = true;
        let canonical = db_path.canonicalize().unwrap_or_else(|_| db_path.clone());
        if !seen_dbs.insert(canonical) {
            continue;
        }
        opencode_dbs_scanned += 1;
        match scan_opencode_db(db_path, since_ms) {
            Ok((rows, _)) => opencode_records.extend(rows),
            Err(_) => opencode_errors += 1,
        }
    }

    let mut window_records: Vec<Record> = held_scans
        .iter()
        .flat_map(|s| s.records.iter())
        .filter(|r| r.timestamp_ms >= since_ms && r.timestamp_ms <= until_ms)
        .cloned()
        .collect();
    window_records.extend(
        opencode_records
            .into_iter()
            .filter(|r| r.timestamp_ms >= since_ms && r.timestamp_ms <= until_ms),
    );
    let agent_status = roots
        .agent_dir
        .as_ref()
        .filter(|dir| dir.join("agent-usage-v1.sqlite3").exists())
        .map(|dir| agents::scan(dir, since_ms, until_ms, &mut window_records));
    for scan in &held_scans {
        for snap in &scan.limits {
            merge_limit(&mut limits, snap.clone());
        }
    }

    let period_index: HashMap<&str, usize> = periods
        .iter()
        .enumerate()
        .map(|(i, p)| (p.key.as_str(), i))
        .collect();

    let mut records = dedupe_records(window_records);
    records.sort_by_key(|r| r.timestamp_ms);

    let mut session_ids: HashMap<(Provider, String), u32> = HashMap::new();
    let mut buckets: BTreeMap<(usize, Provider, String), BucketAcc> = BTreeMap::new();
    let mut rate_memo: HashMap<&str, Option<&ModelRate>> = HashMap::new();

    for record in &records {
        let local_key = if hourly {
            let (y, m, d, hh, _) = local_parts(record.timestamp_ms);
            format!("{y:04}-{m:02}-{d:02}T{hh:02}")
        } else {
            let (y, m, d, _, _) = local_parts(record.timestamp_ms);
            format!("{y:04}-{m:02}-{d:02}")
        };
        let Some(&idx) = period_index.get(local_key.as_str()) else {
            continue;
        };
        let next_session = session_ids.len() as u32;
        let session_num = *session_ids
            .entry((record.provider, record.session_id.clone()))
            .or_insert(next_session);
        let mr = *rate_memo
            .entry(record.model.as_str())
            .or_insert_with(|| lookup_rate(&table, &record.model));
        let p = price_with_rate(mr, record);
        let t = &record.totals;
        let b = buckets
            .entry((idx, record.provider, record.model.clone()))
            .or_default();
        b.totals = Totals {
            uncached_input: b.totals.uncached_input.saturating_add(t.uncached_input),
            cached_input: b.totals.cached_input.saturating_add(t.cached_input),
            cache_write: b.totals.cache_write.saturating_add(t.cache_write),
            output: b.totals.output.saturating_add(t.output),
            reasoning: b.totals.reasoning.saturating_add(t.reasoning),
            cache_write_1h: b.totals.cache_write_1h.saturating_add(t.cache_write_1h),
        };
        b.cost_usd += p.cost;
        b.cat_input += p.cat_input;
        b.cat_cache_read += p.cat_cache_read;
        b.cat_cache_write += p.cat_cache_write;
        b.cat_output += p.cat_output;
        b.cache_savings_usd += p.cache_savings;
        if p.savings_known {
            b.priced_cached_input = b.priced_cached_input.saturating_add(t.cached_input);
        }
        b.records += 1;
        if p.unpriced {
            b.unpriced_records += 1;
            b.unpriced_tokens = b.unpriced_tokens.saturating_add(t.total());
        }
        b.sessions.insert(session_num);
    }

    let bucket_json: Vec<Value> = buckets
        .into_iter()
        .map(|((idx, provider, model), b)| {
            let t = b.totals;
            json!({
                "period": periods[idx].key,
                "provider": provider.as_str(),
                "model": model,
                "uncachedInput": t.uncached_input,
                "cachedInput": t.cached_input,
                "cacheWrite": t.cache_write,
                "output": t.output,
                "reasoning": t.reasoning,
                "total": t.total(),
                "costUsd": b.cost_usd,
                "catInput": b.cat_input,
                "catCacheRead": b.cat_cache_read,
                "catCacheWrite": b.cat_cache_write,
                "catOutput": b.cat_output,
                "cacheSavingsUsd": b.cache_savings_usd,
                "pricedCachedInput": b.priced_cached_input,
                "records": b.records,
                "unpricedRecords": b.unpriced_records,
                "unpricedTokens": b.unpriced_tokens,
                "sessions": b.sessions.into_iter().collect::<Vec<u32>>(),
            })
        })
        .collect();

    let mut limit_list: Vec<LimitSnapshot> = limits.into_values().collect();
    limit_list.sort_by(|a, b| a.provider.cmp(&b.provider).then_with(|| a.id.cmp(&b.id)));
    let limits_json: Vec<Value> = limit_list.iter().map(limit_json).collect();

    let period_json: Vec<Value> = periods
        .iter()
        .map(|p| json!({ "key": p.key, "startMs": p.start_ms }))
        .collect();

    let source_status = |seen: bool, errors: usize| {
        if errors > 0 {
            "partial"
        } else if seen {
            "ok"
        } else {
            "missing"
        }
    };
    let mut sources = json!([
        {
            "provider": "codex",
            "status": source_status(codex_roots_seen, codex_errors),
            "scannedFiles": codex_files,
        },
        {
            "provider": "claude",
            "status": source_status(claude_roots_seen, claude_errors),
            "scannedFiles": claude_files,
        },
        {
            "provider": "opencode",
            "status": source_status(opencode_paths_seen || opencode_dbs_scanned > 0, opencode_errors),
            "scannedFiles": opencode_dbs_scanned,
        }
    ]);

    if let Some(status) = agent_status
        && let Some(rows) = sources.as_array_mut()
    {
        for h in crate::agents::EXTRA {
            if status.is_err() || records.iter().any(|r| r.provider == Provider::Agent(h)) {
                rows.push(json!({"provider":h.id(),"status":if status.is_ok(){"ok"}else{"partial"},"scannedFiles":1}));
            }
        }
    }
    json!({
        "nowMs": now_ms,
        "days": days,
        "resolution": if hourly { "hour" } else { "day" },
        "periods": period_json,
        "buckets": bucket_json,
        "sources": sources,
        "limits": limits_json,
        "pricing": {
            "knownModels": table.known_models,
            "source": if table.from_document { "litellm" } else { "builtin" },
        }
    })
}

fn pricing_cache_path() -> Result<PathBuf, String> {
    crate::store::data_directory().map(|d| d.join(PRICING_CACHE_FILE))
}

#[module]
pub struct Usage;

#[module]
impl Usage {
    pub async fn summary(days: u32, pricing: String) -> Result<String, String> {
        if !matches!(days, 1 | 7 | 30 | 90) {
            return Err("无效的用量时间范围".into());
        }
        blocking(move || {
            let isolated = crate::isolation::active() && !crate::store::LocalStore::is_test_store();
            let roots = if isolated {
                ScanRoots {
                    agent_dir: None,
                    codex_dirs: Vec::new(),
                    claude_dirs: Vec::new(),
                    opencode_dbs: Vec::new(),
                }
            } else {
                default_roots()
            };
            let value = build_summary(days, &pricing, &roots, now_ms(), true);
            Ok(value.to_string())
        })
        .await
        .map_err(|_| "用量统计中断".to_owned())?
    }

    pub async fn pricing_cache() -> Result<String, String> {
        blocking(move || {
            let path = pricing_cache_path()?;
            let meta = match fs::metadata(&path) {
                Ok(meta) => meta,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(String::new()),
                Err(e) => return Err(format!("读取价格缓存失败：{e}")),
            };
            if meta.len() > MAX_PRICING_BYTES as u64 {
                return Ok(String::new());
            }
            fs::read_to_string(&path).map_err(|e| format!("读取价格缓存失败：{e}"))
        })
        .await
        .map_err(|_| "读取价格缓存中断".to_owned())?
    }

    pub async fn save_pricing(document: String) -> Result<(), String> {
        if document.len() > MAX_PRICING_BYTES {
            return Err("价格数据过大".into());
        }
        let is_object = serde_json::from_str::<Value>(&document)
            .ok()
            .is_some_and(|v| v.is_object());
        if !is_object {
            return Err("价格数据格式无效".into());
        }
        blocking(move || {
            use std::sync::atomic::{AtomicU64, Ordering};
            static NEXT: AtomicU64 = AtomicU64::new(0);
            let path = pricing_cache_path()?;
            let dir = path.parent().ok_or_else(|| "价格缓存路径无效".to_owned())?;
            let mut builder = fs::DirBuilder::new();
            builder.recursive(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::DirBuilderExt;
                builder.mode(0o700);
            }
            builder
                .create(dir)
                .map_err(|e| format!("创建缓存目录失败：{e}"))?;
            let payload = json!({ "fetchedAt": now_ms(), "document": document }).to_string();
            let tmp = dir.join(format!(
                ".{PRICING_CACHE_FILE}.{}.{}.tmp",
                std::process::id(),
                NEXT.fetch_add(1, Ordering::Relaxed)
            ));
            let write_result = (|| {
                let mut opts = fs::OpenOptions::new();
                opts.write(true).create_new(true);
                #[cfg(unix)]
                {
                    use std::os::unix::fs::OpenOptionsExt;
                    opts.mode(0o600);
                }
                let mut file = opts
                    .open(&tmp)
                    .map_err(|e| format!("写入价格缓存失败：{e}"))?;
                file.write_all(payload.as_bytes())
                    .map_err(|e| format!("写入价格缓存失败：{e}"))?;
                fs::rename(&tmp, &path).map_err(|e| format!("保存价格缓存失败：{e}"))
            })();
            if write_result.is_err() {
                let _ = fs::remove_file(&tmp);
            }
            write_result
        })
        .await
        .map_err(|_| "保存价格缓存中断".to_owned())?
    }
}
