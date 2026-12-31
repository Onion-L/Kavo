import { handoffEvidence } from "./handoffEvidence";
import { maskSensitiveText } from "./redaction";
import { steerPrefix } from "./contracts";
import type { Binding, Draft, Harness, Item, Settings } from "./contracts";
import type { Chat } from "./daily";

export const contextLimit = 16000;
export const harnessNames = { codex: "Codex", opencode: "OpenCode", claude: "Claude Code", glm: "GLM Agent", kimi: "Kimi Code", antigravity: "Antigravity", grok: "Grok Build", pi: "Pi" };
export const harnessLabel = (h: Harness) => harnessNames[h];
export function handoffLabel(draft: Draft) {
  return draft.handoff && harnessLabel(draft.harness ?? "codex") + " → " + harnessLabel(draft.handoff.target);
}

type Log = Pick<Chat["log"], "turns" | "hiddenReplies"> & { contextStarts?: number[] };
type Excerpt = {
  id: string;
  turn: number;
  text: string;
  kind: "request" | "comment" | "evidence" | "reply" | "partial" | "source" | "retry";
  clipped?: boolean;
};

function excerptText(raw: string) {
  return maskSensitiveText(raw).replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*$/, "[私钥已隐藏]");
}

export function sideActivity(request: string, items: readonly Item[], project: string) {
  const summary = (text: string, limit: number) => clip(excerptText(text).replace(/\s+/g, " ").trim(), limit);
  const heading = "主会话仍在执行。以下是未完成的活动摘要，仅供参考。请回答旁支问题，不要接手或重复主任务。";
  const prompt = summary(request, 2000);
  const header = prompt ? heading + "\n用户：" + prompt : heading;
  let remaining = 8000 - header.length;
  const lines: string[] = [];
  function add(label: string, value: string) {
    const text = summary(value, 1200);
    if (!text || remaining <= label.length + 1) return;
    const line = clip("\n" + label + text, remaining);
    lines.push(line);
    remaining -= line.length;
  }
  for (let i = items.length - 1; i >= 0 && remaining > 1; i--) {
    const item = items[i];
    if (item.kind === "reply") add("助手（未完成）：", item.text);
    if (item.kind === "status" && item.text.startsWith(steerPrefix)) add("用户补充：", item.text.slice(steerPrefix.length));
    if (item.kind === "tools") {
      for (let j = item.calls.length - 1; j >= 0 && remaining > 1; j--) {
        const evidence = handoffEvidence(item.calls[j], project);
        if (evidence) add("工具：", evidence.summary);
      }
    }
  }
  return header + lines.reverse().join("");
}

export function handoffOptions({ turns, hiddenReplies, contextStarts }: Log, target: Harness, expand = true, project = "") {
  const groups: Excerpt[][] = [];
  for (let i = turns.length - 1; i >= (contextStarts?.at(-1) ?? 0); i--) {
    const turn = turns[i];
    const { handoff, text, quotes, files } = turn.consumed;
    if (handoff?.target === target) {
      if ((turn.status === "notSent" || turn.status === "failed") && handoff.context.trim())
        groups.push([{ id: turn.key, turn: i + 1, kind: "retry", text: excerptText(handoff.context) }]);
      break;
    }
    if (!handoff && (turn.consumed.harness ?? "codex") === target) continue;
    const incomplete = turn.status === "failed" ? "已失败" : turn.status === "interrupted" ? "已中断" : "";
    if (turn.status !== "completed" && !incomplete) continue;
    const first = turn.items[0];
    if (text.trim() === "/compact" || (first?.kind === "user" && first.text === "/compact")) continue;
    const prefix = incomplete || turns.length > 1 ? "第 " + (i + 1) + " 轮" + incomplete + " · " : "";
    const group: Excerpt[] = [];
    function add(kind: Excerpt["kind"], label: string, raw: string) {
      if (!expand && (kind === "source" || kind === "partial")) return;
      const value = excerptText(raw.trim());
      const width = kind === "reply" ? 4000 : 2000;
      for (let start = 0, part = 1; start < value.length; part++) {
        const rest = value.slice(start);
        const fragment = clip(rest, width);
        group.push({
          id: turn.key + "-" + group.length, turn: i + 1, kind,
          clipped: fragment.length < rest.length,
          text: prefix + label + (part > 1 ? "（续 " + part + "）" : "") + "\n" + fragment,
        });
        if (!expand || fragment.length === rest.length) break;
        start += fragment.length - 1;
      }
    }
    const legacy: string[] = [];
    const request = text.replace(/^审查 [^\n]+\n(?:> [^\n]*\n)+(?=批注：)/gm, (block) => {
      legacy.push(block);
      return "";
    });
    add("request", "用户", request);
    for (const quote of legacy) add("source", "差异原文", quote);
    for (const review of turn.consumed.reviews ?? []) {
      add("comment", "差异批注", review.comment);
      add("source", "差异原文", review.location + "\n" + review.code);
    }
    for (const q of quotes ?? []) {
      add("comment", "用户批注", q.comment);
      add("source", "引用原文", q.text);
    }
    for (const file of files) add("source", "文件引用", "@" + file);
    let count = 0;
    for (const item of turn.items) {
      if (item.kind === "tools") {
        for (const call of item.calls) {
          const evidence = handoffEvidence(call, project);
          if (!evidence) continue;
          const label = "工具回执 " + ++count;
          add("evidence", label, evidence.summary);
          for (const path of evidence.paths) add("source", label + " · 文件路径", path);
        }
      }
      if (item.kind === "status" && item.text.startsWith(steerPrefix))
        add("comment", "用户补充", item.text.slice(steerPrefix.length));
    }
    if (incomplete && !count) add("evidence", "执行情况", "缺少命令或文件修改回执，请核对工作区。");
    if (expand || !incomplete) {
      const reply = turn.items.flatMap((item) =>
        item.kind === "reply" && !hiddenReplies.has(item) ? [item.text] : []
      ).join("\n");
      add(incomplete ? "partial" : "reply", incomplete ? "未完成的回复" : "助手", reply);
    }
    groups.push(group);
  }
  return groups.reverse().flat();
}

export function contextFor(log: Log, target: Harness) {
  const options = handoffOptions(log, target, false);
  const latest = options.slice().reverse();
  const priority = [
    options.find((e) => e.kind === "retry"),
    options.find((e) => e.kind === "request"),
    latest.find((e) => e.kind === "request"),
    latest.find((e) => e.kind === "comment"),
    latest.find((e) => e.kind === "evidence"),
    ...latest.filter((e) => e.kind === "comment"),
    ...latest.filter((e) => e.kind === "request"),
    ...latest.filter((e) => e.kind === "evidence"),
    ...latest.filter((e) => e.kind === "reply"),
  ];
  const gap = "历史摘录已截短，部分内容未收录。";
  const clipped = options.some((e) => e.clipped) ||
    options.reduce((size, e) => size + 2 + e.text.length, -2) > contextLimit;
  let remaining = contextLimit - (clipped ? gap.length + 2 : 0);
  const included = new Set<Excerpt>();
  for (const entry of priority) {
    if (!entry || included.has(entry)) continue;
    const cost = entry.text.length + (included.size ? 2 : 0);
    if (cost > remaining) continue;
    included.add(entry);
    remaining -= cost;
  }
  const selected = options.filter((e) => included.has(e)).map((e) => e.text);
  if (clipped) selected.push(gap);
  return selected.join("\n\n");
}

function clip(text: string, limit: number) {
  if (text.length <= limit) return text;
  return text.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, "") + "…";
}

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
