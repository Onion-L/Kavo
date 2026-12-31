use super::*;
use crate::store::{self, Transaction};
use regex_syntax::hir::{ClassUnicode, ClassUnicodeRange};
use rusqlite::{Connection, OptionalExtension, params};
use serde::de::DeserializeOwned;

const PAGE: usize = 20;
const TURN_INDEXES: &str =
    "CREATE UNIQUE INDEX IF NOT EXISTS turn_keys ON turns(session,json_extract(payload,'$.key'));
     CREATE INDEX IF NOT EXISTS turn_history ON turns(
        session,ordinal,json_extract(payload,'$.bindingId'),json_extract(payload,'$.turnId'),
        json_extract(payload,'$.status'),item_count
     )";

pub(in crate::store) fn create(tx: &Transaction<'_>) -> StoreResult<()> {
    tx.execute_batch(
        "CREATE TABLE sessions (
            id TEXT PRIMARY KEY, position INTEGER NOT NULL, payload TEXT NOT NULL,
            turn_count INTEGER NOT NULL, last_status TEXT, last_key TEXT
        );
        CREATE INDEX session_order ON sessions(position);
        CREATE TABLE turns (
            session TEXT NOT NULL, ordinal INTEGER NOT NULL, payload TEXT NOT NULL,
            item_count INTEGER NOT NULL, PRIMARY KEY(session,ordinal)
        ) WITHOUT ROWID;
        CREATE TABLE messages (
            session TEXT NOT NULL, turn INTEGER NOT NULL, ordinal INTEGER NOT NULL,
            payload TEXT NOT NULL, PRIMARY KEY(session,turn,ordinal)
        ) WITHOUT ROWID;
        CREATE TABLE turn_files (
            session TEXT NOT NULL, attachment TEXT NOT NULL,
            PRIMARY KEY(session,attachment)
        ) WITHOUT ROWID;
        CREATE INDEX turn_attachment ON turn_files(attachment);",
    )?;
    tx.execute_batch(TURN_INDEXES)?;
    Ok(())
}

fn encode(value: &impl Serialize) -> StoreResult<String> {
    serde_json::to_string(value).map_err(|_| StoreError::Invalid)
}

fn decode<T: DeserializeOwned>(raw: &str) -> StoreResult<T> {
    serde_json::from_str(raw).map_err(|_| StoreError::Incompatible)
}

fn payload<'a>(row: &'a rusqlite::Row<'_>, column: usize) -> StoreResult<&'a str> {
    row.get_ref(column)?
        .as_str()
        .map_err(|_| StoreError::Incompatible)
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Header {
    count: usize,
    base: Snapshot,
}

fn header(tx: &Transaction<'_>) -> StoreResult<Option<Header>> {
    let raw = store::snapshot(tx)?;
    let Some(raw) = raw else {
        if tx.prepare("SELECT 1 FROM sessions LIMIT 1")?.exists([])? {
            return Err(StoreError::Incompatible);
        }
        return Ok(None);
    };
    let h: Header = decode(&raw)?;
    if !h.base.sessions.is_empty()
        || h.base.delete_session.is_some()
        || h.base.rewind.is_some()
        || h.base.move_session.is_some()
        || h.base.fresh_session.is_some()
    {
        return Err(StoreError::Incompatible);
    }
    Ok(Some(h))
}

fn read_items(
    messages: &mut rusqlite::Rows<'_>,
    index: i64,
    count: u32,
    items: &mut Vec<Item>,
    parse: impl Fn(&str) -> StoreResult<Item>,
) -> StoreResult<()> {
    for i in 0..count {
        let item = messages.next()?.ok_or(StoreError::Incompatible)?;
        if item.get::<_, i64>(0)? != index || item.get::<_, u32>(1)? != i {
            return Err(StoreError::Incompatible);
        }
        items.push(parse(payload(item, 2)?)?);
    }
    Ok(())
}

struct TurnReader<'db> {
    turns: rusqlite::Statement<'db>,
    items: rusqlite::Statement<'db>,
}

impl<'db> TurnReader<'db> {
    fn new(db: &'db Connection) -> StoreResult<Self> {
        let turns = db.prepare(
            "SELECT ordinal, payload, item_count FROM turns
             WHERE session=?1 AND ordinal>=?2 AND ordinal<?3 ORDER BY ordinal",
        )?;
        let items = db.prepare(
            "SELECT turn, ordinal, payload FROM messages
             WHERE session=?1 AND turn>=?2 AND turn<?3 ORDER BY turn,ordinal",
        )?;
        Ok(Self { turns, items })
    }

    fn read(&mut self, id: &str, first: usize, end: usize) -> StoreResult<Vec<Turn>> {
        if first > end {
            return Err(StoreError::Incompatible);
        }
        let mut rows = self.turns.query(params![id, first as i64, end as i64])?;
        let mut messages = self.items.query(params![id, first as i64, end as i64])?;
        let mut result = Vec::with_capacity((end - first).min(1024));
        while let Some(row) = rows.next()? {
            let index = row.get::<_, i64>(0)?;
            let mut turn: Turn = decode(payload(row, 1)?)?;
            let count = row.get::<_, u32>(2)?;
            if index != (first + result.len()) as i64 || !turn.items.is_empty() {
                return Err(StoreError::Incompatible);
            }
            read_items(&mut messages, index, count, &mut turn.items, decode)?;
            result.push(turn);
        }
        if result.len() != end - first || messages.next()?.is_some() {
            return Err(StoreError::Incompatible);
        }
        Ok(result)
    }
}

pub(super) fn prior_turns(
    tx: &Transaction<'_>,
    session: &Session,
    binding: &str,
    history: receipts::DispatchHistory,
) -> StoreResult<receipts::PriorTurns> {
    let end = session.turn_offset as i64;
    let mut turns = tx.prepare(
        "SELECT ordinal, json_extract(payload,'$.bindingId'), json_extract(payload,'$.turnId'),
                json_extract(payload,'$.status'), item_count
         FROM turns INDEXED BY turn_history WHERE session=?1 AND ordinal<?2 ORDER BY ordinal",
    )?;
    let mut rows = turns.query((&session.id, end))?;
    let mut messages = tx.prepare(
        "SELECT turn, ordinal, payload FROM messages
         WHERE session=?1 AND turn<?2 ORDER BY turn,ordinal",
    )?;
    let mut messages = if matches!(history, receipts::DispatchHistory::Replies) {
        Some(messages.query((&session.id, end))?)
    } else {
        None
    };
    let mut prior = receipts::PriorTurns::with_capacity(session.turn_offset.min(16_384));
    let mut items = Vec::new();
    for index in 0..end {
        let row = rows.next()?.ok_or(StoreError::Incompatible)?;
        let text = |i: usize| {
            row.get_ref(i)?
                .as_str()
                .map_err(|_| StoreError::Incompatible)
        };
        let status = text(3)?;
        if row.get::<_, i64>(0)? != index
            || !matches!(
                status,
                "completed" | "interrupted" | "unknown" | "notSent" | "failed"
            )
        {
            return Err(StoreError::Incompatible);
        }
        let id = text(2)?;
        let owner = text(1)?;
        if session.binding(owner).is_none() {
            return Err(StoreError::Incompatible);
        }
        if let Some(messages) = &mut messages {
            items.clear();
            read_items(messages, index, row.get(4)?, &mut items, item::replay)?;
            if !valid_item_ids(&items) {
                return Err(StoreError::Incompatible);
            }
        }
        if owner == binding && !id.is_empty() {
            prior
                .entry(id.to_owned())
                .and_modify(|replies| *replies = None)
                .or_insert_with(|| receipts::replies(&items, status == "completed"));
        }
    }
    if let Some(mut messages) = messages
        && messages.next()?.is_some()
    {
        return Err(StoreError::Incompatible);
    }
    Ok(prior)
}

pub(in crate::store) enum View<'a> {
    Full,
    Recent,
    Editing(&'a HashSet<String>),
    Updating(&'a Session, usize),
    Dispatch(&'a str),
    Receipts,
}

fn can_update_tail(old: &Session, new: &Session) -> bool {
    old.retained_end() == 0
        && new.retained_end() == 0
        && old.pending_questions.is_empty()
        && new.pending_questions.is_empty()
        && old.active_binding_id == new.active_binding_id
        && old.bindings.iter().all(|b| {
            new.binding(&b.id)
                .is_some_and(|next| next.harness == b.harness && next.command == b.command)
        })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(in crate::store) struct Deferred {
    id: String,
    before: usize,
    status: Option<String>,
    key: Option<String>,
}

pub(in crate::store) fn read(
    tx: &Transaction<'_>,
    view: View<'_>,
    deferred: &mut Vec<Deferred>,
) -> StoreResult<Option<Snapshot>> {
    let Some(Header { count, mut base }) = header(tx)? else {
        return Ok(None);
    };
    let selected = if matches!(view, View::Recent) {
        tx.query_one("SELECT current FROM selection WHERE id=1", [], |r| {
            r.get::<_, String>(0)
        })?
    } else {
        String::new()
    };
    let mut reader = None;
    base.sessions.reserve(count.min(1024));
    let mut stmt = tx.prepare("SELECT id,payload,turn_count,last_status,last_key,position FROM sessions ORDER BY position")?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let mut session: Session = decode(payload(row, 1)?)?;
        let total = row.get::<_, u32>(2)? as usize;
        let status: Option<String> = row.get(3)?;
        let key: Option<String> = row.get(4)?;
        if session.id != id
            || !session.turns.is_empty()
            || row.get::<_, i64>(5)? != base.sessions.len() as i64
            || (total == 0) != status.is_none()
            || (total == 0) != key.is_none()
        {
            return Err(StoreError::Incompatible);
        }
        let required = status.as_deref() == Some("pending")
            || session.needs_review
            || session.retained_end() > 0
            || !session.pending_questions.is_empty()
            || !session.draft.quotes.is_empty()
            || session.draft.handoff.is_some()
            || session
                .queue
                .iter()
                .chain(&session.queue_edit)
                .any(|q| !q.draft.quotes.is_empty());
        let first = match view {
            View::Full => 0,
            View::Updating(row, prefix) if row.id == id => {
                let pending = status.as_deref() == Some("pending");
                if total > 1
                    && prefix == total - usize::from(pending)
                    && can_update_tail(&session, row)
                {
                    session.turn_offset = total - 1;
                }
                session.turn_offset
            }
            View::Dispatch(target) if target == id => {
                if status.as_deref() == Some("pending")
                    && session.retained_end() == 0
                    && session.pending_questions.is_empty()
                    && session.fork.is_none()
                {
                    session.turn_offset = total.saturating_sub(1);
                }
                session.turn_offset
            }
            View::Receipts
                if status.as_deref() == Some("pending")
                    && session.retained_end() == 0
                    && session.pending_questions.is_empty() =>
            {
                total.saturating_sub(1)
            }
            _ if required => 0,
            View::Editing(ids) if ids.contains(&id) => 0,
            View::Recent if id == selected => total.saturating_sub(PAGE),
            _ => total,
        };
        if first != total {
            let turns = match &mut reader {
                Some(turns) => turns,
                None => reader.insert(TurnReader::new(tx)?),
            };
            session.turns = turns.read(&id, first, total)?;
        }
        if let Some(turn) = session.turns.last()
            && (Some(&turn.key) != key.as_ref()
                || encode(&turn.status)?.trim_matches('"') != status.as_deref().unwrap_or(""))
        {
            return Err(StoreError::Incompatible);
        }
        if first > 0 && matches!(view, View::Recent) {
            deferred.push(Deferred {
                id,
                before: first,
                status,
                key,
            });
        }
        base.sessions.push(session);
    }
    if base.sessions.len() != count || !base.valid() {
        return Err(StoreError::Incompatible);
    }
    Ok(Some(base))
}

fn remove_tail(tx: &Transaction<'_>, id: &str, from: usize) -> StoreResult<()> {
    tx.execute(
        "DELETE FROM messages WHERE session=?1 AND turn>=?2",
        params![id, from as i64],
    )?;
    tx.execute(
        "DELETE FROM turns WHERE session=?1 AND ordinal>=?2",
        params![id, from as i64],
    )?;
    Ok(())
}

pub(in crate::store) fn write(
    tx: &Transaction<'_>,
    data: &mut Snapshot,
    old: Option<&Snapshot>,
    changed: Option<&HashSet<String>>,
) -> StoreResult<()> {
    let mut sessions = std::mem::take(&mut data.sessions);
    #[derive(Serialize)]
    struct Stored<'a> {
        count: usize,
        base: &'a Snapshot,
    }
    store::write_snapshot(
        tx,
        &encode(&Stored {
            count: sessions.len(),
            base: data,
        })?,
    )?;
    let previous: HashMap<_, _> = old
        .into_iter()
        .flat_map(|s| s.sessions.iter().enumerate())
        .map(|(i, s)| (s.id.as_str(), (i, s)))
        .collect();
    if let Some(id) = &data.delete_session {
        remove_tail(tx, id, 0)?;
        tx.execute("DELETE FROM sessions WHERE id=?1", [id])?;
        tx.execute("DELETE FROM turn_files WHERE session=?1", [id])?;
    }
    let mut save_session = tx.prepare("INSERT INTO sessions(id,position,payload,turn_count,last_status,last_key) VALUES (?1,?2,?3,?4,?5,?6)
        ON CONFLICT(id) DO UPDATE SET position=excluded.position,payload=excluded.payload,turn_count=excluded.turn_count,last_status=excluded.last_status,last_key=excluded.last_key")?;
    let mut save_turn = tx.prepare(
        "INSERT INTO turns VALUES (?1,?2,?3,?4)
         ON CONFLICT(session,ordinal) DO UPDATE SET payload=excluded.payload,item_count=excluded.item_count
         WHERE payload<>excluded.payload OR item_count<>excluded.item_count",
    )?;
    let mut save_item = tx.prepare(
        "INSERT INTO messages VALUES (?1,?2,?3,?4)
         ON CONFLICT(session,turn,ordinal) DO UPDATE SET payload=excluded.payload",
    )?;
    for (position, session) in sessions.iter_mut().enumerate() {
        let id = &session.id;
        let prior = previous.get(id.as_str());
        if changed.is_some_and(|set| !set.contains(id)) {
            if prior.map(|(p, _)| *p) != Some(position) {
                tx.execute(
                    "UPDATE sessions SET position=?2 WHERE id=?1",
                    params![id, position as i64],
                )?;
            }
            continue;
        }
        let mut turns = std::mem::take(&mut session.turns);
        let last = turns.last();
        let status = last.map(|t| encode(&t.status)).transpose()?;
        save_session.execute(params![
            id,
            position as i64,
            encode(session)?,
            (session.turn_offset + turns.len()) as i64,
            status.as_deref().map(|s| s.trim_matches('"')),
            last.map(|t| &t.key)
        ])?;
        let old_turns = prior.map_or(&[][..], |(_, s)| s.turns.as_slice());
        let first = turns
            .iter()
            .zip(old_turns)
            .take_while(|(a, b)| a == b)
            .count();
        if turns.len() < old_turns.len() {
            if session.turn_offset != 0 {
                return Err(StoreError::Invalid);
            }
            remove_tail(tx, id, turns.len())?;
            tx.execute("DELETE FROM turn_files WHERE session=?1", [id])?;
        }
        let scan_from = if turns.len() < old_turns.len() {
            0
        } else {
            old_turns.len()
        };
        for file in turns[scan_from..]
            .iter()
            .flat_map(|t| &t.consumed.attachments)
        {
            tx.execute(
                "INSERT OR IGNORE INTO turn_files VALUES (?1,?2)",
                (id, &file.id),
            )?;
        }
        for (index, turn) in turns.iter_mut().enumerate().skip(first) {
            let ordinal = session.turn_offset + index;
            let items = std::mem::take(&mut turn.items);
            save_turn.execute(params![
                id,
                ordinal as i64,
                encode(turn)?,
                items.len() as i64
            ])?;
            let previous_items = old_turns.get(index).map_or(&[][..], |t| t.items.as_slice());
            if items.len() < previous_items.len() {
                tx.execute(
                    "DELETE FROM messages WHERE session=?1 AND turn=?2 AND ordinal>=?3",
                    params![id, ordinal as i64, items.len() as i64],
                )?;
            }
            for (i, item) in items.iter().enumerate() {
                if previous_items.get(i) == Some(item) {
                    continue;
                }
                save_item.execute(params![id, ordinal as i64, i as i64, encode(item)?])?;
            }
            turn.items = items;
        }
        session.turns = turns;
    }
    data.sessions = sessions;
    Ok(())
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Changes {
    snapshot: Snapshot,
    prefixes: HashMap<String, usize>,
    order: Option<Vec<String>>,
}

fn verify_revision(db: &Connection, expected: u64) -> StoreResult<()> {
    let actual = db
        .query_row("SELECT revision FROM selection WHERE id=1", [], |r| {
            r.get::<_, i64>(0)
        })
        .optional()?
        .unwrap_or(0);
    if expected > MAX_REVISION || actual != expected as i64 {
        return Err(StoreError::StaleRevision);
    }
    Ok(())
}

fn reply_only(
    tx: &Transaction<'_>,
    data: &Snapshot,
    row: &Session,
    mut before: Session,
    index: usize,
) -> StoreResult<bool> {
    let turn = &row.turns[0];
    let Some(item) = turn.items.last() else {
        return Ok(false);
    };
    let Body::Reply(reply) = &item.body else {
        return Ok(false);
    };
    before.turns = TurnReader::new(tx)?.read(&row.id, index, index + 1)?;
    let Some(Item {
        body: Body::Reply(old),
        ..
    }) = before.turns[0].items.last_mut()
    else {
        return Ok(false);
    };
    old.clone_from(reply);
    if &before != row {
        return Ok(false);
    }
    let Ok(receipts) = receipts::read(tx, Some(data)) else {
        return Ok(false);
    };
    if !turn.turn_id.is_empty() && receipts.is_empty() {
        return Ok(false);
    }
    tx.execute(
        "UPDATE messages SET payload=?4 WHERE session=?1 AND turn=?2 AND ordinal=?3",
        params![
            row.id,
            index as i64,
            (turn.items.len() - 1) as i64,
            encode(item)?
        ],
    )?;
    tx.execute(
        "UPDATE selection SET revision=?1 WHERE id=1",
        [data.revision as i64],
    )?;
    Ok(true)
}

fn save_single(tx: &Transaction<'_>, patch: &Changes) -> StoreResult<bool> {
    let data = &patch.snapshot;
    let [row] = data.sessions.as_slice() else {
        return Ok(false);
    };
    if patch.prefixes.len() != 1
        || patch.order.is_some()
        || data.delete_session.is_some()
        || data.move_session.is_some()
        || data.fresh_session.is_some()
        || data.rewind.is_some()
        || !matches!(
            row.turns.as_slice(),
            [] | [Turn {
                status: Status::Pending,
                ..
            }]
        )
        || row.retained_end() != 0
        || !row.pending_questions.is_empty()
        || row.queue_pending.is_some()
        || row.needs_review
        || row.draft.attachments.iter().any(|file| file.data.is_some())
    {
        return Ok(false);
    }
    let Some(mut h) = header(tx)? else {
        return Ok(false);
    };
    if encode(&data.projects)? != encode(&h.base.projects)?
        || encode(&data.preferences)? != encode(&h.base.preferences)?
    {
        return Ok(false);
    }
    let prior = tx
        .query_row(
            "SELECT payload,turn_count,last_key FROM sessions WHERE id=?1 AND (last_status IS 'pending')=?2",
            params![row.id, !row.turns.is_empty()],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, u32>(1)?, r.get::<_, Option<String>>(2)?)),
        )
        .optional()?;
    let Some((payload, count, last_key)) = prior else {
        return Ok(false);
    };
    let Some(prefix) = (count as usize).checked_sub(row.turns.len()) else {
        return Ok(false);
    };
    if patch.prefixes.get(&row.id).copied() != Some(prefix)
        || row
            .turns
            .last()
            .is_some_and(|t| Some(&t.key) != last_key.as_ref())
    {
        return Ok(false);
    }
    let mut before: Session = decode(&payload)?;
    if before.id != row.id
        || !before.turns.is_empty()
        || before.draft.attachments != row.draft.attachments
        || before.draft.id != row.draft.id
    {
        return Ok(false);
    }
    let current: String =
        tx.query_one("SELECT current FROM selection WHERE id=1", [], |r| r.get(0))?;
    if data.current != current && (current != row.id || !row.turns.is_empty()) {
        return Ok(false);
    }
    let selected = if data.current == row.id {
        None
    } else {
        if data.revision <= h.base.revision
            || (data.revision == h.base.revision + 1 && h.base.current != current)
        {
            return Err(StoreError::Incompatible);
        }
        if row.archived
            || data
                .projects
                .iter()
                .any(|p| p.id == row.project_id && p.removed)
        {
            return Ok(false);
        }
        let Some(raw) = tx
            .query_row(
                "SELECT payload FROM sessions JOIN session_ids USING(id) WHERE id=?1",
                [&data.current],
                |r| r.get::<_, String>(0),
            )
            .optional()?
        else {
            return Ok(false);
        };
        let session: Session = decode(&raw)?;
        if session.id != data.current || !session.turns.is_empty() {
            return Err(StoreError::Incompatible);
        }
        Some(session)
    };
    if !data.valid_with_selection(selected.as_ref()) {
        return Ok(false);
    }
    let draft_edit = tx.query_row(
        "SELECT draft_id,revision,text FROM draft_text WHERE session_id=?1 AND text IS NOT NULL",
        [&row.id], |r| Ok((r.get::<_,String>(0)?,r.get::<_,i64>(1)?,r.get::<_,String>(2)?)),
    ).optional()?;
    if let Some((draft, rev, text)) = draft_edit {
        if draft != before.draft.id
            || rev <= before.draft.revision as i64
            || rev > MAX_REVISION as i64
            || !before.draft.skills.is_empty()
        {
            return Err(StoreError::Incompatible);
        }
        before.draft.revision = rev as u64;
        before.draft.text = text;
    }
    if row.draft.revision < before.draft.revision
        || (row.draft.revision == before.draft.revision && row.draft != before.draft)
    {
        return Err(StoreError::StaleDraft);
    }
    if !row.turns.is_empty() {
        return reply_only(tx, data, row, before, prefix);
    }
    before.title.clone_from(&row.title);
    before.draft.clone_from(&row.draft);
    before.unread = row.unread;
    before.pinned = row.pinned;
    before.dismissed_failure = row.dismissed_failure;
    if &before != row {
        return Ok(false);
    }
    h.base.current.clone_from(&data.current);
    h.base.revision = data.revision;
    store::write_snapshot(tx, &encode(&h)?)?;
    tx.execute(
        "UPDATE sessions SET payload=?2 WHERE id=?1",
        (&row.id, encode(row)?),
    )?;
    tx.execute(
        "UPDATE selection SET revision=?1,current=?2 WHERE id=1",
        (data.revision as i64, &data.current),
    )?;
    data.update_drafts(tx, Some(&HashSet::from([row.id.clone()])))?;
    Ok(true)
}

pub(in crate::store) fn save_changes(db: &mut Connection, raw: &str) -> StoreResult<()> {
    let patch: Changes = serde_json::from_str(raw).map_err(|_| StoreError::Invalid)?;
    let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    verify_revision(
        &tx,
        patch
            .snapshot
            .revision
            .checked_sub(1)
            .ok_or(StoreError::Invalid)?,
    )?;
    if save_single(&tx, &patch)? {
        tx.commit()?;
        return Ok(());
    }
    let Changes {
        snapshot: mut next,
        prefixes,
        order,
    } = patch;
    let mut changed: HashSet<_> = next.sessions.iter().map(|s| s.id.clone()).collect();
    if changed.len() != next.sessions.len() || prefixes.keys().any(|id| !changed.contains(id)) {
        return Err(StoreError::Invalid);
    }
    if let Some(id) = &next.delete_session {
        changed.insert(id.clone());
    }
    if let Some(id) = next
        .move_session
        .as_ref()
        .or(next.fresh_session.as_ref())
        .or_else(|| next.rewind.as_ref().map(|r| &r.session_id))
        && !changed.contains(id)
    {
        return Err(StoreError::Invalid);
    }
    let view = match next.sessions.as_slice() {
        [row]
            if row.turns.len() == 1
                && next.delete_session.is_none()
                && next.rewind.is_none()
                && next.fresh_session.is_none()
                && next.move_session.is_none() =>
        {
            View::Updating(row, prefixes.get(&row.id).copied().unwrap_or(0))
        }
        _ => View::Editing(&changed),
    };
    let old = selected(&tx, view)?;
    let mut updates: HashMap<_, _> = std::mem::take(&mut next.sessions)
        .into_iter()
        .map(|s| (s.id.clone(), s))
        .collect();
    for prior in old.iter().flat_map(|s| &s.sessions) {
        if next.delete_session.as_ref() == Some(&prior.id) {
            continue;
        }
        if let Some(mut row) = updates.remove(&prior.id) {
            row.turn_offset = prior.turn_offset;
            let keep = prefixes
                .get(&row.id)
                .copied()
                .unwrap_or(0)
                .checked_sub(prior.turn_offset)
                .ok_or(StoreError::StaleRevision)?;
            if prior.turn_offset != 0 && keep == prior.turns.len() {
                tx.execute_batch(TURN_INDEXES)?;
                if tx
                    .prepare(
                        "SELECT 1 FROM turns WHERE session=?1 AND json_extract(payload,'$.key')=?2",
                    )?
                    .exists((&row.id, &row.turns[0].key))?
                {
                    return Err(StoreError::Invalid);
                }
            }
            if keep > prior.turns.len()
                || (keep > 0 && prior.turns[keep - 1].status == Status::Pending)
            {
                return Err(StoreError::StaleRevision);
            }
            if keep > 0 {
                let mut turns = prior.turns[..keep].to_vec();
                turns.append(&mut row.turns);
                row.turns = turns;
            }
            next.sessions.push(row);
        } else {
            next.sessions.push(prior.clone());
        }
    }
    if !updates.is_empty() && order.is_none() {
        return Err(StoreError::Invalid);
    }
    for (_, row) in updates {
        if prefixes.get(&row.id).is_some_and(|v| *v != 0) {
            return Err(StoreError::Invalid);
        }
        next.sessions.push(row);
    }
    if let Some(order) = order {
        let mut rows: HashMap<_, _> = next
            .sessions
            .into_iter()
            .map(|s| (s.id.clone(), s))
            .collect();
        next.sessions = order
            .into_iter()
            .map(|id| rows.remove(&id).ok_or(StoreError::Invalid))
            .collect::<StoreResult<_>>()?;
        if !rows.is_empty() {
            return Err(StoreError::Invalid);
        }
    }
    if !next.valid() {
        return Err(StoreError::Invalid);
    }
    store::persist(tx, next, old, Some(&changed))
}

pub(in crate::store) fn page(
    db: &mut Connection,
    id: &str,
    before: usize,
    all: bool,
    revision: u64,
) -> StoreResult<String> {
    let tx = db.transaction()?;
    verify_revision(&tx, revision)?;
    let Header { mut base, .. } = header(&tx)?.ok_or(StoreError::Invalid)?;
    let (raw, total): (String, u32) = tx.query_one(
        "SELECT payload,turn_count FROM sessions WHERE id=?1",
        [id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    let mut session: Session = decode(&raw)?;
    if session.id != id || before > total as usize || before == 0 || !session.turns.is_empty() {
        return Err(StoreError::Invalid);
    }
    let start = if all { 0 } else { before.saturating_sub(PAGE) };
    session.turns = TurnReader::new(&tx)?.read(id, start, before)?;
    base.current = id.to_owned();
    base.sessions.push(session);
    if !base.valid() {
        return Err(StoreError::Incompatible);
    }
    #[derive(Serialize)]
    struct Page<'a> {
        start: usize,
        turns: &'a [Turn],
    }
    encode(&Page {
        start,
        turns: &base.sessions[0].turns,
    })
}

pub(in crate::store) fn for_session(
    tx: &Transaction<'_>,
    id: &str,
) -> StoreResult<Option<Snapshot>> {
    session_view(tx, id, false)
}

pub(super) fn session_view(
    tx: &Transaction<'_>,
    id: &str,
    dispatch: bool,
) -> StoreResult<Option<Snapshot>> {
    let mut ids = HashSet::from([id.to_owned()]);
    if let Some(source) = tx
        .query_row(
            "SELECT json_extract(payload,'$.fork.sessionId') FROM sessions WHERE id=?1",
            [id],
            |r| r.get::<_, Option<String>>(0),
        )
        .optional()?
        .flatten()
    {
        ids.insert(source);
    } else if dispatch
        && tx
            .prepare("SELECT 1 FROM sqlite_schema WHERE type='index' AND name='turn_history'")?
            .exists([])?
    {
        return selected(tx, View::Dispatch(id));
    }
    selected(tx, View::Editing(&ids))
}

pub(super) fn selected(tx: &Transaction<'_>, view: View<'_>) -> StoreResult<Option<Snapshot>> {
    let mut data = store::selected(tx, read(tx, view, &mut Vec::new())?)?;
    if let Some(s) = &mut data {
        s.restore_drafts(tx)?;
    }
    Ok(data)
}

pub(in crate::store) fn search(
    db: &mut Connection,
    query: &str,
    ranges: &str,
) -> StoreResult<String> {
    let ranges: Vec<(String, usize, usize)> =
        serde_json::from_str(ranges).map_err(|_| StoreError::Invalid)?;
    let tx = db.transaction()?;
    let result = search_ranges(&tx, query, &ranges, 64);
    if result.is_err() && ranges.iter().any(|(_, start, _)| *start > 0) {
        return search_ranges(&tx, query, &ranges, 1);
    }
    result
}

fn search_ranges(
    tx: &Transaction<'_>,
    query: &str,
    ranges: &[(String, usize, usize)],
    batch: usize,
) -> StoreResult<String> {
    let required: Vec<_> = query
        .chars()
        .filter(|c| c.is_alphanumeric())
        .take(4)
        .map(|c| {
            let mut variants = ClassUnicode::new([ClassUnicodeRange::new(c, c)]);
            variants.case_fold_simple();
            variants
                .ranges()
                .iter()
                .flat_map(|r| r.start()..=r.end())
                .collect::<Vec<_>>()
        })
        .collect();
    let candidate = |text: &str| {
        if text.contains('&') || text.contains("[^") {
            return true;
        }
        required
            .iter()
            .all(|variants| text.contains(variants.as_slice()))
    };
    let mut statement = tx.prepare(
        "SELECT t.ordinal,t.payload,m.payload FROM turns t
         JOIN messages m ON m.session=t.session AND m.turn=t.ordinal
         WHERE t.session=?1 AND t.ordinal>=?2 AND t.ordinal<?3
         AND json_extract(m.payload,'$.kind') IN ('user','reply')
         ORDER BY t.ordinal,m.ordinal",
    )?;
    let mut hits = Vec::new();
    let mut extra_bytes: usize = 256 * 1024;
    for &(ref id, start, end) in ranges {
        let mut rows = statement.query(params![id, start as i64, end as i64])?;
        let first_hit = hits.len();
        let limit = first_hit + if start == 0 { 1 } else { batch };
        let mut last = None;
        let mut manual = false;
        let mut matches = Vec::new();
        let mut binding = String::new();
        while let Some(row) = rows.next()? {
            let index: u32 = row.get(0)?;
            if last != Some(index) {
                if let Some(previous) = last
                    && !matches.is_empty()
                {
                    hits.push((
                        id,
                        previous,
                        std::mem::take(&mut binding),
                        manual,
                        std::mem::take(&mut matches),
                    ));
                    if hits.len() >= limit || extra_bytes == 0 {
                        last = None;
                        break;
                    }
                }
                last = Some(index);
                manual = false;
            }
            let message = payload(row, 2)?;
            let raw = payload(row, 1)?;
            if hits.len() > first_hit {
                let Some(left) = extra_bytes.checked_sub(raw.len() + message.len()) else {
                    last = None;
                    break;
                };
                extra_bytes = left;
            }
            let item: Item = decode(message)?;
            let (kind, text) = match item.body {
                Body::User { text } => {
                    manual = text == "/compact";
                    ("user", text)
                }
                Body::Reply(reply) => ("reply", reply.text),
                _ => continue,
            };
            let hit = candidate(&text);
            if !(hit
                || kind == "user"
                    && (raw.contains("\"attachments\"") || raw.contains("\"reviews\"")))
            {
                continue;
            }
            let turn: Turn = decode(raw)?;
            if turn.status == Status::NotSent {
                continue;
            }
            binding = turn.binding_id;
            if kind == "user" {
                for file in turn.consumed.attachments {
                    if candidate(&file.name) {
                        matches.push(("file", file.name, String::new()));
                    }
                }
                for review in turn.consumed.reviews {
                    if candidate(&review.comment) {
                        matches.push(("review", review.comment, String::new()));
                    }
                    if candidate(&review.location) {
                        matches.push(("reference", review.location, String::new()));
                    }
                }
            }
            if hit {
                matches.push((kind, text, item.native_id));
            }
        }
        if let Some(index) = last
            && !matches.is_empty()
        {
            hits.push((id, index, binding, manual, matches));
        }
    }
    encode(&hits)
}
