// Mirrors components/workspace/contracts.ts. Reject extra fields at every
// level so live approval data and protocol frames never enter the snapshot.
pub(super) mod receipts;
mod v1;

use super::{StoreError, StoreResult};
use crate::Harness;
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    path::{Component, Path},
};

pub(super) const MAX_REVISION: u64 = (1 << 53) - 1;

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Snapshot {
    pub(super) revision: u64,
    projects: Vec<Project>,
    sessions: Vec<Session>,
    pub(super) current: String,
    preferences: Preferences,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Project {
    id: String,
    path: String,
    name: String,
    identity: String,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Preferences {
    left: bool,
    right: bool,
    left_width: serde_json::Number,
    right_width: serde_json::Number,
    command: String,
    favorites: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    opencode_command: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    opencode_favorites: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    last_harness: Option<Harness>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Session {
    id: String,
    project_id: String,
    identity: String,
    title: String,
    updated: u64,
    draft: Draft,
    bindings: Vec<Binding>,
    #[serde(deserialize_with = "Deserialize::deserialize")]
    active_binding_id: Option<String>,
    turns: Vec<Turn>,
    needs_review: bool,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Binding {
    id: String,
    harness: Harness,
    command: String,
    thread_id: String,
    confirmed_model: String,
}

#[derive(Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Draft {
    id: String,
    #[serde(default = "codex")]
    harness: Harness,
    revision: u64,
    text: String,
    files: Vec<String>,
    settings: Settings,
}

fn codex() -> Harness {
    Harness::Codex
}

#[derive(Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Settings {
    model: String,
    effort: String,
    mode: Mode,
}

#[derive(Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
enum Mode {
    ReadOnly,
    Confirm,
}

#[derive(Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Turn {
    key: String,
    binding_id: String,
    turn_id: String,
    request: Settings,
    confirmed_model: String,
    consumed: Draft,
    status: Status,
    items: Vec<Item>,
}

#[derive(Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
enum Status {
    Pending,
    Completed,
    Interrupted,
    NotSent,
    Failed,
    Unknown,
}

#[derive(Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
struct Item {
    id: String,
    native_id: String,
    #[serde(flatten)]
    body: Body,
}

#[derive(Deserialize, Serialize, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
enum Body {
    User { text: String },
    Reply { text: String },
    Error { text: String },
    Status { text: String },
    Tools { calls: Vec<StoredTool> },
}

#[derive(Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct StoredTool {
    id: String,
    action: String,
    target: String,
    invocation: String,
    cwd: String,
    output: String,
    state: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    exit_code: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    verdict: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    truncated: Option<bool>,
}

impl Draft {
    fn valid(&self) -> bool {
        !self.id.is_empty()
            && self.harness != Harness::Gemini
            && self.revision <= MAX_REVISION
            && self.files.iter().all(|path| {
                !path.is_empty()
                    && Path::new(path)
                        .components()
                        .all(|part| matches!(part, Component::Normal(_)))
            })
    }
}

impl Snapshot {
    pub(super) fn session_ids(&self) -> impl ExactSizeIterator<Item = &str> {
        self.sessions.iter().map(|s| s.id.as_str())
    }

    pub(super) fn parse(json: &str) -> StoreResult<Self> {
        let value: Self = serde_json::from_str(json).map_err(|_| StoreError::Invalid)?;
        if !value.valid() {
            return Err(StoreError::Invalid);
        }
        Ok(value)
    }

    fn valid(&self) -> bool {
        let mut projects = HashMap::new();
        for p in &self.projects {
            if p.id.is_empty()
                || p.identity.is_empty()
                || !Path::new(&p.path).is_absolute()
                || projects.insert(&p.id, p).is_some()
            {
                return false;
            }
        }
        let mut sessions = HashSet::new();
        let mut drafts = HashSet::new();
        let mut bindings = HashSet::new();
        for s in &self.sessions {
            if s.id.is_empty()
                || !sessions.insert(&s.id)
                || projects
                    .get(&s.project_id)
                    .is_none_or(|p| p.identity != s.identity)
                || !s.draft.valid()
                || !drafts.insert(&s.draft.id)
            {
                return false;
            }
            let binding = s.bindings.first();
            if s.bindings.len() > 1
                || s.active_binding_id.as_ref() != binding.map(|b| &b.id)
                || binding.is_some_and(|b| {
                    b.harness != s.draft.harness
                        || b.id.is_empty()
                        || b.command.is_empty()
                        || !bindings.insert(&b.id)
                })
            {
                return false;
            }
            let mut turns = HashSet::new();
            for (index, turn) in s.turns.iter().enumerate() {
                if turn.status == Status::Pending
                    && (index + 1 != s.turns.len()
                        || turn.consumed.id != s.draft.id
                        || turn.consumed.revision >= s.draft.revision
                        || !matches!(turn.items.first().map(|item| &item.body),
                            Some(Body::User { text }) if !text.trim().is_empty()))
                {
                    return false;
                }
                let mut items = HashSet::new();
                if turn.key.is_empty()
                    || !turns.insert(&turn.key)
                    || binding.is_none_or(|b| {
                        b.id != turn.binding_id || b.harness != turn.consumed.harness
                    })
                    || !turn.consumed.valid()
                    || turn
                        .items
                        .iter()
                        .any(|item| item.id.is_empty() || !items.insert(&item.id))
                {
                    return false;
                }
            }
        }
        self.revision <= MAX_REVISION
            && self.preferences.last_harness != Some(Harness::Gemini)
            && (self.current.is_empty() || sessions.contains(&self.current))
    }

    // The current snapshot is the reservation. A failed commit must keep the
    // previous writer, including an interrupted turn awaiting manual review.
    pub(super) fn reserve_writers(&self, previous: Option<&Self>) -> StoreResult<()> {
        let roots: HashMap<_, _> = self.projects.iter().map(|p| (&p.id, p)).collect();
        for candidate in &self.sessions {
            let Some(turn) = candidate.turns.last() else {
                continue;
            };
            if turn.status != Status::Pending || turn.request.mode != Mode::Confirm {
                continue;
            }
            if let Some(old) = previous {
                if old.sessions.iter().any(|s| {
                    s.id == candidate.id && s.turns.last().is_some_and(|t| t.key == turn.key)
                }) {
                    continue;
                }
                old.check_writer(roots[&candidate.project_id], &candidate.id)?;
            }
            self.check_writer(roots[&candidate.project_id], &candidate.id)?;
        }
        Ok(())
    }

    fn check_writer(&self, project: &Project, id: &str) -> StoreResult<()> {
        for session in &self.sessions {
            if session.id == id
                || !session.turns.last().is_some_and(|t| {
                    t.request.mode == Mode::Confirm
                        && (t.status == Status::Pending || session.needs_review)
                })
            {
                continue;
            }
            let owner = self
                .projects
                .iter()
                .find(|p| p.id == session.project_id)
                .ok_or(StoreError::Invalid)?;
            let a = Path::new(&owner.path);
            let b = Path::new(&project.path);
            let identity = |p: &Project| p.identity.trim_start_matches("solo:").to_owned();
            if identity(owner) == identity(project) || a.starts_with(b) || b.starts_with(a) {
                return Err(StoreError::WriterBusy(session.id.clone()));
            }
        }
        Ok(())
    }

    pub(super) fn check_update(&self, previous: Option<&Self>) -> StoreResult<()> {
        if self.revision != previous.map_or(0, |old| old.revision) + 1 {
            return Err(StoreError::StaleRevision);
        }
        let Some(previous) = previous else {
            return Ok(());
        };
        // Daily retains existing records. Re-adding a replaced directory must
        // allocate a new project, never redirect an existing conversation.
        let projects: HashMap<_, _> = self.projects.iter().map(|p| (&p.id, p)).collect();
        for old in &previous.projects {
            let new = projects.get(&old.id).ok_or(StoreError::Invalid)?;
            if new.path != old.path || new.identity != old.identity {
                return Err(StoreError::Invalid);
            }
        }
        let sessions: HashMap<_, _> = self.sessions.iter().map(|s| (&s.id, s)).collect();
        for old in &previous.sessions {
            let new = sessions.get(&old.id).ok_or(StoreError::Invalid)?;
            if new.project_id != old.project_id || new.draft.id != old.draft.id {
                return Err(StoreError::Invalid);
            }
            if new.draft.revision < old.draft.revision
                || (new.draft.revision == old.draft.revision && new.draft != old.draft)
            {
                return Err(StoreError::StaleDraft);
            }
            if new.turns.len() < old.turns.len()
                || old.turns.iter().zip(&new.turns).any(|(before, after)| {
                    if before.status != Status::Pending {
                        return before != after;
                    }
                    before.key != after.key
                        || before.items.first() != after.items.first()
                        || before.consumed != after.consumed
                        || before.request != after.request
                        || (!before.turn_id.is_empty() && before.turn_id != after.turn_id)
                })
            {
                return Err(StoreError::Invalid);
            }
            if let Some(pending) = new.turns.last()
                && pending.status == Status::Pending
                && new.turns.len() > old.turns.len()
            {
                if old.needs_review {
                    return Err(StoreError::Invalid);
                }
                if pending.consumed.revision < old.draft.revision
                    || (pending.consumed.revision == old.draft.revision
                        && pending.consumed != old.draft)
                {
                    return Err(StoreError::StaleDraft);
                }
            }
            if let Some(bound) = old.bindings.first() {
                let b = new.bindings.first().ok_or(StoreError::Invalid)?;
                let can_repair_command = bound.thread_id.is_empty()
                    && old
                        .turns
                        .iter()
                        .all(|t| matches!(t.status, Status::NotSent));
                if b.id != bound.id
                    || b.harness != bound.harness
                    || (b.command != bound.command && !can_repair_command)
                    || (!bound.thread_id.is_empty() && b.thread_id != bound.thread_id)
                {
                    return Err(StoreError::Invalid);
                }
            }
        }
        Ok(())
    }
}
