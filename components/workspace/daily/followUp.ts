import { batch } from "nsh";
import type { Chat } from "../daily";
import type { Draft, QueueItem, Turn } from "../contracts";
import { draftOf } from "../history";

export type QueueScope = {
  turn: Turn | undefined;
  path: string;
  identity: string;
  command: string;
  threadId: string;
};
export type FollowUp = { scope: QueueScope; item: QueueItem; drain: boolean };
export type QueueAction = "up" | "down" | "remove" | "edit" | "cancel";

export function composerKeys(commandEnter: boolean) {
  return commandEnter
    ? { send: "mod+enter", queue: "mod+shift+enter", newline: "enter", first: "mod+alt+enter" }
    : { send: "enter", queue: "mod+enter", newline: "shift+enter", first: "mod+shift+enter" };
}

export function scopeFor(c: Chat, turn: Turn | undefined): QueueScope {
  return { turn, path: c.project.path, identity: c.project.identity,
    command: c.command, threadId: c.codex.threadId() };
}

export function destinationOf(item: QueueItem) {
  const { draft, target } = item;
  return target ?? { harness: draft.harness ?? "codex", ...draft.settings };
}

export function ownsQueue(c: Chat, turn: Turn | undefined) {
  if (!c.codex.threadId()) {
    return !c.command && !c.log.retained && c.log.bindings.every((b) => !b.threadId) &&
      c.log.turns.every((t) => t.status === "notSent");
  }
  if (!turn || !c.command) return false;
  if (c.bindingId === turn.bindingId) return true;
  return (turn.status === "notSent" || turn.status === "failed") && !!turn.consumed.handoff &&
    turn.consumed.harness === c.codex.harness() && c.log.bindings.some((b) =>
      b.id === c.bindingId && b.harness === c.codex.harness() &&
      b.command === c.command && b.threadId === c.codex.threadId());
}

export function matches(c: Chat, job: FollowUp) {
  const { item, scope } = job;
  const t = c.codex;
  return !c.cancelled && !c.handoff() && !c.queueEdit() && !c.queueChoosing() && !t.needsReview() &&
    !t.stopping() && !t.blocking() && c.queued().includes(item) && item.draft.settings.mode === t.mode() &&
    c.log.turns.at(-1) === scope.turn && ownsQueue(c, scope.turn) &&
    c.project.path === scope.path && c.project.identity === scope.identity &&
    c.command === scope.command && t.threadId() === scope.threadId;
}

export function canQueue(c: Chat) {
  const t = c.codex;
  if (c.dequeueing() || c.importing() || c.handoff() || c.draft().trimStart().startsWith("/") ||
      !(c.draft().trim() || c.files().length || c.quotes().some((q) => !q.reply) || c.reviews().length || c.attachments().length)) return false;
  if (c.queueEdit()) return true;
  if (!t.busy()) return !c.busy() && !t.needsReview() && ownsQueue(c, c.log.turns.at(-1));
  return !!t.threadId() && !t.stopping() && !t.needsReview() && !c.cancelled &&
    !!c.command && c.log.turns.at(-1)?.status === "pending";
}

function putEditor(c: Chat, draft?: Draft) {
  c.editDraft(draft?.text ?? "", draft?.skills ?? []);
  c.files.set(draft?.files ?? []);
  c.quotes.set(draft?.quotes ?? []);
  c.reviews.set(draft?.reviews ?? []);
  c.attachments.set(draft?.attachments ?? []);
}

export function enqueue(c: Chat, key: string) {
  if (!canQueue(c)) return;
  const draft = draftOf(c);
  const edit = c.queueEdit();
  batch(() => {
    if (edit) {
      c.queued.update((list) => list.map((item) => item.key === edit.key ? { ...item, draft } : item));
      c.queueEdit.set(undefined);
      putEditor(c, edit.draft);
    } else {
      if (c.busy() && !c.queued().length) c.queueAfter.set(scopeFor(c, c.log.turns.at(-1)));
      c.queued.update((list) => [...list, { key, draft, fresh: c.fresh() || undefined }]);
      c.fresh.set(false);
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
    if (c.importing() || c.handoff() || c.fresh()) return;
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

export function targetsCurrentTurn(c: Chat, item: QueueItem) {
  const request = c.log.turns.at(-1)?.request;
  const dest = destinationOf(item);
  return !!request && dest.harness === c.codex.harness() && request.mode === c.codex.mode() &&
    request.mode === item.draft.settings.mode && request.model === dest.model && request.effort === dest.effort;
}

export function canPromote(c: Chat, item: QueueItem) {
  const d = item.draft;
  return !item.fresh && !c.fresh() && !c.queueChoosing() && !c.dequeueing() && !c.queueEdit() && !c.handoff() &&
    c.codex.canSteer() && targetsCurrentTurn(c, item) &&
    !d.files.length && !d.attachments?.length && !d.skills?.length && !d.quotes?.length &&
    !d.reviews?.length && !!d.text.trim() && !d.text.trimStart().startsWith("/");
}

export function putBack(c: Chat, item: QueueItem, index: number) {
  c.queueAfter.set(undefined);
  if (c.queued().some((q) => q.key === item.key)) return false;
  const list = c.queued().slice();
  list.splice(index, 0, item);
  c.queued.set(list);
  return true;
}
