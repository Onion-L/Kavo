import { CodexModels, CodexSession, type ApprovalInfo, type ToolInfo } from "kavo-native";
import { signal } from "nsh";
import type { Message, Session } from "./preview";

export type Approval = ApprovalInfo & { id: string };
export type ToolState = ToolInfo & { verdict?: string; truncated?: boolean };

function toolRecord(id: string, initial: ToolState) {
  const value = signal(initial);
  function update(next: ToolState) {
    const limit = 65536;
    value.set({
      ...next,
      output: next.output.slice(0, limit),
      truncated: next.truncated || next.output.length > limit,
    });
  }
  update(initial);
  return { id, value, update };
}
export type ToolRecord = ReturnType<typeof toolRecord>;
function group(call: ToolRecord) {
  const calls = signal([call]);
  return {
    kind: "tools" as const,
    calls,
    get text() {
      return calls()
        .map((c) => c.value().invocation || c.value().target)
        .join("\n");
    },
  };
}
export type ToolGroup = ReturnType<typeof group>;

// Each turn has its own item ids. Keep records stable as output streams so
// expanding a tool or scrolling its details survives subsequent deltas.
export function trackTools(target: Session) {
  const records = new Map<string, ToolRecord>();
  function add(id: string, info: ToolState) {
    const call = toolRecord(id, info);
    records.set(id, call);
    const last = target.messages().at(-1);
    if (last?.kind === "tools") last.calls.update((list) => [...list, call]);
    else target.messages.update((list) => [...list, group(call)]);
  }
  function item(id: string, info: ToolInfo) {
    const call = records.get(id);
    if (!call) return add(id, info);
    const before = call.value();
    call.update({
      ...info,
      verdict: before.verdict,
      output: info.output || before.output,
      truncated: !info.output && before.truncated,
    });
  }
  function output(id: string, delta: string) {
    const call = records.get(id);
    if (!call || call.value().truncated || call.value().state !== "running") return;
    call.update({ ...call.value(), output: call.value().output + delta });
  }
  function approval(info: ApprovalInfo) {
    if (records.has(info.itemId)) return;
    const permission = info.choices.includes("turn");
    add(info.itemId, {
      action: permission ? "Permission" : "Tool",
      target: permission ? info.reason || info.target.replace(/\s+/g, " ") : info.target,
      invocation: info.target,
      cwd: info.cwd,
      output: "",
      state: "running",
    });
  }
  function verdict(id: string, choice: string) {
    const call = records.get(id);
    if (!call) return;
    const before = call.value();
    let state = before.state;
    if (before.action === "Permission") {
      state = choice === "turn" ? "done" : choice === "deny" ? "denied" : "unknown";
    }
    call.update({ ...before, state, verdict: choice || before.verdict });
  }
  function finish(state: string) {
    for (const call of records.values()) {
      if (call.value().state === "running") call.update({ ...call.value(), state });
    }
  }
  return { item, output, approval, verdict, finish };
}

// Callbacks always reference the sending conversation, even in the background.
export function createCodexChat() {
  let client: CodexSession | undefined;
  const status = signal("");
  const connection = signal<{ command: string; state: string } | null>(null);
  const model = signal("");
  const selected = signal("");
  const applied = signal("");
  const catalog = signal<string[]>([]);
  const loading = signal(false);
  let executable = "";
  async function loadModels(cwd: string, command: string) {
    if (loading()) return;
    loading.set(true);
    try {
      catalog.set(await CodexModels.list(cwd, executable || command));
    } finally {
      loading.set(false);
    }
  }
  const mode = signal("Read only");
  const threadId = signal("");
  const turnId = signal("");
  const approvals = signal<Approval[]>([]);
  const answering = signal("");

  async function send(target: Session, cwd: string, text: string, command: string) {
    if (status()) return;
    const items = new Map<string, number>();
    const tools = trackTools(target);
    const append = (message: Message) => target.messages.update((list) => [...list, message]);
    status.set("Connecting…");
    turnId.set("");
    try {
      if (!client) executable = command;
      connection.set({ command: executable, state: "Connecting…" });
      client ??= new CodexSession(cwd, executable);
      const result = await client.sendMessage(
        text,
        mode() === "Confirm changes",
        selected(),
        (event) => {
          if (event.kind === "connected") {
            connection.set({ command: executable, state: "Connected" });
            threadId.set(event.id);
            model.set(event.text);
            applied.set(selected());
          } else if (event.kind === "started") {
            connection.set({ command: executable, state: "Connected" });
            turnId.set(event.id);
            if (status() !== "Stopping…") status.set("Working…");
          } else if (event.tool) tools.item(event.id, event.tool);
          else if (event.kind === "output") tools.output(event.id, event.text);
          else if (event.approval && status() !== "Stopping…") {
            const approval = { ...event.approval, id: event.id };
            tools.approval(approval);
            approvals.update((list) => [...list, approval]);
          } else if (event.kind === "resolved") {
            const approval = approvals().find((a) => a.id === event.id);
            if (approval) tools.verdict(approval.itemId, event.text);
            approvals.update((list) => list.filter((a) => a.id !== event.id));
            if (answering() === event.id) answering.set("");
          } else if (event.kind === "delta" || event.kind === "message") {
            const index = items.get(event.id) ?? target.messages().length;
            items.set(event.id, index);
            target.messages.update((list) => {
              const next = list.slice();
              const previous = next[index]?.text ?? "";
              next[index] = {
                kind: "reply",
                text: event.kind === "delta" ? previous + event.text : event.text,
              };
              return next;
            });
          }
        },
      );
      tools.finish(result === "interrupted" ? "stopped" : "unknown");
      if (result === "interrupted") append({ kind: "status", text: "Stopped" });
      else if (!items.size)
        append({ kind: "status", text: "Codex finished without a text reply." });
    } catch (error) {
      connection.set({
        command: executable,
        state: connection()?.state === "Connected" ? "Disconnected" : "Connection failed",
      });
      tools.finish("unknown");
      append({ kind: "error", text: error instanceof Error ? error.message : String(error) });
    } finally {
      // An idle worker can disconnect without a UI event. Only claim a past handshake.
      if (connection()?.state === "Connected")
        connection.set({ command: executable, state: "Last connection succeeded" });
      if (connection()?.state === "Connecting…") connection.set(null);
      approvals.set([]);
      answering.set("");
      if (!threadId()) disconnect();
      status.set("");
    }
  }
  function answer(id: string, choice: string) {
    const first = approvals()[0];
    if (
      !client ||
      !first ||
      first.id !== id ||
      !first.choices.includes(choice) ||
      answering() ||
      status() !== "Working…"
    )
      return;
    answering.set(id);
    client.respondToPermission(id, choice);
  }
  function cancel() {
    if (!client || !status() || status() === "Stopping…") return;
    status.set("Stopping…");
    approvals.set([]);
    client.cancel();
  }
  function disconnect() {
    client?.disconnect();
    client = undefined;
    executable = "";
  }
  return {
    status,
    connection,
    model,
    selected,
    applied,
    catalog,
    loadModels,
    loading,
    mode,
    approvals,
    answering,
    answer,
    threadId,
    turnId,
    send,
    cancel,
    disconnect,
  };
}
