import { steerPrefix } from "./contracts";
import type { Binding, Draft, Harness, Settings } from "./contracts";
import type { Chat } from "./daily";

export const contextLimit = 16000;
export const harnessNames = { codex: "Codex", opencode: "OpenCode", claude: "Claude Code" };
export const harnessLabel = (h: Harness) => harnessNames[h];
export function handoffLabel(draft: Draft) {
  return draft.handoff && harnessLabel(draft.harness ?? "codex") + " → " + harnessLabel(draft.handoff.target);
}

type Log = Pick<Chat["log"], "turns" | "hiddenReplies">;
type Excerpt = { id: string; turn: number; text: string; kind: "request" | "comment" | "reply" | "source" | "retry" };

// Read the original user input, never the transport prompt (which also contains
// older transfers, expanded skills, attachments and source text).
export function handoffOptions({ turns, hiddenReplies }: Log, target: Harness, expand = true) {
  const groups: Excerpt[][] = [];
  for (let i = turns.length - 1; i >= 0; i--) {
    const turn = turns[i];
    const { handoff, text, quotes, files } = turn.consumed;
    // A prior transfer is a disclosure boundary, including for the manual picker.
    if (handoff?.target === target) {
      if ((turn.status === "notSent" || turn.status === "failed") && handoff.context.trim())
        groups.push([{ id: turn.key, turn: i + 1, kind: "retry", text: handoff.context }]);
      break;
    }
    if (!handoff && (turn.consumed.harness ?? "codex") === target) continue;
    if (turn.status !== "completed" || text.trim() === "/compact") continue;
    const group: Excerpt[] = [];
    function add(kind: Excerpt["kind"], label: string, raw: string) {
      const value = raw.trim();
      const width = kind === "reply" ? 4000 : 2000;
      // The editor can retrieve a clipped tail without enlarging the default
      // transfer or cutting a UTF-16 surrogate pair in half.
      for (let start = 0, part = 1; start < value.length; part++) {
        const rest = value.slice(start);
        const fragment = clip(rest, width);
        group.push({
          id: turn.key + "-" + group.length, turn: i + 1, kind,
          text: label + (part > 1 ? "（续 " + part + "）" : "") + "\n" + fragment,
        });
        if (!expand || fragment.length === rest.length) break;
        start += fragment.length - 1;
      }
    }
    add("request", "用户", text);
    for (const q of quotes ?? []) {
      add("comment", "用户批注", q.comment);
      add("source", "引用原文", q.text);
    }
    for (const file of files) add("source", "文件引用", "@" + file);
    for (const item of turn.items) {
      if (item.kind === "status" && item.text.startsWith(steerPrefix))
        add("comment", "用户补充", item.text.slice(steerPrefix.length));
    }
    add("reply", "助手", turn.items.flatMap((item) =>
      item.kind === "reply" && !hiddenReplies.has(item) ? [item.text] : []
    ).join("\n"));
    groups.push(group);
  }
  return groups.reverse().flat();
}

export function contextFor(log: Log, target: Harness) {
  const options = handoffOptions(log, target, false);
  const latest = options.slice().reverse();
  // Spend the budget on instructions before answers, then restore chronology.
  const priority = [
    options.find((e) => e.kind === "retry"),
    options.find((e) => e.kind === "request"),
    latest.find((e) => e.kind === "request"),
    ...latest.filter((e) => e.kind === "comment"),
    ...latest.filter((e) => e.kind === "request"),
    ...latest.filter((e) => e.kind === "reply"),
  ];
  let remaining = contextLimit;
  const included = new Set<Excerpt>();
  for (const entry of priority) {
    if (!entry || included.has(entry)) continue;
    const cost = entry.text.length + (included.size ? 2 : 0);
    if (cost > remaining) continue;
    included.add(entry);
    remaining -= cost;
  }
  return options.filter((e) => included.has(e)).map((e) => e.text).join("\n\n");
}

function clip(text: string, limit: number) {
  if (text.length <= limit) return text;
  return text.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, "") + "…";
}

// Switch workers only after the pending turn is on disk. Each resumes its own ID.
export function activate(c: Chat, binding: Binding, settings: Settings) {
  const t = c.codex;
  t.detach();
  c.bindingId = binding.id;
  c.command = binding.command;
  c.log.lastCommand = binding.command;
  t.harness.set(binding.harness);
  t.mode.set(settings.mode);
  t.selected.set(settings.model);
  t.effort.set(settings.effort);
  t.threadId.set(binding.threadId);
  t.model.set(binding.confirmedModel);
  t.turnId.set("");
  t.applied.set(binding.confirmedModel);
  t.appliedEffort.set("");
  t.appliedMode.set("confirm");
  t.clearTelemetry();
}
