import { Fonts as NativeFonts, LocalStore, Projects, Usage as NativeUsage } from "kavo-native";
import { batch, cleanup, computed, effect, signal } from "nsh";
import { createHarnessChat, type QuestionRequest } from "./codex";
import { activate, contextFor, handoffLabel, harnessLabel, sideActivity } from "./handoff";
import { byHarness, cliPermissions, defaultCommand, extraHarnesses, harnesses, type Attachment, type Binding, type Draft, type Fork, type Handoff, type Harness, type Item, type Project, type QueueItem, type QueuePosition, type Recovery, type ReviewComment, type Settings, type SkillRef, type Snapshot, type Turn } from "./contracts";
import {
  canPromote, changeQueue, destinationOf, enqueue, matches, ownsQueue, putBack, scopeFor, targetsCurrentTurn,
  type FollowUp, type QueueAction, type QueueScope,
} from "./daily/followUp";
import { skillMentions } from "./daily/mention";
import { cliPermissionNotice, providerError } from "./daily/providerStatus";
import { draftOf, hydrate, hydrateTurns, incremental, itemsOf, prepare, recover, rowOf, writer } from "./history";
import { toolGroups, withMessage } from "./turns";
import { moveRow, rewindRow, startFresh } from "./daily/timeline";
import type { Message } from "./preview";
import type { Turn as DisplayTurn } from "./turns";
import { createTerminal } from "./daily/terminalState";
import { devicePreferences } from "./daily/preferences";
import { formatQuotes, type QuoteRef } from "./daily/quoteState";
import { parseGoalCommand } from "./daily/goal";
import { createUsageLoader } from "./daily/usageData";
import { createAppearance } from "./daily/appearance";

export type InstalledFont = { family: string; monospace: boolean };

function key() {
  return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
}

export function isStandalone(project: Project) {
  return project.id.startsWith("solo:");
}

function conversation(project: Project, initial: Harness = "codex") {
  const codex = createHarnessChat(initial);
  const preparing = signal(false);
  const handoff = signal<Handoff>();
  const nextHarness = () => handoff()?.target ?? codex.harness();
  const draft = signal("");
  const messages = signal<Message[]>([]);
  const skills = signal<SkillRef[]>([]);
  return {
    id: key(),
    bindingId: key(),
    log: {
      fork: undefined as Fork | undefined,
      queuePending: undefined as QueuePosition | undefined,
      draft: {
        id: key(),
        revision: 0,
        text: "",
        files: [],
        settings: { model: "", effort: "", mode: codex.mode() },
      } as Draft,
      turns: [] as Turn[],
      before: signal(0),
      last: undefined as Pick<Turn, "key" | "status"> | undefined,
      loading: signal(false),
      retained: 0,
      contextStarts: undefined as number[] | undefined,
      opencodeRetained: 0,
      retainedSummaries: undefined as [string, string][] | undefined,
      hiddenReplies: new Set<Item>(),
      bindings: [] as Binding[],
      offset: 0,
      lastCommand: "",
    },
    project,
    archived: signal(false),
    pinned: signal(false),
    unread: signal(false),
    dismissedFailure: signal(false),
    seenSidebarNotice: signal<string>(),
    workspaceInfo: signal<Awaited<ReturnType<typeof Projects.workspace>>>(),
    commitResult: signal<Awaited<ReturnType<typeof Projects.commitSelected>>>(),
    terminal: createTerminal(project),
    title: signal("新建会话"),
    updated: signal(Date.now()),
    draft,
    skills,
    editDraft(text: string, refs = skills()) {
      if (!refs.length && !skills().length) {
        draft.set(text);
        return;
      }
      const used = [...new Set(skillMentions(text, refs).map((m) => m.skill))];
      batch(() => {
        if (used.length !== skills().length || used.some((s, i) => s !== skills()[i])) skills.set(used);
        draft.set(text);
      });
    },
    files: signal<string[]>([]),
    quotes: signal<QuoteRef[]>([]),
    reviews: signal<ReviewComment[]>([]),
    attachments: signal<Attachment[]>([]),
    importing: signal(false),
    messages,
    toolGroups: computed(() => toolGroups(messages())),
    codex,
    error: signal(""),
    writerId: signal(""),
    handoff,
    fresh: signal(false),
    queued: signal<QueueItem[]>([]),
    queueEdit: signal<QueueItem>(),
    queueChoosing: signal<string>(),
    queueAfter: signal<QueueScope>(),
    dequeueing: signal(false),
    nextHarness,
    get modelError() { return codex.choice(nextHarness()).error; },
    preparing,
    runningSince: signal<number>(),
    busy: () => preparing() || codex.busy(),
    lookup: byHarness(() => 0),
    cancelled: false,
    scrollY: 0,
    follow: true,
    command: "",
  };
}

export type Chat = ReturnType<typeof conversation>;
export type Daily = ReturnType<typeof createDaily>;
export type SessionAnchor = { chat: Chat; after: boolean };

export function moveBlocker(c: Chat) {
  if (c.busy() || c.codex.needsReview() || c.codex.approvals().length || c.codex.questions().length)
    return "请先结束任务、处理待回答的问题并核对未知结果。";
  if (c.terminal.running()) return "请先结束这个会话的终端。";
  if (c.importing()) return "请等待附件处理完成。";
  if (c.queued().length || c.queueEdit() || c.dequeueing() || c.handoff())
    return "请先处理待发消息和交接。";
  if (c.files().length || c.skills().length || c.reviews().length)
    return "请先移除草稿中的项目文件、技能和差异批注。";
}

export function isBlankSession(c: Chat) {
  return !c.pinned() && !c.unread() && c.title() === "新建会话" && !c.draft().trim() && !c.files().length &&
    !c.quotes().length && !c.reviews().length && !c.attachments().length && !c.skills().length && !c.importing() && !c.handoff() && !c.queued().length &&
    !c.messages().length && !c.log.before() && !c.log.turns.length && !c.log.bindings.length &&
    !c.busy() && !c.codex.needsReview() && !c.codex.approvals().length && !c.terminal.groups().length;
}

function reason(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function createDaily(options?: { isolated: true; saveChanges?: (json: string) => Promise<void> }) {
  if (options?.isolated && !LocalStore.isTestStore())
    throw new Error("Use sh tests/test.sh for an isolated SQLite directory");
  const ready = signal(false),
    historyInUse = signal(false),
    reopeningHistory = signal(false),
    saveConflict = signal(false),
    error = signal(""),
    unsaved = signal("");
  const roots = signal<Project[]>([]);
  const device = devicePreferences();
  const appearance = createAppearance(device);
  const installedFonts = signal<InstalledFont[]>([]);
  let fontsPromise: Promise<InstalledFont[]> | null = null;
  function loadFonts(): Promise<InstalledFont[]> {
    if (!fontsPromise) {
      fontsPromise = NativeFonts.installed()
        .then((json: string) => {
          const list = JSON.parse(json) as InstalledFont[];
          installedFonts.set(Array.isArray(list) ? list : []);
          return installedFonts();
        })
        .catch(() => {
          fontsPromise = null;
          return installedFonts();
        });
    }
    return fontsPromise;
  }
  const sessions = signal<Chat[]>([]);
  const managing = signal(false);
  const available = (c: Chat) => !c.project.removed && !c.archived();
  const visibleSessions = computed(() => sessions().filter(available));
  const archives = computed(() => sessions().filter((c) => !c.project.removed && c.archived()));
  const projects = computed(() => {
    const list = roots().filter((p) => !isStandalone(p) && !p.removed);
    const order = device.values().projectOrder;
    if (order === "name") return list.sort((a, b) => a.name.localeCompare(b.name));
    if (order === "recent") {
      const latest = new Map<string, number>();
      for (const c of sessions()) latest.set(c.project.id, Math.max(latest.get(c.project.id) ?? 0, c.updated()));
      list.sort((a, b) => (latest.get(b.id) ?? 0) - (latest.get(a.id) ?? 0));
    }
    return list;
  });
  const chat = signal<Chat>();
  const sideParents = computed(() => {
    const byId = new Map(visibleSessions().map((c) => [c.id, c]));
    const parents = new Map<Chat, Chat>();
    for (const c of byId.values()) {
      const parent = c.log.fork?.side && byId.get(c.log.fork.sessionId);
      if (parent && !parent.log.fork?.side && parent.project === c.project) parents.set(c, parent);
    }
    return parents;
  });
  const sideParent = (c: Chat) => sideParents().get(c);
  const visibility = { reading: () => true };
  const left = signal(true),
    right = signal(false),
    leftWidth = signal(254),
    rightWidth = signal(344);
  const commands = byHarness((h) => signal<string>(defaultCommand(h)));
  const stars = byHarness(() => signal<string[]>([]));
  const { codex: command, opencode: opencodeCommand, claude: claudeCommand } = commands;
  const { codex: favorites, opencode: opencodeFavorites, claude: claudeFavorites } = stars;
  const lastHarness = signal<Harness>("codex");
  const openCodeScope = (p: Project) => isStandalone(p) ? "" : p.id;
  const lastOpenCode = new Map<string, { model: string; effort: string; command: string; updated: number }>();
  function rememberOpenCode(c: Chat, restoring = false) {
    const scope = openCodeScope(c.project);
    const updated = c.updated();
    if (restoring && (lastOpenCode.get(scope)?.updated ?? -1) >= updated) return;
    lastOpenCode.set(scope, { model: c.codex.selected(), effort: c.codex.effort(), command: c.command, updated });
  }
  const providerCommand = (h: Harness) => commands[h];
  const enabledProviders = computed(() => harnesses.filter((h) => !device.values().disabledProviders.includes(h)));
  function setProviderEnabled(h: Harness, enabled: boolean) {
    if (enabled === enabledProviders().includes(h) || (!enabled && enabledProviders().length === 1)) return;
    const { disabledProviders, newChat } = device.values();
    void device.update({
      disabledProviders: enabled ? disabledProviders.filter((item) => item !== h) : [...disabledProviders, h],
      newChat: !enabled && newChat === h ? "last" : newChat,
    });
  }
  function offersProvider(c: Chat, h: Harness, item?: QueueItem) {
    return enabledProviders().includes(h) || c.codex.harness() === h || c.nextHarness() === h ||
      c.log.bindings.some((b) => b.harness === h) || (!!item && destinationOf(item).harness === h);
  }
  const providerFavorites = (h: Harness) => stars[h];
  function toggleFavorite(h: Harness, id: string) {
    providerFavorites(h).update((list) =>
      list.includes(id) ? list.filter((v) => v !== id) : [id, ...list],
    );
  }
  const providerModels = (c: Chat, h: Harness) => c.codex.models(h);
  function pinnedSource(c: Chat, h: Harness) {
    if (h === c.codex.harness()) return c.command;
    return c.log.bindings.find((b) => b.harness === h && b.threadId)?.command;
  }
  const sourceOf = (c: Chat, h: Harness) => pinnedSource(c, h) || providerCommand(h)();
  const committing = signal<Promise<void>>();
  const active = () => !!committing() || sessions().some((c) => c.busy() || c.terminal.running());
  const image = (revision: number, only?: Chat): Snapshot => ({
    revision,
    projects: roots(),
    sessions: only ? [rowOf(only)] : sessions().map(rowOf),
    current: chat()?.id ?? "",
    preferences: {
      left: left(),
      right: right(),
      leftWidth: leftWidth(),
      rightWidth: rightWidth(),
      command: command(),
      opencodeCommand: opencodeCommand(),
      opencodeFavorites: opencodeFavorites(),
      claudeCommand: claudeCommand(),
      claudeFavorites: claudeFavorites(),
      providers: Object.fromEntries(extraHarnesses.map((h) => [h, { command: commands[h](), favorites: stars[h]() }])),
      lastHarness: lastHarness(),
      favorites: favorites(),
    },
  });
  let commit: ReturnType<typeof writer>;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let changedChat: Chat | undefined;
  let textOnly = false;
  let disposed = false;
  function failure(e: unknown) {
    const message = reason(e);
    if (message.includes("store.checkpoint")) return "文件状态已变化或无法恢复。请核对文件，或选择保留更改。";
    if (message.includes("unsupportedGemini")) return "旧库含未支持的 Gemini 绑定，无法安全升级，已保留原库。";
    if (message.includes("incompatible")) return "历史库格式或绑定不兼容，已保留原库。";
    if (message.includes("newerVersion")) return "此历史库来自更新版本，请用新版 Kavo 打开。";
    if (message.includes("stale")) return "记录已在另一窗口更新，请保留草稿并重新打开。";
    if (message.includes("readOnly")) return "历史库只读，请检查目录权限。";
    if (message.includes("unavailable")) return "无法写入本地历史，请检查存储空间和权限。";
    return message;
  }
  function singleChange(owner?: Chat) {
    if (!owner || (timer !== undefined && changedChat !== owner)) return;
    const list = sessions();
    if (list.length > 1) return () => sessions() === list ? owner : undefined;
  }
  function reportSaveFailure(e: unknown) {
    if (/store\.stale(Revision|Draft)/.test(reason(e))) {
      saveConflict.set(true);
      unsaved.set("未保存 · 本地记录已在别处更新，请先复制需要保留的草稿。");
    } else unsaved.set("未保存 · " + failure(e));
  }
  async function flush(edit?: Parameters<typeof commit>[0], owner?: Chat) {
    if (!ready() || disposed || saveConflict()) return false;
    const session = singleChange(owner);
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    changedChat = undefined;
    try {
      await commit(edit, session);
      unsaved.set("");
      return true;
    } catch (e) {
      const conflict = reason(e).split("store.writerBusy:")[1];
      if (conflict && owner && typeof edit === "function") {
        owner.writerId.set(conflict);
        await flush();
        return false;
      }
      for (const c of sessions()) c.queueAfter.set(undefined);
      reportSaveFailure(e);
      return false;
    }
  }
  let summaries = new Map<string, string>();
  const loading = new Map<Chat, Promise<boolean>>();
  async function loadEarlier(c: Chat, all = false): Promise<boolean> {
    const pending = loading.get(c);
    if (pending) return await pending && (!all || !c.log.before() || loadEarlier(c, true));
    const before = c.log.before();
    if (!before) return true;
    if (disposed || !ready()) return false;
    c.log.loading.set(true);
    const action = commit.read(async (revision) => {
      const page: { start: number; turns: Turn[] } = JSON.parse(await LocalStore.page(c.id, before, all, revision));
      if (disposed || !sessions().includes(c) || before !== c.log.before()) return false;
      if (!page.turns.length || page.turns.length + page.start !== before) throw new Error("历史记录不完整");
      batch(() => {
        c.log.turns = [...page.turns, ...c.log.turns];
        c.log.before.set(page.start);
        hydrateTurns(c, rowOf(c), summaries, page.turns);
      });
      return true;
    }).catch((e) => {
      c.error.set("无法载入历史消息 · " + failure(e));
      return false;
    }).finally(() => {
      loading.delete(c);
      c.log.loading.set(false);
    });
    loading.set(c, action);
    return action;
  }
  async function load() {
    try {
      const [raw] = await Promise.all([LocalStore.load(), device.load()]);
      const { snapshot, receipts, openCodeSummaries, deferred }: Recovery = JSON.parse(raw);
      if (disposed) return;
      const interrupted = new Set(snapshot?.sessions.filter((s) => s.turns.at(-1)?.status === "pending").map((s) => s.id));
      const omitted = new Map(deferred?.map((page) => [page.id, page]));
      if (snapshot) batch(() => {
        const { preferences: p } = snapshot;
        left.set(p.left);
        right.set(p.right);
        leftWidth.set(p.leftWidth);
        rightWidth.set(p.rightWidth);
        command.set(p.command);
        opencodeCommand.set(p.opencodeCommand ?? "opencode");
        opencodeFavorites.set(p.opencodeFavorites ?? []);
        claudeCommand.set(p.claudeCommand ?? "claude");
        claudeFavorites.set(p.claudeFavorites ?? []);
        for (const h of extraHarnesses) {
          commands[h].set(p.providers?.[h]?.command ?? defaultCommand(h));
          stars[h].set(p.providers?.[h]?.favorites ?? []);
        }
        lastHarness.set(p.lastHarness ?? "codex");
        favorites.set(p.favorites);
        summaries = new Map(openCodeSummaries);
        const projectsById = new Map(snapshot.projects.map((project) => [project.id, project]));
        const chats = snapshot.sessions.map((row) => {
          const project = projectsById.get(row.projectId);
          if (!project) throw new Error("找不到原项目");
          recover(row, receipts);
          const c = conversation(project, row.draft.harness);
          const page = omitted.get(row.id);
          c.log.before.set(page?.before ?? 0);
          c.log.last = page;
          hydrate(c, row, summaries);
          if (row.draft.harness === "opencode" && row.draft.settings.model) rememberOpenCode(c, true);
          return c;
        });
        roots.set(snapshot.projects);
        sessions.set(chats);
        chat.set(chats.find((c) => c.id === snapshot.current && available(c)) ?? chats.find(available));
      });
      let normalized = false;
      const initial = deferred && sessions().map((c) => {
        const draft = c.log.draft;
        const row = rowOf(c);
        if (row.draft !== draft) {
          normalized = true;
          row.draft = draft;
        }
        return row;
      });
      commit = writer(
        image,
        (json) => LocalStore.save(json),
        (id, revision) => LocalStore.select(id, revision),
        snapshot?.revision,
        (session, id, revision, draftRevision, text) =>
          LocalStore.saveDraft(session, id, revision, draftRevision, text),
        initial ? incremental(initial, interrupted, options?.saveChanges ?? ((json) => LocalStore.saveChanges(json))) : undefined,
      );
      if (interrupted.size || normalized) {
        try {
          await commit();
        } catch (e) {
          reportSaveFailure(e);
        }
      }
      const current = chat();
      if (current) void restoreModels(current);
      ready.set(true);
      historyInUse.set(false);
    } catch (e) {
      const inUse = reason(e).includes("store.inUse");
      historyInUse.set(inUse);
      if (!inUse) error.set("无法载入本地记录 · " + failure(e));
    }
  }
  let initialized = load();
  function reopenHistory() {
    if (!historyInUse() || reopeningHistory() || disposed) return;
    reopeningHistory.set(true);
    initialized = load().finally(() => reopeningHistory.set(false));
  }
  effect(() => {
    const c = chat();
    if (ready() && c && !c.log.turns.length && c.log.before()) void loadEarlier(c);
  });
  effect(() => {
    for (const c of sessions()) {
      const id = c.writerId();
      if (!id) continue;
      const owner = sessions().find((s) => s.id === id);
      if (owner && !owner.busy() && !owner.codex.needsReview() && !unsaved()) c.writerId.set("");
    }
  });
  function scheduleSave(owner?: Chat, draft = false) {
    if (saveConflict()) return;
    if (timer !== undefined) {
      if (changedChat !== owner) changedChat = undefined;
      textOnly &&= draft;
      return;
    }
    changedChat = owner;
    textOnly = draft;
    timer = setTimeout(() => {
      const c = changedChat;
      if (!c) return void flush();
      if (textOnly && c === chat() && !c.busy()) return void flush({ draft: c });
      void flush(undefined, c);
    }, 120);
  }
  effect(() => {
    if (!ready()) return;
    for (const c of sessions()) {
      let initial = true;
      effect(() => {
        c.draft();
        if (!initial) scheduleSave(c, true);
        initial = false;
      });
      let tracking = false;
      effect(() => {
        c.title();
        c.pinned();
        c.unread();
        c.dismissedFailure();
        c.updated();
        c.skills();
        c.quotes();
        c.reviews();
        c.files();
        c.attachments();
        c.handoff();
        c.queued();
        c.queueEdit();
        c.codex.harness();
        c.codex.mode();
        c.codex.selected();
        c.codex.effort();
        c.codex.needsReview();
        c.codex.threadId();
        if (tracking) scheduleSave(c);
        tracking = true;
      });
      effect(() => {
        if (!c.preparing()) return;
        const messages = c.messages();
        if (c.log.turns.at(-1)?.status !== "pending") return;
        c.codex.turnId();
        for (let i = c.log.offset; i < messages.length; i++) {
          const message = messages[i];
          if (message.kind === "tools") for (const call of message.calls()) call.value();
        }
        scheduleSave(c);
      });
    }
  });
  let observing = false;
  effect(() => {
    if (!ready()) return;
    left();
    right();
    leftWidth();
    rightWidth();
    for (const h of harnesses) {
      commands[h]();
      stars[h]();
    }
    lastHarness();
    roots();
    sessions();
    if (!observing) {
      observing = true;
      return;
    }
    if (
      timer !== undefined ||
      sessions().length ||
      harnesses.some((h) => commands[h]() !== defaultCommand(h) || stars[h]().length) ||
      lastHarness() !== "codex" ||
      leftWidth() !== 254 ||
      !left() ||
      favorites().length
    ) {
      scheduleSave();
    }
  });
  function select(c: Chat) {
    if (managing() || !visibleSessions().includes(c)) return;
    const unread = c.unread();
    if (unread) c.unread.set(false);
    if (chat() === c) return;
    chat.set(c);
    void restoreModels(c);
    if (!unread && timer === undefined) void flush({ current: c.id });
    else void flush(undefined, unread ? undefined : changedChat);
  }
  function writerConflict(c: Chat) {
    const id = c.writerId();
    if (!id) return;
    const owner = sessions().find((s) => s.id === id);
    return {
      owner,
      message: "工作区正在被「" + (owner?.title() || "另一条会话") + "」使用，请等待完成或核对结果。",
    };
  }
  function projectLogo(project: Project) {
    return isStandalone(project) ? undefined : device.projectLogos()[project.id];
  }
  async function setProjectLogo(project: Project, file: File) {
    if (disposed || !ready() || isStandalone(project) || !projects().includes(project)) return false;
    if (file.size > 12 * 1024 * 1024) {
      error.set("图标文件不能超过 12 MiB。");
      return false;
    }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const dataUrl = await LocalStore.prepareProjectLogo(bytes);
      if (disposed || !projects().includes(project)) return false;
      const ok = await device.setProjectLogo(project.id, dataUrl);
      error.set(ok ? "" : device.error() || "无法保存项目图标。");
      return ok;
    } catch (e) {
      if (!disposed && projects().includes(project)) error.set(reason(e));
      return false;
    }
  }
  function listProjectImages(project: Project, query = "") {
    return Projects.imageFiles(project.path, project.identity, query);
  }
  function previewProjectImage(project: Project, file: string) {
    return Projects.imagePreview(project.path, project.identity, file);
  }
  async function setProjectLogoFromFile(project: Project, file: string) {
    if (disposed || !ready() || isStandalone(project) || !projects().includes(project)) return false;
    try {
      const dataUrl = await Projects.imagePreview(project.path, project.identity, file);
      if (disposed || !projects().includes(project)) return false;
      const ok = await device.setProjectLogo(project.id, dataUrl);
      error.set(ok ? "" : device.error() || "无法保存项目图标。");
      return ok;
    } catch (e) {
      if (!disposed && projects().includes(project)) error.set(reason(e));
      return false;
    }
  }
  async function clearProjectLogo(project: Project) {
    if (disposed || !ready() || isStandalone(project) || !projects().includes(project)) return false;
    const ok = await device.setProjectLogo(project.id, undefined);
    error.set(ok ? "" : device.error() || "无法恢复默认图标。");
    return ok;
  }
  function rename(c: Chat, title: string) {
    if (title.trim()) c.title.set(title.trim());
  }
  function defaultModel(c: Chat, h = c.codex.harness()) {
    const options = providerModels(c, h).options();
    const preferred = options.find((o) => o.isDefault);
    return h === "opencode" || isStandalone(c.project) ? preferred : (preferred ?? options[0]);
  }
  function resolveEffort(c: Chat, h: Harness, model: string, effort: string) {
    if (h !== "opencode" || effort !== "default") return effort;
    return providerModels(c, h).options().find((o) => o.id === model)?.defaultEffort || effort;
  }
  function reconcileModels(c: Chat, h: Harness) {
    const models = providerModels(c, h);
    models.effort.set(resolveEffort(c, h, models.selected(), models.effort()));
    if (!models.selected() && !models.effort()) {
      if (h === "opencode") return;
      const option = defaultModel(c, h);
      if (option) {
        models.selected.set(option.id);
        models.effort.set(option.defaultEffort);
      } else models.error.set("请先选择可用的 " + harnessLabel(h) + " 模型");
    } else if (!valid(c, models.selected(), models.effort(), h)) {
      models.error.set("原模型或推理强度不可用，请重新选择。");
    }
  }
  async function restoreModels(c: Chat, discoverIfMissing = false) {
    const h = c.nextHarness();
    const models = providerModels(c, h);
    if (models.loading() || models.error()) return;
    const generation = ++c.lookup[h];
    const { path, identity } = c.project;
    const source = sourceOf(c, h);
    const options = await models.cached(path, source, identity).catch(() => undefined);
    if (disposed || generation !== c.lookup[h] || models.loading()) return;
    if (!options?.length) {
      if (discoverIfMissing && c.codex.harness() === h) await loadProvider(c, h);
      return;
    }
    batch(() => {
      models.setModels(options);
      reconcileModels(c, h);
    });
  }
  const modelLoads = new WeakMap<ReturnType<typeof providerModels>, Promise<number | undefined>>();
  async function loadProvider(c: Chat, h: Harness, refresh = false) {
    const models = providerModels(c, h);
    if (disposed) return;
    if (models.loading()) return modelLoads.get(models);
    if (!refresh && !models.stale() && models.options().length) return models.options().length;
    const pending = discoverModels(c, h, refresh);
    modelLoads.set(models, pending);
    try {
      return await pending;
    } finally {
      if (modelLoads.get(models) === pending) modelLoads.delete(models);
    }
  }
  async function discoverModels(c: Chat, h: Harness, refresh: boolean) {
    const models = providerModels(c, h);
    const generation = ++c.lookup[h];
    const source = sourceOf(c, h);
    const pinned = !!pinnedSource(c, h);
    models.error.set("");
    try {
      const { path, identity } = c.project;
      await Projects.validate(path, identity, []);
      if (disposed || generation !== c.lookup[h]) return;
      const bound = h === c.codex.harness()
        ? { id: c.bindingId, threadId: c.codex.threadId() }
        : c.log.bindings.find((b) => b.harness === h);
      const fresh = h !== "codex" && bound?.threadId === "" &&
        (c.log.retained > 0 || (h === "opencode" && c.log.opencodeRetained > 0));
      const binding = pinned && !fresh && bound && h !== "codex" ? JSON.stringify([c.id, bound.id, bound.threadId]) : "";
      const count = await models.load(path, source, identity, pinned && !fresh, refresh, binding);
      if (disposed || generation !== c.lookup[h] || count === undefined) return;
      if (!count) models.error.set(harnessLabel(h) + " 暂无可用模型");
      else reconcileModels(c, h);
      return count;
    } catch (e) {
      if (!disposed && generation === c.lookup[h]) {
        models.stale.set(true);
        models.discovery.set(undefined);
        models.error.set(providerError(reason(e), source !== defaultCommand(h)));
      }
    }
  }
  const loadModels = (c: Chat, refresh = false) => loadProvider(c, c.nextHarness(), refresh);
  function valid(c: Chat, model: string, effort: string, h = c.codex.harness()) {
    const models = providerModels(c, h);
    const option = models.options().find((o) => o.id === model);
    return !models.stale() && option &&
      (effort ? option.efforts.some((e) => e.id === effort) : !option.defaultEffort);
  }
  function switchHarness(c: Chat, h: Harness) {
    if (disposed || !ready() || c !== chat()) return false;
    if (c.codex.harness() !== h) {
      if (c.busy() || c.codex.needsReview() || c.command || c.log.lastCommand || c.log.turns.length) {
        return false;
      }
      c.error.set("");
      c.codex.clearTelemetry();
      c.codex.mode.set(h === "pi" || concurrent(c) || c.codex.mode() === "readOnly" ? "readOnly" : "confirm");
      c.codex.harness.set(h);
    }
    lastHarness.set(h);
    return true;
  }
  function cancelHandoff(c: Chat) {
    if (c !== chat() || c.busy() || !c.handoff()) return;
    c.handoff.set(undefined);
    c.error.set("");
    void restoreModels(c);
  }
  function apply(c: Chat, model: string, effort: string, h = c.nextHarness()) {
    if (disposed || !ready() || c !== chat() || !offersProvider(c, h)) return false;
    const models = providerModels(c, h);
    if (models.loading() || models.stale() || !models.options().length) return false;
    if (!valid(c, model, effort, h)) {
      models.error.set("该模型不支持此推理强度");
      return false;
    }
    let applied = false;
    batch(() => {
      const staged = c.handoff();
      const transfer = h !== c.codex.harness() && !!c.log.turns.length;
      if (transfer) {
        if (c.fresh()) {
          c.error.set("请先发送新上下文消息或撤销，再切换执行端。");
          return;
        }
        if (c.queueEdit() || c.busy() || c.codex.needsReview() || c.codex.approvals().length) return;
        c.error.set("");
        const previous = staged?.target === h ? staged : undefined;
        c.handoff.set({
          target: h,
          settings: { model, effort, mode: previous?.settings.mode ?? (h === "pi" || concurrent(c) || c.codex.mode() === "readOnly" ? "readOnly" : "confirm") },
          context: previous?.context ?? (device.values().includeHistory ? contextFor(c.log, h) : ""),
        });
      } else {
        if (staged && c.busy()) return;
        if (!switchHarness(c, h)) return;
        c.handoff.set(undefined);
      }
      if (models.selected() !== model || models.effort() !== effort) c.queueAfter.set(undefined);
      models.selected.set(model);
      models.effort.set(effort);
      models.error.set("");
      if (!transfer && h === "opencode") rememberOpenCode(c);
      applied = true;
    });
    return applied;
  }
  function setCommand(value: string, h: Harness = "codex") {
    const source = value.trim() || defaultCommand(h);
    if (source === providerCommand(h)()) return;
    providerCommand(h).set(source);
    if (h === "opencode") lastOpenCode.clear();
    for (const c of sessions()) {
      if (pinnedSource(c, h)) continue;
      ++c.lookup[h];
      c.codex.invalidate(h);
    }
    const current = chat();
    if (current && !pinnedSource(current, h) && current.nextHarness() === h) void restoreModels(current);
  }
  function newChatHarness() {
    const choice = device.values().newChat;
    const enabled = enabledProviders();
    const recent = chat()?.nextHarness() ?? lastHarness();
    return enabled.find((h) => h === choice) ?? (enabled.includes(recent) ? recent : enabled[0]);
  }
  function concurrent(c: Chat) {
    return !!c.writerId() || sessions().some((peer) =>
      peer !== c && peer.project === c.project && (peer.busy() || peer.codex.needsReview()));
  }
  function newChatSettings(project: Project, harness: Harness, current: Chat | undefined, linked: boolean) {
    const mode = current?.handoff()?.settings.mode ?? current?.codex.mode();
    const fallback: Settings = { model: "", effort: "", mode: harness === "pi" || mode === "readOnly" ? "readOnly" : "confirm" };
    if (current?.nextHarness() !== harness) {
      const previous = harness === "opencode" && lastOpenCode.get(openCodeScope(project));
      if (!previous) return { settings: fallback, fallback };
      const { model, effort, command } = previous;
      return { settings: { model, effort, mode: fallback.mode }, command, fallback };
    }
    const models = current.codex.models(harness);
    const model = models.selected();
    const effort = models.effort();
    const unavailable = harness === "opencode" && models.options().length && !valid(current, model, effort, harness);
    const settings = {
      model: unavailable ? "" : model,
      effort: unavailable ? "" : effort,
      mode: linked || harness === "claude" ? fallback.mode : mode ?? fallback.mode,
    };
    return { settings, command: pinnedSource(current, harness), name: models.selectedName(), fallback };
  }
  async function start(project: Project, kind: "new" | "register" | "linked" = "new") {
    const current = chat();
    const harness = newChatHarness();
    const source = providerCommand(harness)();
    const choice = newChatSettings(project, harness, current, kind === "linked");
    let settings = choice.settings;
    if (choice.command && choice.command !== source) {
      const resolved = await current?.codex.models(harness).source(source).catch(() => undefined);
      if (resolved !== choice.command) settings = choice.fallback;
    }
    if (disposed || current !== chat() || harness !== newChatHarness() || source !== providerCommand(harness)()) return false;
    if (managing() && (current || kind !== "register")) return false;
    if (kind === "new" && !projects().includes(project)) return false;
    const blank = visibleSessions().find((c) =>
      c.project === project && c.codex.harness() === harness && isBlankSession(c));
    const c = blank ?? conversation(project, harness);
    const models = c.codex.models(harness);
    batch(() => {
      c.codex.mode.set(concurrent(c) ? "readOnly" : settings.mode);
      if (blank && settings.model && !valid(c, settings.model, settings.effort)) models.reset(true);
      models.selected.set(settings.model);
      models.effort.set(settings.effort);
      models.error.set("");
      if (models.choices().length) reconcileModels(c, harness);
      else models.inheritedName.set(settings.model ? choice.name : undefined);
      if (blank) return;
      if (kind !== "new") roots.update((list) => [project, ...list]);
      sessions.update((list) => [c, ...list]);
      chat.set(c);
    });
    if (blank) {
      select(blank);
      return true;
    }
    void restoreModels(c, !isStandalone(project) && harness === "codex");
    void flush();
    return true;
  }
  function canFork(c: Chat, turn: DisplayTurn) {
    if (!turn.user || !turn.answer || c.codex.needsReview()) return false;
    if (!c.log.fork?.side && turn.start < (c.log.fork?.messages.length ?? 0)) return true;
    return turn.user.turn?.status === "completed";
  }
  function canSide(c: Chat, turn?: DisplayTurn) {
    const origin = turn?.user?.turn;
    if (!turn || !origin || origin.bindingId !== c.bindingId || c.log.fork?.side || c.fresh() ||
        c.queueEdit() || c.handoff() || cliPermissions(c.nextHarness()) || c.codex.needsReview() ||
        c.codex.blocking() || c.codex.stopping()) return false;
    return canFork(c, turn) || (origin.status === "pending" && c.log.turns.at(-1) === origin && c.codex.busy());
  }
  function forkTitle(c: Chat, sidePrompt?: string) {
    const title = c.title();
    const sideTitle = sidePrompt ? "旁支 · " + Array.from(sidePrompt.replace(/\s+/g, " ")).slice(0, 40).join("") : "旁支";
    const base = sidePrompt !== undefined ? sideTitle : c.log.fork ? title.replace(/（\d+）$| 的分叉$/, "") || title : title;
    const standalone = isStandalone(c.project);
    const titles = new Set(sessions()
      .filter((s) => standalone ? isStandalone(s.project) : s.project === c.project)
      .map((s) => s.title()));
    if (sidePrompt !== undefined && !titles.has(base)) return base;
    let number = 2;
    while (titles.has(`${base}（${number}）`)) number++;
    return `${base}（${number}）`;
  }
  async function fork(c: Chat, turn: DisplayTurn, command?: { draft: string; side?: string }) {
    const side = command?.side !== undefined;
    const commandDraft = command?.draft;
    const allowed = () => side ? canSide(c, turn) : canFork(c, turn);
    if (disposed || !ready() || managing() || chat() !== c || !available(c) || !allowed()) return;
    const origin = turn.user?.turn;
    const digestOnly = side && origin?.status === "pending";
    let source = c.messages();
    if (source[turn.start] !== turn.user || (!digestOnly && source[turn.answerIndex]?.text !== turn.answer)) return;
    let end = digestOnly ? -1 : turn.answerIndex;
    if (!digestOnly && c.log.before() && origin) {
      if (!await loadEarlier(c, true) || chat() !== c || managing()) return;
      const answer = source[end];
      source = c.messages();
      end = source.indexOf(answer);
      if (end < 0 || answer?.text !== turn.answer) return;
    }
    if (origin && !c.log.turns.includes(origin)) return;
    const live = c.log.turns.at(-1);
    const activity = side && live?.status === "pending" && live.bindingId === c.bindingId
      ? sideActivity(live.consumed.text, itemsOf(c, live), c.project.path) : undefined;
    const harness = c.log.bindings.find((b) => b.id === origin?.bindingId)?.harness ?? c.codex.harness();
    const branch = conversation(c.project, harness);
    const prompt = command?.side ?? "";
    branch.title.set(forkTitle(c, command?.side));
    branch.codex.selected.set(side ? c.codex.selected() : origin?.request.model ?? c.codex.selected());
    branch.codex.effort.set(side ? c.codex.effort() : origin?.request.effort ?? c.codex.effort());
    if (concurrent(branch) || c.codex.mode() === "readOnly" || origin?.request.mode === "readOnly") branch.codex.mode.set("readOnly");
    const messages: Fork["messages"] = c.log.fork?.side ? [...c.log.fork.messages] : [];
    let include = false;
    for (let i = 0; i <= end; i++) {
      const m = source[i];
      if (m.kind === "user") {
        if (m.fresh) messages.length = 0;
        include = m.text !== "/compact" && (m.turn?.status === "completed" || (!c.log.fork?.side && i < (c.log.fork?.messages.length ?? 0)));
        if (include) messages.push({ kind: "user", text: m.text });
      } else if (include && m.kind === "reply" && m.text.trim()) {
        messages.push({ kind: "reply", text: m.text, updatedAt: m.updatedAt });
      }
    }
    branch.log.fork = { sessionId: c.id, turnKey: digestOnly ? undefined : origin?.key, messages, side: side || undefined, activity };
    if (side) branch.editDraft(prompt);
    else branch.messages.set([...messages]);
    managing.set(true);
    try {
      await flush((snapshot) => {
        if (chat() !== c || !allowed()) return;
        const source = snapshot.sessions.find((s) => s.id === c.id)!;
        if (commandDraft !== undefined) {
          if (c.draft() !== commandDraft) return;
          source.draft = { ...source.draft, text: "", revision: source.draft.revision + 1 };
        }
        snapshot.sessions.unshift(rowOf(branch));
        snapshot.current = branch.id;
        return () => {
          batch(() => {
            if (commandDraft !== undefined) {
              c.log.draft = source.draft;
              if (c.draft() === commandDraft) c.editDraft("");
            }
            sessions.update((list) => [branch, ...list]);
            chat.set(branch);
          });
          if (!prompt) void restoreModels(branch);
        };
      });
    } finally {
      managing.set(false);
    }
    if (prompt && !disposed && chat() === branch && branch.draft() === prompt) await send(branch);
  }
  async function standalone(kind: "register" | "linked" = "register") {
    if (!ready() || disposed) return false;
    error.set("");
    try {
      const root = await Projects.standalone();
      if (disposed) return false;
      if (roots().some((p) => p.path === root.path))
        throw new Error("工作目录已存在，请重新创建会话。");
      return await start({ ...root, id: "solo:" + key(), name: "No project" }, kind);
    } catch (e) {
      error.set(reason(e));
      return false;
    }
  }
  async function create(project: Project) {
    if (isStandalone(project)) return standalone();
    if (!ready() || disposed || managing()) return false;
    error.set("");
    const current = chat();
    if (current && current.project === project && current.codex.harness() === newChatHarness() && isBlankSession(current)) {
      if (concurrent(current)) current.codex.mode.set("readOnly");
      return true;
    }
    try {
      await Projects.validate(project.path, project.identity, []);
      if (!projects().includes(project) || managing() || disposed) return false;
      return await start(project);
    } catch (e) {
      error.set(reason(e));
      return false;
    }
  }
  async function add(path: string, expected?: string) {
    error.set("");
    try {
      const info = await Projects.inspect(path);
      if (expected && (info.path !== path || info.identity !== expected)) throw new Error("工作树目录已改变，请刷新后核对。");
      if (roots().some((p) => isStandalone(p) && p.path === info.path)) {
        error.set("这是会话专用的工作目录，请从 No project 中打开原会话。");
        return false;
      }
      if (managing() || disposed) return false;
      const match = roots().find((p) => p.path === info.path && p.identity === info.identity);
      if (match) {
        if (match.removed) {
          const restored = await flush((data) => {
            data.projects = data.projects.map((p) => p === match ? { ...p, removed: false } : p);
            return () => batch(() => {
              match.removed = false;
              roots.set([...roots()]);
              sessions.set([...sessions()]);
            });
          });
          if (!restored) {
            error.set(unsaved());
            return false;
          }
        }
        const previous = visibleSessions().find((c) => c.project === match);
        if (previous) select(previous);
        else return await start(match);
      } else {
        return await start({ ...info, name: info.path.split("/").at(-1) || "/", id: key() }, "register");
      }
      return true;
    } catch (e) {
      error.set(reason(e));
      return false;
    }
  }
  async function manage(action: "archive" | "restore" | "delete" | "remove", target: Chat | Project) {
    if (!ready() || disposed || managing()) return false;
    const project = "project" in target ? target.project : target;
    const affected = sessions().filter((c) => action === "remove" ? c.project === project : c === target);
    if (!roots().includes(project) || project.removed || (action !== "remove" && affected.length !== 1)) return false;
    if (affected.some((c) => c.terminal.running())) {
      error.set("请先结束相关会话的终端。");
      return false;
    }
    if (affected.some((c) => c.importing())) {
      error.set("请等待附件处理完成。");
      return false;
    }
    if (affected.some((c) => c.busy() || c.codex.needsReview() || c.codex.approvals().length)) {
      error.set("请先结束任务并核对未知结果。");
      return false;
    }
    error.set("");
    managing.set(true);
    try {
      if (action === "delete" && !await flush()) return false;
      const current = chat();
      const next = action === "restore" ? affected[0] : current && affected.includes(current)
        ? visibleSessions().find((c) => !affected.includes(c)) : current;
      const ok = await flush((data) => {
        data.current = next?.id ?? "";
        if (action === "remove") {
          data.projects = data.projects.map((p) => p === project ? { ...p, removed: true } : p);
        } else if (action === "delete") {
          data.deleteSession = target.id;
          data.sessions = data.sessions.filter((s) => s.id !== target.id);
          if (isStandalone(project) && !data.sessions.some((s) => s.projectId === project.id))
            data.projects = data.projects.filter((p) => p !== project);
        } else {
          const row = data.sessions.find((s) => s.id === target.id)!;
          row.archived = action === "archive";
          if (action === "restore") row.unread = undefined;
        }
        return () => batch(() => {
          for (const c of affected) c.codex.detach();
          if (action === "remove") {
            project.removed = true;
            roots.set([...roots()]);
            sessions.set([...sessions()]);
          } else if (action === "delete") {
            sessions.update((list) => list.filter((c) => c !== target));
            if (isStandalone(project)) roots.set(data.projects);
          } else {
            affected[0].archived.set(action === "archive");
            if (action === "restore") affected[0].unread.set(false);
          }
          chat.set(next);
        });
      });
      if (ok && next && next !== current) void restoreModels(next);
      if (ok && !next) await standalone();
      return ok;
    } finally {
      managing.set(false);
    }
  }
  async function placeSession(c: Chat, project: Project, anchor?: SessionAnchor, restartOpenCode = false) {
    if (disposed || managing() || !ready() || !visibleSessions().includes(c)) return;
    const moving = c.project !== project;
    const pinned = !!anchor?.chat.pinned();
    if (moving && (!projects().includes(project) || pinned)) return;
    if (anchor && (anchor.chat === c || !visibleSessions().includes(anchor.chat) ||
        (pinned ? !c.pinned() : anchor.chat.project !== project &&
          !(isStandalone(project) && isStandalone(anchor.chat.project))))) return;
    error.set("");
    managing.set(true);
    try {
      if (moving) {
        const issue = moveBlocker(c);
        if (issue) throw new Error(issue);
        await Projects.validate(project.path, project.identity, []);
        if (c.log.before() && !await loadEarlier(c, true)) throw new Error(c.error());
        if (!await flush()) return;
      }
      let placed: Chat | undefined;
      await flush((data) => {
        if (disposed || !visibleSessions().includes(c) || (moving && moveBlocker(c))) return;
        const list = sessions().filter((item) => item !== c);
        const index = anchor ? list.indexOf(anchor.chat) + Number(anchor.after)
          : Math.max(0, list.findIndex((item) => item.project === project && !item.pinned() && available(item)));
        const [row] = data.sessions.splice(sessions().indexOf(c), 1);
        data.sessions.splice(index, 0, row);
        if (moving) {
          data.moveSession = c.id;
          moveRow(row, project, c.log.hiddenReplies, restartOpenCode);
          if (isStandalone(c.project) && !list.some((item) => item.project === c.project))
            data.projects = data.projects.filter((p) => p !== c.project);
        } else row.pinned = pinned || undefined;
        return () => batch(() => {
          let next = c;
          if (moving) {
            c.codex.detach();
            next = conversation(project, row.draft.harness);
            hydrate(next, row, summaries);
            next.scrollY = c.scrollY;
            next.follow = c.follow;
            roots.set(data.projects);
            if (chat() === c) {
              chat.set(next);
              void restoreModels(next);
            }
          } else c.pinned.set(pinned);
          list.splice(index, 0, next);
          sessions.set(list);
          placed = next;
        });
      });
      return placed;
    } catch (e) {
      error.set(reason(e));
    } finally {
      managing.set(false);
    }
  }
  function rewindBlocked(c: Chat) {
    return disposed || !ready() || c !== chat() || c.archived() || c.busy() || c.importing() ||
      !!c.queued().length || !!c.handoff() || c.codex.needsReview() || !!c.codex.approvals().length;
  }
  function filesBusy(c: Chat) {
    const root = c.project.path + "/";
    return sessions().some((other) => {
      const path = other.project.path + "/";
      return (root.startsWith(path) || path.startsWith(root)) &&
        (other.busy() || other.codex.needsReview() || other.terminal.running());
    });
  }
  async function rewind(c: Chat, target: Turn, restoreFiles: boolean) {
    if (managing() || rewindBlocked(c) || !c.log.turns.includes(target)) return false;
    if (restoreFiles && filesBusy(c)) return false;
    managing.set(true);
    let applied = false;
    try {
      if (c.log.before() && (!await loadEarlier(c, true) || rewindBlocked(c) || !c.log.turns.includes(target))) return false;
      if ((unsaved() || timer !== undefined) && !await flush()) return false;
      const ok = await flush((snapshot) => {
        if (rewindBlocked(c) || (restoreFiles && filesBusy(c))) return;
        const row = snapshot.sessions.find((s) => s.id === c.id)!;
        rewindRow(row, target, concurrent(c) || c.codex.mode() === "readOnly", c.log.hiddenReplies);
        snapshot.rewind = { sessionId: c.id, turnKey: target.key, restoreFiles };
        return () => batch(() => {
          c.codex.detach();
          const next = conversation(c.project, row.draft.harness);
          next.terminal = c.terminal;
          hydrate(next, row, new Map());
          sessions.update((list) => list.map((saved) => saved === c ? next : saved));
          chat.set(next);
          applied = true;
          void restoreModels(next);
        });
      });
      return ok && applied;
    } finally {
      managing.set(false);
    }
  }
  type Tree = Awaited<ReturnType<typeof Projects.worktrees>>["items"][number];
  function checkSource(project: Project) {
    if (!ready() || disposed || managing() || !projects().includes(project))
      throw new Error("项目已变化或有操作尚未完成，请重新打开工作树列表。");
  }
  function worktrees(project: Project) {
    checkSource(project);
    return Projects.worktrees(project.path, project.identity);
  }
  async function openWorktree(project: Project, target: Pick<Tree, "path" | "identity"> | Tree) {
    checkSource(project);
    const current = chat();
    const result = await Projects.worktrees(target.path, target.identity);
    if (chat() !== current || !result.items.some((item) =>
      item.path === project.path && item.identity === project.identity && !item.missing)) {
      throw new Error("工作树或当前会话已变化，请重新打开列表。");
    }
    checkSource(project);
    if ("commit" in target && !result.items.some((t) => !t.missing && t.path === target.path && t.identity === target.identity &&
      t.branch === target.branch && t.commit === target.commit)) {
      throw new Error("工作树分支或提交已改变，请刷新后重新确认。");
    }
    const matches = (c?: Chat) => c?.project.path === target.path && c.project.identity === target.identity;
    if (!matches(current) && !await add(target.path, target.identity)) throw new Error(error() || "打开项目失败，请重新选择。");
    const opened = chat();
    if (disposed || !opened || !matches(opened)) throw new Error("当前会话已变化，请重新打开工作树。");
    return opened;
  }
  async function createWorktree(project: Project, target: string, branch: string, base: string, commit: string) {
    checkSource(project);
    managing.set(true);
    try {
      return await Projects.createWorktree(project.path, project.identity, target, branch, base, commit);
    } finally {
      managing.set(false);
    }
  }
  function worktreeUsage(target: Tree) {
    const overlap = (project: Project) => project.identity.replace(/^solo:/, "") === target.identity ||
      (project.path + "/").startsWith(target.path + "/") || (target.path + "/").startsWith(project.path + "/");
    const current = chat();
    return sessions().filter((other) => overlap(other.project)).flatMap((other) => {
      const reasons: string[] = [];
      if (current === other) reasons.push("当前会话");
      if (other.terminal.running()) reasons.push("终端运行中");
      if (other.busy() || other.codex.needsReview() || other.codex.approvals().length || other.importing() ||
          other.queued().length || other.dequeueing() || other.handoff()) reasons.push("有进行中或待处理的任务");
      return reasons.length ? [{ chat: other, reason: reasons.join(" · ") }] : [];
    });
  }
  function worktreeBlock(target: Tree) {
    const first = worktreeUsage(target)[0];
    return first ? "请先处理「" + first.chat.title() + "」的占用（" + first.reason + "）。" : "";
  }
  function worktreeIssues(project: Project, target: Tree) {
    checkSource(project);
    return Projects.worktreeIssues(project.path, project.identity, target.path, target.identity, target.branch, target.commit);
  }
  async function worktreeManifest(target: Tree) {
    const files = (await Projects.entries(target.path, target.identity, "")).filter((entry) => !entry.directory).map((entry) => entry.name);
    const manifest = files.includes("package.json") ? await Projects.read(target.path, target.identity, "package.json") : "";
    return { files, manifest };
  }
  async function removeWorktree(project: Project, target: Tree) {
    checkSource(project);
    const blocked = worktreeBlock(target);
    if (blocked) throw new Error(blocked);
    managing.set(true);
    try {
      if (!await flush()) throw new Error(unsaved() || "请先保存本地会话。");
      const current = worktreeBlock(target);
      if (disposed || current) throw new Error(current || "操作已取消。");
      await Projects.removeWorktree(project.path, project.identity, target.path, target.identity, target.branch, target.commit);
    } finally {
      managing.set(false);
    }
  }
  function checkGitWrite(c: Chat, repository: string) {
    if (!ready() || disposed || managing() || c !== chat()) throw new Error("请等待当前操作完成。");
    const within = (path: string, root: string) => (path + "/").startsWith(root.replace(/\/$/, "") + "/");
    const holder = sessions().find((s) => (s.busy() || s.codex.needsReview() || s.terminal.all().some((pane) => pane.action && pane.running())) &&
      (within(s.project.path, repository) || within(repository, s.project.path)));
    if (holder) throw new Error("工作区正在被「" + holder.title() + "」使用，请等待完成或核对结果。");
  }
  async function commitSelected(c: Chat, data: string, message: string, preview: Awaited<ReturnType<typeof Projects.previewCommit>>) {
    checkGitWrite(c, preview.repository);
    managing.set(true);
    try {
      const task = Projects.commitSelected(c.project.path, c.project.identity, data, message, preview.token)
        .then((result) => { c.commitResult.set(result); });
      committing.set(task);
      await task;
    } finally {
      committing.set(undefined);
      managing.set(false);
    }
  }
  async function switchBranch(c: Chat, repository: string, branch: string) {
    checkGitWrite(c, repository);
    managing.set(true);
    try {
      await Projects.switchBranch(c.project.path, c.project.identity, branch);
    } finally {
      managing.set(false);
    }
  }
  async function attach(c: Chat, path: string, current: () => boolean = () => true) {
    try {
      await Projects.validate(c.project.path, c.project.identity, [path]);
      if (!current()) return false;
      if (!c.files().includes(path)) c.files.update((list) => [...list, path]);
      c.error.set("");
      return true;
    } catch (e) {
      if (!current()) return false;
      c.error.set(reason(e));
      return false;
    }
  }
  const imports = new Set<Promise<void>>();
  function attachFiles(c: Chat, files: (File | null)[]) {
    const task = importFiles(c, files);
    imports.add(task);
    void task.finally(() => imports.delete(task));
    return task;
  }
  async function importFiles(c: Chat, files: (File | null)[]): Promise<void> {
    if (!files.length || disposed || managing() || chat() !== c) return;
    if (c.importing()) return c.error.set("正在处理附件，请稍后再试。");
    c.importing.set(true);
    c.error.set("");
    try {
      const existing = c.attachments();
      const imageKey = (f: Attachment) => f.id + ":" + f.mime + ":" + f.size;
      const seenImages = new Set(existing.filter((f) => f.mime !== "text/plain").map(imageKey));
      const added: Attachment[] = [];
      for (const file of files) {
        if (!file || file.size > 12 * 1024 * 1024) throw new Error("单个附件不能超过 12 MiB。");
        const bytes = new Uint8Array(await file.arrayBuffer());
        const raw = await LocalStore.prepareAttachment(file.name || "截图.png", bytes, file.type.startsWith("image/"));
        if (disposed || !visibleSessions().includes(c)) return;
        const item = JSON.parse(raw) as Attachment;
        if (item.mime !== "text/plain") {
          const key = imageKey(item);
          if (seenImages.has(key)) continue;
          seenImages.add(key);
        }
        added.push(item);
      }
      if (!added.length) return;
      const merged = [...c.attachments(), ...added];
      if (merged.reduce((n, f) => n + f.size, 0) > 600 * 1024) {
        throw new Error("附件处理后合计超过 600 KiB，请分开发送。");
      }
      c.attachments.set(merged);
    } catch (e) {
      if (!disposed && sessions().includes(c)) c.error.set(reason(e));
    } finally {
      c.importing.set(false);
    }
  }
  async function previewAttachment(file: Attachment) {
    if (file.data) {
      if (file.mime !== "text/plain") return "data:" + file.mime + ";base64," + file.data;
      if (!(await flush())) throw new Error("附件还未保存。");
    }
    return LocalStore.previewAttachment(JSON.stringify(file));
  }
  const tasks = new Set<Promise<void>>();
  function queue(c: Chat) {
    if (disposed || managing() || !ready() || c !== chat() || unsaved()) return;
    enqueue(c, key());
    void flush();
  }
  function targetQueue(c: Chat, item: QueueItem, h: Harness, model: string, effort: string, history: boolean) {
    if (disposed || managing() || !ready() || c !== chat() || unsaved() || c.dequeueing() ||
        item.fresh || c.queueEdit() || c.handoff() || c.queueChoosing() !== item.key || !c.queued().includes(item) ||
        !offersProvider(c, h, item) || !valid(c, model, effort, h) || c.codex.models(h).loading()) return false;
    const target = { harness: h, model, effort, history, source: sourceOf(c, h) };
    c.queued.update((list) => list.map((q) => q === item ? { ...q, target } : q));
    c.error.set("");
    void flush();
    return true;
  }
  function manageQueue(c: Chat, item: QueueItem, action: QueueAction) {
    if (disposed || managing() || !ready() || c !== chat()) return;
    changeQueue(c, item, action);
    void flush();
  }
  function steer(c: Chat) {
    if (disposed || managing() || !ready() || c !== chat() || unsaved() || c.importing() || c.cancelled) return;
    const settings = c.log.turns.at(-1)?.request;
    if (!settings) return;
    const item = { key: key(), draft: { ...draftOf(c), settings } };
    if (!canPromote(c, item)) {
      c.error.set("当前轮次或执行设置已变化，文字已留在输入框。");
      return;
    }
    batch(() => {
      c.queued.update((list) => [...list, item]);
      c.editDraft("", []);
    });
    return track(promote(c, item));
  }
  async function promote(c: Chat, item: QueueItem) {
    if (!canPromote(c, item)) return;
    const t = c.codex;
    const active = t.activeTurn();
    const index = c.queued().indexOf(item);
    if (index < 0) return;
    let dispatched = false;
    const text = item.draft.text;
    const restore = () => {
      if (putBack(c, item, index)) void flush();
    };
    c.dequeueing.set(true);
    try {
      await flush((snapshot) => {
        const row = snapshot.sessions.find((s) => s.id === c.id);
        const turn = row?.turns.at(-1);
        if (!row || turn?.status !== "pending" || t.activeTurn() !== active || !t.canSteer()) return;
        row.queue = row.queue?.filter((q) => q.key !== item.key);
        row.turns = [...row.turns.slice(0, -1), { ...turn, items: [...turn.items, t.unconfirmedItem(turn, text)] }];
        return () => {
          c.queued.set(row.queue ?? []);
          if (!c.queued().length) c.queueAfter.set(undefined);
          dispatched = !disposed && !c.cancelled && t.activeTurn() === active &&
            targetsCurrentTurn(c, item) && t.steer(text, restore);
          if (!dispatched) restore();
        };
      });
    } finally {
      if (!dispatched) c.queueAfter.set(undefined);
      c.dequeueing.set(false);
    }
  }
  function resumeQueue(c: Chat, selected?: QueueItem) {
    const item = selected ?? c.queued()[0];
    const turn = c.log.turns.at(-1);
    const t = c.codex;
    if (disposed || managing() || !ready() || c !== chat() || unsaved() || c.dequeueing() ||
        c.queueEdit() || c.handoff() || t.needsReview() || c.importing() ||
        !item || !c.queued().includes(item) || t.stopping()) return;
    if (item.draft.settings.mode !== t.mode()) {
      c.error.set("权限已变化。请切回原权限，或编辑这条消息并按当前权限保存。");
      return;
    }
    if (!ownsQueue(c, turn)) {
      c.error.set("无法确认原线程，请先核对会话。");
      return;
    }
    const scope = scopeFor(c, turn);
    if (c.busy()) {
      if (c.cancelled || turn?.status !== "pending" || t.steerUnconfirmed()) return;
      if (selected) return track(promote(c, item));
      c.queueAfter.set(scope);
      return;
    }
    c.cancelled = false;
    return track(run(c, undefined, { scope, item, drain: !selected }));
  }
  function answerPrompt(c: Chat, form: QuestionRequest, dismiss = false) {
    const t = c.codex;
    if (c !== chat() || managing() || disposed || t.needsReview() || t.approvals().length ||
        t.questions()[0] !== form || form.pending() || (!dismiss && !form.fields.every((f) => f.valid()))) return;
    if (!form.message) return t.answerQuestion(form, dismiss);
    if (c.busy() || c.handoff() || c.queueEdit() || c.importing() || c.bindingId !== form.message.bindingId ||
        !t.threadId() || t.threadId() !== form.message.threadId || t.harness() !== "codex") return;
    if (dismiss) {
      t.inbox.update((list) => list.filter((q) => q !== form));
      void flush();
      return;
    }
    const text = form.fields.map((f) => "回答「" + f.prompt.question + "」\n" + f.answers().join("、")).join("\n\n");
    form.pending.set(true);
    return track(run(c, text, undefined, form).finally(() => form.pending.set(false)));
  }
  async function run(c: Chat, command?: string, follow?: FollowUp, response?: QuestionRequest) {
    if (c.log.before() && (c.log.loading() || !c.log.turns.length)) {
      if (!follow) {
        c.error.set("请等历史消息加载完成后再发送。");
        return;
      }
      if (!await loadEarlier(c)) return;
    }
    if (follow?.item.target?.history && c.log.before() && !await loadEarlier(c, true)) return;
    if (c.queueEdit() || c.dequeueing()) return;
    const fresh = follow ? !!follow.item.fresh : !response && command === undefined && c.fresh();
    const queued = follow?.item.draft;
    const queuedIndex = follow ? c.queued().indexOf(follow.item) : -1;
    if (follow && (disposed || unsaved() || !matches(c, follow))) return;
    let next: FollowUp | undefined;
    const keepDraft = command !== undefined;
    const { path, identity } = c.project;
    const thread = c.codex;
    const route = follow && destinationOf(follow.item);
    const harness = route?.harness ?? c.nextHarness();
    const providerSwitch: Settings | undefined = route && harness !== thread.harness() ? {
      model: route.model, effort: route.effort,
      mode: harness === "pi" || concurrent(c) || thread.mode() === "readOnly" ? "readOnly" : "confirm",
    } : undefined;
    const transfer: Handoff | undefined = providerSwitch && c.log.bindings.length ? {
      target: harness,
      settings: providerSwitch,
      context: follow?.item.target?.history ? contextFor(c.log, harness) : "",
    } : c.handoff();
    const models = thread.models(harness);
    const source = sourceOf(c, harness);
    const pin = follow?.item.target?.source;
    if (pin && pin !== source && pin !== providerCommand(harness)()) {
      c.error.set("待发消息的执行端路径已变化，请重新选择模型。");
      return;
    }
    const destination = c.log.bindings.find((b) => b.harness === harness);
    const bindingId = transfer ? destination?.id ?? key() : c.bindingId;
    const settings = providerSwitch ?? (transfer ? { ...transfer.settings }
      : { model: route?.model ?? thread.selected(), effort: route?.effort ?? thread.effort(), mode: thread.mode() });
    const sourceChanged = () => {
      const unchanged = follow ? matches(c, follow) && !unsaved() && !disposed :
        transfer === c.handoff() && harness === c.nextHarness();
      const sameQuestion = !response || (response.message?.bindingId === c.bindingId &&
        response.message.threadId === thread.threadId() && thread.inbox().includes(response));
      if (unchanged && sameQuestion && source === sourceOf(c, harness) &&
          (!fresh || ((follow || c.fresh()) && !thread.inbox().length))) return false;
      c.error.set("执行端已变化，请核对后重新发送。");
      return true;
    };
    const original = command ?? queued?.text ?? c.draft();
    const skills = keepDraft ? [] : queued ? queued.skills ?? [] : c.skills();
    const files = keepDraft ? [] : [...(queued?.files ?? c.files())];
    const quotes = keepDraft ? [] : queued ? queued.quotes ?? [] : [...c.quotes()];
    const reviews = keepDraft ? [] : queued ? queued.reviews ?? [] : c.reviews();
    const attachments = keepDraft ? [] : queued ? queued.attachments ?? [] : c.attachments();
    const changed = () => !keepDraft && !queued && (
      original !== c.draft() || skills !== c.skills() || reviews !== c.reviews() || attachments !== c.attachments() ||
      c.importing() || JSON.stringify(files) !== JSON.stringify(c.files()) ||
      quotes.length !== c.quotes().length || quotes.some((q, i) => q !== c.quotes()[i])
    );
    const body = original.trim() ? original : "";
    const prompt = [
      ...files.map((f) => "@" + f),
      formatQuotes(quotes),
      body,
    ].filter(Boolean).join("\n")
      || (reviews.length ? "请处理差异批注。" : attachments.length ? "请查看附件。" : "");
    const trimmed = prompt.trim();
    const compact = trimmed === "/compact";
    const goal = parseGoalCommand(trimmed);
    if (parseGoalCommand(body) && (files.length || quotes.length || attachments.length || skills.length || reviews.length)) {
      c.error.set("目标命令请单独发送，先移除引用、附件、技能和批注。");
      return;
    }
    const text = compact || goal ? trimmed : prompt;
    if (managing() || !visibleSessions().includes(c) || !ready() || !text || c.busy() || c.importing() || thread.needsReview()) return;
    if (fresh && (transfer || thread.inbox().length || compact || (goal && goal.type !== "set"))) {
      c.error.set("请先处理待答问题，或撤销新上下文后再操作原线程。");
      return;
    }
    if (harness !== "codex" && goal) {
      c.error.set("只有 Codex 支持目标命令。");
      return;
    }
    if (harness === "claude" && ((settings.mode !== "readOnly" && settings.mode !== "confirm") || compact)) {
      c.error.set("Claude Code 仅支持逐次确认，无法手动压缩上下文。");
      return;
    }
    if (compact && harness !== "codex" && harness !== "opencode") {
      c.error.set(harnessLabel(harness) + " 不支持手动压缩上下文。");
      return;
    }
    if (cliPermissions(harness) && settings.mode !== "fullAccess") {
      c.error.set(cliPermissionNotice(harness));
      return;
    }
    if (reviews.length && (compact || goal)) {
      c.error.set("请单独发送差异批注，或先移除批注再使用命令。");
      return;
    }
    if (attachments.length && compact) {
      c.error.set("压缩上下文时不能发送附件，请移除附件或使用用量菜单压缩。");
      return;
    }
    if (transfer && compact) {
      c.error.set("请先取消交接，再压缩上下文。");
      return;
    }
    if (compact && !thread.threadId()) {
      c.error.set("请先开始对话，再压缩上下文。");
      return;
    }
    c.writerId.set("");
    if (harness === "opencode" && !settings.model) {
      c.error.set("请先选择可用的 OpenCode 模型");
      return;
    }
    c.error.set("");
    c.preparing.set(true);
    c.dequeueing.set(!!follow);
    c.cancelled = false;
    try {
      if (unsaved() && !(await flush())) return;
      if (fresh && c.log.before() && !await loadEarlier(c, true)) return;
      await Projects.validate(path, identity, files);
      if (c.cancelled || sourceChanged()) return;
      if (!models.choices().length && !models.loading()) await loadProvider(c, harness);
      if (c.cancelled || sourceChanged()) return;
      if (!settings.model && !settings.effort && !c.log.turns.length) {
        const option = defaultModel(c, harness);
        if (option) {
          settings.model = option.id;
          settings.effort = option.defaultEffort;
        }
      }
      if (models.error() && (!follow || models.stale() || !models.options().length)) {
        if (follow) c.error.set(models.error());
        return;
      }
      settings.effort = resolveEffort(c, harness, settings.model, settings.effort);
      if (models.loading() || !valid(c, settings.model, settings.effort, harness)) {
        c.error.set(
          settings.model && !models.loading()
            ? "原模型或推理强度不可用，请重新选择。"
            : "请先选择可用的 " + harnessLabel(harness) + " 模型",
        );
        return;
      }
      const executable = await models.source(source);
      if (c.log.fork?.side && !c.log.turns.length) {
        const parent = sideParent(c);
        const expected = parent?.log.bindings.find((b) => b.harness === harness)?.command;
        if (expected && executable !== expected) {
          c.error.set("执行端路径与主会话不一致，请检查设置。");
          return;
        }
      }
      if (pinnedSource(c, harness) && executable !== source) {
        c.error.set("原 " + harnessLabel(harness) + " 路径不可用或已变更。");
        return;
      }
      if (c.cancelled || sourceChanged()) return;
      if (changed()) {
        c.error.set("草稿已变化，请确认后再发送。");
        return;
      }
      const turnKey = key();
      let accepted = false;
      let staleSource = false;
      const saved = await flush((snapshot) => {
        if (c.cancelled || sourceChanged() || changed()) {
          c.error.set("发送准备已取消或草稿已变化。");
          return;
        }
        const row = snapshot.sessions.find((s) => s.id === c.id)!;
        if (fresh) {
          snapshot.freshSession = c.id;
          startFresh(row, c.log.hiddenReplies);
        }
        if (providerSwitch && !transfer) row.draft = { ...row.draft, harness, settings };
        const turn = prepare(row, turnKey, bindingId, harness, executable, text, settings, keepDraft, follow?.item, transfer);
        row.dismissedFailure = undefined;
        row.unread = undefined;
        if (response?.message) {
          row.pendingQuestions = row.pendingQuestions?.map((q) =>
            q === response.message ? { ...q, respondingTurn: turn.key } : q);
        }
        if (!keepDraft && row.title === "新建会话") {
          const title = reviews.length && !body ? reviews[0].comment.trim() : trimmed;
          row.title = Array.from(title.replace(/\s+/g, " ")).slice(0, 48).join("");
        }
        row.updated = Date.now();
        return () =>
          batch(() => {
            staleSource = sourceChanged();
            if (response?.message) response.message.respondingTurn = turn.key;
            c.log.queuePending = row.queuePending;
            if (follow) {
              c.queued.set(row.queue ?? []);
              c.dequeueing.set(false);
            }
            c.log.offset = c.messages().length;
            c.log.turns.push(turn);
            c.dismissedFailure.set(false);
            c.unread.set(false);
            c.log.draft = row.draft;
            c.log.bindings = row.bindings;
            if (fresh) {
              c.log.contextStarts = row.contextStarts;
              c.log.retained = row.retained ?? 0;
              c.log.opencodeRetained = 0;
              c.log.retainedSummaries = row.retainedSummaries;
              if (!follow) c.fresh.set(false);
            }
            if (fresh || transfer || providerSwitch) {
              activate(c, row.bindings.find((b) => b.id === bindingId)!, settings);
              c.handoff.set(undefined);
            }
            c.command = executable;
            c.log.lastCommand = executable;
            if (follow?.drain && c.queued().length && !staleSource && !c.cancelled)
              c.queueAfter.set(scopeFor(c, turn));
            thread.turnId.set("");
            if (c.title() === "新建会话") c.title.set(row.title);
            c.updated.set(row.updated);
            c.messages.update((list) => [...list, { kind: "user", turn, text, skills: turn.consumed.skills, attachments, requested: settings, fresh: row.contextStarts?.includes(row.turns.length - 1), handoff: handoffLabel(turn.consumed) }]);
            if (!keepDraft && !queued && !changed()) {
              c.editDraft("");
              c.files.set([]);
              c.quotes.set([]);
              c.reviews.set([]);
              c.attachments.set([]);
            }
            accepted = true;
          });
      }, c);
      if (!saved || !accepted) return;
      const turn = c.log.turns.at(-1)!;
      const started = performance.now();
      c.runningSince.set(started);
      const { status: result, restoreDraft } =
        c.cancelled || staleSource
          ? { status: "notSent" as const, restoreDraft: false }
          : await thread.send(c, path, text, executable, settings, {
              harness,
              sessionId: c.id,
              bindingId: c.bindingId,
              turnKey,
              identity,
              files,
              skills: turn.consumed.skills,
              attachments,
              threadId: thread.threadId(),
            });
      c.runningSince.set(undefined);
      turn.status = result;
      if (result === "completed" || result === "failed")
        c.unread.set(chat() !== c || !visibility.reading());
      if (response?.message) {
        if (result === "notSent") response.message.respondingTurn = undefined;
        else thread.inbox.update((list) => list.filter((q) => q !== response));
      }
      if (result === "completed" || result === "failed" || result === "interrupted") {
        turn.durationMs = Math.max(0, Math.floor(performance.now() - started));
      }
      turn.turnId = thread.turnId();
      turn.confirmedModel = turn.turnId ? thread.model() : "";
      turn.items = itemsOf(c, turn);
      const offset = c.log.offset;
      const user = c.messages()[offset];
      if (user?.kind === "user" && user.turn === turn) {
        const confirmed = thread.turnId() && thread.model() === settings.model ? thread.model() : undefined;
        c.messages.update((list) => withMessage(list, offset, { ...user, confirmed }));
      }
      if (follow && (result === "notSent" || restoreDraft)) putBack(c, follow.item, queuedIndex);
      if (result === "notSent" && !thread.threadId()) {
        c.command = "";
        const prev = thread.selected(),
          effort = thread.effort();
        thread.disconnect();
        thread.selected.set(prev);
        thread.effort.set(effort);
      }
      if (transfer) {
        if (result === "notSent" || result === "failed") {
          c.log.bindings = rowOf(c).bindings;
          const sourceBinding = c.log.bindings.find((b) => b.harness === turn.consumed.harness)!;
          batch(() => activate(c, sourceBinding, turn.consumed.settings));
        } else {
          lastHarness.set(harness);
          if (harness === "opencode") rememberOpenCode(c);
        }
      }
      const persisted = await flush(undefined, c);
      const scope = c.queueAfter();
      const item = c.queued()[0];
      if (scope?.turn === turn && item && result === "completed" && persisted &&
          !disposed && !unsaved() && !thread.steerUnconfirmed() && !c.dequeueing()) {
        const bound = scope.threadId ? scope : { ...scope, threadId: thread.threadId() };
        const job = { scope: bound, item, drain: true };
        if (matches(c, job)) next = job;
      }
    } catch (e) {
      c.error.set(reason(e));
    } finally {
      c.queueAfter.set(undefined);
      c.runningSince.set(undefined);
      c.dequeueing.set(false);
      c.preparing.set(false);
    }
    if (next) await run(c, undefined, next);
  }
  function send(c: Chat, compact = false) {
    return dispatch(c, compact ? "/compact" : undefined);
  }
  function sendControl(c: Chat, text: string, edit = false) {
    if (c.queueEdit() || c.handoff() || c.importing() || c.codex.needsReview()) {
      c.error.set("请先完成队列编辑、交接、附件导入或结果核对，再操作任务。");
      return;
    }
    const hasDraft = c.draft() || c.files().length || c.skills().length || c.attachments().length || c.quotes().length || c.reviews().length;
    if (hasDraft) {
      if (!edit && !c.busy()) return dispatch(c, text);
      c.error.set("已保留草稿，请先处理草稿再操作。");
      return;
    }
    c.editDraft(text, []);
    if (!edit && !c.busy()) return send(c);
  }
  function dispatch(c: Chat, command?: string) {
    return track(run(c, command));
  }
  function track(task: Promise<void>) {
    tasks.add(task);
    void task.finally(() => tasks.delete(task));
    return task;
  }
  function cancel(c: Chat) {
    c.cancelled = true;
    c.queueAfter.set(undefined);
    c.codex.cancel();
  }
  function answer(c: Chat, id: string, choice: string) {
    if (c !== chat() || c.codex.approvals()[0]?.id !== id) return;
    try {
      c.codex.answer(id, choice);
    } catch (e) {
      c.error.set(reason(e));
    }
  }
  async function stopAll() {
    for (const c of sessions()) if (c.busy()) cancel(c);
    await Promise.all([...tasks, ...imports, committing(), ...sessions().map((c) => c.terminal.stop())]);
    return !active() && (await flush());
  }
  async function saveOnClose() {
    if (imports.size) await Promise.all(imports);
    if (timer !== undefined || unsaved()) return flush();
    await commit.settled();
    if (timer !== undefined) return flush();
    return !unsaved();
  }
  async function acknowledge(c: Chat) {
    if (c.busy() || !c.codex.needsReview()) return;
    if (unsaved() && !(await flush())) return;
    await flush((snapshot) => {
      const row = snapshot.sessions.find((row) => row.id === c.id)!;
      row.needsReview = false;
      return () => c.codex.acknowledgeReview();
    });
  }
  cleanup(() => {
    disposed = true;
    if (timer !== undefined) clearTimeout(timer);
    for (const c of sessions()) {
      void c.terminal.stop();
      c.codex.disconnect();
    }
  });
  return {
    ready,
    device,
    appearance,
    installedFonts,
    loadFonts,
    get initialized() { return initialized; },
    historyInUse,
    reopeningHistory,
    reopenHistory,
    saveOnClose,
    saveConflict,
    async flush() {
      if (imports.size) await Promise.all(imports);
      return flush();
    },
    error,
    unsaved,
    projects,
    projectLogo,
    listProjectImages,
    previewProjectImage,
    setProjectLogo,
    setProjectLogoFromFile,
    clearProjectLogo,
    sessions: visibleSessions,
    visibility,
    concurrent,
    archives,
    manage,
    placeSession,
    managing,
    rewind,
    rewindBlocked,
    filesBusy,
    canRestore: (c: Chat, target: Turn) => LocalStore.canRestore(c.id, target.key),
    chat,
    active,
    command,
    get favorites() { return providerFavorites(chat()?.codex.harness() ?? lastHarness()); },
    left,
    right,
    leftWidth,
    rightWidth,
    setCommand,
    enabledProviders,
    offersProvider,
    setProviderEnabled,
    newChatHarness,
    providerCommand,
    providerFavorites,
    toggleFavorite,
    providerModels,
    pinnedSource,
    cancelHandoff,
    loadProvider,
    loadModels,
    loadEarlier,
    searchHistory: (query: string, ranges: [string, number, number][]) => LocalStore.searchHistory(query, JSON.stringify(ranges)),
    hiddenSummary: (nativeId: string, threadId: string) => !!threadId && summaries.get(nativeId) === threadId,
    select,
    writerConflict,
    rename,
    standalone,
    create,
    canFork,
    canSide,
    sideParent,
    fork,
    add,
    attach,
    attachFiles,
    previewAttachment,
    apply,
    send,
    queue,
    targetQueue,
    manageQueue,
    steer,
    resumeQueue,
    sendControl,
    cancel,
    stopAll,
    answer,
    answerPrompt,
    acknowledge,
    usage: createUsageLoader({
      summary: (days, pricing) => NativeUsage.summary(days, pricing),
      pricingCache: () => NativeUsage.pricingCache(),
      savePricing: (document) => NativeUsage.savePricing(document),
    }),
    folders: (path: string) => Projects.folders(path),
    entries: (c: Chat, dir: string) => Projects.entries(c.project.path, c.project.identity, dir),
    references: (c: Chat) => Projects.references(c.project.path, c.project.identity),
    read: (c: Chat, path: string) => Projects.read(c.project.path, c.project.identity, path),
    prompts: (c: Chat) => Projects.prompts(c.project.path, c.project.identity, c.nextHarness()),
    expand: (c: Chat, key: string) => Projects.expand(c.project.path, c.project.identity, c.nextHarness(), key),
    turnDiff: (c: Chat, key: string) => LocalStore.turnDiff(c.id, key),
    patch: (c: Chat, file: string, staged: boolean, full: boolean) =>
      Projects.patch(c.project.path, c.project.identity, file, staged, full),
    changes: (c: Chat) => Projects.changes(c.project.path, c.project.identity),
    previewCommit: (c: Chat, data: string, message: string) => Projects.previewCommit(c.project.path, c.project.identity, data, message),
    commitSelected,
    reviewTargets: (c: Chat) => Projects.reviewTargets(c.project.path, c.project.identity),
    comparison: (c: Chat, target: string, file = "", original = "", full = false) =>
      Projects.comparison(c.project.path, c.project.identity, target, file, original, full),
    workspace: (c: Chat) => Projects.workspace(c.project.path, c.project.identity),
    openIn: (c: Chat, editor: string) => Projects.openIn(c.project.path, c.project.identity, editor),
    worktrees,
    createWorktree,
    openWorktree,
    removeWorktree,
    worktreeUsage,
    worktreeIssues,
    worktreeManifest,
    revealWorktree: (target: Tree) => Projects.openIn(target.path, target.identity, "finder"),
    switchBranch,
  };
}
