import {
  Clipboard, cleanup, computed, keymap, linkedSignal, List, Picker, platform, Scroll, signal, Text, View,
  type AnimatedNode, type ListRef, type Signal,
} from "nsh";
import { Button, HoverCard, Menu, MenuItem, MenuSeparator } from "nsh/base";
import { Tooltip } from "../../ui";
import { Action, font, Icon, Label, muted, row, t, themePalette, tones, type Glyph, tc, foreground } from "../controls";
import type { Harness, Project } from "../contracts";
import { isBlankSession, isStandalone, type Chat, type Daily, type SessionAnchor } from "../daily";
import type { Prompt } from "../preview";
import { menuCursor, menuKeys, ranked, step } from "../menu";
import { motion, pressClass, pressTransition } from "../motion";
import { Confirm, Find, Item, NavigationMenu, NoResults } from "../overlays";
import { FolderBrowser, PickerDialog, pickerHeader } from "./Folders";
import { displayText } from "../themeBridge";
import { Settings } from "./Settings";
import { UsageDialog } from "./Usage";
import { RewindDialog, type RewindTarget } from "./Rewind";
import { MoveSessionDialog, type MoveTarget } from "./MoveSession";
import { ProjectIcon } from "./ProjectIcon";
import { ProjectLogoPickerDialog } from "./ProjectLogoPickerDialog";
import { workspacePanel } from "./WorkspaceCard";
import { WorktreeDialog } from "./WorktreeDialog";
import { TaskGlyph } from "./BackgroundTasks";
import { SessionInbox, sessionInbox, sessionTitle, taskOf, UnreadDot } from "./SessionInbox";
import { panelHeader, titleBarHeight } from "./layout";
import type { MessageTarget } from "./FindBar";
import { excerptLabel } from "./excerpts";
import { literal, messageReader, requiredCharacters } from "./findText";

const filters = ["All", "Pending", "Unread", "Pinned", "Running", "Needs review", "Failed", "Drafts", "Blank sessions", "Archived"] as const;
type SessionFilter = (typeof filters)[number];

function matchesFilter(c: Chat, filter: SessionFilter) {
  if (filter === "All") return true;
  if (filter === "Pending") return !!taskOf(c);
  if (filter === "Unread") return c.unread();
  if (filter === "Pinned") return c.pinned();
  if (filter === "Drafts") return hasDraft(c);
  if (filter === "Blank sessions") return !isStandalone(c.project) && isBlankSession(c);
  return status(c)?.filter === filter;
}

export function navigation(
  app: Daily,
  resume: () => void,
  canvasWidth: () => number,
  locate?: (query: string, target: MessageTarget) => void,
) {
  const modal = signal<"folders" | "projects" | "new" | "search" | "inbox" | "settings" | "projectSettings" | "usage" | "limits" | "worktrees" | Chat | Prompt | RewindTarget | MoveTarget | undefined>();
  const logoTarget = signal<Project | undefined>();
  const projectSettingsTarget = signal<Project | undefined>();
  const creating = signal(false);
  const treeSource = signal<{ project: Project; create: boolean }>();
  function worktrees(project: Project, create = false) {
    if (creating() || app.managing() || isStandalone(project)) return;
    treeSource.set({ project, create });
    modal.set("worktrees");
  }
  const configuring = signal<Harness>();
  function configure(h: Harness) {
    if (!app.ready() || creating() || modal()) return;
    configuring.set(h);
    modal.set("settings");
  }
  const collapsed = signal<(string | null)[]>([]);
  function toggleGroup(id: string | null) {
    collapsed.update((list) => list.includes(id) ? list.filter((key) => key !== id) : [...list, id]);
  }
  const selectedBlank = computed(() => {
    const current = app.chat();
    return current && isBlankSession(current) ? current : undefined;
  });
  const history = computed(() => {
    const current = selectedBlank();
    const blanks = new Set<Project>();
    if (current) blanks.add(current.project);
    const list = app.sessions().filter((c) => {
      if (isStandalone(c.project)) return c.pinned() || c.unread() || hasContent(c);
      if (c === current || !isBlankSession(c)) return true;
      if (blanks.has(c.project)) return false;
      blanks.add(c.project);
      return true;
    });
    const runningFirst = app.device.values().runningFirst;
    list.sort((a, b) => Number(b.pinned()) - Number(a.pinned()) ||
      (runningFirst ? Number(b.busy()) - Number(a.busy()) : 0));
    return list;
  });
  const filter = signal<SessionFilter>("All");
  const visible = computed(() => {
    const selected = filter();
    if (selected === "Archived") return app.archives();
    if (selected === "Blank sessions") return app.sessions().filter((c) => matchesFilter(c, selected));
    return selected === "All" ? history().filter((c) => c.pinned() || !app.sideParent(c))
      : history().filter((c) => matchesFilter(c, selected));
  });
  const groups = computed(() => {
    const pinned: Chat[] = [];
    const byProject = new Map<string | null, Chat[]>();
    for (const chat of visible()) {
      if (chat.pinned() && !chat.archived()) {
        pinned.push(chat);
        continue;
      }
      const id = isStandalone(chat.project) ? null : chat.project.id;
      const group = byProject.get(id);
      if (group) group.push(chat);
      else byProject.set(id, [chat]);
    }
    return { pinned, byProject };
  });
  const inbox = sessionInbox(app);
  const counts = computed(() => {
    const result = new Map<string | null, number>();
    for (const { chat } of inbox.pending()) {
      if (chat.pinned()) continue;
      const id = isStandalone(chat.project) ? null : chat.project.id;
      result.set(id, (result.get(id) ?? 0) + 1);
    }
    return result;
  });
  const duplicateNames = computed(() => {
    const names = new Set<string>();
    const duplicates = new Set<string>();
    for (const project of app.projects()) {
      if (names.has(project.name)) duplicates.add(project.name);
      names.add(project.name);
    }
    return duplicates;
  });
  function close() {
    logoTarget.set(undefined);
    modal.set(undefined);
    configuring.set(undefined);
    resume();
  }
  function closeLogoPicker() {
    logoTarget.set(undefined);
    if (!modal()) resume();
  }
  function openProjectSettings(project?: Project) {
    projectSettingsTarget.set(project);
    modal.set("projectSettings");
  }
  function openProjectLogoPicker(project: Project) {
    if (creating() || app.managing() || isStandalone(project) || !app.ready()) return;
    logoTarget.set(project);
  }
  function reveal(chat: Chat) {
    if (chat.pinned()) return;
    const project = chat.project;
    const group = isStandalone(project) ? null : project.id;
    collapsed.update((list) => list.includes(group) ? list.filter((id) => id !== group) : list);
  }
  const draggable = computed(() => new Map(app.sessions().map((c) => [c.id, c])));
  function dragSource(value: unknown) {
    if (creating() || app.managing() || modal() || typeof value !== "string") return;
    return draggable().get(value);
  }
  function move(chat: Chat, project?: Project, anchor?: SessionAnchor) {
    if (creating() || app.managing() || modal() || !app.sessions().includes(chat)) return;
    app.error.set("");
    modal.set({ move: chat, project, anchor });
  }
  async function drop(value: unknown, project: Project, anchor?: SessionAnchor) {
    const chat = dragSource(value);
    if (!chat) return;
    if (anchor?.chat.pinned() || isStandalone(project)) project = chat.project;
    if (project !== chat.project) return move(chat, project, anchor);
    const placed = await app.placeSession(chat, project, anchor);
    if (placed) reveal(placed);
  }
  function manage(action: Parameters<Daily["manage"]>[0], target: Chat | Project) {
    const label = "project" in target
      ? sessionTitle(target) + (isStandalone(target.project) ? "" : "\n" + target.project.path)
      : target.path;
    const [title, body, button] = {
      remove: ["移除项目？", "保留本地会话、草稿和项目文件。重新添加同一目录即可恢复。", "移除"],
      archive: ["归档会话？", "之后可以在侧栏筛选「已归档」并恢复。", "归档"],
      restore: ["恢复会话？", "恢复到会话列表并打开原草稿。", "恢复"],
      delete: ["删除会话？", "永久删除 Kavo 里的消息和草稿。项目文件、独立工作目录和 CLI 线程会保留。", "删除"],
    }[action];
    modal.set({
      title, body: label + "\n\n" + body, action: button, danger: action === "delete",
      accept: async () => {
        if (!await app.manage(action, target)) return;
        if (action === "restore" || action === "remove") filter.set("All");
        if ("project" in target) reveal(target);
      },
    });
  }
  function select(c: Chat) {
    if (creating() || app.managing()) return;
    if (c.archived()) return manage("restore", c);
    if (!matchesFilter(c, filter())) filter.set("All");
    reveal(c);
    app.select(c);
    if (app.chat() === c) c.seenSidebarNotice.set(status(c)?.notice);
    close();
  }
  function add() {
    if (app.ready() && !creating() && !modal()) modal.set("folders");
  }
  function chooseProject() {
    if (!app.projects().length) return add();
    if (app.ready() && !creating() && !modal()) modal.set("projects");
  }
  function newSession() {
    if (app.ready() && !creating() && !modal()) modal.set("new");
  }
  async function start(action: () => Promise<boolean>, fromFolders = false) {
    if (creating() || app.managing() || !app.ready() || modal() !== (fromFolders ? "folders" : undefined))
      return false;
    creating.set(true);
    try {
      const ok = await action();
      const current = app.chat();
      if (ok && current) {
        filter.set("All");
        reveal(current);
        if (!fromFolders) resume();
      }
      return ok;
    } finally {
      creating.set(false);
    }
  }
  function standalone() {
    return start(app.standalone);
  }
  function create(project = app.chat()?.project) {
    if (!project || isStandalone(project)) return standalone();
    return start(() => app.create(project));
  }
  function addFolder(path: string) {
    return start(() => app.add(path), true);
  }
  async function chooseProjectLogo(project: Project): Promise<"saved" | "cancelled" | "failed"> {
    if (creating() || app.managing() || isStandalone(project) || !app.ready()) return "failed";
    try {
      const picked = await Picker.pickFiles({
        multiple: false,
        maxSize: 12 * 1024 * 1024,
        filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "jfif", "webp", "svg", "icns"] }],
      });
      const entry = picked[0];
      if (!entry) return "cancelled";
      if (entry.status === "tooLarge" || !entry.file) {
        app.error.set("图标文件不能超过 12 MiB。");
        return "failed";
      }
      return (await app.setProjectLogo(project, entry.file)) ? "saved" : "failed";
    } catch (e) {
      app.error.set(e instanceof Error ? e.message : String(e));
      return "failed";
    }
  }
  return {
    app,
    card: workspacePanel(app, canvasWidth),
    treeSource,
    worktrees,
    openedTree() {
      filter.set("All");
      const current = app.chat();
      if (current) reveal(current);
      if (current?.terminal.open()) {
        modal.set(undefined);
        current.terminal.active()?.focus();
      } else close();
    },
    modal,
    logoTarget,
    closeLogoPicker,
    openProjectLogoPicker,
    projectSettingsTarget,
    openProjectSettings,
    move,
    drop,
    dragSource,
    reveal,
    manage,
    creating,
    configure,
    configuring,
    collapsed,
    toggleGroup,
    filter,
    visible,
    history,
    locate,
    inbox,
    groups,
    counts,
    duplicateNames,
    close,
    select,
    add,
    addFolder,
    chooseProjectLogo,
    chooseProject,
    newSession,
    standalone,
    linkedPrompt: () => start(() => app.standalone("linked")),
    create,
  };
}
export type Navigation = ReturnType<typeof navigation>;

function hasDraft(c: Chat) {
  return !!(c.queued().length || c.draft().trim() || c.files().length || c.attachments().length || c.quotes().length || c.reviews().length);
}

function hasContent(c: Chat) {
  return c.title() !== "新建会话" || !!c.log.before() || !!c.messages().length || hasDraft(c) || c.terminal.running();
}

function status(c: Chat): { filter: SessionFilter; icon: Glyph | null; color: string; label?: string; notice?: string } | undefined {
  if (c.codex.approvals().length)
    return { icon: "shield", color: tones().waiting, filter: "Pending", label: "待审批" };
  if (c.codex.questions().length)
    return { icon: "chat", color: tones().waiting, filter: "Pending", label: "待回答" };
  const turn = c.log.turns.at(-1) ?? c.log.last;
  if (c.codex.needsReview())
    return { icon: "review", color: tones().waiting, filter: "Needs review", notice: "review:" + turn?.key };
  if (c.busy()) return { icon: null, color: tones().running, filter: "Running" };
  const error = c.error() || c.modelError();
  if (turn?.status === "failed" || turn?.status === "notSent" || error || c.messages().at(-1)?.kind === "error")
    return { icon: "info", color: tones().error, filter: "Failed", notice: `failed:${turn?.key}:${error}` };
  if (c.terminal.running()) return { icon: "terminal", color: tones().running, filter: "Running", label: "终端运行" };
}

type SidebarPopup = { target: Project | Chat; kind: "info" | "menu" };
const sidebarSurface = "rounded-xl border border-line bg-surface shadow-lg";
const sidebarItem = "flex-row items-center gap-2 h-[30px] px-2 rounded-lg hover:bg-hover focus:bg-hover";
const sidebarAction = "absolute size-6 items-center justify-center rounded-full hover:bg-hover " + pressClass;
const revealAction = " opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto";

function rowPopup(popup: Signal<SidebarPopup | undefined>, target: Project | Chat) {
  const active = computed(() => popup()?.target === target ? popup()?.kind : undefined);
  function change(kind: SidebarPopup["kind"], open: boolean) {
    if (!open) {
      if (active() === kind) popup.set(undefined);
    } else if (kind === "menu" || popup()?.kind !== "menu") {
      popup.set({ target, kind });
    }
  }
  return { active, change };
}

function sessionActions(nav: Navigation, chat: Chat) {
  const actions: { title: string; icon: Glyph; run: () => void }[] = chat.archived()
    ? [{ title: "恢复会话", icon: "unarchive", run: () => nav.manage("restore", chat) }]
    : [
        { title: chat.pinned() ? "取消置顶" : "置顶会话", icon: "pin", run: () => chat.pinned.update((v) => !v) },
        { title: chat.unread() ? "标为已读" : "标为未读", icon: "inbox", run: () => chat.unread.update((v) => !v) },
        { title: t("Rename session"), icon: "pen", run: () => nav.modal.set(chat) },
        { title: "移至项目…", icon: "folder", run: () => nav.move(chat) },
        { title: "归档会话", icon: "archive", run: () => nav.manage("archive", chat) },
      ];
  actions.push({ title: "删除会话", icon: "trash", run: () => nav.manage("delete", chat) });
  return actions;
}

function SessionRows(p: { nav: Navigation; chats: Chat[]; popup: Signal<SidebarPopup | undefined> }) {
  const row = (chat: Chat) => <SessionRow nav={p.nav} chat={chat} popup={p.popup} />;
  return (
    <If when={p.chats.length > 32} else={<Each of={p.chats}>{c => row(c())}</Each>}>
      <List
        viewport="parent"
        each={p.chats}
        keyExtractor={chat => chat.id}
        estimatedItemSize={p.nav.app.device.values().compactRows ? 28 : 34}
      >
        {chat => <Each of={[chat()]}>{c => row(c())}</Each>}
      </List>
    </If>
  );
}

function SessionRow(p: { nav: Navigation; chat: Chat; popup: Signal<SidebarPopup | undefined> }) {
  const { nav, chat, popup } = p;
  const { active, change } = rowPopup(popup, chat);
  cleanup(() => {
    if (popup()?.target === chat) popup.set(undefined);
  });
  const title = computed(() => sessionTitle(chat));
  const selected = () => {
    const current = nav.app.chat();
    return current === chat || (!!current && !current.pinned() && nav.filter() === "All" && nav.app.sideParent(current) === chat);
  };
  const edge = signal<"before" | "after">();
  function accepts(value: unknown) {
    const source = nav.dragSource(value);
    if (!source || source === chat || chat.archived()) return false;
    if (chat.pinned()) return source.pinned();
    return !isStandalone(chat.project) || isStandalone(source.project);
  }
  function after({ value, y, height }: { value: unknown; y: number; height: number }) {
    if (y !== height / 2) return y > height / 2;
    const source = nav.dragSource(value);
    const list = nav.visible();
    return !!source && list.indexOf(source) < list.indexOf(chat);
  }
  const state = computed(() => {
    const result = status(chat);
    return result?.notice && result.notice === chat.seenSidebarNotice() ? undefined : result;
  });
  const clipped = signal(false);
  const compact = () => nav.app.device.values().compactRows;
  const statusText = () => {
    const s = state();
    return s && (s.label ?? t(s.filter));
  };
  const description = computed(() => [chat.pinned() && "已置顶", chat.unread() && "未读", statusText()].filter(Boolean).join(" · "));
  const hint = computed(() => [
    clipped() && title(),
    chat.pinned() && (isStandalone(chat.project) ? "No project" : displayText(chat.project.path)),
    description(),
  ].filter(Boolean).join(" · "));
  return (
    <View
      class="group data-dragging:opacity-40"
      style={{ height: compact() ? 28 : 34 }}
      onContextMenu={() => change("menu", true)}
      dragValue={chat.archived() ? undefined : chat.id}
      dragPreview={
        <View class="flex-row items-center gap-2 max-w-[220px] px-3 h-8 bg-elevated border border-line-strong rounded-lg shadow-lg">
          <Icon name="chat" size={14} color={muted} />
          <Label literal>{title()}</Label>
        </View>
      }
      canDrop={accepts}
      onDragOver={(event) => edge.set(after(event) ? "after" : "before")}
      onDragLeave={() => edge.set(undefined)}
      onDrop={(event) => {
        edge.set(undefined);
        if (accepts(event.value)) void nav.drop(event.value, chat.project, { chat, after: after(event) });
      }}
    >
      <Button
        class="flex-row items-center rounded-[9px] group-hover:bg-hover active:bg-selected h-full pl-[34px] pr-[38px]"
        style={{ backgroundColor: active() ? tc("#181818") : undefined }}
        testID={"session-" + chat.id}
        tooltip={
          <Tooltip
            disabled={!hint() || popup()?.kind === "menu"}
            placement="right"
            delay={650}
            class="max-w-[336px] border border-line bg-surface text-ink shadow-lg"
          >
            {hint()}
          </Tooltip>
        }
        accessibilityLabel={title()}
        accessibilityDescription={description() || undefined}
        selected={selected()}
        selectedStyle={{ backgroundColor: tc("#222222") }}
        onPress={() => nav.select(chat)}
      >
        <View class="absolute left-2 w-[22px] flex-row items-center justify-end gap-0.5">
          <If when={chat.pinned()}><Icon name="pin" size={13} color={muted} /></If>
          <If when={chat.unread()}><UnreadDot /></If>
        </View>
        <Text
          style={{
            flex: 1, fontFamily: font.regular, fontSize: 13, numberOfLines: 1, textOverflow: "ellipsis",
            color: selected() || chat.unread() ? tc("#F5F5F5") : tc("#AAAAAA"),
          }}
          onTextLayout={({ lines }) => clipped.set(lines[0]?.text !== title())}
        >
          {title()}
        </Text>
        <If when={state()}>
          {(s) => (
            <View
              testID={"session-status-" + chat.id}
              class={"absolute right-1.5 size-6 items-center justify-center pointer-events-none " +
                (active() ? "opacity-0" : "group-hover:opacity-0 group-focus-within:opacity-0")}
            >
              <If when={s().icon} else={<TaskGlyph state="running" size={14} stroke={2} spinning />}>
                {(icon) => <Icon name={icon()} color={s().color} size={14} />}
              </If>
            </View>
          )}
        </If>
      </Button>
      <Menu
        open={active() === "menu"}
        onOpenChange={(e) => change("menu", e.open)}
        offset={4}
        popupClass={sidebarSurface + " w-[164px] p-1.5"}
        trigger={
          <View
            class={sidebarAction + " right-1.5 aria-expanded:bg-hover" +
              (active() ? "" : revealAction)}
            style={{ ...pressTransition, top: compact() ? 2 : 5 }}
            testID={"session-menu-" + chat.id}
            accessibilityLabel={"会话菜单 " + title()}
          >
            <Icon name="dots" size={15} />
          </View>
        }
      >
        <Each of={sessionActions(nav, chat)}>
          {(action) => (
            <>
              <If when={action().icon === "trash"}>
                <MenuSeparator class="mx-2 my-1 h-px bg-hover" />
              </If>
              <MenuItem class={sidebarItem} accessibilityLabel={action().title} onSelect={() => {
                change("menu", false);
                action().run();
              }}>
                <Icon name={action().icon} size={14} color={themePalette().inkSoft} />
                <Label>{action().title}</Label>
              </MenuItem>
            </>
          )}
        </Each>
      </Menu>
      <If when={edge()}>
        <View
          class="absolute left-2 right-2 h-0.5 rounded-full bg-brand pointer-events-none"
          style={edge() === "before" ? { top: 0 } : { bottom: 0 }}
          testID={"session-insert-" + edge() + "-" + chat.id}
        >
          <View class="absolute -left-1 -top-0.5 size-1.5 bg-brand rounded-full" />
        </View>
      </If>
    </View>
  );
}

function ProjectInfo(p: { nav: Navigation; project: Project; settings: () => void }) {
  const summary = computed(() => {
    const chats = p.nav.history().filter((c) => c.project.id === p.project.id);
    const running = chats.filter((c) => matchesFilter(c, "Running")).length;
    return chats.length + " 个会话" + (running ? " · " + running + " 个运行中" : "");
  });
  return (
    <View class="p-1" testID={"project-info-" + p.project.path}>
      <View class="flex-row items-center gap-2 px-2 h-7">
        <ProjectIcon project={p.project} logo={p.nav.app.projectLogo(p.project)} size={16} />
        <Label flex literal middle size={14} weight={500}>{p.project.name}</Label>
      </View>
      <View class="flex-row items-center gap-2 px-2 h-[26px]">
        <Icon name="chat" size={14} />
        <Label color={themePalette().inkSoft}>{summary()}</Label>
      </View>
      <View selectable class="mx-1 my-1 px-1 py-2 flex-row items-center gap-2 border-y border-line">
        <Icon name="folder" size={14} />
        <Text style={{
          flex: 1, fontFamily: font.regular, fontSize: 12.5, lineHeight: 17,
          color: themePalette().inkSoft, numberOfLines: 3, textOverflow: "ellipsis-middle",
        }}>
          {p.project.path}
        </Text>
      </View>
      <Button class={sidebarItem} accessibilityLabel="项目导航设置" onPress={p.settings}>
        <Icon name="settings" size={14} />
        <Label>项目导航设置</Label>
      </Button>
    </View>
  );
}

function ProjectGroup(p: { nav: Navigation; project: Project; popup: Signal<SidebarPopup | undefined> }) {
  const { nav, project, popup } = p;
  const newLabel = t("New session in {project}").replace("{project}", () => project.path);
  const { active, change } = rowPopup(popup, project);
  const menu = () => active() === "menu";
  const action = () => sidebarAction + " top-1" + (active() ? "" : revealAction);
  const collapsed = () => nav.collapsed().includes(project.id);
  const color = () => collapsed() ? themePalette().muted : themePalette().inkSoft;
  const chats = () => nav.groups().byProject.get(project.id) ?? [];
  const pending = () => nav.counts().get(project.id) ?? 0;
  const duplicate = () => nav.duplicateNames().has(project.name);
  const over = signal(false);
  function toggle() {
    popup.set(undefined);
    nav.toggleGroup(project.id);
  }
  function settings() {
    nav.openProjectSettings(project);
  }
  async function copyPath() {
    const result = await Clipboard.writeText(project.path).catch(() => "failed");
    if (result === "failed") nav.app.error.set("复制项目路径失败，请在项目信息中选中路径复制。");
  }
  return (
    <View class="mb-3">
      <View
        class="group mb-0.5 rounded-[10px] data-drag-over:bg-brand-soft"
        canDrop={(value) => !!nav.dragSource(value)}
        onDragEnter={() => {
          popup.set(undefined);
          over.set(true);
        }}
        onDragLeave={() => over.set(false)}
        onDrop={({ value }) => {
          over.set(false);
          void nav.drop(value, project);
        }}
      >
        <HoverCard
          placement="right"
          align="start"
          offset={5}
          openDelay={460}
          closeDelay={220}
          open={active() === "info"}
          onOpenChange={(e) => change("info", e.open && !over())}
          popupClass={sidebarSurface}
          popupStyle={{ width: 336, transitionProperty: "opacity", transitionDuration: motion.hover }}
          popupStartingStyle={{ opacity: 0 }}
          trigger={
            <View>
              <View
                class="h-8 rounded-[10px] group-hover:bg-hover focus-within:bg-hover"
                style={{ backgroundColor: active() ? tc("#181818") : undefined }}
                testID={"project-row-" + project.path}
              >
                <Button
                  class="flex-1 flex-row items-center pl-2.5 pr-[58px] gap-2"
                  expanded={!collapsed()}
                  testID={"project-" + project.path}
                  accessibilityLabel={project.path}
                  onPress={toggle}
                >
                  <ProjectIcon project={project} logo={nav.app.projectLogo(project)} size={17} />
                  <Label literal flex middle size={13.5} color={color()}>
                    {project.name}
                  </Label>
                  <If when={collapsed() && pending()}>
                    <Label color={tones().waiting} size={12}>
                      {t("{n} pending").replace("{n}", String(pending()))}
                    </Label>
                  </If>
                </Button>
              </View>
              <If when={duplicate() || nav.app.device.values().projectPaths}>
                <View class="pl-[35px] pr-2.5 mb-1">
                  <Label color={muted} size={12} literal middle>{project.path}</Label>
                </View>
              </If>
            </View>
          }
        >
          <ProjectInfo nav={nav} project={project} settings={settings} />
        </HoverCard>
        <Menu
          open={menu()}
          onOpenChange={(e) => change("menu", e.open)}
          offset={4}
          popupClass={sidebarSurface + " w-[180px] p-1.5"}
          trigger={
            <View
              class={action() + " right-8 aria-expanded:bg-hover"}
              style={pressTransition}
              testID={"project-menu-" + project.path}
              accessibilityLabel={"项目菜单 " + project.path}
            >
              <Icon name="dots" size={15} />
            </View>
          }
        >
          <MenuItem class={sidebarItem} onSelect={settings}>
            <Icon name="settings" size={14} color={themePalette().inkSoft} />
            <Label>项目导航设置</Label>
          </MenuItem>
          <MenuItem
            class={sidebarItem}
            testID={"project-logo-set-" + project.id}
            accessibilityLabel="设置项目图标"
            onSelect={() => {
              popup.set(undefined);
              nav.openProjectLogoPicker(project);
            }}
          >
            <Icon name="upload" size={14} color={themePalette().inkSoft} />
            <Label>设置项目图标…</Label>
          </MenuItem>
          <If when={nav.app.projectLogo(project)}>
            <MenuItem
              class={sidebarItem}
              testID={"project-logo-reset-" + project.id}
              accessibilityLabel="恢复默认图标"
              onSelect={() => {
                popup.set(undefined);
                void nav.app.clearProjectLogo(project);
              }}
            >
              <Icon name="undo" size={14} color={themePalette().inkSoft} />
              <Label>恢复默认图标</Label>
            </MenuItem>
          </If>
          <MenuItem class={sidebarItem} onSelect={() => nav.worktrees(project)}>
            <Icon name="fork" size={14} color={themePalette().inkSoft} />
            <Label>Git 工作树</Label>
          </MenuItem>
          <MenuItem class={sidebarItem} onSelect={copyPath}>
            <Icon name="copy" size={14} color={themePalette().inkSoft} />
            <Label>复制项目路径</Label>
          </MenuItem>
          <MenuSeparator class="mx-2 my-1 h-px bg-hover" />
          <MenuItem
            class={sidebarItem}
            testID={"remove-project-" + project.id}
            accessibilityLabel={"移除项目 " + project.path}
            onSelect={() => nav.manage("remove", project)}
          >
            <Icon name="close" size={14} color={themePalette().inkSoft} />
            <Label>移除项目</Label>
          </MenuItem>
        </Menu>
        <Button
          class={action() + " right-1.5"}
          style={pressTransition}
          accessibilityLabel={newLabel}
          onPress={() => {
            popup.set(undefined);
            void nav.create(project);
          }}
          disabled={nav.creating()}
        >
          <Icon name="compose" size={14} />
        </Button>
      </View>
      <If when={!collapsed()}>
        <SessionRows nav={nav} chats={chats()} popup={popup} />
      </If>
    </View>
  );
}

export function Sidebar(p: { nav: Navigation; open: boolean }) {
  const { nav } = p;
  const app = nav.app;
  const unassigned = () => nav.groups().byProject.get(null) ?? [];
  const expanded = () => !nav.collapsed().includes(null) && unassigned().length > 0;
  const color = () => expanded() ? themePalette().inkSoft : themePalette().muted;
  const pending = () => nav.counts().get(null) ?? 0;
  const projects = computed(() => {
    if (nav.filter() === "All") return app.projects();
    const { byProject } = nav.groups();
    return app.projects().filter((project) => byProject.has(project.id));
  });
  const popup = linkedSignal<SidebarPopup | undefined>(() => {
    void p.open;
    void nav.modal();
    void projects();
    return undefined;
  });
  return (
    <View class="flex-1 px-[11px] pb-2 bg-chrome" testID="sidebar">
      <View class="flex-row items-center justify-end" desktop={{ windowDrag: true }} style={{ height: titleBarHeight }}>
        <Button
          class={row + " size-7 justify-center " + pressClass}
          style={pressTransition}
          testID="session-inbox"
          accessibilityLabel="待处理任务"
          accessibilityDescription={t("{n} pending").replace("{n}", String(nav.inbox.pending().length))}
          tooltip={<Tooltip>{"待处理任务  " + keymap.label("mod+shift+i")}</Tooltip>}
          disabled={!app.ready()}
          onPress={() => nav.modal.set("inbox")}
        >
          <Icon name="inbox" color={themePalette().scheme === "dark" ? "#FFFFFF" : themePalette().ink} />
          <If when={nav.inbox.pending().length}>
            <View
              testID="session-inbox-dot"
              class="absolute right-[3px] top-[3px] size-2 rounded-full border pointer-events-none"
              style={{ backgroundColor: themePalette().accent, borderColor: themePalette().sidebarSolid }}
            />
          </If>
        </Button>
      </View>
      <View class="flex-row items-center h-8" testID="session-toolbar">
        <Button
          class={row + " flex-1 h-8 pl-2.5 pr-1.5 gap-2"}
          accessibilityLabel="Search sessions"
          tooltip={<Tooltip>{t("Search sessions") + "  " + keymap.label("mod+k")}</Tooltip>}
          disabled={!app.ready()}
          onPress={() => nav.modal.set("search")}
        >
          <Icon name="search" />
          <Label color={muted} size={14}>Search</Label>
        </Button>
        <NavigationMenu
          end
          label="筛选会话"
          hint="筛选会话"
          class="size-7 justify-center"
          options={filters.map((name) => ({
            title: t(name),
            selected: nav.filter() === name,
            run: () => nav.filter.set(name),
          }))}
        >
          <Icon name="filter" color={nav.filter() === "All" ? muted : themePalette().ink} />
        </NavigationMenu>
        <Action
          label="New session"
          icon="compose"
          disabled={!app.ready() || nav.creating()}
          onPress={nav.newSession}
        />
      </View>
      <If when={nav.filter() !== "All"}>
        <Button
          class={row + " px-2 h-7 gap-2"}
          accessibilityLabel="清除筛选"
          testID="clear-filter"
          onPress={() => nav.filter.set("All")}
        >
          <Label flex color={muted} size={12}>{t(nav.filter()) + " · " + nav.visible().length}</Label>
          <Icon name="close" size={13} />
        </Button>
      </If>
      <Scroll class="flex-1 my-2" testID="projects">
        <If when={nav.groups().pinned.length}>
          <View testID="pinned-sessions" class="mb-3">
            <View class="h-[34px] pl-2.5 justify-center">
              <Label size={12} color={tc("#929292")}>置顶</Label>
            </View>
            <Each of={nav.groups().pinned}>{(c) => <SessionRow nav={nav} chat={c()} popup={popup} />}</Each>
          </View>
        </If>
        <View class="flex-row items-center h-[34px] pl-2.5">
          <Label flex size={12} color={tc("#929292")}>
            Projects
          </Label>
          <Action
            label="Add project"
            icon="dashed"
            disabled={!app.ready() || nav.creating()}
            onPress={nav.add}
          />
        </View>
        <If when={nav.filter() === "All" || unassigned().length > 0}>
          <View class="mb-3">
            <View class="group h-8 mb-0.5 rounded-[10px] hover:bg-hover focus-within:bg-hover">
              <Button
                class="flex-1 flex-row items-center pl-2.5 pr-9 gap-2"
                testID="project-no-project"
                accessibilityLabel="No project"
                expanded={expanded()}
                disabled={!app.ready() || nav.creating()}
                onPress={() => {
                  if (unassigned().length) nav.toggleGroup(null);
                  else void nav.standalone();
                }}
              >
                <Icon name="folderDashed" color={color()} />
                <Label flex size={13.5} color={color()}>No project</Label>
                <If when={!expanded() && pending()}>
                  <Label color={tones().waiting} size={12}>
                    {t("{n} pending").replace("{n}", String(pending()))}
                  </Label>
                </If>
              </Button>
              <Button
                class={sidebarAction + " top-1 right-1.5" + revealAction}
                style={pressTransition}
                testID="new-standalone"
                accessibilityLabel={t("New chat in No project")}
                tooltip={<Tooltip>{t("New chat in No project") + "  " + keymap.label("mod+alt+n")}</Tooltip>}
                disabled={!app.ready() || nav.creating()}
                onPress={nav.standalone}
              >
                <Icon name="compose" size={14} />
              </Button>
            </View>
            <If when={expanded()}>
              <SessionRows nav={nav} chats={unassigned()} popup={popup} />
            </If>
          </View>
        </If>
        <Each of={projects()}>
          {(project) => <ProjectGroup nav={nav} project={project()} popup={popup} />}
        </Each>
      </Scroll>
      <View class="flex-row items-center h-8 pl-1" testID="sidebar-tools">
        <Action
          label="Settings"
          icon="settings"
          disabled={!app.ready()}
          onPress={() => nav.modal.set("settings")}
        />
        <Action
          label="Usage"
          icon="usage"
          disabled={!app.ready()}
          onPress={() => nav.modal.set("usage")}
        />
      </View>
    </View>
  );
}

const toggleInset = platform.os === "macos" ? 80 : 20;
const actionSlot = 28 + 4;

export function SidebarControls(p: {
  nav: Navigation;
  open: boolean;
  progress: AnimatedNode;
  toggle: () => void;
}) {
  const { nav } = p;
  const app = nav.app;
  const actions = p.progress.interpolate({ inputRange: [0, 0.32], outputRange: [1, 0] });
  return (
    <View
      class="absolute flex-row items-center gap-1"
      style={{ left: 8 + toggleInset, top: titleBarHeight / 2 - 14 }}
    >
      <Button
        class={row + " size-7 justify-center " + pressClass}
        style={pressTransition}
        expanded={p.open}
        accessibilityLabel="Toggle left sidebar"
        tooltip={<Tooltip>{t("Toggle left sidebar") + "  " + keymap.label("mod+b")}</Tooltip>}
        onPress={p.toggle}
      >
        <Icon name="tree" />
        <View
          class="absolute left-[9px] top-[9px] w-[3px] h-[10px] bg-muted-fg"
          style={{ opacity: p.progress }}
        />
      </Button>
      <If when={!p.open}>
        <View class="flex-row gap-1" style={{ opacity: actions }}>
          <If when={app.chat()}>
            <Action
              label="New session"
              icon="compose"
              onPress={nav.newSession}
              disabled={nav.creating()}
            />
          </If>
          <If when={!app.chat()}>
            <Action
              label="Add project"
              icon="dashed"
              disabled={!app.ready() || nav.creating()}
              onPress={nav.add}
            />
            <Action
              label="Settings"
              icon="settings"
              disabled={!app.ready()}
              onPress={() => nav.modal.set("settings")}
            />
            <Action
              label="Usage"
              icon="usage"
              disabled={!app.ready()}
              onPress={() => nav.modal.set("usage")}
            />
          </If>
        </View>
      </If>
    </View>
  );
}

export function Header(p: {
  nav: Navigation;
  left: boolean;
  height: number;
  toggleRight: () => void;
  toggleTerminal: (chat: Chat) => void;
}) {
  const { nav } = p;
  const app = nav.app;
  const width = signal(1000);
  const sides = computed(() => {
    const parent = app.chat();
    return parent ? app.sessions().filter((c) => app.sideParent(c) === parent) : [];
  });
  const height = () => (p.height < 680 || !app.chat()?.messages().length ? 48 : 66);
  return (
    <View
      class="flex-row items-center pr-[14px] gap-1"
      style={{
        paddingLeft: p.left ? 20 : toggleInset + actionSlot * (app.chat() ? 2 : 3),
        ...panelHeader(height()),
      }}
      onLayout={(e) => width.set(e.bounds.size.width)}
      desktop={{ windowDrag: true }}
    >
      <If when={app.chat()}>
        {(chat) => (
          <>
            <View class="flex-1 min-w-0 flex-row items-center gap-2.5">
              <If when={!isStandalone(chat().project)}>
                <View
                  class="flex-row items-center gap-2 max-w-[42%]"
                  tooltip={<Tooltip>{chat().project.path}</Tooltip>}
                >
                  <ProjectIcon project={chat().project} logo={app.projectLogo(chat().project)} />
                  <If when={width() > 580}>
                    <View class="shrink">
                      <Label literal middle color={tc("#AAAAAA")}>
                        {chat().project.name}
                      </Label>
                    </View>
                  </If>
                </View>
                <Label color={tc("#777777")}>/</Label>
              </If>
              <View class="shrink" testID="chat-title" tooltip={<Tooltip>{sessionTitle(chat())}</Tooltip>}>
                <Label literal weight={500} size={13.5}>
                  {sessionTitle(chat())}
                </Label>
              </View>
              <NavigationMenu
                label="Session menu"
                hint={t("Session menu")}
                class="size-7 justify-center"
                options={[
                  ...(!p.left && !isStandalone(chat().project)
                    ? [{ title: t("New chat in No project"), icon: "compose" as const, run: nav.standalone }]
                    : []),
                  ...sessionActions(nav, chat()),
                  { title: t("Search sessions"), icon: "search", run: () => nav.modal.set("search") },
                  { title: t("Settings"), icon: "settings", run: () => nav.modal.set("settings") },
                  ...(isStandalone(chat().project) ? [] : [
                    { title: "移除当前项目", icon: "close" as const, run: () => nav.manage("remove", chat().project) },
                  ]),
                ]}
              >
                <Icon name="down" size={14} />
              </NavigationMenu>
            </View>
            <If when={app.sideParent(chat())}>
              {(parent) => (
                <Button testID="返回主会话" accessibilityLabel="返回主会话" onPress={() => nav.select(parent())}
                  class={row + " h-7 px-2 gap-1.5 rounded-lg hover:bg-hover"}>
                  <Icon name="undo" size={14} color={muted} />
                  <Label size={12.5}>主会话</Label>
                </Button>
              )}
            </If>
            <If when={sides().length}>
              <NavigationMenu label="旁支会话" hint="切换旁支会话" class="flex-row items-center h-7 gap-1.5 px-2" end
                options={sides().map((c) => ({
                  title: sessionTitle(c), icon: status(c)?.icon ?? "chat", run: () => nav.select(c),
                }))}>
                <Icon name="chat" size={14} color={muted} />
                <Label size={12.5}>旁支</Label>
                <If when={sides().some((c) => c.unread() || taskOf(c))}><UnreadDot /></If>
                <Icon name="down" size={12} />
              </NavigationMenu>
            </If>
            <View class="flex-row gap-1" ref={(node) => { nav.card.anchor = node; }}>
              <Button
                testID="workspace-card-toggle"
                accessibilityLabel="工作区信息"
                tooltip={<Tooltip>工作区信息</Tooltip>}
                class={row + " size-7 justify-center " + pressClass}
                style={pressTransition}
                selected={nav.card.open()}
                hasPopup={!nav.card.inline()}
                expanded={nav.card.open()}
                onPress={nav.card.toggle}
              >
                <Icon name="list" />
              </Button>
              <Action
                label="Toggle terminal"
                icon="terminal"
                pressed={chat().terminal.open()}
                highlightSelection={false}
                onPress={() => p.toggleTerminal(chat())}
              />
              <Action
                label="Toggle right sidebar"
                icon="rightPanel"
                selected={app.right()}
                highlightSelection={false}
                onPress={p.toggleRight}
              />
            </View>
          </>
        )}
      </If>
    </View>
  );
}

function Projects(p: { nav: Navigation; height: number }) {
  const { nav } = p;
  const fresh = nav.modal() === "new";
  const query = signal("");
  const matches = computed(() => {
    const projects = nav.app.projects();
    return ranked(fresh ? [null, ...projects] : projects, query(), (project) =>
      project ? project.name + "\n" + project.path : "No project\n无项目",
    );
  });
  function open(project: Project | null) {
    if (!fresh && project) {
      if (nav.app.chat()?.project.id === project.id) return nav.close();
      const target = nav.app.sessions().find((c) => c.project.id === project.id);
      if (target) return nav.select(target);
    }
    nav.modal.set(undefined);
    if (project) void nav.create(project);
    else void nav.standalone();
  }
  function shortcut(project: Project | null) {
    if (!fresh) return;
    if (!project) return keymap.label("mod+alt+n");
    if (project === nav.app.chat()?.project) return keymap.label("mod+n");
  }
  const cursor = menuCursor(
    () => true,
    () => matches().length,
    () =>
      Math.max(
        0,
        matches().findIndex((project) => project === nav.app.chat()?.project),
      ),
    (i) => open(matches()[i]),
  );
  keymap.bind("escape", nav.close, { when: "always", overFocused: true });
  return (
    <PickerDialog
      title={fresh ? "Start new session" : "Choose project"}
      height={p.height}
      close={nav.close}
    >
      <View class={pickerHeader}>
        <If when={fresh}>
          <View class="pl-2.5">
            <Label weight={500}>Start new session</Label>
          </View>
        </If>
        <View class="flex-1">
          <Find
            id="project-search"
            placeholder="Project name or path…"
            value={query()}
            set={(v) => {
              query.set(v);
              cursor.reset(v);
            }}
            submit={cursor.submit}
          />
        </View>
        <Action label="Close search" icon="close" onPress={nav.close} />
      </View>
      <Scroll class="max-h-[312px]">
        <View class="p-1.5">
          <Each of={matches()} key="index">
            {(project, i) => (
              <Item
                id={project() ? (fresh ? "new-project-" : "jump-project-") + project()?.path : "new-no-project"}
                name={project()?.name ?? t("No project")}
                literal
                path={project()?.path}
                leading={
                  project()
                    ? <ProjectIcon project={project()!} logo={nav.app.projectLogo(project()!)} size={18} />
                    : undefined
                }
                icon={project() ? undefined : "folderDashed"}
                meta={shortcut(project())}
                hideCheck={fresh}
                rowRef={(node) => cursor.row(i(), node)}
                active={cursor.active() === i()}
                selected={!fresh && project()?.id === nav.app.chat()?.project.id}
                onHover={() => cursor.active.set(i())}
                onPress={() => open(project())}
              />
            )}
          </Each>
          <If when={!matches().length}>
            <NoResults>No projects match.</NoResults>
          </If>
        </View>
      </Scroll>
      <View class="p-1.5 border-t border-line">
        <If when={fresh && nav.app.chat() && !isStandalone(nav.app.chat()!.project)}>
          <Item id="new-worktree" icon="fork" name="新建工作树" path={nav.app.chat()?.project.path}
            onPress={() => nav.worktrees(nav.app.chat()!.project, true)} />
        </If>
        <Item
          id="browse-project"
          icon="dashed"
          name="Add project"
          onPress={() => nav.modal.set("folders")}
        />
      </View>
    </PickerDialog>
  );
}

function matchExcerpt(pattern: RegExp, raw: string, source: string, index?: number) {
  const text = index === undefined ? displayText(raw) : raw;
  if (!text) return;
  pattern.lastIndex = 0;
  const hit = pattern.exec(text);
  if (!hit) return;
  const at = hit.index;
  const end = at + hit[0].length;
  const before = Array.from(text.slice(Math.max(0, at - 24), at)).slice(-12).join("");
  return {
    source,
    target: index === undefined ? undefined : { index, start: at },
    before: (at > before.length ? "…" : "") + before.replace(/\s+/g, " "),
    hit: text.slice(at, end),
    after: text.slice(end, end + 96).replace(/[\uD800-\uDBFF]$/, "").replace(/\s+/g, " "),
  };
}

function contentMatch(chat: Chat, pattern: RegExp, read: ReturnType<typeof messageReader>, math: boolean, required: ReturnType<typeof requiredCharacters>) {
  const excerpt = (raw: string, source: string, index?: number) => matchExcerpt(pattern, raw, source, index);
  const draft = excerpt(chat.draft(), "Draft");
  if (draft) return draft;
  const queued = chat.queued();
  for (const item of queued) {
    const hit = excerpt(item.draft.text, "Draft");
    if (hit) return hit;
  }
  const reviews = chat.reviews();
  for (const review of queued.length ? [...reviews, ...queued.flatMap((q) => q.draft.reviews ?? [])] : reviews) {
    const hit = excerpt(review.comment, "Draft") ?? excerpt(review.location, "Reference");
    if (hit) return hit;
  }
  const quotes = chat.quotes();
  for (const quote of queued.length ? [...quotes, ...queued.flatMap((q) => q.draft.quotes ?? [])] : quotes) {
    const hit = excerpt(quote.comment, "Draft") ?? excerpt(quote.text, "Draft") ??
      (quote.source && excerpt(excerptLabel(quote.source, quote.text), "Reference"));
    if (hit) return hit;
  }
  for (const file of chat.files()) {
    const hit = excerpt(file, "Reference");
    if (hit) return hit;
  }
  for (const file of chat.attachments()) {
    const hit = excerpt(file.name, "Reference");
    if (hit) return hit;
  }
  const messages = chat.messages();
  for (let index = 0; index < messages.length; index++) {
    const message = messages[index];
    if (message.kind !== "user" && message.kind !== "reply") continue;
    for (const file of message.attachments ?? []) {
      const hit = excerpt(file.name, "附件");
      if (hit) return hit;
    }
    if (message.kind === "user") {
      for (const review of message.turn?.consumed.reviews ?? []) {
        const hit = excerpt(review.comment, "Message") ?? excerpt(review.location, "Reference");
        if (hit) return hit;
      }
    }
    const hit = excerpt(read(message, math, index === messages.length - 1 && chat.codex.busy(), required), "Message", index);
    if (hit) return hit;
  }
}

type HistoryHits = Map<string, NonNullable<ReturnType<typeof contentMatch>>>;

function searchSessions(chats: Chat[], query: string, read: ReturnType<typeof messageReader>, math: boolean) {
  type Result = { order: number; chat: Chat; title: string; path: string; snippet?: ReturnType<typeof contentMatch> };
  const term = query.trim().toLowerCase();
  const pattern = literal(query.trim());
  const required = requiredCharacters(query);
  const first: Result[] = [], rest: Result[] = [];
  const missing = new Map<string, Result>();
  for (const [index, chat] of chats.entries()) {
    const title = sessionTitle(chat);
    const solo = isStandalone(chat.project);
    const path = solo ? "No project" : displayText(chat.project.path);
    const start = term ? title.toLowerCase().indexOf(term) : 0;
    const visible = start >= 0 || path.toLowerCase().includes(term) ||
      (!solo && chat.project.name.toLowerCase().includes(term));
    const snippet = term ? contentMatch(chat, pattern, read, math, required) : undefined;
    const row = { chat, title, path, snippet, order: start === 0 ? index : chats.length + index };
    if (visible || snippet) (start === 0 ? first : rest).push(row);
    else missing.set(chat.id, row);
  }
  return { visible: first.concat(rest), missing };
}

function Search(p: { nav: Navigation; height: number }) {
  const { nav } = p;
  const query = signal("");
  const read = messageReader();
  const older = signal<HistoryHits>(new Map());
  const local = computed(() => searchSessions(nav.history(), query(), read, nav.app.device.values().mathRendering));
  const matches = computed(() => {
    const { visible, missing } = local();
    const hits = older();
    if (!hits.size) return visible;
    const result = visible.map((row) => {
      const snippet = row.snippet ? undefined : hits.get(row.chat.id);
      return snippet ? { ...row, snippet } : row;
    });
    for (const [id, snippet] of hits) {
      const row = missing.get(id);
      if (row) result.push({ ...row, snippet });
    }
    return result.length === visible.length ? result : result.sort((a, b) => a.order - b.order);
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;
  let pending: Promise<void> | undefined;
  cleanup(() => {
    generation++;
    if (timer !== undefined) clearTimeout(timer);
  });
  async function scan(ticket: number) {
    const term = query().trim();
    const pattern = literal(term);
    const required = requiredCharacters(term);
    const chats = new Map<string, Chat>();
    const hits: HistoryHits = new Map();
    type Range = [string, number, number];
    type Hit = [string, number, string, boolean, ["file" | "reference" | "review" | "user" | "reply", string, string][]];
    const ranges: Range[] = [];
    for (const chat of nav.history()) {
      const before = chat.log.before();
      if (before) {
        chats.set(chat.id, chat);
        ranges.push([chat.id, 0, before]);
      }
    }
    try {
      while (ranges.length && ticket === generation) {
        const candidates: Hit[] = JSON.parse(await nav.app.searchHistory(term, ranges.splice(0, 256)));
        if (ticket !== generation) return;
        const previous = hits.size;
        const resume = new Map<string, number>();
        for (const [id, index, binding, manual, items] of candidates) {
          if (hits.has(id)) continue;
          const chat = chats.get(id)!;
          const source = chat.log.bindings.find((b) => b.id === binding);
          for (const [kind, text, nativeId] of items) {
            if (kind === "reply" && source?.harness === "opencode" &&
              (manual || nav.app.hiddenSummary(nativeId, source.threadId))) continue;
            const message = kind === "user" || kind === "reply";
            const raw = message ? read({ kind, text }, nav.app.device.values().mathRendering, false, required) : text;
            const label = kind === "file" ? "附件" : kind === "reference" ? "Reference" : "Message";
            const hit = matchExcerpt(pattern, raw, label, message ? -1 : undefined);
            if (hit) {
              hits.set(id, hit);
              break;
            }
          }
          resume.set(id, index + 1);
        }
        for (const [id, start] of resume) {
          const end = chats.get(id)!.log.before();
          if (!hits.has(id) && start < end) ranges.push([id, start, end]);
        }
        if (hits.size !== previous) older.set(new Map(hits));
      }
    } catch {
      if (ticket === generation) nav.app.error.set("无法搜索较早的消息，请重试。");
    }
  }
  function searchHistory(value: string) {
    generation++;
    older.set(new Map());
    pending = undefined;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    if (value.trim() && nav.history().some((c) => c.log.before())) {
      timer = setTimeout(() => {
        timer = undefined;
        pending = scan(generation);
      }, 150);
    }
  }
  const active = signal(0);
  let results: ListRef;
  let top = 0;
  const rowHeight = 48;
  const height = 352;
  const scrollable = () => matches().length * rowHeight + 12 > height;
  function move(delta: number) {
    const index = step(active(), matches().length, delta);
    active.set(index);
    if (index < 0 || !scrollable()) return;
    const y = 6 + index * rowHeight;
    if (y < top || y + rowHeight > top + height) {
      results.scrollToIndex({ index, viewPosition: y < top ? 0 : 1, animated: false });
    }
  }
  async function submit(index = active()) {
    const ticket = generation;
    if (!matches()[index]) {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
        pending = scan(ticket);
      }
      if (pending) await pending;
    }
    const result = matches()[index];
    if (ticket !== generation || !result) return;
    let target = result.snippet?.target;
    const term = query().trim();
    if (result.snippet && older().get(result.chat.id) === result.snippet) {
      if (!await nav.app.loadEarlier(result.chat, true) || ticket !== generation) return;
      target = contentMatch(result.chat, literal(term), read, nav.app.device.values().mathRendering, requiredCharacters(term))?.target;
    }
    nav.select(result.chat);
    if (target && nav.app.chat() === result.chat && !nav.modal()) nav.locate?.(term, target);
  }
  menuKeys(() => true, move);
  keymap.bind("escape", nav.close, { when: "always", overFocused: true });
  const resultRow = (result: () => ReturnType<typeof searchSessions>["visible"][number], i: () => number) => (
    <Button
      class={row + " h-12 px-2 gap-2"}
      tooltip={<Tooltip>{result().title + "\n" + result().path}</Tooltip>}
      accessibilityLabel={result().title}
      accessibilityDescription={result().path}
      selected={active() === i()}
      selectedStyle={{ backgroundColor: tc("#FFFFFF16") }}
      onMouseEnter={() => active.set(i())}
      onPress={() => submit(i())}
    >
      <View class="flex-1 gap-0.5">
        <View class="flex-row items-center gap-2">
          <Label literal flex middle weight={result().chat === nav.app.chat() ? 500 : 400}>
            {result().title}
          </Label>
          <If when={result().snippet}>
            <View class="max-w-[44%]">
              <Label literal middle size={12} color={muted}>{result().path}</Label>
            </View>
          </If>
        </View>
        <If when={result().snippet} else={<Label literal middle size={12} color={muted}>{result().path}</Label>}>
          {(s) => (
            <Text style={{ fontFamily: font.regular, fontSize: 12, color: foreground("#929292"), numberOfLines: 1, textOverflow: "ellipsis" }}>
              {t(s().source) + " · " + s().before}
              <Text style={{ color: foreground("#ACC3FC"), fontWeight: 500 }}>{s().hit}</Text>
              {s().after}
            </Text>
          )}
        </If>
      </View>
      <If when={result().chat === nav.app.chat()}>
        <Icon name="check" size={14} color={tc("#EDEDED")} />
      </If>
    </Button>
  );
  return (
    <PickerDialog title="Search sessions" height={p.height} close={nav.close}>
      <View class={pickerHeader}>
        <View class="flex-1">
          <Find
            id="session-search"
            placeholder="Search projects, conversations or drafts"
            value={query()}
            set={(v) => {
              if (scrollable()) results.scrollToOffset({ offset: 0, animated: false });
              top = 0;
              searchHistory(v);
              query.set(v);
              active.set(0);
            }}
            submit={() => submit()}
          />
        </View>
        <Action label="Close search" icon="close" onPress={nav.close} />
      </View>
      <If when={scrollable()} else={
        <View testID="session-results" class="p-1.5">
          <Each of={matches()} key="index">{resultRow}</Each>
          <If when={!matches().length}>
            <NoResults>No matching sessions</NoResults>
          </If>
        </View>
      }>
        <List
          testID="session-results"
          ref={(node) => (results = node)}
          each={matches()}
          keyExtractor={(result) => result.chat.id}
          estimatedItemSize={rowHeight}
          style={{ height }}
          contentClass="p-1.5"
          onScroll={({ offset }) => { top = offset.y; }}
        >
          {resultRow}
        </List>
      </If>
    </PickerDialog>
  );
}

export function Dialogs(p: { nav: Navigation; height: number; width: number }) {
  const { nav } = p;
  const move = () => {
    const current = nav.modal();
    return typeof current === "object" && "move" in current ? current : undefined;
  };
  const rewind = () => {
    const current = nav.modal();
    return typeof current === "object" && "rewind" in current ? current : undefined;
  };
  const rename = () => {
    const current = nav.modal();
    if (typeof current === "object" && ("rewind" in current || "move" in current)) return;
    if (typeof current === "object" && "accept" in current) return current;
    return typeof current === "object"
      ? {
          title: "Rename session",
          action: "Rename",
          field: "Session title",
          value: current.title(),
          accept: (title: string) => nav.app.rename(current, title),
        }
      : undefined;
  };
  return (
    <>
      <If when={nav.modal() === "worktrees" ? nav.treeSource() : undefined}>
        {(source) => <WorktreeDialog app={nav.app} project={source().project} create={source().create}
          close={nav.close} opened={nav.openedTree} height={p.height} />}
      </If>
      <If when={nav.modal() === "folders"}>
        <FolderBrowser
          height={p.height}
          initial="~"
          folders={nav.app.folders}
          add={nav.addFolder}
          error={nav.app.error()}
          close={nav.close}
        />
      </If>
      <If when={nav.modal() === "projects" || nav.modal() === "new"}>
        <Projects nav={nav} height={p.height} />
      </If>
      <If when={nav.modal() === "search"}>
        <Search nav={nav} height={p.height} />
      </If>
      <If when={nav.modal() === "inbox"}>
        <SessionInbox nav={nav} height={p.height} />
      </If>
      <If when={nav.modal() === "settings" || nav.modal() === "projectSettings"}>
        <Settings nav={nav} width={p.width} height={p.height} />
      </If>
      <If when={nav.modal() === "usage" || nav.modal() === "limits"}>
        <UsageDialog limits={nav.modal() === "limits"} app={nav.app} width={p.width} height={p.height} close={nav.close} />
      </If>
      <If when={rewind()}>{(target) => <RewindDialog app={nav.app} target={target()} close={nav.close} />}</If>
      <If when={move()}>{(target) => <MoveSessionDialog nav={nav} target={target()} height={p.height} />}</If>
      <If when={rename()}>{(prompt) => <Confirm close={nav.close} prompt={prompt()} />}</If>
      <If when={nav.logoTarget()}>
        {(project) => (
          <ProjectLogoPickerDialog
            app={nav.app}
            project={project()}
            height={p.height}
            pickExternal={() => nav.chooseProjectLogo(project())}
            close={nav.closeLogoPicker}
          />
        )}
      </If>
    </>
  );
}
