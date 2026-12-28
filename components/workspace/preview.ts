import { Clipboard, batch, cleanup, computed, locale, signal } from "nsh";

import type { Attachment, ReviewComment, SkillRef, Turn } from "./contracts";
import { createHarnessChat, type ToolGroup } from "./codex";
import { createPanel } from "./panelState";
export const noProject = ":none";
export type Agent = "kimi" | "codex";
export const models = [
  { agent: "kimi", name: "Kimi K3.2 Flash" },
  { agent: "kimi", name: "Kimi K3.2" },
  { agent: "codex", name: "GPT-5" },
  { agent: "codex", name: "GPT-5 Mini" },
] as const;

export const codexModel = { agent: "codex", name: "Codex" } as const;
type PreviewMode = "full" | "auto" | "confirm";
type PreviewModel = (typeof models)[number];
export type ChatModel = PreviewModel | typeof codexModel;
export type Message =
  | ToolGroup
  | { kind: "status" | "error"; text: string; images?: never; attachments?: Attachment[]; reviews?: ReviewComment[] }
  | { kind: "user" | "reply" | "bullet"; text: string; turn?: Turn; updatedAt?: number; images?: File[]; attachments?: Attachment[]; skills?: SkillRef[]; nativeId?: string; partial?: string; handoff?: string; requested?: import("./contracts").Settings; confirmed?: string }
  | { kind: "route"; text: string; base: string; path: string }
  | { kind: "tool"; text: string; details: string };

function route(base: string, path: string): Message {
  return { kind: "route", base, path, text: "`" + base + "` 请求 `" + path + "`" };
}

const example: Message[] = [
  { kind: "user", text: "看一下这个项目里模型选择器的代码。" },
  { kind: "reply", text: "选择器位于设置页。打开时先读取当前服务配置，再通过客户端获取可选模型。" },
  { kind: "user", text: "请求是在哪儿发出的？" },
  {
    kind: "reply",
    text: "从 `src/api/models.ts` 发出，底层使用 `src/api/client.ts` 创建的客户端。",
  },
  { kind: "user", text: "如果换了代理地址呢？" },
  { kind: "reply", text: "客户端会重新读取服务地址。代理路径也会成为请求路径的一部分。" },
  { kind: "user", text: "只检查这个请求，暂时别动其他接口。" },
  { kind: "reply", text: "我会先对照配置和模型列表的实际请求路径。" },
  { kind: "user", text: "模型列表为什么会返回 404？先帮我定位一下。" },
  { kind: "tool", text: "Read 2 files", details: "src/api/models.ts\nsrc/api/client.ts" },
  {
    kind: "reply",
    text: "请求在拼接地址时多加了一层版本号。配置里的服务地址已经以 `/v1` 结尾，客户端又补了一次 `/v1`。",
  },
  { kind: "tool", text: "Ran 1 command", details: "rg -n 'models|baseURL' src/api" },
  { kind: "reply", text: "两个地方需要一起检查。" },
  { kind: "bullet", text: "`src/api/client.ts` 负责处理服务地址和末尾的斜杠。" },
  { kind: "bullet", text: "`src/api/models.ts` 只需要传入相对路径 `models`。" },
  { kind: "user", text: "保留原有配置，补上回归测试" },
  {
    kind: "tool",
    text: "Thought process",
    details: "保留用户配置的路径前缀，覆盖带版本号和不带版本号的两种地址。",
  },
  { kind: "reply", text: "我会先复现重复的路径，再验证修复对自定义服务地址的影响。" },
  {
    kind: "tool",
    text: "Ran 3 commands",
    details: "bun test models.test.ts\nrg 'baseURL' src\ngit diff --stat",
  },
  {
    kind: "reply",
    text: "已经复现。请求发到了 `/v1/v1/models`，服务端只注册了 `/v1/models`。现在由客户端统一处理版本号，模型列表沿用同一个请求入口。",
  },
  {
    kind: "tool",
    text: "Ran 2 commands",
    details: "bun test models.test.ts\nbun run lint",
  },
  { kind: "reply", text: "原有的服务地址可以继续使用。带代理前缀的配置也会保留完整路径。" },
  { kind: "tool", text: "Ran 1 command", details: "bun test\n42 pass · 0 fail" },
  { kind: "reply", text: "回归测试覆盖了两种常用配置。" },
  route("https://example.com/v1", "/v1/models"),
  route("https://example.com/proxy/v1/", "/proxy/v1/models"),
  {
    kind: "reply",
    text: "全部 42 项测试通过，原有配置无需修改。可以在设置中重新加载模型列表，确认服务端返回的模型和之前的选择都能正常显示。",
  },
];

type Draft = { text: string; files: string[]; images: File[] };

function draftOf(target: Session): Draft {
  return { text: target.draft(), files: target.files(), images: target.images() };
}

function messageText(draft: Draft) {
  return [...draft.files.map((file) => "@" + file), draft.text.trim()].join("\n");
}

export type Page = "Chat" | "Chat manager" | "Scheduled" | "Usage";
export type Prompt = {
  title: string;
  body?: string;
  action: string;
  danger?: boolean;
  field?: string;
  value?: string;
  validate?: (value: string) => string | undefined;
  accept: (value: string) => void;
};
export type Tab =
  | "General"
  | "Providers"
  | "Appearance"
  | "Shortcuts"
  | "Skills"
  | "MCP Servers"
  | "Archived sessions";
export type Routine = {
  name: string;
  project: string;
  model: string;
  prompt: string;
  interval: string;
  time: string;
  checkout: string;
  enabled: boolean;
  lastRun?: string;
};
export const bindings: Record<string, string> = {
  "Toggle left sidebar": "mod+b",
  "Toggle right sidebar": "mod+alt+b",
  "Toggle terminal": "mod+j",
  "New session": "mod+n",
  "Next session": "ctrl+tab",
  "Previous session": "ctrl+shift+tab",
  "Archive session": "mod+shift+a",
  ...Object.fromEntries(
    Array.from({ length: 9 }, (_, i) => ["Jump to session " + (i + 1), "mod+" + (i + 1)]),
  ),
};
function groupName(s: Session, by: string) {
  if (by === "Project") return s.project();
  if (by === "Attention")
    return s.needsApproval()
      ? "Needs attention"
      : s.age() === "now" || s.age().endsWith("m")
        ? "Recently finished"
        : "Idle";
  return s.age() === "1d"
    ? "Yesterday"
    : s.age().endsWith("d")
      ? "This week"
      : /(mo|w)$/.test(s.age())
        ? "Earlier"
        : "Today";
}
let serial = 0;

function session(project: string, agent: Agent, title = "", age = "now", messages: Message[] = []) {
  if (title && !messages.length) {
    messages = [
      { kind: "user", text: title },
      {
        kind: "reply",
        text: "这是 " + project + " 的示例会话。你可以在下方输入消息，预览对话效果。",
      },
    ];
  }
  const codex = createHarnessChat();
  codex.mode.set("readOnly");
  const approval = signal(false);
  const timer = signal<number | undefined>();
  const model = signal<ChatModel>(
    !title && agent === "codex" ? codexModel : models.find((m) => m.agent === agent)!,
  );
  const live = () => model() === codexModel;
  const running = () => codex.busy() || timer() !== undefined;
  return {
    id: ++serial,
    codex,
    live,
    running,
    panel: createPanel(),
    pinned: signal(false),
    archived: signal(false),
    branch: signal("main"),
    checkout: signal("Local checkout"),
    approval,
    denialNote: signal<string | undefined>(),
    needsApproval: () => approval() || !!codex.approvals().length,
    queue: signal<Draft[]>([]),
    plan: signal(false),
    title: signal(title),
    project: signal(project),
    age: signal(age),
    messages: signal(messages),
    model,
    draft: signal(""),
    files: signal<string[]>([]),
    images: signal<File[]>([]),
    mode: signal<PreviewMode>("full"),
    effort: signal("Max"),
    timer,
  };
}

export type Session = ReturnType<typeof session>;

// Seeded conversations stay local. Only newly created Codex chats use the CLI.
export function createPreview() {
  const examples = [
    "holt",
    noProject,
    "Kavo",
    "docs",
    "desktop",
    "api",
    "playground",
    "examples",
  ];
  const allProjects = signal(examples);
  const sample = session("holt", "kimi", "排查模型列表返回 404 的问题", "2m", example);
  const initial = [
    sample,
    session("holt", "codex", "Review 未提交的改动", "2h"),
    session("holt", "kimi", "分析 Issue #82 的复现步骤", "2d"),
    session("holt", "codex", "给模型选择器补充回归测试", "3d"),
    session("holt", "kimi", "检查会话恢复时的消息顺序", "3d"),
    session("holt", "codex", "整理本地开发文档", "4d"),
    session("holt", "kimi", "查看项目结构", "5d"),
    session("Kavo", "codex", "搭建 NSH 主窗口", "1d"),
    session("Kavo", "kimi", "梳理会话和项目的关系", "2d"),
    session("docs", "kimi", "更新快速入门", "3d"),
    session("desktop", "codex", "窗口缩放与快捷键", "4d"),
    session("api", "kimi", "整理接口定义", "1w"),
    session("playground", "codex", "验证流式输出", "2w"),
    session("examples", "kimi", "查看项目结构", "1mo"),
  ];
  const sessions = signal(initial);
  const hidden = signal<{ id: string; history: Session[] }[]>([]);
  const isHidden = (name: string) => hidden().some((entry) => entry.id === name);
  const projects = computed(() => allProjects().filter((name) => !isHidden(name)));
  const visibleSessions = computed(() => sessions().filter((s) => !isHidden(s.project())));
  const active = computed(() => visibleSessions().filter((s) => !s.archived()));
  const themes = signal<{ name: string; base: string; canvas: string }[]>([]);
  const background = signal("");
  function setBackground(file?: File) {
    if (background()) URL.revokeObjectURL(background());
    background.set(file ? URL.createObjectURL(file) : "");
    save("backdrop", file?.name ?? "");
  }
  cleanup(() => {
    if (background()) URL.revokeObjectURL(background());
  });
  const gallery = signal<{ files: File[]; index: number } | null>(null);
  const page = signal<Page>("Chat");
  const settings = signal<Tab | null>(null);
  const picker = signal<"projects" | "folders" | null>(null);
  const prompt = signal<Prompt | null>(null);
  const notice = signal("");
  const options = signal<Record<string, string>>({});
  const shortcuts = signal({ ...bindings });
  const routines = signal<Routine[]>([]);
  const routineDraft = signal<Routine | null>(null);
  const defaultMode = signal<PreviewMode>("full");
  // Sessions, drafts and routines keep these keys when labels change.
  const folders = signal<Record<string, { name: string; path: string }>>(
    Object.fromEntries(
      examples
        .filter((id) => id !== noProject)
        .map((id) => [id, { name: id, path: "~/workbench/" + id }]),
    ),
  );
  const path = (id: string) => folders()[id]?.path ?? "";
  const projectName = (id: string) =>
    id === "" ? "All projects" : id === noProject ? "No project" : folders()[id]?.name ?? "";
  function projectOption(id: string) {
    const label = projectName(id);
    return path(id) && (label === "All projects" || label === "No project")
      ? label + " · " + path(id)
      : label;
  }
  const confirmed = new Set<string>();
  function checkProject(id: string) {
    const folder = path(id);
    if (!folder) {
      notify("Choose a local project for Codex.");
      return false;
    }
    if (confirmed.has(folder)) return true;
    prompt.set({
      title: "Confirm project folder",
      body: chinese()
        ? "这是示例项目路径。请核对本机目录，确认后再加载模型或发送消息。\n" + folder
        : "This example path may point to a real folder. Verify it before loading models or sending a message.\n" + folder,
      action: "Use this folder",
      accept: () => confirmed.add(folder),
    });
    return false;
  }
  const pref = (key: string, fallback = "") => options()[key] ?? fallback;
  const previewModels = computed(() => models.filter((m) => pref(m.name) !== "Off"));
  const chinese = () =>
    pref("Interface language") === "简体中文" ||
    (pref("Interface language") === "Follow system" && locale().startsWith("zh"));
  function save(key: string, value: string) {
    if (key === "cli-Codex" && value !== pref(key, "codex")) {
      const chats = [
        ...sessions(),
        ...history(),
        ...savedDrafts(),
        ...hidden().flatMap((p) => p.history),
      ];
      for (const target of new Set(chats)) target.codex.resetModels();
    }
    options.update((o) => ({ ...o, [key]: value }));
  }
  let timeout: number | undefined;
  function notify(message: string) {
    clearTimeout(timeout);
    notice.set(message);
    timeout = setTimeout(() => notice.set(""), 2300);
  }
  cleanup(() => clearTimeout(timeout));
  const history = signal([initial[1], sample]);
  const index = signal(1);
  const chat = computed(() => history()[index()]);
  const filter = signal("");
  const expanded = signal(["holt", "Kavo"]);
  const by = () => pref("Group by", "Project"),
    sort = () => pref("Sort", "Last updated");
  const ordered = computed(() =>
    active()
      .filter((s) => filter() === "" || s.project() === filter())
      .sort(
        (a, b) =>
          Number(b.pinned()) - Number(a.pinned()) || (sort() === "Created" ? b.id - a.id : 0),
      ),
  );
  const names = computed(() =>
    by() === "Project"
      ? projects().filter((n) => filter() === "" || n === filter())
      : (by() === "Timeline"
          ? ["Today", "Yesterday", "This week", "Earlier"]
          : ["Needs attention", "Recently finished", "Idle"]
        ).filter((n) => ordered().some((s) => groupName(s, by()) === n)),
  );

  const members = (name: string) => ordered().filter((s) => groupName(s, by()) === name);
  const navigation = computed(() => names().flatMap(members));
  const defaultAgent = signal<Agent>("codex");

  const savedDrafts = signal<Session[]>([]);
  const drafts = computed(() =>
    savedDrafts().filter(
      (s) => !isHidden(s.project()) && (filter() === "" || filter() === s.project()),
    ),
  );
  function pushHistory(next: Session[]) {
    const keep = history().slice(0, index() + 1);
    const lost = history()
      .slice(keep.length)
      .filter((s) => !s.title() && (s.draft().trim() || s.files().length || s.images().length));
    const updated = [...keep, ...next];
    savedDrafts.update((old) => [...new Set([...old, ...lost])].filter((s) => !updated.includes(s)));
    history.set(updated);
    index.set(updated.length - 1);
  }
  function select(next: Session) {
    page.set("Chat");
    if (chat() === next) return;
    batch(() => pushHistory([next]));
  }

  function newChat(project = chat().project()) {
    const next = session(project, defaultAgent());
    next.mode.set(defaultMode());
    select(next);
    return next;
  }

  function rename(target: Session) {
    prompt.set({
      title: "Rename session",
      field: "Session title",
      value: target.title(),
      action: "Rename",
      accept: (v) => target.title.set(v),
    });
  }
  function renameProject(id: string) {
    prompt.set({
      title: "Rename project",
      field: "Project name",
      value: projectName(id),
      action: "Rename",
      validate: (name) =>
        Object.entries(folders()).some(([key, p]) => key !== id && p.name === name)
          ? "Project already exists"
          : undefined,
      accept: (name) => folders.update((all) => ({ ...all, [id]: { ...all[id], name } })),
    });
  }
  function forgetHistory(exclude: (s: Session) => boolean) {
    const kept = history().filter((s) => !exclude(s));
    const previous =
      history()
        .slice(0, index() + 1)
        .filter((s) => !exclude(s)).length - 1;
    if (!kept.length)
      kept.push(active()[0] ?? session(projects()[0] ?? noProject, defaultAgent()));
    index.set(Math.max(0, previous));
    history.set(kept);
  }
  function remove(targets: Session[], permanent: boolean) {
    if (targets.some((s) => s.codex.busy()))
      return notify("Stop Codex before removing this session.");
    batch(() => {
      for (const t of targets) {
        stop(t);
        if (permanent) t.codex.disconnect();
        t.archived.set(true);
      }
      if (permanent) sessions.update((list) => list.filter((t) => !targets.includes(t)));
      forgetHistory((s) => targets.includes(s));
    });
  }
  function hideProject(name: string) {
    const belongs = (s: Session) => s.project() === name;
    const busy = () => sessions().some((s) => belongs(s) && (s.running() || s.needsApproval()));
    const warning = "Stop active sessions before hiding this project.";
    if (busy()) return notify(warning);
    const count = sessions().filter(belongs).length;
    const label = projectName(name);
    prompt.set({
      title: "Hide project?",
      body: chinese()
        ? `隐藏「${label}」后，项目文件、${count} 条会话和定时任务都会保留。本次运行期间可从项目筛选中恢复，或重新添加同一目录。`
        : `“${label}” keeps its files, ${count} session${count === 1 ? "" : "s"} and routines. Restore it from the project filter or re-add the same folder before quitting Kavo.`,
      action: "Hide project",
      accept: () => {
        if (busy()) return notify(warning);
        batch(() => {
          const saved = history().filter(belongs);
          if (belongs(chat()) && saved.at(-1) !== chat()) saved.push(chat());
          hidden.update((list) => [...list, { id: name, history: saved }]);
          expanded.update((list) => list.filter((n) => n !== name));
          if (filter() === name) filter.set("");
          forgetHistory(belongs);
        });
      },
    });
  }
  function showProject(name: string) {
    const saved = hidden().find((entry) => entry.id === name);
    batch(() => {
      if (saved) hidden.update((list) => list.filter((entry) => entry !== saved));
      if (!expanded().includes(name)) expanded.update((list) => [name, ...list]);
      filter.set(name);
      if (saved?.history.length) {
        pushHistory(saved.history);
        page.set("Chat");
      } else newChat(name);
    });
  }
  function addProject(full: string, base: string) {
    confirmed.add(full);
    const known = allProjects().find((n) => path(n) === full);
    if (known) return showProject(known);
    let name = base;
    let suffix = 2;
    while (Object.values(folders()).some((p) => p.name === name)) name = base + " (" + suffix++ + ")";
    const id = "folder:" + full;
    folders.update((all) => ({ ...all, [id]: { name, path: full } }));
    allProjects.update((list) => [id, ...list]);
    showProject(id);
  }
  function archive(targets: Session[]) {
    const one = targets.length === 1;
    const subject = one ? targets[0].title() : String(targets.length);
    prompt.set({
      title: chinese()
        ? one
          ? "归档会话？"
          : "归档 " + subject + " 个会话？"
        : one
          ? "Archive session?"
          : "Archive " + subject + " sessions?",
      body: chinese()
        ? (one ? "「" + subject + "」" : "所选会话") +
          "将移到「设置 → 已归档会话」，可随时取消归档。"
        : (one ? "“" + subject + "”" : "These sessions") +
          " will move to Settings → Archived sessions. You can unarchive " +
          (one ? "it" : "them") +
          " there anytime.",
      action: "Archive",
      accept: () => remove(targets, false),
    });
  }
  const deleteLabel = (count: number) =>
    chinese() ? `删除 ${count} 条记录` : `Delete ${count} record${count === 1 ? "" : "s"}`;
  function destroy(targets: Session[]) {
    const count = targets.length;
    if (!count) return;
    const first = targets[0];
    const zh = chinese();
    const projectLabel = (s: Session) => projectOption(s.project());
    const scope =
      count === 1
        ? `${zh ? "「" : "“"}${first.title()}${zh ? "」" : "”"} · ${projectLabel(first)}`
        : [...new Set(targets.map(projectLabel))].join(zh ? "、" : ", ");
    prompt.set({
      title: zh
        ? `删除 ${count} 条本地会话记录？`
        : `Delete ${count} local session record${count === 1 ? "" : "s"}?`,
      body:
        scope +
        "\n" +
        (zh
          ? "删除后无法恢复。项目文件和 CLI 历史会保留。"
          : "This cannot be undone. Project files and CLI history are kept."),
      action: deleteLabel(count),
      danger: true,
      accept: () => remove(targets, true),
    });
  }
  function copy(target: Session, kind: string) {
    const text =
      kind === "Copy working directory"
        ? path(target.project())
        : kind === "Copy deep link"
          ? "kavo://session/" + target.id
          : "# " +
            target.title() +
            "\n\n" +
            target
              .messages()
              .map((m) => (m.kind === "user" ? "## User\n\n" : "") + m.text)
              .join("\n\n");
    if (!text) return notify("This session has no working directory");
    Clipboard.writeText(text);
    notify("Copied to clipboard");
  }

  function stop(target: Session) {
    if (target.live()) return target.codex.cancel();
    target.approval.set(false);
    target.denialNote.set(undefined);
    clearInterval(target.timer());
    target.timer.set(undefined);
  }

  function attach(target: Session, names: string[]) {
    if (target.live()) return notify("Codex currently accepts text only.");
    target.files.update((current) => [...new Set([...current, ...names.filter(Boolean)])]);
  }

  function attachFiles(
    target: Session,
    files: { file: File | null; name: string; type: string }[],
  ) {
    if (target.live()) return notify("Codex currently accepts text only.");
    for (const f of files) {
      const image = f.file;
      if (image && f.type.startsWith("image/") && image.size <= 25 * 1024 * 1024)
        target.images.update((list) => [...list, image]);
      else attach(target, [f.name]);
    }
  }
  function rewind(target: Session, message: Message) {
    const index = target.messages().indexOf(message);
    if (index < 0 || message.kind !== "user") return;
    prompt.set({
      title: "Rewind to this message?",
      body: "This message and the turns after it will be removed. You can edit the original prompt before sending it again.",
      action: "Rewind",
      accept: () => {
        stop(target);
        target.queue.set([]);
        target.messages.update((list) => list.slice(0, index));
        target.draft.set(message.text);
        target.images.set(message.images ?? []);
        target.files.set([]);
      },
    });
  }
  function send() {
    const target = chat();
    const question = target.draft().trim();
    const images = target.images();
    if (!question && !images.length) return;
    const model = target.model();
    if (model === codexModel) {
      if (target.running() || target.codex.needsReview()) return;
      if (!checkProject(target.project())) return;
      if (
        target.codex.mode() === "confirm" &&
        sessions().some(
          (s) =>
            s !== target &&
            s.codex.busy() &&
            s.codex.mode() === "confirm" &&
            path(s.project()) === path(target.project()),
        )
      )
        notify("Another chat can change files in this folder.");
      if (images.length || target.files().length)
        return notify("Remove attachments to send text to Codex.");
      clearDraft(target);
      record(target, question, []);
      void target.codex.send(target, path(target.project()), question, pref("cli-Codex", "codex"));
      return;
    }
    const preview = previewModels().find((m) => m === model);
    if (!preview) return notify("Choose a preview model");
    const draft = draftOf(target);
    clearDraft(target);
    if (target.timer() !== undefined || target.approval()) {
      target.queue.update((q) => [...q, draft]);
      return;
    }
    respondPreview(target, preview, draft);
  }
  function clearDraft(target: Session) {
    target.draft.set("");
    target.files.set([]);
    target.images.set([]);
  }
  function runRoutine(r: Routine) {
    const model = previewModels().find((m) => m.name === r.model);
    if (!model) {
      routineDraft.set(r);
      return;
    }
    const next = newChat(r.project);
    next.model.set(model);
    next.checkout.set(r.checkout === "New worktree" ? r.checkout : "Local checkout");
    respondPreview(next, model, { text: r.prompt, images: [], files: [] });
    return next.id;
  }
  function resumeQueue(target: Session) {
    const next = target.queue()[0];
    if (!next || target.live() || target.running() || target.approval()) return;
    const model = previewModels().find((m) => m === target.model());
    if (!model) return notify("Choose a preview model");
    target.queue.update((q) => q.slice(1));
    respondPreview(target, model, next);
  }
  function editQueued(target: Session, i: number) {
    const queued = target.queue()[i];
    if (!queued || target.live()) return;
    const draft = draftOf(target);
    if (draft.text || draft.files.length || draft.images.length)
      return notify("Finish your current draft before editing a queued message.");
    target.queue.update((q) => q.filter((_, j) => j !== i));
    target.draft.set(queued.text);
    target.files.set(queued.files);
    target.images.set(queued.images);
  }
  function record(target: Session, text: string, images: File[]) {
    batch(() => {
      if (!target.title()) target.title.set(text.split("\n")[0] || images[0]?.name || "New chat");
      target.age.set("now");
      sessions.update((list) => [target, ...list.filter((s) => s !== target)]);
      if (!expanded().includes(target.project()))
        expanded.update((list) => [...list, target.project()]);
      if (filter() !== "") filter.set(target.project());
      target.messages.update((list) => [...list, { kind: "user", text, images }]);
    });
  }
  function respondPreview(target: Session, model: PreviewModel, draft: Draft) {
    if (model !== target.model()) return;
    record(target, messageText(draft), draft.images);
    if (target.mode() === "confirm" && !target.plan()) target.approval.set(true);
    else approve(target, true);
  }
  function approve(target: Session, allow: boolean) {
    if (target.live()) return;
    const reason = target.denialNote()?.trim();
    if (!allow && reason)
      target.messages.update((list) => [...list, { kind: "user", text: reason }]);
    target.denialNote.set(undefined);
    target.approval.set(false);
    target.messages.update((list) => [...list, { kind: "reply", text: "" }]);
    const answer = !allow
      ? "Permission denied. No changes were made."
      : "这是 " +
        target.model().name +
        " 的模拟回复。当前仅预览聊天界面，没有调用本地 CLI，也没有修改项目文件。";
    let length = 0;
    target.timer.set(
      setInterval(() => {
        length += 2;
        target.messages.update((list) => [
          ...list.slice(0, -1),
          { kind: "reply", text: answer.slice(0, length) },
        ]);
        if (length >= answer.length) {
          stop(target);
          resumeQueue(target);
        }
      }, 48),
    );
  }

  cleanup(() =>
    sessions().forEach((s) => {
      stop(s);
      s.codex.disconnect();
    }),
  );
  return {
    drafts,
    themes,
    background,
    setBackground,
    gallery,
    attachFiles,
    editQueued,
    resumeQueue,
    rewind,
    projects,
    hidden,
    isHidden,
    showProject,
    addProject,
    visibleSessions,
    by,
    sort,
    names,
    members,
    navigation,
    path,
    projectName,
    projectOption,
    checkProject,
    active,
    page,
    settings,
    picker,
    prompt,
    notice,
    notify,
    shortcuts,
    pref,
    chinese,
    save,
    routines,
    previewModels,
    runRoutine,
    routineDraft,
    defaultMode,
    rename,
    renameProject,
    hideProject,
    deleteLabel,
    archive,
    destroy,
    copy,
    approve,
    sessions,
    chat,
    history,
    index,
    expanded,
    filter,
    defaultAgent,
    newChat,
    select,
    attach,
    send,
    stop,
  };
}

export type Preview = ReturnType<typeof createPreview>;
