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

// A predecessor token lets a mounted reader skip comparing the entire history
// for every reply delta, without retaining a chain of old message arrays.
const edits = new WeakMap<Message[], { before?: symbol; after: symbol; index: number }>();

export function withMessage(messages: Message[], index: number, message: Message) {
  const next = messages.slice();
  next[index] = message;
  edits.set(next, { before: edits.get(messages)?.after, after: Symbol(), index });
  return next;
}

// Only group the presentation. Item ids can be reused across different turns.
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
      // Replacements, rollbacks and batched events can change any prefix.
      while (changed < messages.length && previous[changed] === messages[changed]) changed++;
      if (!edit) edits.set(messages, { after: Symbol(), index: 0 });
    }
    // Keep whole, unchanged turns only, including when a new user turn starts.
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
