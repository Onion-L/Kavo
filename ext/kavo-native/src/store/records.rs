pub(super) mod checkpoints;
pub(super) mod drafts;
mod item;
pub(super) mod receipts;
mod rewind;
pub(super) mod tables;
mod v1;

use super::{
    StoreError, StoreResult,
    attachments::{self, Attachment},
};
use crate::{Harness, Mode};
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
    #[serde(default, skip_serializing)]
    pub(super) delete_session: Option<String>,
    #[serde(default, skip_serializing)]
    pub(super) move_session: Option<String>,
    #[serde(default, skip_serializing)]
    pub(super) fresh_session: Option<String>,
    #[serde(default, skip_serializing)]
    pub(super) rewind: Option<rewind::Rewind>,
    projects: Vec<Project>,
    sessions: Vec<Session>,
    pub(super) current: String,
    preferences: Preferences,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Project {
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    removed: bool,
    id: String,
    path: String,
    name: String,
    identity: String,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AgentPreference {
    command: String,
    favorites: Vec<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Preferences {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    providers: Option<std::collections::BTreeMap<String, AgentPreference>>,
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
    claude_command: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    claude_favorites: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    last_harness: Option<Harness>,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Session {
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    archived: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pinned: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    unread: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    dismissed_failure: bool,
    id: String,
    project_id: String,
    identity: String,
    title: String,
    updated: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    fork: Option<Fork>,
    draft: Draft,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    queued: Option<Draft>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    queue: Vec<QueueItem>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    queue_edit: Option<QueueItem>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    queue_pending: Option<QueuePosition>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pending_questions: Vec<MessageQuestion>,
    bindings: Vec<Binding>,
    #[serde(deserialize_with = "Deserialize::deserialize")]
    active_binding_id: Option<String>,
    #[serde(default, skip_serializing_if = "is_zero")]
    retained: usize,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    context_starts: Vec<usize>,
    #[serde(default, skip_serializing_if = "is_zero")]
    opencode_retained: usize,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    retained_summaries: Vec<(String, String)>,
    #[serde(skip)]
    turn_offset: usize,
    turns: Vec<Turn>,
    needs_review: bool,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct MessageQuestion {
    turn_key: String,
    binding_id: String,
    thread_id: String,
    native_id: String,
    prompts: Vec<crate::codex::interaction::Question>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    responding_turn: Option<String>,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct QueueItem {
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    fresh: bool,
    key: String,
    draft: Draft,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    target: Option<QueueTarget>,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct QueueTarget {
    harness: Harness,
    model: String,
    effort: String,
    source: String,
    history: bool,
}

impl QueueTarget {
    fn valid(&self) -> bool {
        self.harness != Harness::Gemini && !self.model.is_empty() && !self.source.is_empty()
    }
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct QueuePosition {
    key: String,
    index: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    target: Option<QueueTarget>,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Fork {
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    side: bool,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    activity: String,
    session_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    turn_key: Option<String>,
    messages: Vec<ForkMessage>,
}

impl Fork {
    fn valid(&self) -> bool {
        if !self.activity.is_empty()
            && (!self.side
                || self.activity.trim().is_empty()
                || self.activity.chars().count() > 8_000)
        {
            return false;
        }
        if self.messages.is_empty() {
            return self.side && self.turn_key.is_none() && !self.activity.is_empty();
        }
        matches!(self.messages.first(), Some(ForkMessage::User { .. }))
            && matches!(self.messages.last(), Some(ForkMessage::Reply(r)) if !r.text.trim().is_empty())
    }
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
enum ForkMessage {
    User { text: String },
    Reply(Reply),
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Binding {
    id: String,
    harness: Harness,
    command: String,
    thread_id: String,
    confirmed_model: String,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
enum ExcerptSource {
    File {
        path: String,
        line: std::num::NonZeroU32,
    },
    Markdown {
        path: String,
    },
    Terminal {
        number: std::num::NonZeroU32,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        line: Option<std::num::NonZeroU32>,
    },
}

impl ExcerptSource {
    fn valid(&self) -> bool {
        match self {
            Self::Terminal { .. } => true,
            Self::File { path, .. } | Self::Markdown { path } => {
                !path.is_empty()
                    && path.len() <= 4096
                    && !path.contains('\0')
                    && Path::new(path)
                        .components()
                        .all(|part| matches!(part, Component::Normal(_)))
            }
        }
    }
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct QuoteRef {
    id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    source: Option<ExcerptSource>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    reply: bool,
    turn_start: i32,
    message_index: i32,
    text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    start: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    end: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    prefix: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    suffix: Option<String>,
    #[serde(default)]
    comment: String,
}

impl QuoteRef {
    fn valid(&self) -> bool {
        !self.id.is_empty()
            && self.id.len() <= 128
            && self.turn_start >= -1
            && self.message_index >= -1
            && !self.text.is_empty()
            && self.text.len() <= 64_000
            && self.comment.len() <= 16_000
            && self.source.as_ref().is_none_or(|source| {
                source.valid()
                    && !self.reply
                    && self.turn_start == -1
                    && self.message_index == -1
                    && self.start.is_none()
                    && self.end.is_none()
                    && self.prefix.is_none()
                    && self.suffix.is_none()
            })
            && self.prefix.as_ref().is_none_or(|p| p.len() <= 512)
            && self.suffix.as_ref().is_none_or(|s| s.len() <= 512)
            && match (self.start, self.end) {
                (Some(s), Some(e)) => s <= e,
                (None, None) => true,
                _ => false,
            }
    }
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ReviewComment {
    id: String,
    path: String,
    source: ReviewSource,
    version: String,
    side: ReviewSide,
    start: u32,
    end: u32,
    location: String,
    code: String,
    comment: String,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
enum ReviewSource {
    Worktree,
    Index,
    Branch,
    Commit,
    Turn,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
enum ReviewSide {
    Old,
    New,
}

impl ReviewComment {
    fn valid(&self) -> bool {
        if self.id.is_empty()
            || self.id.len() > 128
            || self.path.is_empty()
            || self.path.len() > 4096
            || self.path.contains('\0')
            || !Path::new(&self.path)
                .components()
                .all(|part| matches!(part, Component::Normal(_)))
            || self.start == 0
            || self.end < self.start
            || self.end - self.start >= 80
            || self.code.encode_utf16().count() > 4096
            || self.code.split('\n').count() != (self.end - self.start + 1) as usize
            || self.comment.trim().is_empty()
            || self.comment.len() > 16_000
            || self.location.len() > 10_000
            || self.location.contains(['\n', '\r'])
            || self.version.len() > 128
            || (matches!(
                self.source,
                ReviewSource::Turn | ReviewSource::Branch | ReviewSource::Commit
            ) && self.version.is_empty())
        {
            return false;
        }
        let path = self.path.replace('\n', "\\n").replace('\r', "\\r");
        let lines = if self.start == self.end {
            self.start.to_string()
        } else {
            format!("{}-{}", self.start, self.end)
        };
        let side = match self.side {
            ReviewSide::Old => "旧",
            ReviewSide::New => "新",
        };
        let version = if self.version.is_empty() {
            String::new()
        } else {
            format!(" · {}", self.version)
        };
        self.location.starts_with(&format!("{path}:{lines}（"))
            && self.location.ends_with(&format!(" · {side}{version}）"))
    }
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Draft {
    id: String,
    #[serde(default = "codex")]
    harness: Harness,
    revision: u64,
    text: String,
    files: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    skills: Vec<crate::projects::SkillRef>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    quotes: Vec<QuoteRef>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    reviews: Vec<ReviewComment>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    attachments: Vec<Attachment>,
    settings: Settings,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    handoff: Option<Handoff>,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Handoff {
    target: Harness,
    settings: Settings,
    context: String,
}

fn codex() -> Harness {
    Harness::Codex
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Settings {
    model: String,
    effort: String,
    mode: Mode,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Turn {
    key: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    sent_at: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    duration_ms: Option<u64>,
    binding_id: String,
    turn_id: String,
    request: Settings,
    confirmed_model: String,
    consumed: Draft,
    status: Status,
    items: Vec<Item>,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
enum Status {
    Pending,
    Completed,
    Interrupted,
    NotSent,
    Failed,
    Unknown,
}

#[derive(Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
struct Item {
    id: String,
    native_id: String,
    #[serde(flatten)]
    body: Body,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Reply {
    text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    updated_at: Option<u64>,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
enum Body {
    User { text: String },
    Reply(Reply),
    Error { text: String },
    Status { text: String },
    Tools { calls: Vec<StoredTool> },
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    background: Option<StoredBackground>,
}

#[derive(Clone, Default, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
struct StoredBackground {
    #[serde(skip_serializing_if = "Option::is_none")]
    task_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    started_at: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    completed_at: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    output_file: Option<String>,
}

fn valid_item_ids(items: &[Item]) -> bool {
    if items.len() <= 4 {
        return items.iter().enumerate().all(|(index, item)| {
            !item.id.is_empty() && items[..index].iter().all(|prior| prior.id != item.id)
        });
    }
    let mut ids = HashSet::with_capacity(items.len());
    items
        .iter()
        .all(|item| !item.id.is_empty() && ids.insert(&item.id))
}

impl Draft {
    fn valid(&self) -> bool {
        !self.id.is_empty()
            && self.harness != Harness::Gemini
            && self.handoff.as_ref().is_none_or(|h| {
                h.target != self.harness
                    && h.target != Harness::Gemini
                    && !h.settings.model.is_empty()
                    && h.context.len() <= 64_000
            })
            && self.revision <= MAX_REVISION
            && self.skills.len() <= 256
            && self.skills.iter().all(|skill| skill.valid(&self.text))
            && self.quotes.len() <= 64
            && self.quotes.iter().filter(|q| q.reply).count() <= 1
            && {
                let mut ids = HashSet::with_capacity(self.quotes.len());
                self.quotes.iter().all(|q| q.valid() && ids.insert(&q.id))
            }
            && self.reviews.len() <= 64
            && {
                let mut ids = HashSet::with_capacity(self.reviews.len());
                self.reviews.iter().all(|r| r.valid() && ids.insert(&r.id))
            }
            && attachments::valid(&self.attachments)
            && self.files.iter().all(|path| {
                !path.is_empty()
                    && Path::new(path)
                        .components()
                        .all(|part| matches!(part, Component::Normal(_)))
            })
    }
}

impl Session {
    fn valid_questions(&self) -> bool {
        let mut seen = HashSet::new();
        let mut responding = false;
        self.pending_questions.len() <= 32
            && self.pending_questions.iter().all(|q| {
                !q.native_id.is_empty()
                    && !q.thread_id.is_empty()
                    && seen.insert((&q.turn_key, &q.native_id))
                    && q.prompts.iter().all(|p| p.id.is_empty())
                    && crate::codex::interaction::valid_prompts(&q.prompts)
                    && self
                        .binding(&q.binding_id)
                        .is_some_and(|b| b.harness == Harness::Codex && b.thread_id == q.thread_id)
                    && self.turns.iter().skip(self.retained).any(|t| {
                        t.key == q.turn_key
                            && t.binding_id == q.binding_id
                            && t.status == Status::Completed
                            && t.items.iter().any(|i| {
                                i.native_id == q.native_id && matches!(i.body, Body::Reply(_))
                            })
                    })
                    && q.responding_turn.as_ref().is_none_or(|key| {
                        !std::mem::replace(&mut responding, true)
                            && self.turns.last().is_some_and(|t| {
                                t.key == *key
                                    && t.status == Status::Pending
                                    && t.binding_id == q.binding_id
                            })
                    })
            })
    }

    fn valid_queue(&self) -> bool {
        let valid = |d: &Draft| d.valid() && d.id == self.draft.id && d.handoff.is_none();
        if let Some(legacy) = &self.queued {
            return valid(legacy)
                && self.queue.is_empty()
                && self.queue_edit.is_none()
                && self.queue_pending.is_none();
        }
        let mut keys = HashSet::with_capacity(self.queue.len());
        self.queue.iter().all(|q| {
            !q.key.is_empty()
                && keys.insert(&q.key)
                && valid(&q.draft)
                && q.target.as_ref().is_none_or(QueueTarget::valid)
        }) && self.queue_edit.as_ref().is_none_or(|q| {
            keys.contains(&q.key)
                && q.target.is_none()
                && valid(&q.draft)
                && self.draft.handoff.is_none()
        }) && self.queue_pending.as_ref().is_none_or(|q| {
            !q.key.is_empty()
                && !keys.contains(&q.key)
                && self.turns.last().is_some_and(|t| {
                    t.status == Status::Pending
                        && q.target.as_ref().is_none_or(|target| {
                            let destination = t
                                .consumed
                                .handoff
                                .as_ref()
                                .map_or(t.consumed.harness, |h| h.target);
                            target.valid()
                                && target.harness == destination
                                && target.model == t.request.model
                                && target.effort == t.request.effort
                        })
                        && t.consumed.handoff.as_ref().is_none_or(|h| {
                            h.context.is_empty() || q.target.as_ref().is_some_and(|t| t.history)
                        })
                })
        })
    }

    fn protected(&self) -> bool {
        self.needs_review
            || self
                .turns
                .last()
                .is_some_and(|t| t.status == Status::Pending)
    }

    fn retained_end(&self) -> usize {
        self.retained.max(self.opencode_retained)
    }

    fn starts_fresh(&self, next: &Self) -> bool {
        let index = self.turns.len();
        let mut starts = self.context_starts.clone();
        if starts.last() != Some(&index) {
            starts.push(index);
        }
        !self.protected()
            && !self.archived
            && self.turn_offset == 0
            && self.pending_questions.is_empty()
            && self.queue_edit.is_none()
            && next.context_starts == starts
            && next.retained == index
            && next.opencode_retained == 0
            && next.turns.len() == index + 1
            && next.turns[index].status == Status::Pending
            && next.turns[index].consumed.handoff.is_none()
            && next
                .bindings
                .iter()
                .all(|b| b.thread_id.is_empty() && b.confirmed_model.is_empty())
    }

    fn movable(&self) -> bool {
        !self.protected()
            && !self.archived
            && self.turn_offset == 0
            && self.draft.files.is_empty()
            && self.draft.skills.is_empty()
            && self.draft.reviews.is_empty()
            && self.draft.handoff.is_none()
            && self.queued.is_none()
            && self.queue.is_empty()
            && self.queue_edit.is_none()
            && self.queue_pending.is_none()
            && self.pending_questions.is_empty()
    }

    fn can_move_to(&self, new: &Session) -> bool {
        let mut draft = self.draft.clone();
        draft.revision += 1;
        if draft.settings.mode != Mode::ReadOnly {
            draft.settings.mode = Mode::Confirm;
        }
        let mut bindings = self.bindings.clone();
        if let Some(bound) = bindings
            .iter_mut()
            .find(|b| b.harness == Harness::Opencode && !b.thread_id.is_empty())
        {
            bound.thread_id.clear();
            bound.confirmed_model.clear();
            if new.opencode_retained != self.turns.len() {
                return false;
            }
        } else if new.opencode_retained != self.opencode_retained
            || new.retained_summaries != self.retained_summaries
        {
            return false;
        }
        self.movable()
            && new.movable()
            && !new.pinned
            && new.project_id != self.project_id
            && new.identity != self.identity
            && new.turns == self.turns
            && new.retained == self.retained
            && new.context_starts == self.context_starts
            && new.draft == draft
            && new.fork == self.fork
            && new.active_binding_id == self.active_binding_id
            && new.bindings == bindings
    }

    fn binding(&self, id: &str) -> Option<&Binding> {
        self.bindings.iter().find(|b| b.id == id)
    }

    fn active(&self) -> Option<&Binding> {
        self.binding(self.active_binding_id.as_deref()?)
    }
}

fn is_zero(value: &usize) -> bool {
    *value == 0
}

impl Snapshot {
    pub(super) fn has_session_markers(&self) -> bool {
        self.sessions
            .iter()
            .any(|s| s.pinned || s.unread || s.dismissed_failure)
    }

    pub(super) fn has_queue(&self) -> bool {
        self.sessions.iter().any(|s| s.queued.is_some())
    }

    pub(super) fn has_message_questions(&self) -> bool {
        self.sessions
            .iter()
            .any(|s| !s.pending_questions.is_empty())
    }

    pub(super) fn has_queue_targets(&self) -> bool {
        self.sessions.iter().any(|s| {
            s.queue.iter().any(|q| q.target.is_some())
                || s.queue_pending.as_ref().is_some_and(|q| {
                    q.target.is_some()
                        || s.turns.last().is_some_and(|t| t.consumed.handoff.is_some())
                })
        })
    }

    pub(super) fn has_ordered_queue(&self) -> bool {
        self.sessions
            .iter()
            .any(|s| !s.queue.is_empty() || s.queue_edit.is_some() || s.queue_pending.is_some())
    }

    pub(super) fn has_timeline(&self) -> bool {
        self.rewind.is_some()
            || self.sessions.iter().any(|s| {
                s.retained_end() != 0
                    || s.turns
                        .iter()
                        .any(|t| t.sent_at.is_some() || t.duration_ms.is_some())
            })
    }

    pub(super) fn has_response_actions(&self) -> bool {
        self.sessions.iter().any(|s| {
            s.fork.is_some()
                || s.draft.quotes.iter().any(|q| q.reply)
                || s.turns.iter().any(|turn| {
                    turn.consumed.quotes.iter().any(|q| q.reply)
                        || turn.items.iter().any(
                            |item| matches!(&item.body, Body::Reply(r) if r.updated_at.is_some()),
                        )
                })
        })
    }

    pub(super) fn has_skills(&self) -> bool {
        self.sessions.iter().any(|s| {
            !s.draft.skills.is_empty() || s.turns.iter().any(|t| !t.consumed.skills.is_empty())
        })
    }

    pub(super) fn has_background(&self) -> bool {
        self.sessions.iter().any(|s| {
            s.turns.iter().any(|t| {
                t.items.iter().any(|item| {
                    matches!(
                        &item.body,
                        Body::Tools { calls } if calls.iter().any(|call| call.background.is_some())
                    )
                })
            })
        })
    }

    fn drafts(&self) -> impl Iterator<Item = &Draft> {
        self.sessions.iter().flat_map(|s| {
            std::iter::once(&s.draft)
                .chain(s.queued.iter())
                .chain(s.queue.iter().chain(&s.queue_edit).map(|q| &q.draft))
                .chain(s.turns.iter().map(|t| &t.consumed))
        })
    }

    pub(super) fn has_excerpts(&self) -> bool {
        self.drafts()
            .any(|d| d.quotes.iter().any(|q| q.source.is_some()))
    }

    pub(super) fn has_reviews(&self) -> bool {
        self.drafts().any(|d| !d.reviews.is_empty())
    }

    pub(super) fn has_quotes(&self) -> bool {
        self.drafts().any(|d| !d.quotes.is_empty())
    }

    pub(super) fn has_agents(&self) -> bool {
        self.preferences.providers.is_some()
            || self.preferences.last_harness.is_some_and(Harness::extra)
            || self
                .drafts()
                .any(|d| d.harness.extra() || d.handoff.as_ref().is_some_and(|h| h.target.extra()))
            || self
                .sessions
                .iter()
                .any(|s| s.bindings.iter().any(|b| b.harness.extra()))
    }

    pub(super) fn has_claude(&self) -> bool {
        self.preferences.claude_command.is_some()
            || self.preferences.claude_favorites.is_some()
            || self.preferences.last_harness == Some(Harness::Claude)
            || self.sessions.iter().any(|s| {
                s.draft.harness == Harness::Claude
                    || s.draft
                        .handoff
                        .as_ref()
                        .is_some_and(|h| h.target == Harness::Claude)
                    || s.bindings.iter().any(|b| b.harness == Harness::Claude)
            })
    }

    fn attachments(&self) -> impl Iterator<Item = &Attachment> {
        self.sessions.iter().flat_map(|s| {
            s.draft
                .attachments
                .iter()
                .chain(s.queued.iter().flat_map(|q| &q.attachments))
                .chain(
                    s.queue
                        .iter()
                        .chain(&s.queue_edit)
                        .flat_map(|q| &q.draft.attachments),
                )
                .chain(s.turns.iter().flat_map(|t| &t.consumed.attachments))
        })
    }

    pub(super) fn sync_attachments(
        &mut self,
        tx: &rusqlite::Transaction<'_>,
        old: Option<&Self>,
    ) -> StoreResult<Vec<String>> {
        let mut removed: HashSet<_> = old
            .into_iter()
            .flat_map(Self::attachments)
            .map(|f| &f.id)
            .collect();
        for file in self.sessions.iter_mut().flat_map(|s| {
            s.draft
                .attachments
                .iter_mut()
                .chain(s.queued.iter_mut().flat_map(|q| &mut q.attachments))
                .chain(
                    s.queue
                        .iter_mut()
                        .chain(&mut s.queue_edit)
                        .flat_map(|q| &mut q.draft.attachments),
                )
                .chain(s.turns.iter_mut().flat_map(|t| &mut t.consumed.attachments))
        }) {
            if file.data.is_some() {
                file.save(tx)?;
            }
            removed.remove(&file.id);
        }
        let mut known: HashSet<_> = old
            .into_iter()
            .flat_map(Self::attachments)
            .map(|f| (&f.id, &f.mime, f.size))
            .collect();
        for file in self.attachments() {
            if known.insert((&file.id, &file.mime, file.size)) {
                file.read(tx)?;
            }
        }
        Ok(removed.into_iter().cloned().collect())
    }

    pub(super) fn legacy_bindings(&self) -> bool {
        self.sessions.iter().all(|s| {
            s.bindings.len() <= 1
                && s.draft.handoff.is_none()
                && s.turns.iter().all(|t| t.consumed.handoff.is_none())
        })
    }

    pub(super) fn session_ids(&self) -> impl Iterator<Item = &str> {
        let removed: HashSet<_> = self
            .projects
            .iter()
            .filter(|p| p.removed)
            .map(|p| &p.id)
            .collect();
        self.sessions
            .iter()
            .filter(move |s| !s.archived && !removed.contains(&s.project_id))
            .map(|s| s.id.as_str())
    }

    pub(super) fn opencode_threads(&self) -> impl Iterator<Item = &str> {
        self.sessions
            .iter()
            .flat_map(|s| &s.bindings)
            .filter(|b| b.harness == Harness::Opencode && !b.thread_id.is_empty())
            .map(|b| b.thread_id.as_str())
    }

    pub(super) fn parse(json: &str) -> StoreResult<Self> {
        let value: Self = serde_json::from_str(json).map_err(|_| StoreError::Invalid)?;
        if !value.valid() {
            return Err(StoreError::Invalid);
        }
        Ok(value)
    }

    fn valid(&self) -> bool {
        self.valid_with_selection(None)
    }

    fn valid_with_selection(&self, selected: Option<&Session>) -> bool {
        let mut projects = HashMap::with_capacity(self.projects.len());
        for p in &self.projects {
            if p.id.is_empty()
                || p.identity.is_empty()
                || !Path::new(&p.path).is_absolute()
                || projects.insert(&p.id, p).is_some()
            {
                return false;
            }
        }
        let mut sessions = HashSet::with_capacity(self.sessions.len());
        let mut drafts = HashSet::with_capacity(self.sessions.len());
        let mut bindings = HashSet::with_capacity(self.sessions.len());
        for s in self.sessions.iter().chain(selected) {
            if s.id.is_empty()
                || s.fork
                    .as_ref()
                    .is_some_and(|f| f.session_id.is_empty() || f.session_id == s.id || !f.valid())
                || ((s.archived || projects.get(&s.project_id).is_some_and(|p| p.removed))
                    && (s.id == self.current || s.protected()))
                || !sessions.insert(&s.id)
                || projects
                    .get(&s.project_id)
                    .is_none_or(|p| p.identity != s.identity)
                || !s.draft.valid()
                || !s.valid_queue()
                || !drafts.insert(&s.draft.id)
            {
                return false;
            }
            let binding = s.active();
            if !s.valid_questions()
                || s.retained_end() > s.turns.len()
                || s.context_starts.last().is_some_and(|&i| i > s.retained)
                || (s.context_starts.first() == Some(&0) && s.fork.is_none())
                || s.context_starts.windows(2).any(|pair| pair[0] >= pair[1])
                || (s.opencode_retained > 0
                    && (s.opencode_retained < s.retained
                        || !s.bindings.iter().any(|b| b.harness == Harness::Opencode)))
                || s.retained_summaries.iter().any(|(key, id)| {
                    !s.turns[..s.retained_end()].iter().any(|t| {
                        t.key == *key
                            && s.binding(&t.binding_id)
                                .is_some_and(|b| b.harness == Harness::Opencode)
                            && t.items
                                .iter()
                                .any(|i| i.id == *id && matches!(i.body, Body::Reply(_)))
                    })
                })
                || s.turns[..s.retained_end()]
                    .iter()
                    .any(|turn| turn.status == Status::Pending)
                || s.bindings.len() > 3
                || s.bindings.iter().enumerate().any(|(i, b)| {
                    s.bindings[..i]
                        .iter()
                        .any(|other| other.harness == b.harness)
                })
                || s.active_binding_id.as_ref() != binding.map(|b| &b.id)
                || binding.is_none() != s.bindings.is_empty()
                || binding.is_some_and(|b| b.harness != s.draft.harness)
                || (s.draft.handoff.is_some() && binding.is_none())
                || s.bindings.iter().any(|b| {
                    b.harness == Harness::Gemini
                        || b.id.is_empty()
                        || b.command.is_empty()
                        || !bindings.insert(&b.id)
                })
            {
                return false;
            }
            let mut turns = HashSet::with_capacity(s.turns.len());
            for (index, turn) in s.turns.iter().enumerate() {
                if turn.status == Status::Pending
                    && (index + 1 != s.turns.len()
                        || binding.is_none_or(|b| b.id != turn.binding_id)
                        || turn.consumed.id != s.draft.id
                        || turn.consumed.revision >= s.draft.revision
                        || !matches!(turn.items.first().map(|item| &item.body),
                            Some(Body::User { text }) if !text.trim().is_empty()))
                {
                    return false;
                }
                if turn.sent_at.is_some_and(|at| at > 8_640_000_000_000_000)
                    || turn.duration_ms.is_some_and(|ms| {
                        ms > MAX_REVISION
                            || turn.sent_at.is_none()
                            || !matches!(
                                turn.status,
                                Status::Completed | Status::Interrupted | Status::Failed
                            )
                    })
                    || turn.key.is_empty()
                    || !turns.insert(&turn.key)
                    || s.binding(&turn.binding_id).is_none_or(|b| {
                        if let Some(h) = &turn.consumed.handoff {
                            b.harness != h.target
                                || h.settings != turn.request
                                || !s
                                    .bindings
                                    .iter()
                                    .any(|source| source.harness == turn.consumed.harness)
                        } else {
                            b.harness != turn.consumed.harness
                        }
                    })
                    || !turn.consumed.valid()
                    || !valid_item_ids(&turn.items)
                {
                    return false;
                }
            }
        }
        self.revision <= MAX_REVISION
            && self
                .preferences
                .providers
                .as_ref()
                .is_none_or(|p| p.keys().all(|k| crate::agents::parse(k).is_ok()))
            && self.preferences.last_harness != Some(Harness::Gemini)
            && (self.current.is_empty() || sessions.contains(&self.current))
    }

    pub(super) fn reserve_writers(&self, previous: Option<&Self>) -> StoreResult<()> {
        let roots: HashMap<_, _> = self.projects.iter().map(|p| (&p.id, p)).collect();
        for candidate in &self.sessions {
            let Some(turn) = candidate.turns.last() else {
                continue;
            };
            if turn.status != Status::Pending || turn.request.mode == Mode::ReadOnly {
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
                    t.request.mode != Mode::ReadOnly
                        && (t.status == Status::Pending || session.needs_review)
                })
            {
                continue;
            }
            if self.overlaps(project, session) {
                return Err(StoreError::WriterBusy(session.id.clone()));
            }
        }
        Ok(())
    }

    pub(super) fn check_update(&self, previous: Option<&Self>) -> StoreResult<()> {
        if self.revision != previous.map_or(0, |old| old.revision) + 1 {
            return Err(StoreError::StaleRevision);
        }
        if let Some(id) = &self.delete_session
            && (previous.is_none_or(|s| !s.sessions.iter().any(|row| row.id == *id))
                || self.sessions.iter().any(|row| row.id == *id))
        {
            return Err(StoreError::Invalid);
        }
        if let Some(id) = &self.fresh_session
            && (self.rewind.is_some()
                || self.move_session.is_some()
                || self.delete_session.is_some()
                || previous.is_none_or(|old| !old.sessions.iter().any(|s| &s.id == id)))
        {
            return Err(StoreError::Invalid);
        }
        if let Some(action) = &self.rewind {
            self.check_rewind(previous.ok_or(StoreError::Invalid)?, action)?;
        }
        if let Some(id) = &self.move_session
            && (self.rewind.is_some()
                || self.delete_session.is_some()
                || previous.is_none_or(|old| !old.sessions.iter().any(|s| &s.id == id)))
        {
            return Err(StoreError::Invalid);
        }
        let Some(previous) = previous else {
            return Ok(());
        };
        let projects: HashMap<_, _> = self.projects.iter().map(|p| (&p.id, p)).collect();
        for old in &previous.projects {
            let Some(new) = projects.get(&old.id) else {
                if old.id.starts_with("solo:")
                    && previous.sessions.iter().any(|s| {
                        s.project_id == old.id
                            && Some(&s.id)
                                == self.delete_session.as_ref().or(self.move_session.as_ref())
                    })
                {
                    continue;
                }
                return Err(StoreError::Invalid);
            };
            if new.path != old.path || new.identity != old.identity {
                return Err(StoreError::Invalid);
            }
        }
        let sessions: HashMap<_, _> = self.sessions.iter().map(|s| (&s.id, s)).collect();
        for old in &previous.sessions {
            let Some(new) = sessions.get(&old.id) else {
                if Some(&old.id) == self.delete_session.as_ref() && !old.protected() {
                    continue;
                }
                return Err(StoreError::Invalid);
            };
            if old.protected() && (new.archived || projects[&new.project_id].removed) {
                return Err(StoreError::Invalid);
            }
            if self.move_session.as_ref() == Some(&old.id) {
                let target = projects[&new.project_id];
                if !old.can_move_to(new)
                    || target.removed
                    || target.id.starts_with("solo:")
                    || !previous
                        .projects
                        .iter()
                        .any(|p| p.id == target.id && !p.removed)
                    || previous
                        .projects
                        .iter()
                        .any(|p| p.id == old.project_id && p.removed)
                    || crate::projects::verify(&target.path, &target.identity).is_err()
                {
                    return Err(StoreError::Invalid);
                }
                continue;
            }
            if new.project_id != old.project_id
                || new.draft.id != old.draft.id
                || new.fork != old.fork
            {
                return Err(StoreError::Invalid);
            }
            if new.draft.revision < old.draft.revision
                || (new.draft.revision == old.draft.revision && new.draft != old.draft)
            {
                return Err(StoreError::StaleDraft);
            }
            if self.rewind.as_ref().is_some_and(|r| r.session_id == old.id) {
                continue;
            }
            let fresh = self.fresh_session.as_ref() == Some(&old.id);
            let valid_context = if fresh {
                old.starts_fresh(new)
            } else {
                new.retained == old.retained
                    && new.opencode_retained == old.opencode_retained
                    && new.retained_summaries == old.retained_summaries
                    && new.context_starts == old.context_starts
            };
            if !valid_context
                || new.turns.len() < old.turns.len()
                || old.turns.iter().zip(&new.turns).any(|(before, after)| {
                    if before.status != Status::Pending {
                        return before != after;
                    }
                    before.key != after.key
                        || before.sent_at != after.sent_at
                        || before.binding_id != after.binding_id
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
                if old.needs_review
                    || (pending.consumed.handoff.is_some()
                        && (old.active().is_none()
                            || old.active_binding_id == new.active_binding_id))
                {
                    return Err(StoreError::Invalid);
                }
                if pending.consumed.revision < old.draft.revision
                    || (pending.consumed.revision == old.draft.revision
                        && pending.consumed != old.draft)
                {
                    return Err(StoreError::StaleDraft);
                }
            }
            if new.bindings.len() > old.bindings.len()
                && (new.bindings.len() != old.bindings.len() + 1
                    || new
                        .active_binding_id
                        .as_deref()
                        .is_none_or(|id| old.binding(id).is_some()))
            {
                return Err(StoreError::Invalid);
            }
            if let Some(source) = old.active()
                && old.active_binding_id != new.active_binding_id
            {
                let Some(t) = new.turns.last() else {
                    return Err(StoreError::Invalid);
                };
                let start = t.status == Status::Pending
                    && new.turns.len() == old.turns.len() + 1
                    && !old.needs_review
                    && old.turns.last().is_none_or(|v| v.status != Status::Pending)
                    && t.consumed.handoff.is_some()
                    && t.consumed.harness == source.harness;
                let rollback = old
                    .turns
                    .last()
                    .is_some_and(|v| v.status == Status::Pending && v.key == t.key)
                    && t.consumed.handoff.is_some()
                    && matches!(t.status, Status::NotSent | Status::Failed)
                    && new.draft.harness == t.consumed.harness;
                if !start && !rollback {
                    return Err(StoreError::Invalid);
                }
            }
            for bound in &old.bindings {
                let b = new.binding(&bound.id).ok_or(StoreError::Invalid)?;
                let can_repair_command = bound.thread_id.is_empty()
                    && old
                        .turns
                        .iter()
                        .filter(|t| t.binding_id == b.id)
                        .all(|t| matches!(t.status, Status::NotSent));
                if b.id != bound.id
                    || b.harness != bound.harness
                    || (b.command != bound.command && !can_repair_command)
                    || (!fresh && !bound.thread_id.is_empty() && b.thread_id != bound.thread_id)
                {
                    return Err(StoreError::Invalid);
                }
            }
        }
        Ok(())
    }
}
