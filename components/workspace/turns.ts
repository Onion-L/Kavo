import type { ToolGroup } from "./codex";
import type { Message } from "./preview";

export type Turn = {
  start: number;
  user?: Extract<Message, { kind: "user" | "reply" | "bullet" }>;
  tools: ToolGroup[];
  body: { index: number; message: Message }[];
  answer: string;
  answerIndex: number;
  updatedAt?: number;
  intermediate?: boolean;
};

type Edit = { before?: symbol; after: symbol; index: number; tools?: readonly ToolGroup[] };
const edits = new WeakMap<Message[], Edit>();

export function toolGroups(messages: Message[]) {
  let edit = edits.get(messages);
  if (!edit) {
    edit = { after: Symbol(), index: 0 };
    edits.set(messages, edit);
  }
  return edit.tools ??= messages.filter((message) => message.kind === "tools");
}

export function withMessage(messages: Message[], index: number, message: Message) {
  const next = messages.slice();
  next[index] = message;
  const previous = edits.get(messages);
  const tools = message.kind === "tools" || messages[index]?.kind === "tools" ? undefined : previous?.tools;
  edits.set(next, { before: previous?.after, after: Symbol(), index, tools });
  return next;
}

export function projectTurns() {
  let previous: Message[] = [];
  let turns: Turn[] = [];
  return (messages: Message[]) => {
    if (messages === previous) return turns;
    const edit = edits.get(messages);
    let changed = 0;
    if (edit?.before && edit.before === edits.get(previous)?.after) {
      changed = edit.index;
    } else {
      while (changed < messages.length && previous[changed] === messages[changed]) changed++;
      if (!edit) edits.set(messages, { after: Symbol(), index: 0 });
    }
    let keep = turns.length;
    while (keep && turns[keep - 1].start >= changed) keep--;
    const boundary = (list: Message[]) => changed === list.length || list[changed]?.kind === "user";
    if (keep && !(boundary(previous) && boundary(messages))) changed = turns[--keep].start;
    previous = messages;
    turns = turns.slice(0, keep);
    let turn: Turn | undefined;
    for (let index = changed; index < messages.length; index++) {
      const message = messages[index];
      if (!turn || message.kind === "user") {
        turn = { start: index, tools: [], body: [], answer: "", answerIndex: -1 };
        turns.push(turn);
      }
      if (message.kind === "user") turn.user = message;
      else if (message.kind === "tools") turn.tools.push(message);
      else {
        turn.body.push({ index, message });
        if (message.kind === "reply" && message.text.trim()) {
          if (turn.answerIndex >= 0) turn.intermediate = true;
          turn.answer = message.text;
          turn.answerIndex = index;
          turn.updatedAt = message.updatedAt;
        }
      }
    }
    return turns;
  };
}
