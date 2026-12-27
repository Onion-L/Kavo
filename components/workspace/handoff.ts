import type { Binding, Draft, Harness, Settings } from "./contracts";
import type { Chat } from "./daily";

export const contextLimit = 16000;
export const harnessNames = { codex: "Codex", opencode: "OpenCode", claude: "Claude Code" };
export const harnessLabel = (h: Harness) => harnessNames[h];
export function handoffLabel(draft: Draft) {
  return draft.handoff && harnessLabel(draft.harness ?? "codex") + " → " + harnessLabel(draft.handoff.target);
}

// Do not reintroduce excerpts edited out during a previous transfer.
// Take only completed pairs from the other thread, never tools or attachments.
export function contextFor({ turns, hiddenReplies }: Chat["log"], target: Harness) {
  let seed = "";
  const recent: string[] = [];
  let size = 0;
  for (let i = turns.length - 1; i >= 0; i--) {
    const turn = turns[i];
    const { handoff, text } = turn.consumed;
    if (handoff?.target === target) {
      if (turn.status === "notSent" || turn.status === "failed") seed = handoff.context;
      break;
    }
    if (!handoff && (turn.consumed.harness ?? "codex") === target) continue;
    if (turn.status !== "completed" || text.trim() === "/compact") continue;
    const reply = turn.items.flatMap((item) =>
      item.kind === "reply" && !hiddenReplies.has(item) ? [item.text] : []
    ).join("\n");
    const block = [text.trim() && "用户\n" + clip(text.trim(), 2000), reply && "助手\n" + clip(reply, 4000)]
      .filter(Boolean).join("\n\n");
    if (!block) continue;
    if (size + block.length <= 12000) {
      recent.unshift(block);
      size += block.length + 2;
    } else if (text.trim()) seed = "早期请求\n" + clip(text.trim(), 2000);
  }
  return clip([seed, ...recent].filter(Boolean).join("\n\n"), contextLimit);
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
  t.appliedMode.set("readOnly");
  t.usage.set(undefined);
  t.lastCompact.set(undefined);
}
