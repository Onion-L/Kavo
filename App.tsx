import {
  AnimatedValue,
  cleanup,
  computed,
  effect,
  keymap,
  linkedSignal,
  mount,
  platform,
  reduceMotion,
  setColorScheme,
  signal,
  UrlScheme,
  View,
  type JSX,
  type ViewRef,
} from "nsh";
import { Button } from "nsh/base";
import { currentWindow, Window } from "nsh/desktop";
import { Tooltip } from "./components/ui";
import { appearance, Icon, Label, row, t, tones, tc } from "./components/workspace/controls";
import { createDaily, isBlankSession, isStandalone, type Chat, type Daily } from "./components/workspace/daily";
import { linkedPrompt } from "./components/workspace/daily/timeline";
import { displayText } from "./components/workspace/themeBridge";
import { Conversation, Decision } from "./components/workspace/Conversation";
import type { ToolRecord } from "./components/workspace/codex";
import { backgroundRecords, taskCommand, taskTitle } from "./components/workspace/daily/tasks";
import type { ComposerRef } from "./components/workspace/daily/SkillEditor";
import { Composer } from "./components/workspace/daily/Composer";
import { ProgressDock } from "./components/workspace/daily/ProgressDock";
import { QuoteEditor, type EditingQuote } from "./components/workspace/daily/Quotes";
import { appendExcerpts } from "./components/workspace/daily/quoteState";
import type { Excerpt } from "./components/workspace/daily/excerpts";
import { WorkspaceCanvas } from "./components/workspace/daily/WorkspaceCard";
import { Inspector, type InspectorRequest } from "./components/workspace/daily/Inspector";
import { createFinder, type Finder } from "./components/workspace/daily/FindBar";
import type { FileLocation } from "./components/workspace/daily/findText";
import { conversationColumn, titleBarHeight } from "./components/workspace/daily/layout";
import { Dialogs, Header, navigation, Sidebar, SidebarControls } from "./components/workspace/daily/Navigation";
import { createQuit, QuitDialog } from "./components/workspace/daily/Quit";
import { minConversationWidth, Resize } from "./components/workspace/daily/Resize";
import { panelMotion } from "./components/workspace/daily/panelMotion";
import { TerminalPanel, terminalRoom } from "./components/workspace/daily/Terminal";
import { SessionNotices } from "./components/workspace/daily/SessionNotices";
import { motion } from "./components/workspace/motion";
import { Body, Pill } from "./components/workspace/overlays";

const display = {
  chinese: () => true,
  accent: () => "#EEEEEE",
  canvas: () => "#161616",
};

function Notice(p: { text: string }) {
  return (
    <View class="flex-row gap-2 items-center px-4 py-2 max-w-[736px]">
      <Icon name="info" color={tones().error} />
      <View class="shrink">
        <Body color={tones().error} size={13}>
          {p.text}
        </Body>
      </View>
    </View>
  );
}

const greetingLink = "cursor-pointer hover:underline focus-visible:underline";

function Greeting(p: { nav: ReturnType<typeof navigation>; chat: Chat; short: boolean }) {
  const { nav, chat } = p;
  const solo = isStandalone(chat.project);
  const size = () => p.short ? 22 : 28;
  if (chat.log.fork?.side) return (
    <View class="items-center gap-1.5 mb-3 px-3">
      <Label size={size()} weight={350}>开启旁支会话</Label>
      <Label size={13} color={tones().muted}>沿用分叉前的上下文，共享工作目录</Label>
    </View>
  );
  const setup = () => !nav.app.device.values().streamerMode && !chat.modelError() && !chat.codex.models(chat.nextHarness()).choices().length &&
    !nav.app.sessions().some((c) => c.log.turns.length || c.log.before());
  return (
    <View
      class="items-center"
      style={{ gap: p.short ? 2 : 4, marginBottom: p.short ? 8 : 14 }}
    >
      <If when={solo}>
        <View testID="greeting">
          <Label size={size()} weight={350}>我们来做些什么？</Label>
        </View>
        <Button
          testID={nav.app.projects().length ? "composer-project" : "add-project"}
          accessibilityLabel={t("Choose project")}
          tooltip={<Tooltip>{t("Choose project")}</Tooltip>}
          class={row + " h-7 px-2 gap-1.5"}
          onPress={nav.chooseProject}
        >
          <Icon name="folderDashed" size={14} />
          <Label size={14}>No project</Label>
          <Icon name="down" size={14} />
        </Button>
      </If>
      <If when={!solo}>
        <View class="flex-row items-center max-w-full gap-1.5 px-1.5">
          <Label size={size()} weight={350}>要在</Label>
          <Button
            testID="choose-project"
            accessibilityLabel={t("Choose project") + " " + chat.project.name}
            tooltip={<Tooltip class="no-underline">{chat.project.path}</Tooltip>}
            class={greetingLink + " min-w-0 shrink underline-offset-4"}
            onPress={nav.chooseProject}
          >
            <Label literal middle size={size()} weight={500}>{chat.project.name}</Label>
          </Button>
          <Label size={size()} weight={350}>中构建什么？</Label>
        </View>
        <Button
          testID="start-without-project"
          class={greetingLink + " flex-row items-center h-7 px-2 underline-offset-2"}
          onPress={nav.standalone}
        >
          <Label size={14} color={tc("#A1A1A1")}>或不使用项目开始</Label>
        </Button>
      </If>
      <If when={setup()}>
        <Button
          testID="setup-provider"
          class={row + " h-7 px-2 gap-1.5"}
          onPress={() => nav.configure(chat.nextHarness())}
        >
          <Icon name="cube" size={14} />
          <Label size={13} color={tc("#BDBDBD")}>配置本机 CLI</Label>
          <Icon name="right" size={12} />
        </Button>
      </If>
    </View>
  );
}

type Shell = {
  nav: ReturnType<typeof navigation>;
  left: boolean;
  toggleRight: () => void;
  toggleTerminal: (chat: Chat) => void;
  height: number;
};

function ParentPreview(p: { app: Daily; chat: Chat; height: number; select: () => void }) {
  effect(() => {
    const c = p.chat;
    if (c.log.before() && !c.log.turns.length) void p.app.loadEarlier(c);
  });
  return (
    <View testID="side-parent-preview" class="flex-1 min-w-0 border-r border-line">
      <Button class={row + " mx-3 px-2 h-8 rounded-lg gap-2 hover:bg-hover"} onPress={p.select}
        accessibilityLabel="打开主会话">
        <Icon name="chat" size={14} color={tones().muted} />
        <Label literal flex size={13} weight={500}>{p.chat.title()}</Label>
        <If when={p.chat.busy() || p.chat.codex.waiting()}>
          <Label size={12} color={tones().muted}>{p.chat.codex.waiting() ? "等待处理" : "执行中"}</Label>
        </If>
        <Icon name="undo" size={14} color={tones().muted} />
      </Button>
      <Conversation app={p.app} chat={p.chat} blocked height={p.height} />
    </View>
  );
}

function Main(p: Shell & {
  onConflict: () => void;
  parent?: Chat;
  children: JSX.Element;
  finder?: Finder;
  rightInset?: number;
}) {
  const { app } = p.nav;
  return (
    <View
      class="flex-1 min-w-0 bg-canvas border border-line-strong rounded-[13px] overflow-hidden"
      testID="workspace"
      onMouseUp={() => p.finder?.activate("chat")}
      onFocusIn={() => p.finder?.activate("chat")}
      style={{ marginRight: p.rightInset ?? 0 }}
    >
      <Header
        nav={p.nav}
        left={p.left}
        toggleRight={p.toggleRight}
        toggleTerminal={p.toggleTerminal}
        height={p.height}
      />
      <If when={app.unsaved()}>
        <Button
          testID={app.saveConflict() ? "save-conflict" : "save-retry"}
          class="self-center flex-row items-center gap-2"
          onPress={() => app.saveConflict() ? p.onConflict() : void app.flush()}
        >
          <Notice text={app.unsaved()} />
          <Label>{app.saveConflict() ? "处理冲突" : "重试保存"}</Label>
        </Button>
      </If>
      <If when={app.error() && !p.nav.modal()}>
        <Notice text={app.error()} />
      </If>
      <View class="flex-1 min-h-0 flex-row">
        <If when={p.parent}>
          {(parent) => <ParentPreview app={app} chat={parent()} height={p.height} select={() => p.nav.select(parent())} />}
        </If>
        <View class="flex-1 min-w-0">{p.children}</View>
      </View>
    </View>
  );
}

function sessionView(chat: Chat, reader: object) {
  return {
    reader,
    chat,
    finder: createFinder(),
    tasks: computed(() => backgroundRecords(chat.toolGroups())),
    branch: signal(""),
    requested: signal<InspectorRequest>(),
    inspected: signal(false),
    revision: signal(0),
    rightPreview: signal<number>(),
    reviewing: signal(false),
    reviewWidth: signal(794),
    editingQuote: signal<EditingQuote | undefined>(),
    taskTabs: signal<string[]>([]),
    task: signal<string | undefined>(),
  };
}

function Session(
  p: {
    nav: Shell["nav"];
    height: number;
    toggleRight: () => void;
    editor: (ref: ComposerRef) => void;
    session: ReturnType<typeof sessionView>;
    onQuote: () => void;
    blocked: boolean;
    capture: (active: boolean) => void;
  },
) {
  const { nav } = p;
  const { app } = nav;
  const empty = computed(() => !p.session.chat.messages().length && !p.session.chat.log.before());
  let jumpToReply: ((start: number) => void) | undefined;
  const blocked = () => p.blocked;
  const editingQuote = () => {
    const active = p.session.editingQuote();
    if (!active || blocked()) return undefined;
    const item = p.session.chat.quotes().find((q) => q.id === active.id);
    return item ? { item, anchor: active.anchor } : undefined;
  };
  function showFile(path: string, changes = false, turnKey?: string, location?: FileLocation) {
    p.session.task.set(undefined);
    p.session.requested.set({ path, changes, turnKey, location, returnToChat: !!location && !app.right() });
    if (!app.right()) p.toggleRight();
  }
  function showTask(record: ToolRecord) {
    p.session.taskTabs.update((open) => (open.includes(record.id) ? open : [...open, record.id]));
    p.session.task.set(record.id);
    if (!app.right()) p.toggleRight();
  }
  function stopTask(record: ToolRecord) {
    const chat = p.session.chat;
    const busy = chat.busy();
    void app.sendControl(chat, `请停止后台任务「${taskTitle(record.value())}」，命令：${taskCommand(record.value())}`);
    if (busy) p.onQuote();
  }
  let current: Chat | undefined;
  let previous: { chat: Chat; draft: string; returningToDraft: boolean } | undefined;
  let discardControls = false;
  let readerSlot = 0;
  function reusable(chat: Chat) {
    return !chat.busy() && !chat.archived() && !!chat.messages().length && !chat.importing() &&
      !chat.skills().length && !chat.queued().length && !chat.handoff() && !chat.attachments().length &&
      !chat.quotes().length && !chat.reviews().length && !chat.files().length && app.sessions().includes(chat);
  }
  const panes = linkedSignal(() => {
    const chat = p.session.chat;
    const changed = chat !== current;
    if (changed) {
      const returningToDraft = previous?.chat === chat && !!previous.draft;
      previous = platform.os === "macos" && !discardControls && current?.project === chat.project
        ? { chat: current, draft: current.draft(), returningToDraft }
        : undefined;
      current = chat;
      discardControls = false;
    }
    if (previous && (previous.chat.draft() !== previous.draft || !reusable(previous.chat))) previous = undefined;
    const keepReader = previous && (previous.draft || previous.returningToDraft);
    if (changed && keepReader) readerSlot = 1 - readerSlot;
    const readers = [{ chat, slot: readerSlot }];
    const controls = [chat];
    if (previous) {
      controls.splice(1 - readerSlot, 0, previous.chat);
      if (keepReader) readers.splice(1 - readerSlot, 0, { chat: previous.chat, slot: 1 - readerSlot });
    }
    return { readers, controls };
  });
  effect(() => {
    const { readers, controls } = panes();
    if (controls.length === readers.length) return;
    const timer = setTimeout(() => {
      previous = undefined;
      panes.set({ readers, controls: [readers[0].chat] });
    }, 1000);
    return () => clearTimeout(timer);
  });
  function Controls({ chat }: { chat: Chat }) {
    const active = () => p.session.chat === chat;
    const empty = computed(() => !chat.messages().length && !chat.log.before());
    const greeting = signal(empty());
    const opacity = new AnimatedValue(1);
    let composer: ViewRef;
    let greetingY = 0;
    effect(() => {
      if (empty()) {
        opacity.set(1);
        greeting.set(true);
        return;
      }
      if (!greeting()) return;
      if (!reduceMotion()) {
        composer.animateLayout({ type: "bezier", duration: motion.send, bezier: motion.moveBezier });
      }
      let current = true;
      void opacity.timing(0, { duration: motion.hover, easing: motion.outBezier })
        .then(({ finished }) => {
          if (current && finished) greeting.set(false);
        });
      return () => { current = false; };
    });
    return (
      <>
        <If when={active() && greeting()}>
          <View
            class="w-full self-center"
            accessibilityElementsHidden={!empty()}
            onLayout={({ bounds }) => {
              if (empty()) greetingY = bounds.origin.y;
            }}
            style={{
              opacity,
              ...conversationColumn(p.height, app.device.values().chatWidth),
              position: empty() ? "relative" : "absolute",
              top: empty() ? undefined : greetingY,
              pointerEvents: empty() ? "auto" : "none",
            }}
          >
            <Greeting nav={nav} chat={chat} short={p.height < 680} />
          </View>
        </If>
        <View
          class="w-full self-center"
          accessibilityElementsHidden={!active()}
          ref={(node) => (composer = node)}
          style={{
            ...conversationColumn(p.height, app.device.values().chatWidth),
            position: active() ? "relative" : "absolute",
            bottom: 0,
            visibility: active() ? "visible" : "hidden",
            pointerEvents: active() ? "auto" : "none",
            paddingBottom: empty() && p.height >= 680 ? p.height * 0.1 : p.height < 680 ? 8 : 14,
          }}
        >
          <If when={active()}>
            <Decision app={app} chat={chat} blocked={p.blocked || chat.terminal.focused()} height={p.height} onFile={showFile} />
            <ProgressDock chat={chat} />
          </If>
          <Composer
            app={app}
            chat={chat}
            editor={p.editor}
            discardOnSwitch={() => { if (active()) discardControls = true; }}
            height={p.height}
            branch={active() ? p.session.branch() : ""}
            configure={nav.configure}
            openLimits={() => nav.modal.set("limits")}
            worktrees={() => nav.worktrees(chat.project, true)}
            onJumpToReply={(start) => jumpToReply?.(start)}
            finding={active() && !!p.session.finder.request()}
            onEditQuote={(id, anchor) => p.session.editingQuote.set({ id, anchor })}
            blocked={!active() || p.blocked || chat.terminal.focused()}
            capture={(value) => { if (active()) p.capture(value); }}
          />
        </View>
        <If when={active() && empty()}>
          <View class="flex-1" />
        </If>
      </>
    );
  }
  return (
    <>
      <If when={p.session.chat.log.before() > 0}>
        <View class="items-center py-1">
          <Pill id="earlier-messages" label={p.session.chat.log.loading() ? "正在加载…" : "加载更早消息"}
            disabled={p.session.chat.log.loading()}
            onPress={() => void app.loadEarlier(p.session.chat)} />
        </View>
      </If>
      <If when={!empty()} else={<View class="flex-1" testID="conversation" onPress={() => {}} />}>
        <View class="flex-1 min-h-0">
          <Each of={panes().readers} key={(pane) => pane.slot}>
            {(pane) => {
              const active = () => pane().chat === p.session.chat;
              return (
                <View
                  class="absolute inset-0"
                  accessibilityElementsHidden={!active()}
                  style={{ visibility: active() ? "visible" : "hidden", pointerEvents: active() ? "auto" : "none" }}
                >
                  <Conversation
                    app={app}
                    chat={pane().chat}
                    hidden={!active()}
                    rightInset={nav.card.inset(p.height)}
                    finder={active() ? p.session.finder : undefined}
                    height={p.height}
                    onFile={showFile}
                    onReply={p.onQuote}
                    jumpRef={(jump) => (jumpToReply = jump)}
                    onEditQuote={(editing) => { if (active()) p.session.editingQuote.set(editing); }}
                    editingQuote={active() ? p.session.editingQuote() : undefined}
                    blocked={p.blocked || !active()}
                    onTask={showTask}
                    onStopTask={stopTask}
                    onRewind={(rewind) => nav.modal.set({ chat: p.session.chat, rewind })}
                  />
                </View>
              );
            }}
          </Each>
        </View>
      </If>
      <If when={editingQuote()}>
        {(active) => (
          <QuoteEditor
            quote={active().item}
            anchor={active().anchor}
            onSave={(quote) => {
              const id = active().item.id;
              p.session.chat.quotes.update((list) =>
                quote ? list.map((q) => q.id === id ? quote : q) : list.filter((q) => q.id !== id),
              );
            }}
            onClose={() => {
              p.session.editingQuote.set(undefined);
              p.onQuote();
            }}
          />
        )}
      </If>
      <Each of={panes().controls}>
        {(chat) => <Controls chat={chat()} />}
      </Each>
    </>
  );
}

function Workspace(p: { app: Daily; quit: ReturnType<typeof createQuit> }) {
  const { app, quit } = p;
  const width = signal(1420),
    height = signal(890);
  const right = () => app.right() && app.ready() && !!app.chat();
  const gap = 7;
  const available = () => width() - 2 * (gap + 1) - minConversationWidth;
  const compact = () => available() < 216 + 248;
  const drawer = signal(false);
  const captured = signal(false);
  const pinned = () => app.left() && !compact();
  const overlay = () => compact() && drawer();
  const leftOpen = () => pinned() || overlay();
  const leftPanel = panelMotion(leftOpen, "left", () => app.device.values().panelDurationMs);
  const rightPanel = panelMotion(right, "right", () => app.device.values().panelDurationMs);
  let body: ViewRef;
  const maxLeft = () => (compact() ? 358 : Math.min(358, available() - (right() ? 248 : 0)));
  const leftPreview = signal<number>();
  const leftWidth = () => Math.min(leftPreview() ?? app.leftWidth(), maxLeft());
  const leftInset = () => pinned() ? leftWidth() : gap;
  const maxRight = () => Math.min(current()[0]?.reviewing() ? 1120 : 520, available() - leftInset());
  let previous: Chat | undefined;
  let reader = {};
  const current = computed(() => {
    const c = app.chat();
    if (!previous?.follow || !c?.follow) reader = {};
    previous = c;
    return c ? [sessionView(c, reader)] : [];
  });
  const panelWidth = () => current()[0]?.reviewing() ? current()[0].reviewWidth : app.rightWidth;
  const finder = () => current()[0]?.finder;
  const rightWidth = () => Math.min(current()[0]?.rightPreview() ?? panelWidth()(), maxRight());
  const rightInset = () => right() ? rightWidth() + gap : 0;
  const canvasWidth = () => width() - leftInset() - rightInset() - gap - 2;
  effect(() => {
    if (right()) current()[0]?.inspected.set(true);
    else if (finder()?.request()?.scope === "panel") finder()?.close();
  });
  let editor: ComposerRef | undefined;
  let frame = 0;
  function focusEditor() {
    if (app.chat() && !nav.modal() && !overlay() && !captured() && !quit.pending() && !finder()?.request()) editor?.focus();
  }
  function resume() {
    drawer.set(false);
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(focusEditor);
  }
  cleanup(() => cancelAnimationFrame(frame));
  const nav = navigation(app, resume, canvasWidth, (query, target) => finder()?.open("chat", query, target));
  const win = currentWindow();
  app.visibility.reading = () => !!win.state()?.focused && quit.open() && !nav.modal() && !overlay() && !quit.pending();
  cleanup(() => { app.visibility.reading = () => false; });
  win.on("focusChange", ({ focused }) => {
    if (focused && app.visibility.reading()) app.chat()?.unread.set(false);
    if (focused && app.chat() && !finder()?.request() && !app.chat()?.terminal.focused() && !nav.modal() && !overlay() && !captured() && !quit.pending())
      editor?.focus();
  });
  void app.initialized.then(() => {
    if (app.ready() && !app.chat() && !quit.pending()) void nav.standalone();
  });
  effect(() => {
    const attrs = app.appearance.windowAttributes();
    try {
      win.set(attrs);
    } catch {
      void 0;
    }
  });
  function slide(panel: ReturnType<typeof panelMotion>) {
    if (reduceMotion() || app.device.values().panelDurationMs <= 0) return;
    panel.prepare();
    body.animateLayout({ type: "bezier", duration: app.device.values().panelDurationMs, bezier: motion.drawerBezier });
  }
  function toggleLeft() {
    slide(leftPanel);
    if (!compact()) return app.left.update((open) => !open);
    if (drawer()) return resume();
    if (right()) rightPanel.prepare();
    app.right.set(false);
    drawer.set(true);
  }
  function toggleTerminal(chat?: Chat) {
    if (!chat || chat !== app.chat() || app.managing() || quit.pending() || nav.modal() || captured() || overlay()) return;
    chat.terminal.toggle();
  }
  function terminalHeight(chat: Chat) {
    if (!chat.terminal.open()) return 0;
    return Math.min(chat.terminal.height(), terminalRoom(chat, height()));
  }
  function toggleRight(animate = true) {
    if (!app.chat()) return;
    if (animate) {
      slide(rightPanel);
      if (overlay()) leftPanel.prepare();
    }
    app.right.update((open) => !open);
    drawer.set(false);
  }
  const quoteOpen = () => !!current()[0]?.editingQuote();
  function addExcerpts(chat: Chat, parts: Excerpt[]) {
    if (chat !== app.chat() || app.managing() || nav.modal() || overlay() || captured() || quit.pending() || quoteOpen()) return false;
    if (!appendExcerpts(chat, parts)) return false;
    finder()?.close();
    resume();
    return true;
  }
  function canFillPrompt(c: Chat) {
    return isStandalone(c.project) && isBlankSession(c) && (c.codex.mode() === "confirm" || c.codex.mode() === "readOnly");
  }
  effect(() => {
    if (!app.ready() || !app.chat() || app.managing() || nav.creating() || quit.pending() ||
        nav.modal() || captured() || quoteOpen() || overlay()) return;
    return UrlScheme.on("open", ({ url }) => {
      const text = linkedPrompt(url);
      if (!text || nav.modal() || quit.pending()) return;
      nav.modal.set({
        title: "在独立对话中打开提示词？",
        body: "请核对链接中的内容。确认后只填入草稿。\n\n" + displayText(text),
        action: "填入草稿",
        accept: async () => {
          const current = app.chat();
          if (!current || !canFillPrompt(current)) {
            if (!await nav.linkedPrompt()) return;
          }
          const chat = app.chat();
          if (chat && canFillPrompt(chat)) chat.editDraft(text, []);
        },
      });
    });
  });
  effect(() => {
    if (!compact()) drawer.set(false);
    if (!app.ready() || quit.pending() || nav.modal() || captured() || quoteOpen()) return;
    return keymap.bind({
      "ctrl+`": () => toggleTerminal(app.chat()),
      "mod+b": toggleLeft,
      "mod+alt+b": () => toggleRight(),
      "mod+k": () => nav.modal.set("search"),
      "mod+shift+i": () => nav.modal.set("inbox"),
      "mod+,": () => nav.modal.set("settings"),
      ...(app.chat()?.terminal.focused() ? {} : {
        "mod+n": () => void nav.create(),
        "mod+f": () => {
          const search = finder();
          if (overlay() || !search) return;
          const c = app.chat();
          if (c?.log.before()) void app.loadEarlier(c, true);
          if (!right()) search.activate("chat");
          if (right() || app.chat()?.messages().length) search.start(!!app.chat()?.messages().length);
        },
      }),
      "mod+alt+n": () => void nav.standalone(),
    });
  });
  effect(() => {
    if (quit.pending() || nav.modal() || captured() || quoteOpen() || app.chat()?.terminal.focused()) return;
    if (overlay()) return keymap.bind("escape", resume, { when: "always", overFocused: true });
    const search = finder();
    if (search?.request()) return keymap.bind("escape", () => {
      const chat = search.request()?.scope === "chat";
      search.close();
      if (chat) resume();
    }, { when: "always", overFocused: true });
    const chat = app.chat();
    const edit = chat?.queueEdit();
    if (chat && edit) {
      const item = chat.queued().find((q) => q.key === edit.key);
      if (item) return keymap.bind("escape", () => app.manageQueue(chat, item, "cancel"), { when: "always" });
    }
    if (right()) return keymap.bind("escape", () => toggleRight(false), { when: "always" });
  });

  return (
    <View
      class="flex-1 bg-chrome"
      style={{ cursor: app.device.values().pointerCursor ? "pointer" : undefined }}
      onLayout={(e) => {
        width.set(e.bounds.size.width);
        height.set(e.bounds.size.height);
      }}
    >
      <View
        ref={(node) => (body = node)}
        class="flex-1 min-w-0 flex-row"
        style={{ marginLeft: leftInset(), marginRight: gap, marginVertical: gap }}
      >
        <Main
          nav={nav}
          onConflict={quit.request}
          finder={finder()}
          left={pinned()}
          toggleRight={toggleRight}
          toggleTerminal={toggleTerminal}
          height={height()}
          rightInset={rightInset()}
          parent={canvasWidth() >= 880 && app.chat() ? app.sideParent(app.chat()!) : undefined}
        >
          <WorkspaceCanvas
            app={app}
            panel={nav.card}
            worktrees={nav.worktrees}
            height={height() - (app.chat() ? terminalHeight(app.chat()!) : 0)}
            showChanges={() => {
              const session = current()[0];
              session?.task.set(undefined);
              session?.requested.set({ path: "", changes: true, workspace: true });
              if (!app.right()) toggleRight();
            }}
            onSwitch={(branch) => {
              const session = current()[0];
              session?.branch.set(branch);
              session?.revision.update((n) => n + 1);
            }}
          >
            <If
              when={app.ready() && current().length}
              else={
                <View class="flex-1 items-center justify-center pb-[44px] px-6" testID="conversation">
                  <If when={app.ready() && app.error() && !nav.creating()}>
                    <View class="items-center gap-5" testID="workspace-failed">
                      <Label size={18} weight={500}>无法创建独立工作区</Label>
                      <View class="flex-row gap-2">
                        <Pill id="add-project" label={t("Add project")} onPress={nav.add} />
                        <Pill id="retry-workspace" label="重试" primary onPress={nav.standalone} />
                      </View>
                    </View>
                  </If>
                </View>
              }
            >
              <Each of={current()} key={(s) => s.reader}>
                {(c) => (
                  <Session
                    nav={nav}
                    toggleRight={toggleRight}
                    session={c()}
                    editor={(node) => (editor = node)}
                    height={height() - terminalHeight(c().chat)}
                    blocked={quit.pending() || app.managing() || !!nav.modal() || overlay()}
                    capture={captured.set}
                    onQuote={() => {
                      const chat = c().chat;
                      cancelAnimationFrame(frame);
                      frame = requestAnimationFrame(() => {
                        if (app.chat() !== chat || app.managing() || nav.modal() || overlay() || captured() || quit.pending()) return;
                        editor?.focus();
                        editor?.setSelection(chat.draft().length);
                      });
                    }}
                  />
                )}
              </Each>
            </If>
          </WorkspaceCanvas>
          <Each of={current()}>
            {(c) => (
              <If when={c().chat.terminal.open()}>
                <TerminalPanel
                  chat={c().chat}
                  onExcerpt={(parts) => addExcerpts(c().chat, parts)}
                  max={terminalRoom(c().chat, height())}
                  blocked={quit.pending() || app.managing() || !!nav.modal() || overlay() || captured()}
                  hide={() => toggleTerminal(c().chat)}
                  resume={() => {
                    drawer.set(false);
                    cancelAnimationFrame(frame);
                    focusEditor();
                    frame = requestAnimationFrame(focusEditor);
                  }}
                />
              </If>
            )}
          </Each>
        </Main>
        <Each of={current()}>
          {(c) => (
            <If when={c().inspected()}>
              <View
                testID="right-panel"
                onMouseUp={() => c().finder.activate("panel")}
                onFocusIn={() => c().finder.activate("panel")}
                class="absolute top-0 bottom-0 right-0"
                accessibilityElementsHidden={!app.right()}
                style={rightPanel.style(rightWidth())}
              >
                <Inspector
                  app={app}
                  onExcerpt={(parts) => app.right() && addExcerpts(c().chat, parts)}
                  finder={c().finder}
                  chat={c().chat}
                  close={toggleRight}
                  revision={c().revision()}
                  width={rightWidth()}
                  reviewing={c().reviewing.set}
                  requested={c().requested()}
                  onBranch={c().branch.set}
                  tasks={{
                    open: c().taskTabs,
                    active: c().task,
                    record: (id: string) => c().tasks().find((record) => record.id === id),
                    select: c().task.set,
                    close: (id: string) => {
                      const open = c().taskTabs().filter((task) => task !== id);
                      c().taskTabs.set(open);
                      if (c().task() === id) c().task.set(open.at(-1));
                    },
                  }}
                />
                <Resize
                  value={panelWidth()}
                  preview={c().rightPreview}
                  size={rightWidth()}
                  min={248}
                  max={maxRight()}
                  edge="left"
                />
              </View>
            </If>
          )}
        </Each>
      </View>
      <If when={compact() && leftPanel.visible()}>
        <Button
          class="absolute inset-0 bg-black/40"
          style={{ opacity: leftPanel.progress, pointerEvents: overlay() ? "auto" : "none" }}
          accessibilityElementsHidden={!overlay()}
          accessibilityLabel="Close sidebar"
          onPress={() => toggleLeft()}
        />
      </If>
      <View
        class="absolute top-0 bottom-0 left-0 overflow-hidden"
        accessibilityElementsHidden={!leftOpen()}
        style={leftPanel.style(leftWidth())}
      >
        <View class="flex-1" style={!compact() && leftPanel.pinnedContent(leftWidth())}>
          <Sidebar nav={nav} open={leftOpen()} />
        </View>
        <Resize
          edge="right"
          value={app.leftWidth}
          preview={leftPreview}
          size={leftWidth()}
          min={216}
          max={maxLeft()}
        />
      </View>
      <SidebarControls nav={nav} open={leftOpen()} progress={leftPanel.progress} toggle={toggleLeft} />
      <If when={app.ready() && (app.device.values().inApp || app.device.values().notifications)}>
        <SessionNotices nav={nav} />
      </If>
      <Dialogs nav={nav} width={width()} height={height()} />
      <If when={quit.pending()}>
        <QuitDialog quit={quit} />
      </If>
    </View>
  );
}

function App() {
  setColorScheme("dark");
  const app = createDaily();
  const appearanceSettings = { ...display, font: () => (app.device.values().uiFont === "System" ? "System" : "Geist") };
  const quit = createQuit(app);
  return (
    <Window
      id="main"
      title="Kavo"
      open={quit.open()}
      onOpenChange={(e) => {
        if (!e.open) quit.closeWindow();
      }}
      closeOnPress={!quit.pending()}
      defaultSize={{ width: 1420, height: 890 }}
      minSize={{ width: 780, height: 520 }}
      titleBar={
        platform.os === "macos"
          ? { style: "hidden", height: titleBarHeight, controlsOffset: { x: 14, y: titleBarHeight / 2 - 7 } }
          : {}
      }
    >
      {() => (
        <appearance.Provider value={appearanceSettings}>
          <If when={app.historyInUse()} else={<Workspace app={app} quit={quit} />}>
            <View class="flex-1 items-center justify-center bg-canvas gap-3 px-6">
              <Label size={18} weight={500}>另一份 Kavo 正在使用本地记录</Label>
              <Body size={13}>请先在另一份 Kavo 中按 ⌘Q 完全退出。只关闭窗口仍会占用记录。</Body>
              <View class="flex-row gap-2">
                <Pill label="退出当前 Kavo" onPress={quit.request} />
                <Pill
                  id="reopen-history"
                  label={app.reopeningHistory() ? "正在打开…" : "重新打开记录"}
                  disabled={app.reopeningHistory()}
                  onPress={app.reopenHistory}
                />
              </View>
            </View>
          </If>
        </appearance.Provider>
      )}
    </Window>
  );
}

mount(App);
