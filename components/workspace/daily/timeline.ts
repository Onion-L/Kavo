import type { Item, Project, RecordRow, Turn } from "../contracts";

const linkPrefix = "kavo://prompt?text=";
const maxPrompt = 8000;

export function promptLink(text: string) {
  const value = text.trim();
  return value && value.length <= maxPrompt ? linkPrefix + encodeURIComponent(value) : undefined;
}

export function linkedPrompt(value: string) {
  if (!value.startsWith(linkPrefix) || value.length > linkPrefix.length + maxPrompt * 9) return;
  const body = value.slice(linkPrefix.length);
  if (/[?#&\s]/.test(body)) return;
  try {
    const text = decodeURIComponent(body).replace(/\r\n?/g, "\n")
      .replace(/[\p{Cc}\p{Cf}]/gu, (c) => c === "\n" || c === "\t" || c === "\u200d" ? c : "").trim();
    if (text && text.length <= maxPrompt) return text;
  } catch {
  }
}

export function clockTime(at: number) {
  const date = new Date(at);
  const hours = date.getHours();
  return (hours % 12 || 12) + ":" + String(date.getMinutes()).padStart(2, "0") + (hours < 12 ? " AM" : " PM");
}

export function replyTime(ms: number, now = new Date()) {
  const date = new Date(ms);
  if (!Number.isFinite(date.getTime())) return;
  const time = clockTime(ms);
  const day = (date.getMonth() + 1) + "/" + date.getDate();
  const full = date.getFullYear() + "/" + day + " " + time;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const label = date.toDateString() === now.toDateString() ? time
    : date.toDateString() === yesterday.toDateString() ? "昨天 " + time
    : date.getFullYear() === now.getFullYear() ? day + " " + time : full;
  return { label, full };
}

export function elapsed(ms: number, chinese: boolean) {
  const total = Math.floor(Math.max(ms, 0) / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const seconds = total % 60;
  return [
    hours && (hours + (chinese ? " 小时" : "h")),
    minutes && (minutes + (chinese ? " 分" : "m")),
    (!hours || minutes || seconds) && (seconds + (chinese ? " 秒" : "s")),
  ].filter(Boolean).join(" ");
}

export function workLabel(turn: Turn | undefined, chinese: boolean) {
  if (turn?.status === "notSent") return chinese ? "未发送" : "Not sent";
  if (turn?.durationMs === undefined || turn.items[0]?.kind !== "user" || turn.items[0].text === "/compact") return;
  const time = elapsed(turn.durationMs, chinese);
  switch (turn.status) {
    case "completed": return (chinese ? "工作了 " : "Worked for ") + time;
    case "interrupted": return time + (chinese ? " 后已停止" : " before stopping");
    case "failed": return (chinese ? "失败，耗时 " : "Failed after ") + time;
  }
}

function retainSummaries(row: RecordRow, hidden: ReadonlySet<Item>) {
  const summaries = row.turns.flatMap((t) =>
    t.items.filter((item) => hidden.has(item)).map((item): [string, string] => [t.key, item.id]));
  row.retainedSummaries = summaries.length ? summaries : undefined;
}

export function moveRow(row: RecordRow, project: Project, hidden: ReadonlySet<Item>, restartOpenCode: boolean) {
  const bound = row.bindings.find((b) => b.harness === "opencode" && b.threadId);
  if (bound) {
    if (!restartOpenCode) throw new Error("请先确认 OpenCode 在新目录的续聊方式。");
    row.bindings = row.bindings.map((b) => b === bound ? { ...b, threadId: "", confirmedModel: "" } : b);
    row.opencodeRetained = row.turns.length || undefined;
    retainSummaries(row, hidden);
  }
  row.projectId = project.id;
  row.identity = project.identity;
  row.pinned = undefined;
  const { settings } = row.draft;
  row.draft = {
    ...row.draft, revision: row.draft.revision + 1,
    settings: { ...settings, mode: settings.mode === "readOnly" ? "readOnly" : "confirm" },
  };
}

export function startFresh(row: RecordRow, hidden: ReadonlySet<Item>) {
  const index = row.turns.length;
  if (row.contextStarts?.at(-1) !== index) row.contextStarts = [...(row.contextStarts ?? []), index];
  row.retained = index || undefined;
  row.opencodeRetained = undefined;
  row.bindings = row.bindings.map((b) => ({ ...b, threadId: "", confirmedModel: "" }));
  retainSummaries(row, hidden);
}

export function rewindRow(row: RecordRow, target: Turn, readOnly: boolean, hidden: ReadonlySet<Item>) {
  const index = row.turns.indexOf(target);
  const binding = row.bindings.find((b) => b.id === target.bindingId);
  const first = target.items[0];
  if (index < 0 || !binding || first?.kind !== "user" || first.text === "/compact" ||
      target.status === "pending" || target.status === "notSent") throw new Error("原消息已不可编辑。");
  const input = target.consumed;
  const hasInput = input.text || input.files.length || input.attachments?.length || input.quotes?.length || input.reviews?.length;
  row.draft = {
    ...input, id: row.draft.id, revision: row.draft.revision + 1,
    text: hasInput ? input.text : first.text,
    handoff: undefined, harness: binding.harness,
    settings: { ...target.request, mode: readOnly || target.request.mode === "readOnly" ? "readOnly" : "confirm" },
  };
  row.updated = Date.now();
  row.turns = row.turns.slice(0, index);
  row.contextStarts = row.contextStarts?.filter((i) => i <= index);
  row.retained = index || undefined;
  row.opencodeRetained = undefined;
  row.pendingQuestions = undefined;
  row.unread = undefined;
  row.dismissedFailure = undefined;
  retainSummaries(row, hidden);
  row.activeBindingId = index ? binding.id : null;
  row.bindings = index ? row.bindings.map((b) => ({ ...b, threadId: "", confirmedModel: "" })) : [];
}
