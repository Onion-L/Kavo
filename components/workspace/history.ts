import { handoffLabel } from "./handoff";
import type { Chat } from "./daily";
import type { Draft, Handoff, Harness, Item, QueueItem, Receipt, RecordRow, Settings, Snapshot, Turn } from "./contracts";
import type { Message } from "./preview";
import { compactionTime, messageForm, restoreTools } from "./codex";
import { parsePlanText } from "./daily/progress";

export function draftOf(c: Chat): Draft {
  const prev = c.log.draft;
  const handoff = c.handoff();
  const text = c.draft();
  const skills = c.skills().length ? c.skills() : undefined;
  const quotes = c.quotes().length ? c.quotes() : undefined;
  const reviews = c.reviews().length ? c.reviews() : undefined;
  const files = c.files();
  const attachments = c.attachments().length ? c.attachments() : undefined;
  const settings = { model: c.codex.selected(), effort: c.codex.effort(), mode: c.codex.mode() };
  if (
    (prev.harness ?? "codex") !== c.codex.harness() ||
    prev.handoff !== handoff ||
    prev.text !== text ||
    prev.skills !== skills ||
    prev.quotes !== quotes ||
    prev.reviews !== reviews ||
    prev.attachments !== attachments ||
    prev.files.length !== files.length ||
    files.some((f, i) => f !== prev.files[i]) ||
    prev.settings.model !== settings.model ||
    prev.settings.effort !== settings.effort ||
    prev.settings.mode !== settings.mode
  ) {
    c.log.draft = { handoff, harness: c.codex.harness(), id: prev.id, revision: prev.revision + 1, text, files, skills, quotes, reviews, attachments, settings };
  }
  return c.log.draft;
}

export function itemsOf(c: Chat, turn: Turn): Item[] {
  const items = c
    .messages()
    .slice(c.log.offset)
    .map((m, i): Item => {
      const id = turn.key + "/" + i;
      if (m.kind === "tools") {
        return {
          id,
          nativeId: "",
          kind: "tools",
          calls: m.calls().map((t) => ({ id: t.id, ...t.value() })),
        };
      }
      if (m.kind === "user") return { id, nativeId: m.nativeId ?? "", kind: "user", text: m.text };
      if (m.kind === "reply") {
        return {
          id,
          nativeId: m.nativeId ?? "",
          kind: m.kind,
          updatedAt: m.updatedAt,
          text: turn.status === "pending" ? (m.partial ?? m.text) : m.text,
        };
      }
      return { id, nativeId: "", kind: m.kind === "error" ? "error" : "status", text: m.text };
    });
  const extra = c.codex.supplemental();
  if (extra && turn.status === "pending") items.push(c.codex.unconfirmedItem(turn, extra));
  return items;
}

export function rowOf(c: Chat): RecordRow {
  const { turns } = c.log;
  const bound = turns.length > 0 || !!c.log.lastCommand;
  const live = turns.at(-1);
  if (live?.status === "pending") {
    live.turnId = c.codex.turnId();
    live.confirmedModel = live.turnId ? c.codex.model() : "";
    live.items = itemsOf(c, live);
  }
  return {
    id: c.id,
    before: c.log.before() || undefined,
    fork: c.log.fork,
    projectId: c.project.id,
    archived: c.archived() || undefined,
    pinned: c.pinned() || undefined,
    unread: c.unread() || undefined,
    dismissedFailure: c.dismissedFailure() || undefined,
    identity: c.project.identity,
    title: c.title(),
    updated: c.updated(),
    draft: draftOf(c),
    queue: c.queued().length ? c.queued() : undefined,
    queueEdit: c.queueEdit(),
    queuePending: live?.status === "pending" ? c.log.queuePending : undefined,
    pendingQuestions: c.codex.inbox().length
      ? c.codex.inbox().flatMap((form) => form.message ? [form.message] : []) : undefined,
    needsReview: c.codex.needsReview(),
    retained: c.log.retained || undefined,
    retainedSummaries: c.log.retainedSummaries,
    turns,
    activeBindingId: bound ? c.bindingId : null,
    bindings: bound
      ? [...c.log.bindings.filter((b) => b.id !== c.bindingId), {
          id: c.bindingId,
          harness: c.codex.harness(),
          command: c.command || c.log.lastCommand,
          threadId: c.codex.threadId(),
          confirmedModel: c.codex.model(),
        }]
      : [],
  };
}

export function prepare(
  row: RecordRow,
  key: string,
  bindingId: string,
  harness: Harness,
  command: string,
  text: string,
  settings: Settings,
  keepDraft = false,
  item?: QueueItem,
  transfer?: Handoff,
) {
  const queued = item?.draft;
  const consumed = keepDraft
    ? { ...row.draft, revision: row.draft.revision + 1, text: "", files: [], skills: undefined, quotes: undefined, reviews: undefined, attachments: undefined }
    : queued ? { ...queued, revision: row.draft.revision + 1,
        harness: row.draft.harness ?? "codex", settings: transfer ? row.draft.settings : settings, handoff: transfer,
      } : row.draft;
  if (item) {
    const index = row.queue?.findIndex((q) => q.key === item.key) ?? -1;
    if (index < 0) throw new Error("待发消息已经变化，请重新确认。");
    row.queuePending = { key: item.key, index, target: item.target };
    row.queue = row.queue!.filter((q) => q.key !== item.key);
  }
  const turn: Turn = {
    key,
    sentAt: Date.now(),
    bindingId,
    turnId: "",
    request: settings,
    confirmedModel: "",
    consumed,
    status: "pending",
    items: [{ id: key + "/0", kind: "user", text, nativeId: "" }],
  };
  row.turns = [...row.turns, turn];
  const previous = row.bindings.find((b) => b.id === bindingId);
  row.activeBindingId = bindingId;
  row.bindings = [...row.bindings.filter((b) => b.id !== bindingId), {
    id: bindingId,
    harness,
    command,
    threadId: previous?.threadId ?? "",
    confirmedModel: previous?.confirmedModel ?? "",
  }];
  row.draft = {
    ...row.draft,
    revision: consumed.revision + 1,
    ...(consumed.handoff && { harness, settings, handoff: undefined }),
    ...(!keepDraft && !queued && { text: "", files: [], skills: undefined, quotes: undefined, reviews: undefined, attachments: undefined }),
  };
  return turn;
}

function activeBinding(row: RecordRow) {
  const binding = row.bindings.find((b) => b.id === row.activeBindingId);
  if ((row.bindings.length > 0 && !binding) || (binding?.id ?? null) !== row.activeBindingId)
    throw new Error("会话绑定与历史记录不一致");
  return binding;
}

export function recover(row: RecordRow, receipts: Receipt[]) {
  const turn = row.turns.at(-1);
  if (turn?.status !== "pending") return;
  const receipt = receipts.find(
    (r) => r.sessionId === row.id && r.bindingId === turn.bindingId && r.turnKey === turn.key,
  );
  const binding = activeBinding(row);
  if (
    !binding || binding.id !== turn.bindingId ||
    (receipt &&
      (binding.harness !== receipt.harness ||
        binding.command !== receipt.command ||
        receipt.identity !== row.identity ||
        (binding.threadId && binding.threadId !== receipt.threadId)))
  )
    throw new Error("历史回执与原会话不一致");
  if (receipt) binding.threadId = receipt.threadId;
  for (const item of turn.items) {
    if (item.kind === "tools")
      for (const tool of item.calls) if (tool.state === "running") tool.state = "unknown";
  }
  const pending = row.queuePending;
  row.queuePending = undefined;
  if (receipt?.phase === "possible" || turn.turnId) {
    row.pendingQuestions = row.pendingQuestions?.filter((q) => q.respondingTurn !== turn.key);
    turn.status = "unknown";
    row.needsReview = true;
    return;
  }
  turn.status = "notSent";
  for (const q of row.pendingQuestions ?? []) {
    if (q.respondingTurn === turn.key) q.respondingTurn = undefined;
  }
  if (pending) {
    const queue = row.queue ?? [];
    const { handoff, ...draft } = turn.consumed;
    if (handoff && !pending.target) {
      draft.harness = handoff.target;
      draft.settings = handoff.settings;
    }
    queue.splice(pending.index, 0, { key: pending.key, target: pending.target, draft });
    row.queue = queue;
  }
  if (
    !pending && !row.queueEdit && !row.draft.text &&
    !row.draft.files.length &&
    !row.draft.quotes?.length &&
    !row.draft.reviews?.length &&
    !row.draft.attachments?.length &&
    row.draft.revision === turn.consumed.revision + 1
  ) {
    row.draft = { ...turn.consumed, revision: row.draft.revision + 1 };
  }
  if (turn.consumed.handoff) {
    const { harness, settings } = turn.consumed;
    const source = row.bindings.find((b) => b.harness === harness);
    if (!source) throw new Error("找不到交接前的会话");
    row.activeBindingId = source.id;
    row.draft = { ...row.draft, harness, settings, handoff: undefined, revision: row.draft.revision + 1 };
  }
}

export function hydrate(c: Chat, row: RecordRow, summaries: ReadonlyMap<string, string>) {
  c.id = row.id;
  c.archived.set(!!row.archived);
  c.pinned.set(!!row.pinned);
  c.unread.set(!!row.unread);
  c.dismissedFailure.set(!!row.dismissedFailure);
  c.title.set(row.title);
  c.updated.set(row.updated);
  c.log.draft = row.draft;
  c.queued.set(row.queue ?? (row.queued ? [{ key: "legacy", draft: row.queued }] : []));
  c.queueEdit.set(row.queueEdit);
  c.log.queuePending = undefined;
  c.queueAfter.set(undefined);
  c.log.fork = row.fork;
  c.log.turns = row.turns;
  c.log.retained = row.retained ?? 0;
  c.log.retainedSummaries = row.retainedSummaries;
  c.log.bindings = row.bindings;
  c.files.set(row.draft.files);
  c.skills.set(row.draft.skills ?? []);
  c.quotes.set(row.draft.quotes ?? []);
  c.reviews.set(row.draft.reviews ?? []);
  c.attachments.set(row.draft.attachments ?? []);
  c.draft.set(row.draft.text);
  const t = c.codex;
  t.clearTelemetry();
  t.inbox.set((row.pendingQuestions ?? []).map(messageForm));
  t.selected.set(row.draft.settings.model);
  t.effort.set(row.draft.settings.effort);
  const mode = row.draft.settings.mode;
  t.mode.set(t.harness() === "pi" ? "readOnly" : mode === "fullAccess" ? "confirm" : mode);
  t.needsReview.set(row.needsReview);
  const binding = activeBinding(row);
  if (binding) {
    if (binding.harness !== t.harness()) throw new Error("不支持此执行端");
    c.bindingId = binding.id;
    c.log.lastCommand = binding.command;
    if (binding.threadId || c.log.before() || row.turns.some((v) => v.bindingId === binding.id && v.status !== "notSent"))
      c.command = binding.command;
    t.threadId.set(binding.threadId);
    t.model.set(binding.confirmedModel);
  }
  const staged = row.draft.handoff;
  for (const b of row.bindings) {
    if (b === binding) continue;
    const prior = row.turns.findLast((v) => v.bindingId === b.id);
    if (prior) {
      t.models(b.harness).selected.set(prior.request.model);
      t.models(b.harness).effort.set(prior.request.effort);
    }
  }
  if (staged) {
    const { settings, target } = staged;
    t.models(target).selected.set(settings.model);
    t.models(target).effort.set(settings.effort);
    c.handoff.set(settings.mode === "fullAccess"
      ? { ...staged, settings: { ...settings, mode: target === "pi" ? "readOnly" : "confirm" } } : staged);
  }
  hydrateTurns(c, row, summaries);
}

export function hydrateTurns(c: Chat, row: RecordRow, summaries: ReadonlyMap<string, string>, turns = row.turns) {
  const binding = activeBinding(row);
  const prepending = turns.length < row.turns.length;
  if (binding && !c.log.before() && !binding.threadId && !row.turns.some((v) => v.bindingId === binding.id && v.status !== "notSent")) c.command = "";
  const t = c.codex;
  const messages: Message[] = [...(row.fork?.messages ?? [])];
  let applied: Turn | undefined;
  for (const [index, turn] of turns.entries()) {
    if (turn.status === "notSent") {
      if (
        row.draft.text !== turn.consumed.text ||
        JSON.stringify(row.draft.attachments) !== JSON.stringify(turn.consumed.attachments) ||
        JSON.stringify(row.draft.reviews) !== JSON.stringify(turn.consumed.reviews) ||
        JSON.stringify(row.draft.quotes) !== JSON.stringify(turn.consumed.quotes) ||
        JSON.stringify(row.draft.files) !== JSON.stringify(turn.consumed.files)
      ) {
        messages.push({
          kind: "status",
          reviews: turn.consumed.reviews,
          attachments: turn.consumed.attachments,
          text: "未发送 · " + turn.items.map((i) => (i.kind === "user" ? i.text : "")).join(""),
        });
      }
      continue;
    }
    if (index >= c.log.retained && turn.bindingId === binding?.id) applied = turn;
    const source = turn.bindingId === binding?.id ? binding : row.bindings.find((b) => b.id === turn.bindingId);
    const first = turn.items[0];
    const manual = first?.kind === "user" && first.text === "/compact";
    for (const item of turn.items) {
      if (item.kind === "reply" && source?.harness === "opencode" &&
          (manual || (index < c.log.retained
            ? row.retainedSummaries?.some(([key, id]) => key === turn.key && id === item.id)
            : source.threadId && summaries.get(item.nativeId) === source.threadId))) {
        c.log.hiddenReplies.add(item);
        continue;
      }
      if (item.kind === "tools") {
        if (item.calls.length) messages.push(restoreTools(item.calls));
        if (index >= c.log.retained && turn === row.turns.at(-1) && turn.status === "completed" &&
            binding?.harness === "claude" && turn.bindingId === binding.id) {
          for (const call of item.calls) {
            if (call.invocation === "TodoWrite" && call.state === "done") t.todos.set(parsePlanText(call.output));
          }
        }
      } else if (item.kind === "user")
        messages.push({
          kind: "user",
          turn,
          itemId: item.id,
          text: item.text,
          skills: turn.consumed.skills,
          handoff: handoffLabel(turn.consumed),
          attachments: turn.consumed.attachments,
          requested: turn.request,
          confirmed: turn.confirmedModel,
        });
      else if (item.kind === "reply")
        messages.push({ kind: "reply", text: item.text, nativeId: item.nativeId, updatedAt: item.updatedAt });
      else {
        const time = item.kind === "status" ? compactionTime(item.text) : undefined;
        if (!prepending && index >= c.log.retained && time !== undefined && turn.bindingId === binding?.id) t.lastCompact.set(time);
        messages.push({ kind: item.kind, text: item.text });
      }
    }
    if (turn.status === "unknown")
      messages.push({ kind: "status", text: "这一轮结果未知，请以原线程和实际文件为准。" });
  }
  if (prepending) {
    const forkCount = row.fork?.messages.length ?? 0;
    if (row.turns.at(-1)?.status === "pending") c.log.offset += messages.length - forkCount;
    c.messages.set(messages.concat(c.messages().slice(forkCount)));
    if (c.error().startsWith("无法载入历史消息")) c.error.set("");
    return;
  }
  if (row.turns.length)
    c.error.set(row.turns.at(-1)?.status === "notSent" ? "上次请求未发送，已保留原稿。" : "");
  if (applied) {
    t.turnId.set(applied.turnId);
    t.applied.set(applied.confirmedModel);
    t.appliedEffort.set(applied.request.effort);
    t.appliedMode.set(applied.request.mode);
  }
  c.messages.set(messages);
}

function stateOf(row: RecordRow) {
  const { before = 0, turns, ...metadata } = row;
  const count = before + turns.length;
  const last = turns.at(-1);
  const pending = last?.status === "pending" ? last : undefined;
  return {
    committed: count - Number(!!pending),
    stamp: JSON.stringify([metadata, count, pending]),
  };
}

export function incremental(rows: RecordRow[], interrupted: Set<string>, save: (json: string) => Promise<void>) {
  let previous = new Map(rows.map((row) => {
    const state = stateOf(row);
    if (interrupted.has(row.id)) {
      state.committed--;
      state.stamp = "";
    }
    return [row.id, state] as const;
  }));
  return async (data: Snapshot) => {
    const priorOrder = [...previous.keys()];
    const next = new Map<string, ReturnType<typeof stateOf>>();
    const prefixes: Record<string, number> = Object.create(null);
    const sessions: RecordRow[] = [];
    let reordered = data.sessions.length !== priorOrder.length;
    for (const [index, row] of data.sessions.entries()) {
      const { before = 0, turns, ...metadata } = row;
      const state = stateOf(row);
      next.set(row.id, state);
      if (priorOrder[index] !== row.id) reordered = true;
      const old = previous.get(row.id);
      const rewind = data.rewind?.sessionId === row.id;
      if (!rewind && state.stamp === old?.stamp) continue;
      const prefix = rewind ? 0 : old?.committed ?? 0;
      if (prefix < before || prefix > before + turns.length) throw new Error("会话历史已变化，请重新打开");
      prefixes[row.id] = prefix;
      sessions.push({ ...metadata, turns: turns.slice(prefix - before) });
    }
    await save(JSON.stringify({ snapshot: { ...data, sessions }, prefixes, order: reordered ? [...next.keys()] : undefined }));
    previous = next;
  };
}

export function writer(
  snapshot: (revision: number) => Snapshot,
  save: (json: string) => Promise<void>,
  select: (current: string, revision: number) => Promise<void>,
  revision = 0,
  saveDraft?: (session: string, id: string, revision: number, draftRevision: number, text: string) => Promise<void>,
  changes?: (data: Snapshot) => Promise<void>,
) {
  let queue = Promise.resolve();
  let failed = false;
  const commit = (edit?: { current: string } | { draft: Chat } | ((s: Snapshot) => (() => void) | void)) => {
    const current = queue.then(async () => {
      if (typeof edit === "object" && !failed && "draft" in edit && saveDraft) {
        const c = edit.draft;
        const previous = c.log.draft;
        const text = c.draft();
        if (!previous.skills?.length && !c.skills().length && previous.text !== text) {
          const draft = { ...previous, revision: previous.revision + 1, text };
          c.log.draft = draft;
          await saveDraft(c.id, draft.id, revision + 1, draft.revision, text);
          revision++;
          return;
        }
      }
      if (typeof edit === "object" && !failed && "current" in edit) {
        await select(edit.current, revision + 1);
        revision++;
        return;
      }
      const data = snapshot(revision + 1);
      const applied = typeof edit === "function" ? edit(data) : undefined;
      if (changes) await changes(data);
      else await save(JSON.stringify(data));
      for (const row of data.sessions) {
        for (const item of row.queue ?? []) {
          for (const file of item.draft.attachments ?? []) delete file.data;
        }
        for (const file of row.queueEdit?.draft.attachments ?? []) delete file.data;
        for (const file of row.draft.attachments ?? []) delete file.data;
        for (const file of row.turns.at(-1)?.consumed.attachments ?? []) delete file.data;
      }
      revision = data.revision;
      failed = false;
      applied?.();
    });
    queue = current.catch(() => { failed = true; });
    return current;
  };
  function read<T>(action: (revision: number) => Promise<T>) {
    const result = queue.then(() => action(revision));
    queue = result.then(() => {}, () => {});
    return result;
  }
  return Object.assign(commit, { read });
}
