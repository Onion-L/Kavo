import type { Chat } from "../daily";

export const agentStates = {
  pendingInit: "准备中",
  running: "进行中",
  completed: "已完成",
  errored: "失败",
  interrupted: "已中断",
  shutdown: "已关闭",
};
type AgentState = keyof typeof agentStates;
export type Agent = { id: string; title: string; state: AgentState; message: string };

// Codex reports subagents only through these tool calls. A generic tool can
// share a name, so the recorded states must match as well.
const tools = new Set([
  "spawnAgent", "sendInput", "resumeAgent", "wait", "closeAgent",
  "sendMessage", "followupTask", "interruptAgent", "listAgents",
]);

function statesOf(output: string): [string, { status: AgentState; message?: string | null }][] {
  try {
    const value = JSON.parse(output);
    if (!value || typeof value !== "object" || Array.isArray(value)) return [];
    return Object.entries<any>(value).filter(([, s]) =>
      typeof s?.status === "string" && Object.hasOwn(agentStates, s.status));
  } catch {
    // Still running, truncated or an error message.
    return [];
  }
}

export function agentsOf(chat: Chat) {
  const agents = new Map<string, Agent>();
  for (const message of chat.messages()) {
    if (message.kind !== "tools") continue;
    for (const call of message.calls()) {
      const tool = call.value();
      if (tool.action !== "Tool" || !tools.has(tool.target)) continue;
      const states = statesOf(tool.output);
      for (const [id, { status, message }] of states) {
        const before = agents.get(id);
        // Only a spawn that names one agent can be tied to its prompt.
        const prompt = tool.target === "spawnAgent" && states.length === 1
          ? tool.invocation.trim().split("\n")[0] : "";
        // Closing a finished agent does not change how it ended.
        const closed = status === "shutdown" && before && before.state !== "running" && before.state !== "pendingInit";
        agents.set(id, {
          id,
          title: before?.title || prompt,
          state: closed ? before.state : status,
          message: message || before?.message || "",
        });
      }
    }
  }
  return [...agents.values()].map((a, i) => ({ ...a, title: a.title || "智能体 " + (i + 1) }));
}
