import { AgentModels, ClaudeModels, CodexModels, CodexSession, OpenCodeModels, type ApprovalInfo, type ToolInfo } from "kavo-native";
import { signal, type Signal } from "nsh";
import { steerPrefix } from "./contracts";
import type { Dispatch, MessageQuestion, Prompt, Harness, ModelOption, Settings, StoredTool, Turn } from "./contracts";
import { parsePlanText, type TodoItem } from "./daily/progress";
import { harnessLabel } from "./handoff";
import { parseGoalCommand, readGoal, type Goal } from "./daily/goal";
import { withMessage } from "./turns";
import type { Message, Session } from "./preview";

type Target = Pick<Session, "messages"> & { log?: { offset: number } };
const compactPrefix = "Context compacted at ";
export function compactionTime(text: string) {
  return text.startsWith(compactPrefix) ? Date.parse(text.slice(compactPrefix.length)) : undefined;
}
export type Approval = ApprovalInfo & { id: string; call?: ToolRecord; patch?: string };
export type ToolState = ToolInfo & { verdict?: string; truncated?: boolean };

function toolRecord(id: string, initial: ToolState) {
  const value = signal(initial);
  let expanded: Signal<boolean> | undefined;
  function update(next: ToolState) {
    const limit = 65536;
    const end = Math.min(next.output.length, limit);
    const last = next.output.charCodeAt(end - 1);
    value.set({
      ...next,
      output: next.output.slice(0, last >= 0xd800 && last <= 0xdbff ? end - 1 : end),
      truncated: next.truncated || next.output.length > limit,
    });
  }
  update(initial);
  return {
    id, value, update,
    get expanded() { return expanded ??= signal(false); },
  };
}
export type ToolRecord = ReturnType<typeof toolRecord>;
function group(records: ToolRecord[]) {
  const calls = signal(records);
  return {
    kind: "tools" as const,
    expanded: signal<boolean>(),
    calls,
    get text() {
      return calls()
        .map((c) => c.value().invocation || c.value().target)
        .join("\n");
    },
  };
}
export type ToolGroup = ReturnType<typeof group>;
class RestoredTools implements ToolGroup {
  readonly kind = "tools";
  #source: StoredTool[] | ToolGroup;

  constructor(calls: StoredTool[]) {
    this.#source = calls;
  }

  private materialize(): ToolGroup {
    if (Array.isArray(this.#source)) {
      this.#source = group(this.#source.map(({ id, ...info }) => toolRecord(id, info)));
    }
    return this.#source;
  }

  get calls() { return this.materialize().calls; }
  get expanded() { return this.materialize().expanded; }
  get text() { return this.materialize().text; }
}

export function restoreTools(calls: StoredTool[]): ToolGroup {
  return new RestoredTools(calls);
}

export function trackTools(target: Target) {
  const records = new Map<string, ToolRecord>();
  function add(id: string, info: ToolState) {
    const call = toolRecord(id, info);
    records.set(id, call);
    const last = target.messages().at(-1);
    if (last?.kind === "tools") last.calls.update((list) => [...list, call]);
    else target.messages.update((list) => withMessage(list, list.length, group([call])));
  }
  function item(id: string, info: ToolInfo) {
    const call = records.get(id);
    if (!call) return add(id, info);
    const before = call.value();
    const finalOutput = before.background?.taskId && before.background.taskId === info.background?.taskId
      && before.state === info.state;
    if (before.action !== "Permission" && before.state !== "running" && !finalOutput) return;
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
    if (!call) return;
    const before = call.value();
    if (before.truncated || before.state !== "running") return;
    call.update({ ...before, output: before.output + delta });
  }
  function truncated(id: string) {
    const call = records.get(id);
    if (call) call.update({ ...call.value(), truncated: true });
  }
  function approval(info: ApprovalInfo) {
    const existing = records.get(info.itemId);
    if (existing) return existing;
    const permission = info.choices.includes("turn");
    add(info.itemId, {
      action: permission ? "Permission" : "Tool",
      target: permission ? info.reason || info.target.replace(/\s+/g, " ") : info.target,
      invocation: info.target,
      cwd: info.cwd,
      output: "",
      state: "running",
    });
    return records.get(info.itemId);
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
      const before = call.value();
      if (before.state === "running") call.update({ ...before, state: before.background ? "unknown" : state });
    }
  }
  return { item, output, truncated, approval, verdict, finish };
}

function modelChoice() {
  return { selected: signal(""), effort: signal(""), error: signal("") };
}

function localModels(harness: Harness) {
  return harness === "claude" ? ClaudeModels : harness === "opencode" ? OpenCodeModels : {
    source: (command: string) => AgentModels.source(harness, command),
    cached: (_cwd: string, command: string, identity: string) => AgentModels.cached(harness, command, identity),
    list: (cwd: string, command: string, identity: string, binding: string, refresh: boolean) =>
      AgentModels.list(harness, cwd, command, identity, binding, refresh),
  };
}

export function providerSource(harness: Harness, command: string) {
  return (harness === "codex" ? CodexModels : localModels(harness)).source(command);
}

function modelCatalog(harness: Harness, { selected, effort, error }: ReturnType<typeof modelChoice>) {
  const local = localModels(harness);
  const api = harness === "codex" ? CodexModels : local;
  const options = signal<ModelOption[]>([]);
  const catalog = signal<string[]>([]);
  const inheritedName = signal<string>();
  const loading = signal(false);
  const stale = signal(false);
  type Discovery = { cli: string; version: string | null };
  const discovery = signal<Discovery>();
  const choices = () => stale() ? [] : options();
  const selectedName = () => choices().find((option) => option.id === selected())?.name ?? inheritedName();
  let lookup: { cwd: string; command: string } | undefined;
  function reset(keepChoice = false) {
    lookup = undefined;
    inheritedName.set(undefined);
    discovery.set(undefined);
    if (!keepChoice) {
      selected.set("");
      effort.set("");
    }
    options.set([]);
    catalog.set([]);
    loading.set(false);
    error.set("");
    stale.set(false);
  }
  function setModels(available: ModelOption[], live?: Discovery) {
    discovery.set(live);
    options.set(available);
    inheritedName.set(undefined);
    catalog.set(available.map((option) => option.id));
    stale.set(false);
  }
  async function cached(cwd: string, command: string, identity: string) {
    const raw = await api.cached(cwd, command, identity);
    return raw ? (JSON.parse(raw) as ModelOption[]) : undefined;
  }
  async function load(cwd: string, command: string, identity: string, pinned: boolean, refresh: boolean, binding = "") {
    if (loading() && lookup?.cwd === cwd && lookup.command === command) return;
    const source = { cwd, command };
    lookup = source;
    discovery.set(undefined);
    loading.set(true);
    try {
      if (harness !== "codex" && pinned && !binding) throw new Error("无法核对原 " + harnessLabel(harness) + " 绑定。");
      const raw = harness !== "codex"
        ? await local.list(cwd, command, identity, binding, refresh)
        : await CodexModels.list(cwd, command, identity, pinned, refresh);
      if (lookup !== source) return;
      const result: ModelOption[] | (Discovery & { options: ModelOption[] }) = JSON.parse(raw);
      const available = Array.isArray(result) ? result : result.options;
      const live = Array.isArray(result) ? undefined : { cli: result.cli, version: result.version };
      if (available.length) setModels(available, live);
      else {
        discovery.set(live);
        stale.set(true);
      }
      return available.length;
    } catch (e) {
      if (lookup === source) {
        stale.set(true);
        throw e;
      }
    } finally {
      if (lookup === source) loading.set(false);
    }
  }
  return {
    options, choices, catalog, selected, selectedName, inheritedName, effort, loading, error, stale, discovery, reset, setModels, cached, load,
    source: (command: string) => api.source(command),
  };
}

export function questionRequest(id: string, prompts: Prompt[], message?: MessageQuestion) {
  const fields = prompts.map((prompt) => {
    const value = signal("");
    const selected = signal<string[]>([]);
    function toggle(label: string) {
      if (!prompt.multiSelect) {
        value.set("");
        selected.set([label]);
      } else selected.update((v) => v.includes(label) ? v.filter((s) => s !== label) : [...v, label]);
    }
    function edit(raw: string) {
      if (!prompt.multiSelect) selected.set([]);
      value.set(raw);
    }
    const answers = () => {
      const text = value().trim();
      return text && !selected().includes(text) ? [...selected(), text] : selected();
    };
    function valid() {
      const count = answers().length;
      if (!count) return prompt.required === false;
      return value().length <= 4096 && count >= (prompt.minSelections ?? 1) && count <= (prompt.maxSelections ?? 21);
    }
    return { prompt, selected, toggle, edit, value, answers, valid };
  });
  return { id, message, fields, index: signal(0), pending: signal(false), error: signal("") };
}
export function messageForm(message: MessageQuestion) {
  return questionRequest(message.turnKey + "/" + message.nativeId, message.prompts, message);
}
export type QuestionRequest = ReturnType<typeof questionRequest>;

type ConnectionState = "connecting" | "connected" | "disconnected" | "failed" | "succeeded";
let connectionOrder = 0;

export function createHarnessChat(initial: Harness = "codex") {
  return new HarnessChat(initial);
}

class HarnessChat {
  readonly harness: Signal<Harness>;
  readonly mode: Signal<Settings["mode"]>;
  readonly status = signal<"idle" | "connecting" | "working" | "stopping">("idle");
  readonly model = signal("");
  readonly needsReview = signal(false);
  readonly threadId = signal("");
  readonly inbox = signal<QuestionRequest[]>([]);
  readonly approvals = signal<Approval[]>([]);
  readonly liveQuestions = signal<QuestionRequest[]>([]);
  readonly connection = signal<{ command: string; state: ConnectionState; order: number } | null>(null);
  private readonly providers: Partial<Record<Harness, ReturnType<typeof modelCatalog>>> = {};
  private readonly choices: Partial<Record<Harness, ReturnType<typeof modelChoice>>> = {};
  private runtime?: ReturnType<typeof execution>;

  constructor(readonly initial: Harness) {
    this.harness = signal(initial);
    this.mode = signal<Settings["mode"]>(initial === "pi" ? "readOnly" : "confirm");
  }

  private get live() { return this.runtime ??= execution(this); }
  choice(source = this.harness()) {
    return this.choices[source] ??= modelChoice();
  }
  models = (source = this.harness()) => this.providers[source] ??= modelCatalog(source, this.choice(source));
  invalidate(source: Harness, keepChoice = true) {
    const catalog = this.providers[source];
    if (catalog) return catalog.reset(keepChoice);
    const choice = this.choices[source];
    if (!choice) return;
    choice.error.set("");
    if (!keepChoice) {
      choice.selected.set("");
      choice.effort.set("");
    }
  }

  get selected() { return this.choice().selected; }
  get effort() { return this.choice().effort; }
  get options() { return this.models().choices; }
  get catalog() { return this.models().catalog; }
  get loading() { return this.models().loading; }
  source = (command: string) => this.models().source(command);
  busy = () => this.status() !== "idle";
  stopping = () => this.status() === "stopping";
  blocking = () => !!(this.approvals().length || this.liveQuestions().length);
  questions = () => this.busy() || this.needsReview() || this.harness() !== "codex"
    ? this.liveQuestions() : this.inbox().filter((q) => q.message?.threadId === this.threadId());
  waiting = () => !!(this.approvals().length || this.questions().length);

  get applied() { return this.live.applied; }
  get appliedMode() { return this.live.appliedMode; }
  get appliedEffort() { return this.live.appliedEffort; }
  get usage() { return this.live.usage; }
  get quota() { return this.live.quota; }
  get quotaPlan() { return this.live.quotaPlan; }
  get goal() { return this.live.goal; }
  get compacting() { return this.live.compacting; }
  get lastCompact() { return this.live.lastCompact; }
  get loadModels() { return this.live.loadModels; }
  get answerQuestion() { return this.live.answerQuestion; }
  get canSteer() { return this.live.canSteer; }
  get activeTurn() { return this.live.activeTurn; }
  get supplemental() { return this.live.supplemental; }
  get unconfirmedItem() { return this.live.unconfirmedItem; }
  get steering() { return this.live.steering; }
  get steer() { return this.live.steer; }
  get steerUnconfirmed() { return this.live.steerUnconfirmed; }
  get answering() { return this.live.answering; }
  get acknowledgeReview() { return this.live.acknowledgeReview; }
  get turnId() { return this.live.turnId; }
  get todos() { return this.live.todos; }

  send: ReturnType<typeof execution>["send"] = (...args) => this.live.send(...args);
  cancel = () => this.runtime?.cancel();
  answer = (id: string, choice: string) => this.runtime?.answer(id, choice);
  clearTelemetry() { this.runtime?.clearTelemetry(); }
  detach(clearConnection = true) { this.runtime?.detach(clearConnection); }
  disconnect() {
    if (this.runtime) this.runtime.disconnect();
    else this.resetModels();
  }
  resetModels() {
    if (this.runtime) this.runtime.resetModels();
    else this.invalidate(this.harness(), false);
  }
}

function execution(state: HarnessChat) {
  const { initial, harness, mode, status, connection, model, needsReview, threadId, inbox, approvals,
    liveQuestions, busy, stopping, questions, waiting, models } = state;
  let client: CodexSession | undefined;

  function report(state: ConnectionState) {
    connection.set({ command: executable, state, order: ++connectionOrder });
  }
  const applied = signal("");
  const appliedEffort = signal("");
  const appliedMode = signal<Settings["mode"]>(initial === "pi" ? "readOnly" : "confirm");
  let executable = "";
  function resetModels() {
    if (!client) state.invalidate(harness(), false);
  }
  function acknowledgeReview() {
    if (!needsReview() || busy()) return;
    client?.acknowledgeReview();
    needsReview.set(false);
  }
  const usage = signal<{ used: number; size: number; model: string }>();
  const quota = signal<{ id: string; label: string; percent: number; resetsAt?: number }[]>([]);
  const quotaPlan = signal("");
  const compacting = signal(false);
  const lastCompact = signal<number>();
  const turnId = signal("");
  const answering = signal("");
  const activeTurn = signal("");
  const supplemental = signal("");
  const steering = () => !!supplemental();
  const steerUnconfirmed = signal(false);
  function canSteer() {
    return harness() === "codex" && status() === "working" && !!activeTurn() &&
      !compacting() && !waiting() && !steering() && !steerUnconfirmed();
  }
  let steerRejected: (() => void) | undefined;
  function steer(text: string, onRejected: () => void) {
    if (!canSteer() || !text.trim() || text.trim().startsWith("/") || !client?.steer(activeTurn(), text))
      return false;
    steerRejected = onRejected;
    supplemental.set(text);
    return true;
  }
  function answerQuestion(form: QuestionRequest, skip = false) {
    if (status() !== "working" || approvals().length || questions()[0] !== form ||
        form.message || form.pending() || (!skip && !form.fields.every((f) => f.valid()))) return;
    if (client?.submitAnswers(form.id, JSON.stringify(skip ? [] : form.fields.map((f) => f.answers())))) {
      form.error.set("");
      form.pending.set(true);
    } else form.error.set("未能提交，请核对当前问题。");
  }
  const todos = signal<TodoItem[]>([]);
  const goal = signal<Goal | undefined>();

  async function send(
    target: Target,
    cwd: string,
    text: string,
    command: string,
    settings?: Settings,
    dispatch?: Dispatch,
  ): Promise<{ status: Turn["status"]; restoreDraft: boolean }> {
    if (busy() || needsReview()) return { status: "notSent", restoreDraft: false };
    let restoreDraft = false;
    const sent = settings ?? { model: models().selected(), effort: models().effort(), mode: mode() };
    const source = harness();
    const provider = harnessLabel(source);
    let outcome: Turn["status"] = "notSent";
    const items = new Map<string, number>();
    const incoming = new Map<string, MessageQuestion>();
    const tools = trackTools(target);
    const append = (message: Message) =>
      target.messages.update((list) => withMessage(list, list.length, message));
    function finishSteer(result: "steered" | "steerRejected" | "unknown") {
      const extra = supplemental();
      if (!extra) return;
      if (result === "steered") append({ kind: "status", text: steerPrefix + extra });
      else {
        const rejected = result === "steerRejected";
        if (!rejected) steerUnconfirmed.set(true);
        append({ kind: "error", text: (rejected
          ? "Codex 未接受这条补充。\n"
          : "这条补充未获确认，请核对原线程，避免重复发送。\n") + extra });
      }
      const onRejected = steerRejected;
      steerRejected = undefined;
      supplemental.set("");
      if (result === "steerRejected") onRejected?.();
    }
    function endInteractions() {
      activeTurn.set("");
      finishSteer("unknown");
      approvals.set([]);
      answering.set("");
      liveQuestions.set([]);
    }
    steerUnconfirmed.set(false);
    const manual = text === "/compact";
    const goalWord = parseGoalCommand(text);
    let recorded = goalWord?.type === "clear" || goalWord?.type === "pause";
    function recordCompaction() {
      recorded = true;
      compacting.set(false);
      const time = Date.now();
      lastCompact.set(time);
      append({ kind: "status", text: compactPrefix + new Date(time).toISOString() });
    }
    compacting.set(manual);
    status.set("connecting");
    turnId.set("");
    try {
      if (dispatch ? dispatch.harness !== source : source !== "codex")
        throw new Error("当前执行端不可用或已变更");
      if (!client) executable = command;
      report("connecting");
      client ??= new CodexSession(cwd, executable);
      const result = await client.sendMessage(
        text,
        sent.mode,
        sent.model,
        sent.effort,
        dispatch ? JSON.stringify(dispatch) : "",
        (event) => {
          if (event.kind === "connected") {
            report("connected");
            threadId.set(event.id);
            model.set(event.text);
            applied.set(sent.model);
          } else if (event.kind === "started") {
            report("connected");
            if (manual || usage()?.model !== model()) usage.set(undefined);
            appliedEffort.set(sent.effort);
            appliedMode.set(sent.mode);
            turnId.set(event.id);
            activeTurn.set(event.id);
            todos.set([]);
            if (!stopping()) status.set("working");
          } else if (event.kind === "goalTurn") {
            endInteractions();
            activeTurn.set(event.id);
          } else if (event.kind === "steered" || event.kind === "steerRejected") {
            if (event.id === activeTurn()) finishSteer(event.kind);
          } else if (event.kind === "question" && !stopping()) {
            liveQuestions.update((list) => [...list, questionRequest(event.id, JSON.parse(event.text))]);
          } else if (event.kind === "messageQuestion" && source === "codex" && dispatch &&
              !stopping() && items.has(event.id) && threadId()) {
            if (incoming.size + inbox().length < 32) {
              incoming.set(event.id, { nativeId: event.id, prompts: JSON.parse(event.text),
                threadId: threadId(), turnKey: dispatch.turnKey, bindingId: dispatch.bindingId });
            } else append({ kind: "error", text: "未回答的问题已达上限，请在消息中直接回答。" });
          } else if (event.kind === "answerRejected") {
            const form = questions().find((q) => q.id === event.id);
            form?.pending.set(false);
            form?.error.set("回答无效，请核对选项和内容。");
          } else if (event.kind === "context") {
            usage.set({ used: Number(event.id), size: Number(event.text), model: model() });
          } else if (event.kind === "quota") {
            try {
              const data = JSON.parse(event.text) as {
                plan?: string;
                replace?: boolean;
                buckets?: { id: string; label: string; percent: number; resetsAt?: number | null }[];
              };
              const incoming = (data.buckets ?? [])
                .filter((b) => b && typeof b.id === "string" && typeof b.label === "string" && Number.isFinite(b.percent))
                .map((b) => ({
                  id: b.id,
                  label: b.label,
                  percent: Math.min(100, Math.max(0, Math.round(b.percent))),
                  resetsAt: typeof b.resetsAt === "number" && b.resetsAt > 0 ? b.resetsAt : undefined,
                }));
              if (incoming.length) {
                if (typeof data.plan === "string" && data.plan) quotaPlan.set(data.plan);
                if (data.replace) quota.set(incoming);
                else {
                  quota.update((prev) => {
                    const next = prev.slice();
                    for (const item of incoming) {
                      const idx = next.findIndex((x) => x.id === item.id);
                      if (idx >= 0) next[idx] = item;
                      else next.push(item);
                    }
                    return next;
                  });
                }
              }
            } catch {
            }
          } else if (event.kind === "plan") {
            todos.set(parsePlanText(event.text));
          } else if (event.kind === "compacting") {
            compacting.set(true);
            usage.set(undefined);
          } else if (event.kind === "compacted") {
            if (!compacting()) usage.set(undefined);
            if (!manual) recordCompaction();
          } else if (event.kind === "goal") {
            goal.set(readGoal(event.text));
          } else if (event.tool) tools.item(event.id, event.tool);
          else if (event.kind === "output") tools.output(event.id, event.text);
          else if (event.kind === "truncated") tools.truncated(event.id);
          else if (event.approval && !stopping()) {
            const call = tools.approval(event.approval);
            const detail = call?.value();
            const approval = {
              ...event.approval,
              id: event.id,
              call,
              patch: detail?.action === "Patch" ? detail.invocation : undefined,
            };
            approvals.update((list) => [...list, approval]);
          } else if (event.kind === "resolved") {
            const approval = approvals().find((a) => a.id === event.id);
            if (approval) tools.verdict(approval.itemId, event.text);
            approvals.update((list) => list.filter((a) => a.id !== event.id));
            if (answering() === event.id) answering.set("");
            liveQuestions.update((list) => list.filter((q) => q.id !== event.id));
          } else if (event.kind === "delta" || event.kind === "message") {
            const start = target.log?.offset ?? 0;
            const relative = items.get(event.id) ?? target.messages().length - start;
            items.set(event.id, relative);
            const index = start + relative;
            target.messages.update((list) => {
              const before = list[index];
              const previous = before?.text ?? "";
              return withMessage(list, index, {
                kind: "reply",
                nativeId: event.id,
                updatedAt: Date.now(),
                partial:
                  event.kind === "message"
                    ? before?.kind === "reply"
                      ? (before.partial ?? previous)
                      : ""
                    : source !== "codex" ? previous : undefined,
                text: event.kind === "delta" ? previous + event.text : event.text,
              });
            });
          }
        },
      );
      const state = result.status;
      restoreDraft = state === "failed" && source !== "codex" && result.restoreDraft;
      outcome =
        state === "completed" ||
        state === "interrupted" ||
        state === "failed" ||
        state === "notSent"
          ? state
          : "unknown";
      if (outcome === "completed" && incoming.size)
        inbox.update((list) => [...list, ...Array.from(incoming.values(), messageForm)]);
      if (outcome === "unknown") needsReview.set(true);
      if (result.status !== "completed" && result.status !== "interrupted")
        throw new Error(result.error || provider + " did not confirm completion.");
      tools.finish(result.status === "interrupted" ? "stopped" : "unknown");
      if (result.status === "interrupted") append({ kind: "status", text: "Stopped" });
      else if (manual) recordCompaction();
      else if (!items.size && !recorded)
        append({ kind: "status", text: provider + " finished without a text reply." });
    } catch (error) {
      report(connection()?.state === "connected" ? "disconnected" : "failed");
      tools.finish("unknown");
      append({ kind: "error", text: error instanceof Error ? error.message : String(error) });
    } finally {
      if (connection()?.state === "connected") report("succeeded");
      if (connection()?.state === "connecting") connection.set(null);
      endInteractions();
      compacting.set(false);
      if (!threadId() && !needsReview() && !settings) disconnect();
      status.set("idle");
    }
    return { status: outcome, restoreDraft };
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
    liveQuestions.set([]);
    client.cancel();
  }
  function detach(clearConnection = true) {
    client?.disconnect();
    client = undefined;
    executable = "";
    if (clearConnection) connection.set(null);
  }
  function disconnect() {
    detach(false);
    resetModels();
  }
  return {
    clearTelemetry() {
      usage.set(undefined);
      lastCompact.set(undefined);
      quota.set([]);
      quotaPlan.set("");
      todos.set([]);
      goal.set(undefined);
    },
    usage,
    quota,
    quotaPlan,
    goal,
    compacting,
    lastCompact,
    applied,
    appliedEffort,
    appliedMode,
    loadModels: (cwd: string, command: string, identity = "", pinned = false, refresh = false) =>
      models().load(cwd, executable || command, identity, pinned, refresh),
    resetModels,
    answerQuestion,
    canSteer,
    activeTurn,
    supplemental,
    unconfirmedItem(turn: Turn, text: string) {
      return { id: turn.key + "/steer", nativeId: "", kind: "error" as const,
        text: "这条补充未获确认，请核对原线程，避免重复发送。\n" + text };
    },
    steering,
    steer,
    steerUnconfirmed,
    answering,
    answer,
    acknowledgeReview,
    turnId,
    todos,
    send,
    cancel,
    detach,
    disconnect,
  };
}
