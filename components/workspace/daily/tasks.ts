import type { ToolRecord, ToolState } from "../codex";
import type { Message } from "../preview";

// A command the CLI keeps running after its turn, as Claude's background Bash:
// the tool result confirms the launch and names the task, the CLI's task
// events report its end, and the record stays running in between.
export type Background = NonNullable<ToolState["background"]>;
const present = (value: number | null | undefined) =>
  value !== undefined && value !== null && Number.isFinite(value) ? value : undefined;
export type TaskState = "running" | "stopped" | "done" | "failed" | "unknown";

export const taskState = (tool: ToolState): TaskState => {
  switch (tool.state) {
    case "running":
    case "done":
    case "failed":
    case "stopped":
      return tool.state;
    default:
      return "unknown";
  }
};

/** What the agent said the command does, else the command itself. */
export function taskTitle(tool: ToolState) {
  return tool.background?.description?.trim() || tool.invocation || tool.target;
}

export function taskCommand(tool: ToolState) {
  return tool.invocation || tool.target;
}

/** Milliseconds a task has run: until it ended, or until now while it runs. */
export function taskElapsed(tool: ToolState, now: number) {
  const start = present(tool.background?.startedAt);
  if (start === undefined) return undefined;
  const end = taskState(tool) === "running" ? now : present(tool.background?.completedAt) ?? now;
  return Math.max(0, end - start);
}

/** As T3 Code's elapsed label: seconds, minutes and seconds, hours and minutes. */
export function taskDuration(ms: number, chinese: boolean) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  if (chinese) {
    if (minutes === 0) return `${seconds} 秒`;
    const hours = Math.floor(minutes / 60);
    return hours ? `${hours} 小时 ${minutes % 60} 分` : `${minutes} 分钟 ${seconds % 60} 秒`;
  }
  if (minutes === 0) return `${seconds}s`;
  const hours = Math.floor(minutes / 60);
  const pad = String(seconds % 60).padStart(2, "0");
  return hours ? `${hours}h ${String(minutes % 60).padStart(2, "0")}m` : `${minutes}m ${pad}s`;
}

export function taskStatusLabel(state: TaskState, chinese: boolean) {
  switch (state) {
    case "running":
      return chinese ? "运行中" : "Running";
    case "done":
      return chinese ? "已完成" : "Completed";
    case "failed":
      return chinese ? "已失败" : "Failed";
    case "stopped":
      return chinese ? "已停止" : "Stopped";
    default:
      return chinese ? "状态未知" : "Unknown";
  }
}

/** Every background command of a transcript, in order. */
export function backgroundRecords(messages: Message[]) {
  const records: ToolRecord[] = [];
  for (const message of messages) {
    if (message.kind !== "tools") continue;
    for (const call of message.calls()) if (call.value().background) records.push(call);
  }
  return records;
}
