import { Canvas, computed, keymap, Path2D, platform, Scroll, signal, View } from "nsh";
import { Button, Dialog, Input } from "nsh/base";
import { Tooltip } from "../../ui";
import { Action, Choices, Icon, Label, muted, row, t, tones } from "../controls";
import type { Project } from "../contracts";
import type { Chat, Daily } from "../daily";
import { menuCursor, ranked } from "../menu";
import { Body, Confirm, field, Find, Item, NoResults, Pill } from "../overlays";
import { FolderBrowser, PickerDialog, pickerHeader } from "./Folders";

export function navigation(app: Daily, resume: () => void) {
  const modal = signal<"folders" | "search" | "settings" | Chat | undefined>();
  const creating = signal(false);
  const collapsed = signal<string[]>([]);
  const waiting = computed(() => app.sessions().filter((c) => c.codex.approvals().length));
  const pending = () => waiting().filter((c) => c !== app.chat());
  function close() {
    modal.set(undefined);
    resume();
  }
  function reveal(project: Project) {
    collapsed.update((list) => list.filter((id) => id !== project.id));
  }
  function select(c: Chat) {
    reveal(c.project);
    app.select(c);
    close();
  }
  function add() {
    if (app.ready() && !modal()) modal.set("folders");
  }
  async function create(project = app.chat()?.project) {
    if (creating() || !app.ready() || modal()) return;
    if (!project) return add();
    creating.set(true);
    try {
      if (await app.create(project)) {
        reveal(project);
        resume();
      }
    } finally {
      creating.set(false);
    }
  }
  async function addFolder(path: string) {
    const added = await app.add(path);
    const current = app.chat();
    if (added && current) reveal(current.project);
    return added;
  }
  return { app, modal, creating, collapsed, pending, close, select, add, addFolder, create };
}
type Navigation = ReturnType<typeof navigation>;

function Brand() {
  return (
    <View class="flex-row items-center gap-1.5">
      <Canvas
        class="size-[22px]"
        draw={(ctx, size) => {
          ctx.scale(size.width / 24, size.height / 24);
          ctx.fillStyle = "#7ADBC3";
          ctx.fill(
            new Path2D("M2.5 3.5Q2.5 2 4 2H8V11L16 2H22L13 12 22 22H16L8 13V22H4Q2.5 22 2.5 20.5Z"),
          );
        }}
      />
      <Label weight={600} size={17}>
        Kavo
      </Label>
    </View>
  );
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
  if (c.busy()) return { icon: "refresh", color: "#7ADBC3", label: "Running" } as const;
  if (c.error() || c.modelError() || c.messages().at(-1)?.kind === "error")
    return { icon: "info", color: tones().error, label: "Failed" } as const;
}

function SessionRow(p: { nav: Navigation; chat: Chat }) {
  const { nav, chat } = p;
  return (
    <Button
      class={row + " h-[34px] pl-[34px] pr-2 gap-1"}
      tooltip={<Tooltip>{chat.title()}</Tooltip>}
      accessibilityLabel={chat.title()}
      selected={nav.app.chat() === chat}
      selectedStyle={{ backgroundColor: "#27292C" }}
      onPress={() => nav.select(chat)}
    >
      <Label literal flex color={nav.app.chat() === chat ? "#E9EAEC" : "#B7BBC0"}>
        {chat.title()}
      </Label>
      <If
        when={status(chat)}
        else={
          <Label size={11} color={muted} literal>
            {timestamp(chat.updated())}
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
  const chats = computed(() => nav.app.sessions().filter((c) => c.project.id === project.id));
  const pending = () => chats().filter((c) => c.codex.approvals().length).length;
  const duplicate = () =>
    nav.app.projects().some((other) => other.id !== project.id && other.name === project.name);
  function toggle() {
    nav.collapsed.update((list) =>
      collapsed() ? list.filter((id) => id !== project.id) : [...list, project.id],
    );
  }
  return (
    <View class="mb-2">
      <View class="flex-row items-center">
        <Button
          class={row + " flex-1 h-[34px] pl-1 gap-1.5"}
          testID={"project-" + project.path}
          accessibilityLabel={project.path}
          tooltip={<Tooltip>{project.path}</Tooltip>}
          onPress={toggle}
        >
          <Icon name={collapsed() ? "right" : "down"} size={13} />
          <Icon name="folder" />
          <Label literal flex middle weight={500} color="#D4D5D9">
            {project.name}
          </Label>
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
        <View class="pl-[24px] pr-2 mb-1" tooltip={<Tooltip>{project.path}</Tooltip>}>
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
  return (
    <View class="flex-1 px-[13px] bg-[#0E0F10]" testID="sidebar">
      <View
        class="h-[56px] justify-center"
        desktop={{ windowDrag: true }}
        style={{ paddingLeft: platform.os === "macos" ? 80 : 8 }}
      >
        <Brand />
      </View>
      <Button
        class={
          row + " h-[34px] border border-[#FFFFFF12] bg-[#FFFFFF04] rounded-[9px] px-2.5 gap-2 mb-4"
        }
        accessibilityLabel="Search sessions"
        disabled={!app.ready()}
        onPress={() => nav.modal.set("search")}
      >
        <Icon name="search" />
        <Label flex color={muted}>
          Search
        </Label>
        <Label literal color={muted} size={12}>
          {keymap.label("mod+k")}
        </Label>
      </Button>
      <View class="flex-row items-center h-[34px] pl-2.5">
        <Label flex size={12} color="#A2A7AD">
          Projects
        </Label>
        <Action label="Add project" icon="dashed" disabled={!app.ready()} onPress={nav.add} />
      </View>
      <Scroll class="flex-1" testID="projects">
        <Each of={app.projects()}>
          {(project) => <ProjectGroup nav={nav} project={project()} />}
        </Each>
      </Scroll>
      <Button
        class={row + " self-start px-2.5 gap-2 h-[34px] my-3"}
        accessibilityLabel="Settings"
        disabled={!app.ready()}
        onPress={() => nav.modal.set("settings")}
      >
        <Icon name="settings" />
        <Label color="#A2A7AD">Settings</Label>
      </Button>
    </View>
  );
}

export function Header(p: {
  nav: Navigation;
  left: boolean;
  toggleLeft: () => void;
  toggleRight: () => void;
}) {
  const { nav } = p;
  const app = nav.app;
  return (
    <View
      class="h-[44px] flex-row items-center pr-3 gap-1"
      style={{ paddingLeft: !p.left && platform.os === "macos" ? 80 : 12 }}
      desktop={{ windowDrag: true }}
    >
      <Action label="Toggle left sidebar" icon="tree" onPress={p.toggleLeft} />
      <If when={app.chat()}>
        {(chat) => (
          <>
            <View class="flex-1 min-w-0 flex-row items-center pl-2 gap-2">
              <Icon name="folder" />
              <View class="max-w-[40%]" tooltip={<Tooltip>{chat().project.path}</Tooltip>}>
                <Label literal middle color="#A2A7AD">
                  {chat().project.name}
                </Label>
              </View>
              <Label color="#777B81">/</Label>
              <View
                class="shrink"
                testID="chat-title"
                tooltip={<Tooltip>{chat().title()}</Tooltip>}
              >
                <Label literal weight={500}>
                  {chat().title()}
                </Label>
              </View>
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
              label="New session"
              icon="compose"
              onPress={() => nav.create()}
              disabled={nav.creating()}
            />
            <Action
              label="Toggle right sidebar"
              icon="split"
              selected={app.right()}
              onPress={p.toggleRight}
            />
            <Choices
              end
              label="Session menu"
              class="size-7 justify-center"
              options={[
                { title: t("Rename session"), icon: "pen", run: () => nav.modal.set(chat()) },
              ]}
            >
              <Icon name="dots" />
            </Choices>
          </>
        )}
      </If>
    </View>
  );
}

function Search(p: { nav: Navigation; height: number }) {
  const { nav } = p;
  const query = signal("");
  const matches = computed(() =>
    ranked(
      nav.app.sessions(),
      query(),
      (c) => c.title() + "\n" + c.project.name + "\n" + c.project.path,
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
            placeholder="Search by session, project or path…"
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
                name={c().title()}
                literal
                path={c().project.path}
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

function Settings(p: { nav: Navigation }) {
  const { nav } = p;
  const command = signal(nav.app.command());
  function apply() {
    if (command().trim() !== nav.app.command()) nav.app.setCommand(command());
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
      class="m-auto w-[456px] rounded-2xl border border-[#34373A] bg-[#1B1C1F] p-5 gap-3"
    >
      <Label size={16} weight={500}>
        Settings
      </Label>
      <Label color={muted}>CLI path</Label>
      <Input
        testID="codex-command"
        class={field}
        autoFocus
        selectTextOnFocus
        placeholder="codex"
        value={command()}
        onChange={(e) => command.set(e.value)}
        onSubmit={apply}
      />
      <Body>Use codex or an absolute path. Bound sessions keep their original CLI.</Body>
      <If when={nav.app.chat()?.modelError()}>
        {(error) => <Body color={tones().error}>{error()}</Body>}
      </If>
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
