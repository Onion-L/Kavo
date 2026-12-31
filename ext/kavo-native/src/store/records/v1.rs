use super::*;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Workspace {
    revision: u64,
    projects: Vec<Project>,
    sessions: Vec<Single>,
    current: String,
    preferences: Preferences,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Single {
    id: String,
    project_id: String,
    identity: String,
    title: String,
    updated: u64,
    draft: Draft,
    #[serde(deserialize_with = "Deserialize::deserialize")]
    binding: Option<Binding>,
    turns: Vec<Turn>,
    needs_review: bool,
}

impl Snapshot {
    pub(in crate::store) fn from_v1(raw: &str) -> StoreResult<Self> {
        let old: Workspace = serde_json::from_str(raw).map_err(|_| StoreError::Incompatible)?;
        if old.preferences.opencode_command.is_some()
            || old.preferences.opencode_favorites.is_some()
            || old.preferences.last_harness.is_some()
        {
            return Err(StoreError::Incompatible);
        }
        let mut sessions = Vec::with_capacity(old.sessions.len());
        for session in old.sessions {
            match session.binding.as_ref().map(|b| b.harness) {
                Some(Harness::Gemini) => return Err(StoreError::UnsupportedGemini),
                Some(Harness::Codex) | None => {}
                Some(_) => return Err(StoreError::Incompatible),
            }
            if session.draft.harness != Harness::Codex {
                return Err(StoreError::Incompatible);
            }
            sessions.push(Session {
                archived: false,
                pinned: false,
                unread: false,
                dismissed_failure: false,
                fork: None,
                id: session.id,
                project_id: session.project_id,
                identity: session.identity,
                title: session.title,
                updated: session.updated,
                draft: session.draft,
                queued: None,
                queue: Vec::new(),
                queue_edit: None,
                queue_pending: None,
                pending_questions: Vec::new(),
                active_binding_id: session.binding.as_ref().map(|b| b.id.clone()),
                bindings: session.binding.into_iter().collect(),
                retained: 0,
                context_starts: vec![],
                opencode_retained: 0,
                retained_summaries: vec![],
                turn_offset: 0,
                turns: session.turns,
                needs_review: session.needs_review,
            });
        }
        let value = Snapshot {
            delete_session: None,
            move_session: None,
            fresh_session: None,
            rewind: None,
            revision: old.revision,
            projects: old.projects,
            sessions,
            current: old.current,
            preferences: old.preferences,
        };
        if !value.valid() {
            return Err(StoreError::Incompatible);
        }
        Ok(value)
    }
}
