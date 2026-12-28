export type GoalStatus = "active" | "paused" | "blocked" | "usageLimited" | "budgetLimited" | "complete";
export type Goal = {
  objective: string;
  status: GoalStatus;
  tokensUsed: number;
  tokenBudget?: number | null;
  timeUsedSeconds: number;
};
export type GoalCommand = { type: "show" | "clear" | "pause" | "resume" } | { type: "set"; objective: string };
const statuses: GoalStatus[] = ["active", "paused", "blocked", "usageLimited", "budgetLimited", "complete"];

export function parseGoalCommand(text: string): GoalCommand | undefined {
  const match = /^\/goal(?:\s+([\s\S]*))?$/.exec(text.trim());
  if (!match) return undefined;
  const argument = (match[1] ?? "").trim();
  switch (argument.toLowerCase()) {
    case "":
    case "edit":
      return { type: "show" };
    case "clear":
      return { type: "clear" };
    case "pause":
      return { type: "pause" };
    case "resume":
      return { type: "resume" };
    default:
      return { type: "set", objective: argument };
  }
}

export function readGoal(text: string): Goal | undefined {
  if (!text) return undefined;
  try {
    const raw = JSON.parse(text) as Record<string, unknown>;
    const objective = typeof raw.objective === "string" ? raw.objective.trim() : "";
    const status = statuses.find((value) => value === raw.status);
    const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : undefined);
    const tokensUsed = count(raw.tokensUsed);
    const timeUsedSeconds = count(raw.timeUsedSeconds);
    if (!objective || !status || tokensUsed === undefined || timeUsedSeconds === undefined) return undefined;
    return {
      objective,
      status,
      tokensUsed,
      tokenBudget: count(raw.tokenBudget),
      timeUsedSeconds,
    };
  } catch {
    return undefined;
  }
}

export function goalTokens(tokens: number) {
  if (tokens < 1000) return `${tokens}`;
  const thousands = Math.round(tokens / 1000);
  if (thousands < 1000) return `${thousands}k`;
  return `${Number((tokens / 1_000_000).toFixed(1))}m`;
}

export function goalStatusLabel(status: GoalStatus, chinese: boolean) {
  switch (status) {
    case "active":
      return chinese ? "进行中" : "In progress";
    case "paused":
      return chinese ? "已暂停" : "Paused";
    case "blocked":
      return chinese ? "受阻" : "Blocked";
    case "usageLimited":
      return chinese ? "用量受限" : "Usage limit";
    case "budgetLimited":
      return chinese ? "已达预算" : "Budget reached";
    default:
      return chinese ? "已完成" : "Complete";
  }
}

export function goalControls(goal: Goal, busy: boolean) {
  return {
    pause: goal.status === "active",
    resume: !busy && goal.status !== "active" && goal.status !== "complete",
  };
}
