import { computed, keymap, platform, Scroll, signal, type Signal, View } from "nsh";
import { Button, Dialog, Input } from "nsh/base";
import { Tooltip } from "../../ui";
import { Action, Choices, Icon, Label, muted, row, t, tones } from "../controls";
import type { Harness, Project } from "../contracts";
import { isStandalone, type Chat, type Daily } from "../daily";
import { menuCursor, ranked } from "../menu";
import { Body, Confirm, field, Find, Item, NoResults, Pill, Popup } from "../overlays";
import { FolderBrowser, PickerDialog, pickerHeader } from "./Folders";

const filters = ["All", "Running", "Pending", "Needs review", "Failed", "Drafts"] as const;
type SessionFilter = typeof filters[number] | "Codex" | "OpenCode";

function matchesFilter(c: Chat, filter: SessionFilter) {
  switch (filter) {
    case "All": return true;
    case "Drafts": return hasDraft(c);
    case "Codex": return c.codex.harness() === "codex";
    case "OpenCode": return c.codex.harness() === "opencode";
    default: return status(c)?.label === filter;
  }
}

export function navigation(app: Daily, resume: () => void) {
  const modal = signal<"folders" | "projects" | "search" | "settings" | Chat | undefined>();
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
      class={row + " h-[34px] pr-2 gap-2 " + (isStandalone(chat.project) ? "pl-2.5" : "pl-[33px]")}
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
          <Label size={11.5} color="#929292" literal>
            {hasDraft(chat) ? t("Draft") : timestamp(chat.updated())}
          </Label>
        }
      >
        {(s) => (
          <View class="flex-row items-center gap-1">
            <Icon name={s().icon} color={s().color} size={13} />
            <Label color={s().color} size={11}>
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
    <View class="mb-[17px]">
      <View class="flex-row items-center">
        <Button
          class={row + " flex-1 h-[33px] pl-[9px] gap-2"}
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
            <Label color={tones().waiting} size={11}>
              {t("{n} pending").replace("{n}", String(pending()))}
            </Label>
          </If>
        </Button>
        <Action
          icon="plus"
          label={t("New session in {project}").replace("{project}", () => project.path)}
          onPress={() => nav.create(project)}
          disabled={nav.creating()}
        />
      </View>
      <If when={duplicate()}>
        <View class="pl-[33px] pr-2 mb-1" tooltip={<Tooltip>{project.path}</Tooltip>}>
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

function SidebarTools(p: { nav: Navigation }) {
  const { nav } = p;
  const { app } = nav;
  const saving = signal(false);
  async function save() {
    if (saving()) return;
    saving.set(true);
    try {
      await app.flush();
    } finally {
      saving.set(false);
    }
  }
  const stats = () => (["Codex", "OpenCode"] as const).map((provider) => ({
    title: provider + " · " + nav.history().filter((c) => matchesFilter(c, provider)).length,
    icon: provider === "Codex" ? "codex" as const : "opencode" as const,
    selected: nav.filter() === provider,
    run: () => nav.filter.set(nav.filter() === provider ? "All" : provider),
  }));
  return (
    <View class="flex-row items-center h-8 gap-2" testID="sidebar-tools">
      <Action
        label="Settings"
        icon="settings"
        disabled={!app.ready()}
        onPress={() => nav.modal.set("settings")}
      />
      <Action
        label="切换项目"
        icon="branch"
        disabled={!app.ready() || nav.creating()}
        onPress={nav.chooseProject}
      />
      <Action
        label="执行中的会话"
        icon="activity"
        selected={nav.filter() === "Running"}
        onPress={() => nav.filter.set(nav.filter() === "Running" ? "All" : "Running")}
      />
      <Choices above label="会话统计" hint="按提供商查看会话" class="size-7 justify-center" options={stats()}>
        <Icon name="stats" />
      </Choices>
      <View class="flex-1" />
      <Button
        accessibilityLabel="保存本地记录"
        tooltip={<Tooltip>{app.unsaved() || "保存本地记录"}</Tooltip>}
        class="size-8 items-center justify-center rounded-full bg-[#161616] hover:bg-[#242424]"
        disabled={!app.ready() || saving()}
        onPress={save}
      >
        <Icon name="sync" color="#EDEDED" />
        <If when={app.ready() && !saving()}>
          <View class="absolute right-0.5 bottom-0.5 size-3 rounded-full items-center justify-center bg-[#161616]">
            <If when={!app.unsaved()} else={<Icon name="info" size={11} color={tones().error} />}>
              <View class="size-2.5 rounded-full items-center justify-center bg-[#EDEDED]">
                <Icon name="check" size={8} color="#171717" />
              </View>
            </If>
          </View>
        </If>
      </Button>
    </View>
  );
}

export function Sidebar(p: { nav: Navigation; toggleLeft: () => void }) {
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
      <View
        class="h-[44px] mb-4 flex-row items-center"
        desktop={{ windowDrag: true }}
        style={{ paddingLeft: platform.os === "macos" ? 80 : 9 }}
      >
        <Label weight={600} size={15}>
          Kavo
        </Label>
        <View class="flex-1" />
        <Action label="Toggle left sidebar" icon="tree" onPress={p.toggleLeft} />
      </View>
      <View class="flex-row items-center h-8" testID="session-toolbar">
        <Button
          class={row + " flex-1 h-8 px-1.5 gap-2"}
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
          onPress={() => nav.create()}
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
          class={row + " h-[33px] pl-2.5 pr-1.5 gap-2"}
          testID="new-standalone"
          accessibilityLabel={t("New standalone chat")}
          disabled={!app.ready() || nav.creating()}
          onPress={nav.standalone}
        >
          <Label flex size={12} color="#929292">
            Standalone chats
          </Label>
          <Label literal color="#929292" size={12}>
            {keymap.label("mod+alt+n")}
          </Label>
          <Icon name="plus" />
        </Button>
        <Each of={independent()}>{(c) => <SessionRow nav={nav} chat={c()} />}</Each>
        <View class="flex-row items-center mt-3 h-[33px] pl-2.5">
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
      <SidebarTools nav={nav} />
    </View>
  );
}

function WorkspaceSummary(p: { nav: Navigation; chat: Chat; toggleRight: () => void }) {
  const { nav } = p;
  const open = signal(false);
  const project = () => p.chat.project;
  function choose(action: () => void) {
    open.set(false);
    action();
  }
  return (
    <Popup
      label="工作区概览"
      end
      width={280}
      offset={10}
      class="size-7 justify-center"
      open={open()}
      change={open.set}
      trigger={<View tooltip={<Tooltip>工作区概览</Tooltip>}><Icon name="summary" /></View>}
    >
      <View testID="workspace-summary" class="p-1">
        <Button
          class={row + " h-8 px-2.5 gap-2.5"}
          accessibilityLabel={t("Toggle right sidebar")}
          tooltip={<Tooltip>{project().path}</Tooltip>}
          onPress={() => choose(p.toggleRight)}
        >
          <Icon name="laptop" />
          <Label flex middle literal color={muted}>
            {"本机 · " + (isStandalone(project()) ? "独立工作区" : project().name)}
          </Label>
          <Icon name="folder" />
        </Button>
        <If when={nav.app.projects().length} else={
          <Button class={row + " h-8 px-2.5 gap-2.5"} onPress={() => choose(nav.standalone)}>
            <Icon name="compose" />
            <Label>New standalone chat</Label>
          </Button>
        }>
          <Button class={row + " h-8 px-2.5 gap-2.5"} onPress={() => choose(nav.chooseProject)}>
            <Icon name="finder" />
            <Label flex>切换项目</Label>
            <Icon name="down" size={14} />
          </Button>
        </If>
        <Button
          class={row + " h-8 px-2.5 gap-2.5"}
          testID="summary-add-project"
          onPress={() => choose(nav.add)}
        >
          <Icon name="plus" />
          <Label>Add project</Label>
        </Button>
      </View>
    </Popup>
  );
}

export function Header(p: {
  nav: Navigation;
  left: boolean;
  short: boolean;
  toggleLeft: () => void;
  toggleRight: () => void;
}) {
  const { nav } = p;
  const app = nav.app;
  const width = signal(1000);
  const height = () => (p.short || !app.chat()?.messages().length ? 48 : 66);
  const besideWindowControls = () => !p.left && platform.os === "macos";
  return (
    <View
      class="flex-row items-center pr-[14px] gap-1"
      style={{
        paddingLeft: besideWindowControls() ? 80 : 20,
        paddingBottom: besideWindowControls() ? height() - 28 : 0,
        height: height(),
      }}
      onLayout={(e) => width.set(e.bounds.size.width)}
      desktop={{ windowDrag: true }}
    >
      <If when={!p.left}>
        <Action label="Toggle left sidebar" icon="tree" onPress={p.toggleLeft} />
        <If when={app.chat()}>
          <Action
            label="New session"
            icon="compose"
            onPress={() => nav.create()}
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
      </If>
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
              <If
                when={
                  !isStandalone(chat().project) ||
                  chat().messages().length ||
                  chat().title() !== "新建会话"
                }
              >
                <View
                  class="shrink"
                  testID="chat-title"
                  tooltip={<Tooltip>{sessionTitle(chat())}</Tooltip>}
                >
                  <Label literal weight={500} size={13.5}>
                    {sessionTitle(chat())}
                  </Label>
                </View>
              </If>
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
            <WorkspaceSummary nav={nav} chat={chat()} toggleRight={p.toggleRight} />
            <Choices
              end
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
              <Icon name="bottomPanel" />
            </Choices>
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
  const query = signal("");
  const matches = computed(() =>
    ranked(nav.app.projects(), query(), (project) => project.name + "\n" + project.path),
  );
  function open(project: Project) {
    const current = nav.app.chat();
    if (current?.project.id === project.id) return nav.close();
    const target = nav.app.sessions().find((c) => c.project.id === project.id);
    if (target) return nav.select(target);
    nav.modal.set(undefined);
    void nav.create(project);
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
    true,
    48,
  );
  keymap.bind("escape", nav.close, { when: "always", overFocused: true });
  return (
    <PickerDialog title="Choose project" height={p.height} close={nav.close}>
      <View class={pickerHeader}>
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
      <Scroll class="max-h-[312px]" ref={cursor.ref}>
        <View class="p-1.5">
          <Each of={matches()}>
            {(project, i) => (
              <Item
                id={"jump-project-" + project().path}
                name={project().name}
                literal
                path={project().path}
                icon="folder"
                active={cursor.active() === i()}
                selected={project().id === nav.app.chat()?.project.id}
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

function Search(p: { nav: Navigation; height: number }) {
  const { nav } = p;
  const query = signal("");
  const matches = computed(() =>
    ranked(nav.history(), query(), (c) =>
      [
        sessionTitle(c),
        isStandalone(c.project) ? t("Standalone chats") : c.project.name + "\n" + c.project.path,
        c.draft(),
        ...c.files(),
        ...c.messages().flatMap((m) => (m.kind === "user" || m.kind === "reply" ? [m.text] : [])),
      ].join("\n"),
    ),
  );
  const cursor = menuCursor(
    () => true,
    () => matches().length,
    () => 0,
    (i) => nav.select(matches()[i]),
    true,
    48,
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
      <Scroll class="max-h-[352px]" ref={cursor.ref}>
        <View class="p-1.5">
          <Each of={matches()}>
            {(c, i) => (
              <Item
                name={sessionTitle(c())}
                literal
                path={isStandalone(c().project) ? t("Standalone chats") : c().project.path}
                active={cursor.active() === i()}
                selected={c() === nav.app.chat()}
                onHover={() => cursor.active.set(i())}
                onPress={() => nav.select(c())}
              />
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
        <Icon name={harness} size={17} />
        <Label size={14} weight={500} literal>{name}</Label>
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
      class="m-auto w-[476px] max-w-[94%] max-h-[94%] rounded-[14px] border border-[#FFFFFF24] bg-[#1E1E1E] p-5 gap-2.5"
    >
      <Label size={16} weight={500}>
        Settings
      </Label>
      <Label color={muted}>Providers</Label>
      <Provider app={nav.app} harness="codex" command={codex} focus={focus === "codex"} apply={apply} />
      <Provider app={nav.app} harness="opencode" command={opencode} focus={focus === "opencode"} apply={apply} />
      <Body>填写默认命令或 CLI 绝对路径。请在对应 CLI 中登录后刷新模型。已绑定的会话继续使用原路径。</Body>
      <Scroll class="shrink pt-2 border-t border-[#FFFFFF14]">
        <Each of={shortcuts}>
          {(shortcut) => (
            <View class="flex-row items-center h-[26px]">
              <Label flex color="#C7C7C7">
                {shortcut()[0]}
              </Label>
              <Label literal color={muted} size={12}>
                {keymap.label(shortcut()[1])}
              </Label>
            </View>
          )}
        </Each>
      </Scroll>
      <View class="flex-row gap-2 justify-end mt-1">
        <Pill label="Cancel" onPress={nav.close} />
        <Pill id="confirm" label="Apply" primary onPress={apply} />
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
      <If when={nav.modal() === "projects"}>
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
