import { batch } from "nsh";
import type { Chat } from "../daily";
import type { Draft, Turn } from "../contracts";
import { draftOf } from "../history";

// Only the content is durable. An arm belongs to this exact live turn and
// binding. No recovery, ordinary send, retry or review action can recreate it.
export type FollowUp = {
  turn: Turn;
  draft: Draft;
  path: string;
  identity: string;
  command: string;
  threadId: string;
};

export function canQueue(c: Chat) {
  const t = c.codex;
  return t.busy() && !!t.threadId() && !t.stopping() && !t.needsReview() &&
    !c.cancelled && !!c.command && !c.handoff() && !c.importing() && !c.queued() &&
    c.log.turns.at(-1)?.status === "pending" && !c.draft().trimStart().startsWith("/") &&
    !!(c.draft().trim() || c.files().length || c.quotes().some((q) => !q.reply) || c.attachments().length);
}

export function enqueue(c: Chat) {
  if (!canQueue(c)) return;
  const draft = draftOf(c);
  const arm: FollowUp = {
    turn: c.log.turns.at(-1)!, draft, path: c.project.path, identity: c.project.identity,
    command: c.command, threadId: c.codex.threadId(),
  };
  batch(() => {
    c.queued.set(draft);
    c.queueAfter.set(arm);
    c.editDraft("", []);
    c.files.set([]);
    c.quotes.set([]);
    c.attachments.set([]);
  });
  return arm;
}

export function matches(c: Chat, arm: FollowUp) {
  const t = c.codex;
  const { draft, turn } = arm;
  const { model, effort, mode } = draft.settings;
  return c.queued() === draft && !c.cancelled && !t.needsReview() && !c.handoff() &&
    !t.stopping() && !t.waiting() && !t.steerUnconfirmed() && c.log.turns.at(-1) === turn &&
    turn.bindingId === c.bindingId && t.harness() === (draft.harness ?? "codex") &&
    c.project.path === arm.path && c.project.identity === arm.identity &&
    c.command === arm.command && t.threadId() === arm.threadId &&
    t.selected() === model && t.effort() === effort && t.mode() === mode;
}

function editorOccupied(c: Chat) {
  return !!(c.draft() || c.files().length || c.quotes().length || c.attachments().length ||
    c.skills().length || c.importing() || c.handoff());
}

export function withdraw(c: Chat, edit: boolean) {
  const draft = c.queued();
  if (!draft || c.dequeueing()) return;
  if (edit && editorOccupied(c)) {
    c.error.set("请先处理输入框里的草稿或交接，再编辑待发消息。");
    return;
  }
  batch(() => {
    c.queueAfter.set(undefined);
    c.queued.set(undefined);
    if (!edit) return;
    c.editDraft(draft.text, draft.skills ?? []);
    c.files.set(draft.files);
    c.quotes.set(draft.quotes ?? []);
    c.attachments.set(draft.attachments ?? []);
  });
}
