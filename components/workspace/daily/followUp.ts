import { batch } from "nsh";
import type { Chat } from "../daily";
import type { Draft, QueueItem, Turn } from "../contracts";
import { draftOf } from "../history";

// An automatic continuation belongs to one live turn. Neither a database
// snapshot nor an unrelated successful send can release a paused queue.
export type QueueScope = {
  turn: Turn;
  path: string;
  identity: string;
  command: string;
  threadId: string;
};
export type FollowUp = { scope: QueueScope; item: QueueItem; drain: boolean };
export type QueueAction = "up" | "down" | "remove" | "edit" | "cancel";

export function scopeFor(c: Chat, turn: Turn): QueueScope {
  return { turn, path: c.project.path, identity: c.project.identity,
    command: c.command, threadId: c.codex.threadId() };
}

export function sameSettings(c: Chat, draft: Draft) {
  const { model, effort, mode } = draft.settings;
  const t = c.codex;
  return (draft.harness ?? "codex") === t.harness() && model === t.selected() &&
    effort === t.effort() && mode === t.mode();
}

export function matches(c: Chat, job: FollowUp) {
  const { item, scope } = job;
  const t = c.codex;
  return !c.cancelled && !c.handoff() && !c.queueEdit() && !t.needsReview() &&
    !t.stopping() && !t.waiting() && c.queued().includes(item) && sameSettings(c, item.draft) &&
    c.log.turns.at(-1) === scope.turn && c.bindingId === scope.turn.bindingId &&
    c.project.path === scope.path && c.project.identity === scope.identity &&
    c.command === scope.command && !!scope.threadId && t.threadId() === scope.threadId;
}

export function canQueue(c: Chat) {
  const t = c.codex;
  if (c.dequeueing() || c.importing() || c.handoff() || c.draft().trimStart().startsWith("/") ||
      !(c.draft().trim() || c.files().length || c.quotes().some((q) => !q.reply) || c.attachments().length)) return false;
  if (c.queueEdit()) return true;
  if (!t.busy()) return !c.busy() && !!c.queued().length && !t.needsReview();
  return !!t.threadId() && !t.stopping() && !t.needsReview() && !c.cancelled &&
    !!c.command && c.log.turns.at(-1)?.status === "pending";
}

function putEditor(c: Chat, draft?: Draft) {
  c.editDraft(draft?.text ?? "", draft?.skills ?? []);
  c.files.set(draft?.files ?? []);
  c.quotes.set(draft?.quotes ?? []);
  c.attachments.set(draft?.attachments ?? []);
}

export function enqueue(c: Chat, key: string) {
  if (!canQueue(c)) return;
  const draft = draftOf(c);
  const edit = c.queueEdit();
  batch(() => {
    if (edit) {
      c.queued.update((list) => list.map((item) => item.key === edit.key ? { key: edit.key, draft } : item));
      c.queueEdit.set(undefined);
      putEditor(c, edit.draft);
    } else {
      if (!c.queued().length) c.queueAfter.set(scopeFor(c, c.log.turns.at(-1)!));
      c.queued.update((list) => [...list, { key, draft }]);
      putEditor(c);
    }
  });
}

export function changeQueue(c: Chat, item: QueueItem, action: QueueAction) {
  const list = c.queued();
  const index = list.indexOf(item);
  if (index < 0 || c.dequeueing()) return;
  const edit = c.queueEdit();
  if (edit) {
    if (action !== "cancel" || edit.key !== item.key || c.importing()) return;
    batch(() => {
      c.queueEdit.set(undefined);
      putEditor(c, edit.draft);
    });
    return;
  }
  if (action === "edit") {
    if (c.importing() || c.handoff()) return;
    const draft = draftOf(c);
    batch(() => {
      c.queueEdit.set({ key: item.key, draft });
      putEditor(c, item.draft);
    });
    return;
  }
  if (action === "cancel") return;
  const next = list.slice();
  if (action === "remove") next.splice(index, 1);
  else {
    const to = index + (action === "up" ? -1 : 1);
    if (!next[to]) return;
    [next[index], next[to]] = [next[to], next[index]];
  }
  c.queued.set(next);
  if (!next.length) c.queueAfter.set(undefined);
}

export function canPromote(c: Chat, item: QueueItem) {
  const d = item.draft;
  const request = c.log.turns.at(-1)?.request;
  return request?.mode === d.settings.mode && request.model === d.settings.model &&
    request.effort === d.settings.effort && !c.dequeueing() && !c.queueEdit() && !c.handoff() && c.codex.canSteer() &&
    sameSettings(c, d) && !d.files.length && !d.attachments?.length && !d.skills?.length &&
    !d.quotes?.length && !!d.text.trim() && !d.text.trimStart().startsWith("/");
}

export function putBack(c: Chat, item: QueueItem, index: number) {
  c.queueAfter.set(undefined);
  if (c.queued().some((q) => q.key === item.key)) return false;
  const list = c.queued().slice();
  list.splice(index, 0, item);
  c.queued.set(list);
  return true;
}
