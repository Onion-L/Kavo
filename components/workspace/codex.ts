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
    if (before.action !== "Permission" && before.state !== "running") return;
    const missingPatch = info.action === "Patch" && before.action === "Patch" && !info.target;
    call.update({
      ...info,
      target: missingPatch ? before.target : info.target,
      invocation: missingPatch ? before.invocation : info.invocation,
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
  function truncated(id: string) {
    const call = records.get(id);
    if (call) call.update({ ...call.value(), truncated: true });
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
  return { item, output, truncated, approval, verdict, finish };
}

type ConnectionState = "connecting" | "connected" | "disconnected" | "failed" | "succeeded";
let connectionOrder = 0;

// Callbacks always reference the sending conversation, even in the background.
export function createCodexChat() {
  let client: CodexSession | undefined;
  const status = signal<"idle" | "connecting" | "working" | "stopping">("idle");
  const busy = () => status() !== "idle";
  const stopping = () => status() === "stopping";
  const connection = signal<{ command: string; state: ConnectionState; order: number } | null>(null);
  function report(state: ConnectionState) {
    connection.set({ command: executable, state, order: ++connectionOrder });
  }
  const model = signal("");
  const selected = signal("");
  const applied = signal("");
  const catalog = signal<string[]>([]);
  const loading = signal(false);
  let executable = "";
  let lookup: { cwd: string; command: string } | undefined;
  function resetModels() {
    if (client) return;
    lookup = undefined;
    selected.set("");
    catalog.set([]);
    loading.set(false);
  }
  async function loadModels(cwd: string, command: string) {
    const source = { cwd, command: executable || command };
    if (loading() && lookup?.cwd === cwd && lookup.command === source.command) return;
    lookup = source;
    loading.set(true);
    try {
      const names = await CodexModels.list(source.cwd, source.command);
      if (lookup !== source) return;
      catalog.set(names);
      return names.length;
    } catch (error) {
      if (lookup === source) throw error;
    } finally {
      if (lookup === source) loading.set(false);
    }
  }
  const needsReview = signal(false);
  function acknowledgeReview() {
    if (!needsReview() || busy()) return;
    client?.acknowledgeReview();
    needsReview.set(false);
  }
  const mode = signal<"readOnly" | "confirm">("readOnly");
  const threadId = signal("");
  const turnId = signal("");
  const approvals = signal<Approval[]>([]);
  const answering = signal("");

  async function send(target: Session, cwd: string, text: string, command: string) {
    if (busy() || needsReview()) return;
    const items = new Map<string, number>();
    const tools = trackTools(target);
    const append = (message: Message) => target.messages.update((list) => [...list, message]);
    status.set("connecting");
    turnId.set("");
    try {
      if (!client) executable = command;
      report("connecting");
      client ??= new CodexSession(cwd, executable);
      const result = await client.sendMessage(
        text,
        mode() === "confirm",
        selected(),
        (event) => {
          if (event.kind === "connected") {
            report("connected");
            threadId.set(event.id);
            model.set(event.text);
            applied.set(selected());
          } else if (event.kind === "started") {
            report("connected");
            turnId.set(event.id);
            if (!stopping()) status.set("working");
          } else if (event.tool) tools.item(event.id, event.tool);
          else if (event.kind === "output") tools.output(event.id, event.text);
          else if (event.kind === "truncated") tools.truncated(event.id);
          else if (event.approval && !stopping()) {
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
      if (result.status === "unknown") {
        needsReview.set(true);
        if (!target.draft()) target.draft.set(text);
      }
      if (result.status !== "completed" && result.status !== "interrupted")
        throw new Error(result.error || "Codex did not confirm completion.");
      tools.finish(result.status === "interrupted" ? "stopped" : "unknown");
      if (result.status === "interrupted") append({ kind: "status", text: "Stopped" });
      else if (!items.size)
        append({ kind: "status", text: "Codex finished without a text reply." });
    } catch (error) {
      report(connection()?.state === "connected" ? "disconnected" : "failed");
      tools.finish("unknown");
      append({ kind: "error", text: error instanceof Error ? error.message : String(error) });
    } finally {
      // An idle worker can disconnect without a UI event. Only claim a past handshake.
      if (connection()?.state === "connected") report("succeeded");
      if (connection()?.state === "connecting") connection.set(null);
      approvals.set([]);
      answering.set("");
      if (!threadId() && !needsReview()) disconnect();
      status.set("idle");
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
      status() !== "working"
    )
      return;
    if (!client.respondToPermission(id, choice))
      throw new Error("The approval could not be queued.");
    answering.set(id);
  }
  function cancel() {
    if (!client || !busy() || stopping()) return;
    status.set("stopping");
    approvals.set([]);
    client.cancel();
  }
  function disconnect() {
    client?.disconnect();
    client = undefined;
    executable = "";
    resetModels();
  }
  return {
    status,
    busy,
    stopping,
    connection,
    model,
    selected,
    applied,
    catalog,
    loadModels,
    resetModels,
    loading,
    mode,
    approvals,
    answering,
    answer,
    needsReview,
    acknowledgeReview,
    threadId,
    turnId,
    send,
    cancel,
    disconnect,
  };
}
