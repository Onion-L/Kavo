import { Projects } from "kavo-native";
import { menuCursor, menuKeys, step, ranked, rankedProjects } from "./menu";
import { Action, Icon, Label, ink, muted, row, selectionColor, subtle, t, tones } from "./controls";
import {
  AnimatedValue,
  cleanup,
  computed,
  keymap,
  type JSX,
  Scroll,
  signal,
  View,
  type Point,
  type ScrollRef,
} from "nsh";
import { Button, Dialog } from "nsh/base";
import { Tooltip } from "../ui";
import { Body, Caption, divider, Find, Item, NoResults, Popup, Pill } from "./overlays";
import { noProject, type Preview, type Session } from "./preview";

function ApprovalLabel(p: { count?: number }) {
  return (
    <Label size={12} weight={500} color={tones().waiting}>
      {p.count ? t("{n} pending").replace("{n}", String(p.count)) : "Pending"}
    </Label>
  );
}

export function PendingApprovals(p: { app: Preview; sidebar: boolean }) {
  const app = p.app;
  const waiting = computed(() =>
    app.active().filter((s) => s.needsApproval() && (!p.sidebar || !app.navigation().includes(s))),
  );
  const canJump = () =>
    waiting().length > 1 || waiting()[0] !== app.chat() || app.chat().panel.expanded();
  function jump() {
    const list = waiting();
    if (!list.length) return;
    const next = list[(list.indexOf(app.chat()) + 1) % list.length];
    next.panel.expanded.set(false);
    app.select(next);
  }
  return (
    <If when={waiting().length}>
      <Button
        class={row + " h-7 px-2 gap-1"}
        testID="Pending approvals"
        accessibilityLabel={t("Pending approvals") + " " + waiting().length}
        tooltip={<Tooltip>{t("Pending approvals") + " " + waiting().length}</Tooltip>}
        disabled={!canJump()}
        onPress={jump}
      >
        <ApprovalLabel count={waiting().length} />
      </Button>
    </If>
  );
}

function ChatRow(p: { app: Preview; chat: Session; manual: boolean; group: Session[] }) {
  const app = p.app;
  const chat = () => p.chat;
  const hover = signal(false),
    menu = signal(false),
    copy = signal(false);
  const selected = () => app.chat() === chat() && app.page() === "Chat";
  const point = signal<Point | undefined>();
  const active = signal(-1),
    child = signal(-1);
  const commands = ["Copy working directory", "Copy deep link", "Copy as Markdown"];
  function close() {
    menu.set(false);
    point.set(undefined);
    active.set(-1);
    child.set(-1);
    copy.set(false);
  }
  function hoverRow(i: number) {
    active.set(i);
    copy.set(i === 3);
    child.set(-1);
  }
  function showCopy() {
    if (active() === 3) {
      copy.set(true);
      child.set(0);
    }
  }
  function copyItem(i: number) {
    if (!commands[i]) return;
    app.copy(chat(), commands[i]);
    close();
  }
  function run(i: number) {
    if (i < 0) return;
    if (i === 3) {
      active.set(i);
      showCopy();
      return;
    }
    const target = chat();
    close();
    if (i === 0) target.pinned.update((v) => !v);
    if (i === 1) app.rename(target);
    if (i === 2) app.archive([target]);
    if (i === 4) app.destroy([target]);
  }
  const activate = () => (copy() ? copyItem(child()) : run(active()));
  menuKeys(
    menu,
    (delta) => {
      if (copy()) child.set(step(child(), commands.length, delta));
      else active.set(step(active(), 5, delta));
    },
    {
      enter: activate,
      space: activate,
      escape: close,
      right: showCopy,
      left: () => {
        copy.set(false);
        child.set(-1);
      },
    },
  );
  const dragY = new AnimatedValue(0);
  function reorder(delta: number) {
    const idx = p.group.indexOf(chat());
    const target = p.group[Math.min(p.group.length - 1, Math.max(0, idx + delta))];
    if (!target || target === chat()) return;
    const list = [...app.sessions()];
    const dest = list.indexOf(target);
    list.splice(list.indexOf(chat()), 1);
    list.splice(dest, 0, chat());
    app.sessions.set(list);
  }
  return (
    <View
      class={row + " h-[34px] pr-1.5"}
      style={{
        paddingLeft: p.manual ? 0 : 20,
        backgroundColor: selected() ? selectionColor("#272727") : undefined,
      }}
      onMouseEnter={() => hover.set(true)}
      onMouseLeave={() => hover.set(false)}
      onContextMenu={(e) => {
        point.set(e.position);
        menu.set(true);
      }}
    >
      <If when={p.manual}>
        <View
          class="w-6 h-8 justify-center items-center"
          testID={"drag-" + chat().title()}
          style={{ cursor: "grab" }}
          pan={{ y: dragY }}
          onPanEnd={(e) => {
            dragY.set(0);
            if (!e.cancelled) reorder(Math.round(e.translation.y / 36));
          }}
        >
          <Icon name="drag" size={12} />
        </View>
      </If>
      <Button
        class="flex-1 min-w-0 h-full flex-row items-center gap-1.5"
        selected={selected()}
        onPress={() => {
          if (chat().needsApproval()) chat().panel.expanded.set(false);
          app.select(chat());
        }}
        accessibilityLabel={chat().title()}
        tooltip={<Tooltip>{chat().title()}</Tooltip>}
      >
        <Icon name={chat().model().agent} size={13} />
        <Label literal flex weight={selected() ? 500 : 400} color={selected() ? ink : "#c0c0c0"}>
          {chat().title()}
        </Label>
        <If when={chat().pinned()}>
          <Icon name="pin" size={12} />
        </If>
        <If when={chat().needsApproval()}>
          <ApprovalLabel />
        </If>
        <If when={chat().running() && !chat().needsApproval()}>
          <View testID={"Running " + chat().title()} accessibilityLabel={t("Running…")}>
            <Icon name="play" size={12} color={tones().running} />
          </View>
        </If>
      </Button>
      <View class="w-6 h-6 justify-center items-end">
        <If
          when={hover() || menu()}
          else={
            <If when={!chat().running() && !chat().needsApproval()}>
              <Label color={muted} size={11}>
                {chat().age()}
              </Label>
            </If>
          }
        >
          <Popup
            label={"Session menu " + chat().title()}
            class="size-6 justify-center"
            trigger={<Icon name="dots" size={14} />}
            open={menu()}
            change={(v) => (v ? menu.set(true) : close())}
            point={point()}
            width={216}
          >
            <Item
              icon="pin"
              name={chat().pinned() ? "Unpin" : "Pin"}
              active={active() === 0}
              onHover={() => hoverRow(0)}
              onPress={() => run(0)}
            />
            <Item
              icon="pen"
              name="Rename..."
              active={active() === 1}
              onHover={() => hoverRow(1)}
              onPress={() => run(1)}
            />
            <Item
              icon="archive"
              name="Archive"
              active={active() === 2}
              onHover={() => hoverRow(2)}
              onPress={() => run(2)}
            />
            <Popup
              side
              open={copy()}
              width={240}
              escape={close}
              change={(open) => {
                if (open) run(3);
                else copy.set(false);
              }}
              active={active() === 3}
              onHover={() => hoverRow(3)}
              class="h-[33px] px-2 gap-2"
              label="Copy"
              trigger={
                <>
                  <Icon name="copy" size={15} />
                  <Label flex>Copy</Label>
                  <Icon name="right" size={12} />
                </>
              }
            >
              <Each of={commands}>
                {(name, i) => (
                  <Item
                    name={name()}
                    active={child() === i()}
                    onHover={() => child.set(i())}
                    onPress={() => copyItem(i())}
                  />
                )}
              </Each>
            </Popup>
            <View class={divider} />
            <Item
              icon="trash"
              name="Delete..."
              danger
              active={active() === 4}
              onHover={() => hoverRow(4)}
              onPress={() => run(4)}
            />
          </Popup>
        </If>
      </View>
    </View>
  );
}

function Group(p: {
  app: Preview;
  name: string;
  project: boolean;
  sessions: Session[];
  manual: boolean;
}) {
  const app = p.app;
  const label = () => p.project ? app.projectName(p.name) : p.name;
  const collapsed = signal(false);
  const open = () => (p.project ? app.expanded().includes(p.name) : !collapsed());
  const hovered = signal(false),
    menu = signal(false),
    showAll = signal(false);
  const actions = () => p.project && (hovered() || menu());
  const hiddenPending = computed(() => {
    const visible = !open() ? 0 : p.project && !showAll() ? 5 : p.sessions.length;
    return p.sessions.slice(visible).filter((s) => s.needsApproval()).length;
  });
  const point = signal<Point | undefined>();
  function setMenu(open: boolean) {
    if (!open) point.set(undefined);
    menu.set(open);
  }
  function toggle() {
    if (!p.project) return collapsed.update((v) => !v);
    app.expanded.update((ns) => (open() ? ns.filter((n) => n !== p.name) : [...ns, p.name]));
  }
  return (
    <View class="gap-0.5">
      <View
        class={row + " h-[34px] px-2"}
        onMouseEnter={() => hovered.set(true)}
        onMouseLeave={() => hovered.set(false)}
        onContextMenu={(e) => {
          if (!p.project || p.name === noProject) return;
          point.set(e.position);
          setMenu(true);
        }}
      >
        <View
          class="flex-1 h-full flex-row items-center gap-2"
          role="button"
          accessibilityLabel={(open() ? "Collapse " : "Expand ") + label()}
          accessibilityState={{ expanded: open() }}
          testID={"project-" + label()}
          onPress={(e) => {
            if (e.modifiers.alt && p.project) app.expanded.set(open() ? [] : app.projects());
            else toggle();
          }}
        >
          <If when={p.project}>
            <Icon name={p.name === noProject ? "dashed" : "folder"} />
          </If>
          <Label literal={p.project && p.name !== noProject} color={muted} flex>
            {label()}
          </Label>
          <If when={!open() && hiddenPending()}>
            <ApprovalLabel count={hiddenPending()} />
          </If>
          <If when={!actions()}>
            <Icon name={open() ? "down" : "right"} size={12} color={subtle} />
          </If>
        </View>
        <If when={actions()}>
          <If when={p.name !== noProject}>
            <Popup
              open={menu()}
              change={setMenu}
              point={point()}
              label={"Project menu " + label()}
              class="size-6 justify-center"
              width={170}
              trigger={<Icon name="dots" size={14} />}
            >
              <Item
                icon="pen"
                name="Rename…"
                onPress={() => {
                  setMenu(false);
                  app.renameProject(p.name);
                }}
              />
              <View class={divider} />
              <Item
                icon="folder"
                name="Hide project…"
                onPress={() => {
                  setMenu(false);
                  app.hideProject(p.name);
                }}
              />
            </Popup>
          </If>
          <Action
            label={"New chat in " + label()}
            icon="compose"
            size={24}
            glyphSize={14}
            onPress={() => app.newChat(p.name)}
          />
        </If>
      </View>
      <If when={open()}>
        <Each of={showAll() || !p.project ? p.sessions : p.sessions.slice(0, 5)}>
          {(chat) => <ChatRow app={app} chat={chat()} manual={p.manual} group={p.sessions} />}
        </Each>
        <If when={p.project && p.sessions.length > 5}>
          <Button class={row + " h-[26px] pl-6 pr-2"} onPress={() => showAll.update((v) => !v)}>
            <Label color={muted} flex size={12}>
              {showAll()
                ? "Show less"
                : t("Show {n} more").replace("{n}", String(p.sessions.length - 5))}
            </Label>
            <If when={hiddenPending()}>
              <ApprovalLabel count={hiddenPending()} />
            </If>
          </Button>
        </If>
        <If when={!p.sessions.length}>
          <Button class={row + " h-[30px] pl-6 gap-2"} onPress={() => app.newChat(p.name)}>
            <Icon name="plus" size={14} />
            <Label color={muted} size={12}>
              New chat
            </Label>
          </Button>
        </If>
      </If>
    </View>
  );
}

function Filter(p: { app: Preview; width: number }) {
  const app = p.app;
  const open = signal(false),
    query = signal("");
  const matches = computed(() => [
    ...(!query().trim() ? [""] : []),
    ...rankedProjects(app.projects(), query(), app.path, (id) =>
      id === noProject ? t("No project") : app.projectName(id),
    ),
    ...rankedProjects(
      app.hidden().map((entry) => entry.id),
      query(),
      app.path,
      app.projectName,
    ),
  ]);
  const cursor = menuCursor(
    open,
    () => matches().length + (query().trim() ? 0 : 1),
    () => Math.max(0, matches().indexOf(app.filter())),
    (i) => choose(matches()[i]),
  );
  function choose(name?: string) {
    open.set(false);
    if (name === undefined) {
      app.picker.set("folders");
      return;
    }
    if (app.isHidden(name)) return app.showProject(name);
    app.filter.set(name);
    if (name !== "" && !app.expanded().includes(name))
      app.expanded.update((ns) => [name, ...ns]);
  }
  return (
    <Popup
      label="Filter projects"
      open={open()}
      change={(v) => {
        query.set("");
        open.set(v);
      }}
      width={p.width}
      class="mt-0.5 h-[34px] gap-2 px-2"
      trigger={
        <>
          <Icon name="grid" />
          <Label
            literal={app.filter() !== "" && app.filter() !== noProject}
            color={muted}
            flex
          >
            {app.projectOption(app.filter())}
          </Label>
          <Icon name="down" size={12} color="#555555" />
        </>
      }
    >
      <Find
        compact
        label="Search projects…"
        placeholder="Project name or path…"
        value={query()}
        set={(v) => {
          query.set(v);
          cursor.reset(v);
        }}
        submit={cursor.submit}
      />
      <Scroll ref={cursor.ref} class="max-h-[268px]">
        <View class="gap-0.5">
          <Each of={matches()}>
            {(n, i) => (
              <Item
                name={app.projectOption(n())}
                literal={n() !== "" && n() !== noProject}
                id={app.isHidden(n()) ? "restore-" + app.projectName(n()) : undefined}
                detail={app.isHidden(n()) ? "Hidden · Restore project" : undefined}
                icon={n() === "" ? "grid" : n() === noProject ? "dashed" : "folder"}
                active={cursor.active() === i()}
                onHover={() => cursor.active.set(i())}
                selected={n() === app.filter()}
                onPress={() => choose(n())}
              />
            )}
          </Each>
        </View>
      </Scroll>
      <If when={!matches().length}>
        <NoResults>No projects match.</NoResults>
      </If>
      <View class={divider} />
      <Item
        name="New project…"
        icon="plus"
        active={!query().trim() && cursor.active() === matches().length}
        onHover={() => {
          if (!query().trim()) cursor.active.set(matches().length);
        }}
        onPress={() => choose()}
      />
    </Popup>
  );
}

function Navigation(p: { app: Preview }) {
  const open = signal(false);
  const pages = ["Scheduled", "Chat manager", "Usage"] as const;
  const icons = ["clock", "inbox", "chart"] as const;
  function go(index: number) {
    open.set(false);
    p.app.page.set(pages[index]);
  }
  const cursor = menuCursor(
    open,
    () => pages.length,
    () => -1,
    go,
    false,
  );
  return (
    <Popup
      label="More actions"
      above
      end
      width={200}
      class="size-6 mr-1 justify-center"
      trigger={<Icon name="dots" />}
      open={open()}
      change={open.set}
    >
      <Each of={pages}>
        {(page, i) => (
          <Item
            name={page()}
            icon={icons[i()]}
            selected={p.app.page() === page()}
            hideCheck
            active={cursor.active() === i()}
            onHover={() => cursor.active.set(i())}
            onPress={() => go(i())}
          />
        )}
      </Each>
    </Popup>
  );
}

export function Sidebar(p: { app: Preview; chooseProject: () => void }) {
  const app = p.app;
  const open = signal(false);
  const { by, sort, names, members } = app;
  const sidebarWidth = signal(267);
  const groups = ["Project", "Timeline", "Attention"],
    sorts = ["Last updated", "Created", "Manual"];
  function action(i: number) {
    if (i < 3) app.save("Group by", groups[i]);
    else app.save("Sort", sorts[i - 3]);
    open.set(false);
  }
  const cursor = menuCursor(
    open,
    () => 6,
    () => groups.indexOf(by()),
    action,
    false,
  );
  return (
    <View
      class="flex-1 px-2 pb-3"
      testID="sidebar"
      onLayout={(e) => sidebarWidth.set(e.bounds.size.width)}
    >
      <View
        class="h-[38px] flex-row items-center justify-end pt-0.5 pr-[3px]"
        desktop={{ windowDrag: true }}
      >
        <Popup
          label="Sort chats"
          open={open()}
          change={open.set}
          end
          width={200}
          class="size-6 justify-center"
          trigger={<Icon name="sort" />}
        >
          <Caption>Group by</Caption>
          <Each of={groups}>
            {(n, i) => (
              <Item
                name={n()}
                selected={by() === n()}
                active={cursor.active() === i()}
                onHover={() => cursor.active.set(i())}
                onPress={() => action(i())}
              />
            )}
          </Each>
          <View class={divider} />
          <Caption>Sort</Caption>
          <Each of={sorts}>
            {(n, i) => (
              <Item
                name={n()}
                selected={sort() === n()}
                active={cursor.active() === i() + 3}
                onHover={() => cursor.active.set(i() + 3)}
                onPress={() => action(i() + 3)}
              />
            )}
          </Each>
        </Popup>
      </View>
      <Button
        class={row + " mt-[7px] h-[34px] gap-2 px-2"}
        onPress={p.chooseProject}
        testID="new-chat"
      >
        <Icon name="plus" />
        <Label>New chat</Label>
      </Button>
      <Filter app={app} width={sidebarWidth() - 16} />
      <Scroll class="flex-1 mt-[15px]" scrollbar={false}>
        <View class="gap-1.5">
          <If when={app.drafts().length}>
            <Caption>Drafts</Caption>
            <Each of={app.drafts()}>
              {(s) => (
                <Button class={row + " h-8 gap-2 px-2"} onPress={() => app.select(s())}>
                  <Icon name="pen" />
                  <Label literal flex>
                    {s().draft() || s().files()[0] || s().images()[0]?.name}
                  </Label>
                  <Label color={muted}>{app.projectName(s().project())}</Label>
                </Button>
              )}
            </Each>
          </If>
          <Each of={names()}>
            {(n) => (
              <Group
                app={app}
                name={n()}
                project={by() === "Project"}
                sessions={members(n())}
                manual={sort() === "Manual"}
              />
            )}
          </Each>
          <If when={!names().length}>
            <Caption>No sessions yet</Caption>
          </If>
        </View>
      </Scroll>
      <View class="flex-row items-center mt-2 h-8">
        <Button
          class={row + " h-full flex-1 gap-[6px] px-2"}
          onPress={() => app.settings.set("General")}
        >
          <Icon name="settings" />
          <Label color={muted}>Settings</Label>
        </Button>
        <Navigation app={app} />
      </View>
    </View>
  );
}

function PickerDialog(p: {
  title: string;
  height: number;
  close: () => void;
  children: JSX.Element;
}) {
  return (
    <Dialog
      open
      accessibilityLabel={t(p.title)}
      animation="none"
      onOpenChange={(e) => {
        if (!e.open) p.close();
      }}
      backdropClass="bg-black/35"
      class="mx-auto mb-auto w-[600px] max-w-[90%] bg-[#ffffff] dark:bg-[#181818] rounded-[14px] overflow-hidden border border-[#dedede] dark:border-[#303030] shadow-xl"
      style={{ marginTop: Math.max(12, (p.height - 436) / 2) }}
    >
      {p.children}
    </Dialog>
  );
}

function KeyHint(p: { keys: string; action: string }) {
  return (
    <View class="flex-row gap-1 items-center">
      <View class="px-1.5 h-[21px] rounded bg-[#0000000b] dark:bg-[#ffffff12] justify-center">
        <Label literal size={12} color={muted}>
          {p.keys}
        </Label>
      </View>
      <Label size={12} color={muted}>
        {p.action}
      </Label>
    </View>
  );
}

const pickerHeader =
  "h-[50px] flex-row items-center px-2 gap-1 border-b border-[#e7e7e7] dark:border-[#303030]";
const pickerFooter =
  "px-3 flex-row gap-3 items-center bg-[#fafafa] dark:bg-[#1c1c1c] border-t border-[#e7e7e7] dark:border-[#303030]";

export function ProjectPicker(p: { app: Preview; height: number; close: () => void }) {
  const query = signal("");
  const active = signal(0);
  const preferred = p.app.filter() === "" ? p.app.chat().project() : p.app.filter();
  const projects = p.app.projects().filter((n) => n !== noProject);
  const matches = computed(() => {
    const rows = rankedProjects(projects, query(), p.app.path, p.app.projectName);
    const current = rows.indexOf(preferred);
    if (!query().trim() && current > 0) rows.unshift(...rows.splice(current, 1));
    if (ranked(["No project"], query(), t).length)
      rows.splice(rows[0] === preferred ? 1 : 0, 0, noProject);
    return rows;
  });
  const bindings = p.app.shortcuts();
  function badge(name: string) {
    const slot =
      matches()
        .filter((n) => n !== noProject)
        .indexOf(name) + 1;
    const combo = bindings[name === noProject ? "New session" : "Jump to session " + slot];
    return combo ? keymap.label(combo) : "";
  }
  let list: ScrollRef;

  function choose(name?: string) {
    if (!name) return;
    p.app.newChat(name);
    p.close();
  }

  function move(step: number) {
    const count = matches().length;
    if (!count) return;
    active.update((i) => (i + step + count) % count);
    list.scrollTo({ y: Math.max(0, active() * 48 - 130) });
  }

  menuKeys(() => true, move, { escape: p.close });
  keymap.bind(bindings["New session"], () => choose(noProject));
  for (let i = 1; i <= 9; i++) {
    keymap.bind(bindings["Jump to session " + i], () =>
      choose(matches().filter((name) => name !== noProject)[i - 1]),
    );
  }
  return (
    <PickerDialog height={p.height} title="New chat" close={p.close}>
      <View class={pickerHeader}>
        <View class="flex-1">
          <Find
            id="search"
            label="Search projects"
            placeholder="Project name or path…"
            value={query()}
            back={p.close}
            set={(value) => {
              query.set(value);
              active.set(0);
              list.scrollTo({ y: 0 });
            }}
            submit={() => choose(matches()[active()])}
          />
        </View>
        <View class="pr-2">
          <Label size={12} color={muted}>
            New chat
          </Label>
        </View>
      </View>
      <Scroll ref={(node) => (list = node)} class="max-h-[338px]">
        <View class="gap-0.5 p-1.5">
          <If when={!matches().length}>
            <View class="items-center justify-center h-[116px] gap-1.5">
              <Icon name="folder" size={20} />
              <Label weight={500}>No projects match.</Label>
              <Body>Try a different name or add a local folder.</Body>
            </View>
          </If>
          <Each of={matches()}>
            {(name, i) => (
              <Button
                testID={"choose-" + p.app.projectOption(name())}
                class={row + " px-3 gap-3"}
                style={{ height: name() === noProject ? 38 : 46 }}
                selected={active() === i()}
                selectedStyle={{ backgroundColor: selectionColor("#303030") }}
                onMouseEnter={() => active.set(i())}
                onPress={() => choose(name())}
                tooltip={
                  name() === noProject ? undefined : <Tooltip>{p.app.path(name())}</Tooltip>
                }
              >
                <Icon name={name() === noProject ? "dashed" : "folder"} size={17} />
                <View class="flex-1 gap-0.5">
                  <View class="flex-row items-center gap-2">
                    <View class="max-w-[78%]">
                      <Label middle literal={name() !== noProject} weight={500}>
                        {p.app.projectName(name())}
                      </Label>
                    </View>
                    <If when={name() !== noProject && name() === p.app.chat().project()}>
                      <Label size={11} color={muted}>
                        Current project
                      </Label>
                    </If>
                  </View>
                  <If when={name() !== noProject}>
                    <Label literal middle size={12} color={muted}>
                      {p.app.path(name())}
                    </Label>
                  </If>
                </View>
                <Label literal size={12} color={muted}>
                  {badge(name())}
                </Label>
              </Button>
            )}
          </Each>
        </View>
      </Scroll>
      <View class={pickerFooter + " h-[44px]"}>
        <If when={matches().length}>
          <KeyHint keys="↑ ↓" action="Move" />
          <KeyHint keys="↵" action="Select" />
        </If>
        <KeyHint keys="Esc" action="Close" />
        <View class="flex-1" />
        <Button class={row + " h-8 px-2 gap-1.5"} onPress={() => p.app.picker.set("folders")}>
          <Icon name="plus" size={14} />
          <Label size={12} weight={500}>
            New project…
          </Label>
        </Button>
      </View>
    </PickerDialog>
  );
}

export function FolderPicker(p: { app: Preview; height: number }) {
  const app = p.app;
  const query = signal(""),
    folder = signal("~/workbench"),
    active = signal(0);
  const folders = signal<string[]>([]);
  const loading = signal(false);
  const error = signal("");
  let scroll: ScrollRef;
  let generation = 0;
  cleanup(() => {
    generation++;
  });
  const matches = computed(() => ranked(folders(), query()));
  async function go(path: string, initial = false): Promise<boolean> {
    const id = ++generation;
    const input = query();
    const stale = () => id !== generation || (!initial && input !== query());
    loading.set(true);
    error.set("");
    function failed(kind?: string) {
      if (stale()) return false;
      if (initial && path !== "~") return go("~", true);
      if (!query() && !initial) query.set(path);
      error.set(
        kind === "notFound"
          ? "Folder not found. Check the path."
          : "Cannot open this folder. Check access and try again.",
      );
      return false;
    }
    try {
      const result = await Projects.folders(path);
      if (stale()) return false;
      if (result.errorKind) return failed(result.errorKind);
      folder.set(result.path);
      folders.set(result.entries);
      if (!initial) query.set("");
      active.set(0);
      scroll?.scrollTo({ y: 0 });
      return true;
    } catch {
      return failed();
    } finally {
      if (id === generation) loading.set(false);
    }
  }
  void go(folder(), true);
  function up() {
    void go(folder() === "~" ? "/" : folder().split("/").slice(0, -1).join("/") || "/");
  }
  function path() {
    const q = query().trim();
    if (!q) return folder();
    if (/^(~$|~\/|\/|[a-z]:[\\/])/i.test(q)) return q;
    return (folder() === "/" ? "" : folder()) + "/" + (matches()[active()] ?? q);
  }
  function enter() {
    const child = matches()[active()];
    if (query().trim()) void go(path());
    else if (child) void go((folder() === "/" ? "" : folder()) + "/" + child);
  }
  function edit(value: string) {
    error.set("");
    active.set(0);
    query.set(value);
    scroll.scrollTo({ y: 0 });
    if (value.endsWith("/") && value.length > 1) void go(path());
  }
  async function add() {
    if (query().trim()) {
      if (!(await go(path())) || app.picker() !== "folders") return;
    }
    if (loading() || error()) return;
    const full = folder();
    const base = full.split("/").filter(Boolean).at(-1);
    if (!base || base === "~") return;
    app.addProject(full, base);
    app.picker.set(null);
  }
  function move(delta: number) {
    const next = step(active(), matches().length, delta);
    if (next < 0) return;
    active.set(next);
    scroll.scrollTo({ y: Math.max(0, next * 36 - 122) });
  }
  menuKeys(() => true, move, {
    escape: () => app.picker.set(null),
    left: up,
    right: enter,
    "mod+enter": add,
    tab: () => {
      const n = matches()[active()];
      if (n) edit(n);
    },
  });
  return (
    <PickerDialog title="New project" height={p.height} close={() => app.picker.set(null)}>
      <View class={pickerHeader}>
        <View class="flex-1">
          <Find
            id="folder-search"
            placeholder="Folder name or path…"
            value={query()}
            set={edit}
            submit={enter}
            back={up}
          />
        </View>
        <View class="pr-2">
          <Label size={12} color={muted}>
            New project
          </Label>
        </View>
      </View>
      <View class="px-3 h-10 gap-1 flex-row items-center">
        <Action label="Up" icon="left" size={28} onPress={up} disabled={folder() === "/"} />
        <View class="flex-1" tooltip={<Tooltip>{folder()}</Tooltip>}>
          <Label literal middle weight={500}>
            {folder()}
          </Label>
        </View>
        <Button class={row + " px-2 h-7 gap-1.5"} onPress={() => go("~")}>
          <Icon name="home" size={14} />
          <Label size={12} color={muted}>
            Home
          </Label>
        </Button>
        <Button class={row + " px-2 h-7 gap-1.5"} onPress={() => go("/")}>
          <Icon name="drive" size={14} />
          <Label size={12} color={muted}>
            Locations
          </Label>
        </Button>
      </View>
      <Scroll ref={(node) => (scroll = node)} class="max-h-[252px]">
        <View class="px-1.5">
          <If when={!error() && !loading()}>
            <Each of={matches()}>
              {(n, i) => (
                <Button
                  class={row + " px-3 h-9 gap-2"}
                  selected={active() === i()}
                  selectedStyle={{ backgroundColor: selectionColor("#303030") }}
                  onMouseEnter={() => active.set(i())}
                  onPress={() => {
                    active.set(i());
                    enter();
                  }}
                >
                  <Icon name="folder" />
                  <Label literal middle flex>
                    {n()}
                  </Label>
                  <Icon name="right" size={13} />
                </Button>
              )}
            </Each>
          </If>
          <If when={loading() || error() || !matches().length}>
            <View class="items-center justify-center h-[88px] gap-1.5">
              <Icon
                name={error() ? "info" : "folder"}
                color={error() ? tones().error : muted}
                size={18}
              />
              <Label weight={500} color={error() ? tones().error : muted}>
                {loading()
                  ? "Loading…"
                  : error() ||
                    (query().trim() ? "Press Enter to open this path." : "No folders here")}
              </Label>
            </View>
          </If>
        </View>
      </Scroll>
      <View class="h-10 px-4 flex-row gap-3 items-center">
        <KeyHint keys="↑ ↓" action="Move" />
        <KeyHint keys="←" action="Up" />
        <KeyHint keys="↵" action="Open" />
        <KeyHint keys="Tab" action="Complete" />
        <KeyHint keys="Esc" action="Close" />
      </View>
      <View class={pickerFooter + " h-[60px]"}>
        <View class="flex-1 gap-0.5" tooltip={<Tooltip>{path()}</Tooltip>}>
          <Label size={12} color={muted}>
            Folder to add
          </Label>
          <Label literal middle weight={500}>
            {path()}
          </Label>
        </View>
        <Label size={12} color={muted} literal>
          {keymap.label("mod+enter")}
        </Label>
        <Pill
          primary
          label="Add project"
          disabled={loading() || !!error() || path() === "~" || path() === "/"}
          onPress={add}
        />
      </View>
    </PickerDialog>
  );
}
