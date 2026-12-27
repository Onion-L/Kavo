import { computed, keymap, platform, Scroll, signal, type AnimatedNode, type Signal, Text, View } from "nsh";
import { Button, Dialog, Input } from "nsh/base";
import { Tooltip } from "../../ui";
import { Action, Choices, font, Icon, Label, muted, row, t, tones } from "../controls";
import type { Harness, Project } from "../contracts";
import { isStandalone, type Chat, type Daily } from "../daily";
import { menuCursor, ranked } from "../menu";
import { pressClass, pressTransition } from "../motion";
import { Body, Confirm, field, Find, Item, NoResults, Pill } from "../overlays";
import { FolderBrowser, PickerDialog, pickerHeader } from "./Folders";
import { panelHeader, titleBarHeight } from "./layout";

const filters = ["All", "Running", "Pending", "Needs review", "Failed", "Drafts"] as const;
type SessionFilter = (typeof filters)[number];

function matchesFilter(c: Chat, filter: SessionFilter) {
  if (filter === "All") return true;
  if (filter === "Drafts") return hasDraft(c);
  return status(c)?.label === filter;
}

export function navigation(app: Daily, resume: () => void) {
  const modal = signal<"folders" | "projects" | "new" | "search" | "settings" | Chat | undefined>();
  const creating = signal(false);
  const configuring = signal<Harness>();
  function configure(h: Harness) {
    if (!app.ready() || creating() || modal()) return;
    configuring.set(h);
    modal.set("settings");
  }
  const collapsed = signal<string[]>([]);
  const history = computed(() =>
    app.sessions().filter((c) => !isStandalone(c.project) || hasContent(c)),
  );
  const filter = signal<SessionFilter>("All");
  const visible = computed(() => {
    const selected = filter();
    return selected === "All" ? history() : history().filter((c) => matchesFilter(c, selected));
  });
  const waiting = computed(() => app.sessions().filter((c) => c.codex.approvals().length));
  const pending = () => waiting().filter((c) => c !== app.chat());
  function close() {
    modal.set(undefined);
    configuring.set(undefined);
    resume();
  }
  function reveal(project: Project) {
    collapsed.update((list) => list.filter((id) => id !== project.id));
  }
  function select(c: Chat) {
    if (creating()) return;
    if (!matchesFilter(c, filter())) filter.set("All");
    reveal(c.project);
    app.select(c);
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
    if (creating() || !app.ready() || modal() !== (fromFolders ? "folders" : undefined))
      return false;
    creating.set(true);
    try {
      const ok = await action();
      const current = app.chat();
      if (ok && current) {
        filter.set("All");
        if (!isStandalone(current.project)) reveal(current.project);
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
  return {
    app,
    modal,
    creating,
    configure,
    configuring,
    collapsed,
    filter,
    visible,
    history,
    pending,
    close,
    select,
    add,
    addFolder,
    chooseProject,
    newSession,
    standalone,
    create,
  };
}
type Navigation = ReturnType<typeof navigation>;

function ProjectIcon(p: { project: Project }) {
  const colors = [
    ["#3B364D", "#D1C2FF"],
    ["#273947", "#BAD8FA"],
    ["#463222", "#F4CFAD"],
  ];
  const palette = () =>
    colors[Array.from(p.project.path).reduce((n, c) => n + c.charCodeAt(0), 0) % colors.length];
  return (
    <View
      class="size-[17px] rounded-[5px] items-center justify-center"
      style={{ backgroundColor: palette()[0] }}
    >
      <Label literal color={palette()[1]} size={11} weight={600}>
        {Array.from(p.project.name)[0]?.toUpperCase()}
      </Label>
    </View>
  );
}

function sessionTitle(c: Chat) {
  if (c.title() !== "新建会话" || c.messages().length) return c.title();
  const draft = c.draft().trim().replace(/\s+/g, " ") || c.files()[0];
  return draft ? Array.from(draft).slice(0, 36).join("") : c.title();
}

function hasDraft(c: Chat) {
  return !!(c.draft().trim() || c.files().length);
}

function hasContent(c: Chat) {
  return c.title() !== "新建会话" || !!c.messages().length || hasDraft(c);
}

function timestamp(ms: number) {
  const date = new Date(ms);
  if (date.toDateString() !== new Date().toDateString())
    return date.getMonth() + 1 + "/" + date.getDate();
  const two = (n: number) => String(n).padStart(2, "0");
  return two(date.getHours()) + ":" + two(date.getMinutes());
}

function status(c: Chat) {
  if (c.codex.approvals().length)
    return { icon: "shield", color: tones().waiting, label: "Pending" } as const;
  if (c.codex.needsReview())
    return { icon: "eye", color: tones().waiting, label: "Needs review" } as const;
  if (c.busy()) return { icon: "refresh", color: "#ACC3FC", label: "Running" } as const;
  if (c.error() || c.modelError() || c.messages().at(-1)?.kind === "error")
    return { icon: "info", color: tones().error, label: "Failed" } as const;
}

function SessionRow(p: { nav: Navigation; chat: Chat }) {
  const { nav, chat } = p;
  return (
    <Button
      class={row + " h-[34px] pr-2.5 gap-2 " + (isStandalone(chat.project) ? "pl-2.5" : "pl-[34px]")}
      testID={"session-" + chat.id}
      tooltip={<Tooltip>{sessionTitle(chat)}</Tooltip>}
      accessibilityLabel={sessionTitle(chat)}
      selected={nav.app.chat() === chat}
      selectedStyle={{ backgroundColor: "#222222" }}
      onPress={() => nav.select(chat)}
    >
      <Label literal flex color={nav.app.chat() === chat ? "#F5F5F5" : "#AAAAAA"}>
        {sessionTitle(chat)}
      </Label>
      <If
        when={status(chat)}
        else={
          <Text style={{ fontFamily: font.regular, fontVariant: ["tabular-nums"], fontSize: 12, color: "#929292" }}>
            {hasDraft(chat) ? t("Draft") : timestamp(chat.updated())}
          </Text>
        }
      >
        {(s) => (
          <View class="flex-row items-center gap-1">
            <Icon name={s().icon} color={s().color} size={13} />
            <Label color={s().color} size={12}>
              {s().label}
            </Label>
          </View>
        )}
      </If>
    </Button>
  );
}

function ProjectGroup(p: { nav: Navigation; project: Project }) {
  const { nav, project } = p;
  const newLabel = t("New session in {project}").replace("{project}", () => project.path);
  const collapsed = () => nav.collapsed().includes(project.id);
  const chats = computed(() => nav.visible().filter((c) => c.project.id === project.id));
  const pending = () => chats().filter((c) => c.codex.approvals().length).length;
  const duplicate = () =>
    nav.app.projects().some((other) => other.id !== project.id && other.name === project.name);
  function toggle() {
    nav.collapsed.update((list) =>
      collapsed() ? list.filter((id) => id !== project.id) : [...list, project.id],
    );
  }
  return (
    <View class="mb-3">
      <View
        class={row + " group h-[34px] focus-within:bg-[#FFFFFF0E]"}
        testID={"project-row-" + project.path}
      >
        <Button
          class="flex-1 flex-row items-center h-full pl-[9px] pr-[34px] gap-2"
          accessibilityState={{ expanded: !collapsed() }}
          testID={"project-" + project.path}
          accessibilityLabel={project.path}
          tooltip={<Tooltip>{project.path}</Tooltip>}
          onPress={toggle}
        >
          <ProjectIcon project={project} />
          <View class="shrink">
            <Label literal middle weight={500} color="#B2B2B2">
              {project.name}
            </Label>
          </View>
          <Icon name={collapsed() ? "right" : "down"} size={12} />
          <If when={collapsed() && pending()}>
            <Label color={tones().waiting} size={12}>
              {t("{n} pending").replace("{n}", String(pending()))}
            </Label>
          </If>
        </Button>
        <Button
          class={
            "absolute right-1 top-1 size-[26px] items-center justify-center rounded-md " +
            "opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto " +
            "focus-visible:opacity-100 hover:bg-[#FFFFFF14] " +
            pressClass
          }
          style={pressTransition}
          accessibilityLabel={newLabel}
          tooltip={<Tooltip>{newLabel}</Tooltip>}
          onPress={() => nav.create(project)}
          disabled={nav.creating()}
        >
          <Icon name="plus" size={15} />
        </Button>
      </View>
      <If when={duplicate()}>
        <View class="pl-[34px] pr-2.5 mb-1" tooltip={<Tooltip>{project.path}</Tooltip>}>
          <Label color={muted} size={12} literal middle>
            {project.path}
          </Label>
        </View>
      </If>
      <If when={!collapsed()}>
        <Each of={chats()}>{(c) => <SessionRow nav={nav} chat={c()} />}</Each>
      </If>
    </View>
  );
}

export function Sidebar(p: { nav: Navigation }) {
  const { nav } = p;
  const app = nav.app;
  const independent = computed(() => nav.visible().filter((c) => isStandalone(c.project)));
  const projects = computed(() => {
    if (nav.filter() === "All") return app.projects();
    const ids = new Set(nav.visible().map((c) => c.project.id));
    return app.projects().filter((project) => ids.has(project.id));
  });
  return (
    <View class="flex-1 px-[11px] pb-2 bg-[#0A0A0A]" testID="sidebar">
      <View desktop={{ windowDrag: true }} style={{ height: titleBarHeight }} />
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
        <Choices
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
          <Icon name="filter" color={nav.filter() === "All" ? muted : "#EEEEEE"} />
        </Choices>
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
        <Button
          class={row + " group h-[34px] pl-2.5 pr-1.5 gap-2"}
          testID="new-standalone"
          accessibilityLabel={t("New standalone chat")}
          disabled={!app.ready() || nav.creating()}
          onPress={nav.standalone}
        >
          <Label flex size={12} color="#929292">
            Standalone chats
          </Label>
          <View class="flex-row items-center gap-2 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100">
            <Label literal color="#929292" size={12}>
              {keymap.label("mod+alt+n")}
            </Label>
            <Icon name="plus" />
          </View>
        </Button>
        <Each of={independent()}>{(c) => <SessionRow nav={nav} chat={c()} />}</Each>
        <View class="flex-row items-center mt-3 h-[34px] pl-2.5">
          <Label flex size={12} color="#929292">
            Projects
          </Label>
          <Action
            label="Add project"
            icon="dashed"
            disabled={!app.ready() || nav.creating()}
            onPress={nav.add}
          />
        </View>
        <Each of={projects()}>
          {(project) => <ProjectGroup nav={nav} project={project()} />}
        </Each>
      </Scroll>
      <View class="flex-row items-center h-8 pl-1" testID="sidebar-tools">
        <Action
          label="Settings"
          icon="settings"
          disabled={!app.ready()}
          onPress={() => nav.modal.set("settings")}
        />
      </View>
    </View>
  );
}

// Keep the hit target outside both moving panels, including the compact drawer.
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
  // Clear the wordmark before the edge passes, then reveal the collapsed actions.
  const brand = p.progress.interpolate({ inputRange: [0.72, 1], outputRange: [0, 1] });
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
          class="absolute left-[9px] top-[9px] w-[3px] h-[10px] bg-[#A1A1A1]"
          style={{ opacity: p.progress }}
        />
      </Button>
      <View
        class="absolute top-0 h-7 justify-center"
        accessibilityElementsHidden={!p.open}
        style={{ left: actionSlot + 4, opacity: brand, pointerEvents: "none" }}
      >
        <Label weight={600} size={15}>Kavo</Label>
      </View>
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
          </If>
        </View>
      </If>
    </View>
  );
}

export function Header(p: {
  nav: Navigation;
  left: boolean;
  short: boolean;
  toggleRight: () => void;
}) {
  const { nav } = p;
  const app = nav.app;
  const width = signal(1000);
  const height = () => (p.short || !app.chat()?.messages().length ? 48 : 66);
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
                  <ProjectIcon project={chat().project} />
                  <If when={width() > 580}>
                    <View class="shrink">
                      <Label literal middle color="#AAAAAA">
                        {chat().project.name}
                      </Label>
                    </View>
                  </If>
                </View>
                <Label color="#777777">/</Label>
              </If>
              <View class="shrink" testID="chat-title" tooltip={<Tooltip>{sessionTitle(chat())}</Tooltip>}>
                <Label literal weight={500} size={13.5}>
                  {sessionTitle(chat())}
                </Label>
              </View>
              <Choices
                label="Session menu"
                hint={t("Session menu")}
                class="size-7 justify-center"
                options={[
                  ...(!p.left && !isStandalone(chat().project)
                    ? [{ title: t("New standalone chat"), icon: "compose" as const, run: nav.standalone }]
                    : []),
                  { title: t("Rename session"), icon: "pen", run: () => nav.modal.set(chat()) },
                  { title: t("Search sessions"), icon: "search", run: () => nav.modal.set("search") },
                  { title: t("Settings"), icon: "settings", run: () => nav.modal.set("settings") },
                ]}
              >
                <Icon name="down" size={14} />
              </Choices>
            </View>
            <If when={nav.pending().length}>
              <Button
                class={row + " h-7 gap-1 px-2"}
                testID="Pending approvals"
                onPress={() => nav.select(nav.pending()[0])}
              >
                <Icon name="shield" color={tones().waiting} />
                <Label color={tones().waiting} size={12}>
                  {t("{n} pending").replace("{n}", String(nav.pending().length))}
                </Label>
              </Button>
            </If>
            <Action
              label="Toggle right sidebar"
              icon="rightPanel"
              selected={app.right()}
              onPress={p.toggleRight}
            />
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
      project ? project.name + "\n" + project.path : t("No project") + "\n" + t("Standalone chats"),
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
                icon={project() ? "folder" : "compose"}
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
      <View class="p-1.5 border-t border-[#FFFFFF14]">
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

function contentMatch(chat: Chat, term: string) {
  function excerpt(text: string, source: string) {
    const at = text.toLowerCase().indexOf(term);
    if (at < 0) return;
    const end = at + term.length;
    const before = Array.from(text.slice(Math.max(0, at - 24), at)).slice(-12).join("");
    return {
      source,
      before: (at > before.length ? "…" : "") + before.replace(/\s+/g, " "),
      hit: text.slice(at, end),
      after: text.slice(end, end + 96).replace(/[\uD800-\uDBFF]$/, "").replace(/\s+/g, " "),
    };
  }
  const draft = excerpt(chat.draft(), "Draft");
  if (draft) return draft;
  for (const file of chat.files()) {
    const hit = excerpt(file, "Reference");
    if (hit) return hit;
  }
  for (const message of chat.messages()) {
    if (message.kind !== "user" && message.kind !== "reply") continue;
    const hit = excerpt(message.text, "Message");
    if (hit) return hit;
  }
}

// Keep the first matching field, with the same title-prefix priority as ranked().
function searchSessions(chats: Chat[], query: string) {
  type Result = { chat: Chat; title: string; path: string; snippet?: ReturnType<typeof contentMatch> };
  const term = query.trim().toLowerCase();
  const first: Result[] = [], rest: Result[] = [];
  for (const chat of chats) {
    const title = sessionTitle(chat);
    const solo = isStandalone(chat.project);
    const path = solo ? t("Standalone chats") : chat.project.path;
    const start = title.toLowerCase().indexOf(term);
    const visible = start >= 0 || path.toLowerCase().includes(term) ||
      (!solo && chat.project.name.toLowerCase().includes(term));
    const snippet = visible ? undefined : contentMatch(chat, term);
    if (visible || snippet) {
      (start === 0 ? first : rest).push({ chat, title, path, snippet });
    }
  }
  return [...first, ...rest];
}

function Search(p: { nav: Navigation; height: number }) {
  const { nav } = p;
  const query = signal("");
  const matches = computed(() => searchSessions(nav.history(), query()));
  const cursor = menuCursor(
    () => true,
    () => matches().length,
    () => 0,
    (i) => nav.select(matches()[i].chat),
  );
  keymap.bind("escape", nav.close, { when: "always", overFocused: true });
  return (
    <PickerDialog title="Search sessions" height={p.height} close={nav.close}>
      <View class={pickerHeader}>
        <View class="flex-1">
          <Find
            id="session-search"
            placeholder="Search projects, conversations or drafts"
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
      <Scroll testID="session-results" class="max-h-[352px]">
        <View class="p-1.5">
          <Each of={matches()} key="index">
            {(result, i) => (
              <Button
                ref={(node) => cursor.row(i(), node)}
                class={row + " h-12 px-2 gap-2"}
                tooltip={<Tooltip>{result().title + "\n" + result().path}</Tooltip>}
                accessibilityLabel={result().title}
                accessibilityDescription={result().path}
                selected={cursor.active() === i()}
                selectedStyle={{ backgroundColor: "#FFFFFF16" }}
                onMouseEnter={() => cursor.active.set(i())}
                onPress={() => nav.select(result().chat)}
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
                      <Text style={{ fontFamily: font.regular, fontSize: 12, color: muted, numberOfLines: 1, textOverflow: "ellipsis" }}>
                        {t(s().source) + " · " + s().before}
                        <Text style={{ color: "#ACC3FC", fontWeight: 500 }}>{s().hit}</Text>
                        {s().after}
                      </Text>
                    )}
                  </If>
                </View>
                <If when={result().chat === nav.app.chat()}>
                  <Icon name="check" size={14} color="#EDEDED" />
                </If>
              </Button>
            )}
          </Each>
          <If when={!matches().length}>
            <NoResults>No matching sessions</NoResults>
          </If>
        </View>
      </Scroll>
    </PickerDialog>
  );
}

function Provider(p: {
  app: Daily;
  harness: Harness;
  command: Signal<string>;
  focus: boolean;
  apply: () => void;
}) {
  const { app, harness, command } = p;
  const codex = harness === "codex";
  const name = codex ? "Codex" : "OpenCode";
  const target = app.chat;
  const models = () => {
    const c = target();
    return c && app.providerModels(c, harness);
  };
  const pinned = () => target()?.codex.harness() === harness && target()?.command;
  const updating = signal(false);
  const updated = signal(false);
  const changed = () => command().trim() !== app.providerCommand(harness)();
  const loading = () => updating() || models()?.loading();
  const disabled = () => !target() || loading() || changed() || target()?.busy();
  const status = () => {
    if (changed()) return "先应用 CLI 路径";
    if (loading()) return "正在更新…";
    if (models()?.stale()) return "更新失败";
    const count = models()?.choices().length;
    return count ? (updated() ? "已更新 · " : "") + count + " 个模型" : "尚未加载";
  };
  async function refresh() {
    const chat = target();
    if (!chat || disabled()) return;
    updating.set(true);
    updated.set(false);
    try {
      updated.set(!!(await app.loadProvider(chat, harness, true)));
    } finally {
      updating.set(false);
    }
  }
  return (
    <View class="gap-1.5">
      <View class="flex-row items-center gap-2">
        <View class="flex-row items-center gap-2 w-[108px]">
          <Icon name={harness} size={17} />
          <Label size={14} weight={500} literal>{name}</Label>
        </View>
        <Label flex size={12} color={muted}>{status()}</Label>
        <Pill
          id={codex ? "provider-refresh" : "opencode-refresh"}
          label={models()?.stale() ? "重新检测" : "刷新模型"}
          icon="refresh"
          disabled={disabled()}
          onPress={refresh}
        />
      </View>
      <Input
        testID={harness + "-command"}
        accessibilityLabel={name + " CLI 路径"}
        class={field}
        autoFocus={p.focus}
        selectTextOnFocus
        placeholder={harness}
        value={command()}
        onChange={(e) => command.set(e.value)}
        onSubmit={p.apply}
      />
      <If when={pinned()}>
        {(path) => <Label literal middle color={muted} size={12}>{"刷新当前会话绑定的 CLI · " + path()}</Label>}
      </If>
      <If when={!changed() && models()?.error()}>
        {(error) => (
          <Scroll class="max-h-10">
            <Body color={tones().error}>{error()}</Body>
          </Scroll>
        )}
      </If>
    </View>
  );
}

function Settings(p: { nav: Navigation }) {
  const { nav } = p;
  const sections = ["Providers", "Shortcuts"] as const;
  const section = signal<(typeof sections)[number]>("Providers");
  const codex = signal(nav.app.providerCommand("codex")());
  const opencode = signal(nav.app.providerCommand("opencode")());
  const focus = nav.configuring() ?? nav.app.chat()?.codex.harness() ?? "codex";
  const shortcuts = [
    ["Model", "alt+m"],
    ["Start new session", "mod+n"],
    ["New standalone chat", "mod+alt+n"],
    ["Search sessions", "mod+k"],
    ["Toggle left sidebar", "mod+b"],
    ["Toggle right sidebar", "mod+alt+b"],
    ["Insert line break", "shift+enter"],
  ];
  function apply() {
    nav.app.setCommand(codex(), "codex");
    nav.app.setCommand(opencode(), "opencode");
    nav.close();
  }
  keymap.bind("escape", nav.close, { when: "always", overFocused: true });
  return (
    <Dialog
      open
      animation="fade"
      accessibilityLabel={t("Settings")}
      backdropClass="bg-black/60"
      onOpenChange={(e) => {
        if (!e.open) nav.close();
      }}
      class="m-auto flex-row overflow-hidden w-[860px] max-w-[94%] h-[540px] max-h-[90%] rounded-2xl border border-[#FFFFFF16] bg-[#161616]"
    >
      <View class="w-[22%] bg-[#101010] border-r border-[#FFFFFF14] p-2 gap-1">
        <Each of={sections}>
          {(name) => (
            <Button
              testID={"settings-" + name()}
              class={row + " h-8 gap-2 px-2.5"}
              selected={section() === name()}
              selectedStyle={{ backgroundColor: "#222222" }}
              onPress={() => section.set(name())}
            >
              <Icon name={name() === "Providers" ? "cube" : "keyboard"} />
              <Label color={section() === name() ? "#EDEDED" : muted}>{name()}</Label>
            </Button>
          )}
        </Each>
      </View>
      <View class="flex-1 min-w-0">
        <View class="flex-row h-12 items-center gap-3 pl-6 pr-[18px] border-b border-[#FFFFFF14]">
          <Label color={muted}>Settings</Label>
          <Label color={muted}>/</Label>
          <Label flex weight={500}>{section()}</Label>
          <Action label="Close settings" icon="close" onPress={nav.close} />
        </View>
        <Scroll class="flex-1" style={{ display: section() === "Providers" ? "flex" : "none" }}>
          <View class="p-6 gap-5">
            <Provider app={nav.app} harness="codex" command={codex} focus={focus === "codex"} apply={apply} />
            <Provider app={nav.app} harness="opencode" command={opencode} focus={focus === "opencode"} apply={apply} />
            <Body>填写默认命令或 CLI 绝对路径。请在对应 CLI 中登录后刷新模型。已绑定的会话继续使用原路径。</Body>
          </View>
        </Scroll>
        <If when={section() === "Providers"}>
          <View class="flex-row items-center justify-end gap-2 px-6 h-16 border-t border-[#FFFFFF14]">
            <Pill label="Cancel" onPress={nav.close} />
            <Pill id="confirm" label="Apply" primary onPress={apply} />
          </View>
        </If>
        <If when={section() === "Shortcuts"}>
          <Scroll class="flex-1">
            <View class="px-6 py-3">
              <Each of={shortcuts}>
                {(shortcut) => (
                  <View class="flex-row items-center h-11 border-b border-[#FFFFFF10]">
                    <Label flex>{shortcut()[0]}</Label>
                    <Label literal color={muted} size={12}>{keymap.label(shortcut()[1])}</Label>
                  </View>
                )}
              </Each>
            </View>
          </Scroll>
        </If>
      </View>
    </Dialog>
  );
}

export function Dialogs(p: { nav: Navigation; height: number }) {
  const { nav } = p;
  const rename = () => {
    const current = nav.modal();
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
      <If when={nav.modal() === "settings"}>
        <Settings nav={nav} />
      </If>
      <If when={rename()}>{(prompt) => <Confirm close={nav.close} prompt={prompt()} />}</If>
    </>
  );
}
