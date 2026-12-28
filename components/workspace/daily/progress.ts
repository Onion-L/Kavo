export type TodoStatus = "pending" | "in_progress" | "done";
export type TodoItem = { title: string; status: TodoStatus };

const limit = 32;
const titleLimit = 240;

function statusOf(value: unknown): TodoStatus | undefined {
  if (value === "pending" || value === "queued") return "pending";
  if (value === "in_progress" || value === "inProgress" || value === "running") return "in_progress";
  if (value === "done" || value === "completed") return "done";
  return undefined;
}

function titleOf(value: unknown) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, titleLimit);
}

function itemOf(value: unknown): TodoItem | undefined {
  if (!value || typeof value !== "object") return;
  const row = value as { title?: unknown; step?: unknown; content?: unknown; status?: unknown };
  const title = titleOf(row.title) || titleOf(row.step) || titleOf(row.content);
  const status = statusOf(row.status);
  if (!title || !status) return;
  return { title, status };
}

export function parseTodos(raw: unknown): TodoItem[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { todos?: unknown }).todos)
      ? (raw as { todos: unknown[] }).todos
      : raw && typeof raw === "object" && Array.isArray((raw as { plan?: unknown }).plan)
        ? (raw as { plan: unknown[] }).plan
        : raw && typeof raw === "object" && Array.isArray((raw as { entries?: unknown }).entries)
          ? (raw as { entries: unknown[] }).entries
          : [];
  const todos: TodoItem[] = [];
  for (const entry of list) {
    const item = itemOf(entry);
    if (item) todos.push(item);
    if (todos.length >= limit) break;
  }
  return todos;
}

export function parsePlanText(text: string) {
  try {
    return parseTodos(JSON.parse(text));
  } catch {
    return [];
  }
}

export function todoProgress(todos: TodoItem[]) {
  return { done: todos.filter((item) => item.status === "done").length, total: todos.length };
}
