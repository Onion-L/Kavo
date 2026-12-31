use super::*;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(in crate::store) struct Rewind {
    pub(in crate::store) session_id: String,
    pub(in crate::store) turn_key: String,
    pub(in crate::store) restore_files: bool,
}

impl Snapshot {
    pub(super) fn overlaps(&self, project: &Project, peer: &Session) -> bool {
        self.projects
            .iter()
            .find(|p| p.id == peer.project_id)
            .is_none_or(|root| {
                Path::new(&project.path).starts_with(&root.path)
                    || Path::new(&root.path).starts_with(&project.path)
                    || project.identity.trim_start_matches("solo:")
                        == root.identity.trim_start_matches("solo:")
            })
    }

    pub(super) fn check_rewind(&self, previous: &Self, action: &Rewind) -> StoreResult<()> {
        let id = &action.session_id;
        let old = previous
            .sessions
            .iter()
            .find(|s| &s.id == id)
            .ok_or(StoreError::Invalid)?;
        let new = self
            .sessions
            .iter()
            .find(|s| &s.id == id)
            .ok_or(StoreError::Invalid)?;
        let index = old
            .turns
            .iter()
            .position(|t| t.key == action.turn_key)
            .ok_or(StoreError::Invalid)?;
        let target = &old.turns[index];
        let Some(Body::User { text }) = target.items.first().map(|i| &i.body) else {
            return Err(StoreError::Invalid);
        };
        let input = &target.consumed;
        let draft = &new.draft;
        let command = input.text.is_empty()
            && input.files.is_empty()
            && input.attachments.is_empty()
            && input.quotes.is_empty()
            && input.reviews.is_empty();
        let binding = old.binding(&target.binding_id).ok_or(StoreError::Invalid)?;
        if self.delete_session.is_some()
            || &self.current != id
            || &previous.current != id
            || old.protected()
            || old.archived
            || new.archived
            || new.needs_review
            || target.status == Status::NotSent
            || text == "/compact"
            || new.turns != old.turns[..index]
            || new.retained != index
            || new
                .context_starts
                .iter()
                .ne(old.context_starts.iter().take_while(|&&i| i <= index))
            || new.opencode_retained != 0
            || draft.revision <= old.draft.revision
            || draft.handoff.is_some()
            || draft.text != *if command { text } else { &input.text }
            || draft.files != input.files
            || draft.skills != input.skills
            || draft.attachments != input.attachments
            || draft.quotes != input.quotes
            || draft.reviews != input.reviews
            || draft.harness != binding.harness
            || draft.settings.model != target.request.model
            || draft.settings.effort != target.request.effort
            || !matches!(draft.settings.mode, Mode::ReadOnly | Mode::Confirm)
            || ((old.draft.settings.mode == Mode::ReadOnly
                || target.request.mode == Mode::ReadOnly)
                && draft.settings.mode != Mode::ReadOnly)
            || (index == 0 && !new.bindings.is_empty())
            || (index > 0
                && (new.active_binding_id.as_ref() != Some(&target.binding_id)
                    || new.bindings.len() != old.bindings.len()
                    || new.bindings.iter().any(|b| {
                        !b.thread_id.is_empty()
                            || !b.confirmed_model.is_empty()
                            || old.binding(&b.id).is_none_or(|prior| {
                                prior.harness != b.harness || prior.command != b.command
                            })
                    })))
        {
            return Err(StoreError::Invalid);
        }
        if action.restore_files {
            let project = previous
                .projects
                .iter()
                .find(|p| p.id == old.project_id)
                .ok_or(StoreError::Invalid)?;
            for state in [previous, self] {
                for peer in &state.sessions {
                    if peer.protected() && state.overlaps(project, peer) {
                        return Err(StoreError::WriterBusy(peer.id.clone()));
                    }
                }
            }
        }
        Ok(())
    }
}
