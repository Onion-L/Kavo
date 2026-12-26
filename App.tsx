import {
  AnimatedValue,
  cleanup,
  computed,
  effect,
  keymap,
  mount,
  platform,
  reduceMotion,
  setColorScheme,
  signal,
  View,
  type InputRef,
  type JSX,
  type ViewRef,
} from "nsh";
import { Button } from "nsh/base";
import { currentWindow, Window } from "nsh/desktop";
import { Tooltip } from "./components/ui";
import { appearance, Icon, Label, row, t, tones } from "./components/workspace/controls";
import { createDaily, isStandalone, type Chat, type Daily } from "./components/workspace/daily";
import { Conversation, Decision } from "./components/workspace/Conversation";
import { Composer } from "./components/workspace/daily/Composer";
import { Inspector } from "./components/workspace/daily/Inspector";
import { Dialogs, Header, navigation, Sidebar } from "./components/workspace/daily/Navigation";
import { createQuit, QuitDialog } from "./components/workspace/daily/Quit";
import { minConversationWidth, Resize } from "./components/workspace/daily/Resize";
import { panelMotion } from "./components/workspace/daily/panelMotion";
import { motion } from "./components/workspace/motion";
import { Body, Pill } from "./components/workspace/overlays";

const display = {
  chinese: () => true,
  font: () => "Geist",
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

function Greeting(p: { nav: ReturnType<typeof navigation>; chat: Chat; short: boolean }) {
  const { nav, chat } = p;
  const solo = isStandalone(chat.project);
  const size = () => p.short ? 22 : 28;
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
          class={row + " h-7 px-2"}
          onPress={nav.chooseProject}
        >
          <Label size={14}>No project</Label>
        </Button>
      </If>
      <If when={!solo}>
        <Button
          testID="choose-project"
          accessibilityLabel={t("Choose project")}
          tooltip={<Tooltip>{chat.project.path}</Tooltip>}
          class={row + " max-w-full px-1.5"}
          onPress={nav.chooseProject}
        >
          <View class="shrink">
            <Label literal middle size={size()} weight={350}>
              {"要在 " + chat.project.name + " 中构建什么？"}
            </Label>
          </View>
        </Button>
        <Button testID="start-without-project" class={row + " h-7 px-2"} onPress={nav.standalone}>
          <Label size={14} color="#A1A1A1">或不使用项目开始</Label>
        </Button>
      </If>
    </View>
  );
}

type Shell = {
  nav: ReturnType<typeof navigation>;
  left: boolean;
  toggleLeft: () => void;
  toggleRight: () => void;
  height: number;
};

function Main(p: Shell & { children: JSX.Element; rightInset?: number }) {
  const { app } = p.nav;
  return (
    <View
      class="flex-1 min-w-0 bg-[#161616] border border-[#FFFFFF16] rounded-[13px] overflow-hidden"
      testID="workspace"
      style={{ marginRight: p.rightInset ?? 0 }}
    >
      <Header
        nav={p.nav}
        left={p.left}
        toggleLeft={p.toggleLeft}
        toggleRight={p.toggleRight}
        short={p.height < 680}
      />
      <If when={app.unsaved()}>
        <Button
          testID="save-retry"
          class="self-center flex-row items-center gap-2"
          onPress={() => void app.flush()}
        >
          <Notice text={app.unsaved()} />
          <Label>重试保存</Label>
        </Button>
      </If>
      <If when={app.error() && !p.nav.modal()}>
        <Notice text={app.error()} />
      </If>
      {p.children}
    </View>
  );
}

function Session(
  p: Shell & {
    chat: Chat;
    editor: (ref: InputRef) => void;
    maxRight: number;
    rightPanel: ReturnType<typeof panelMotion>;
    onQuote: () => void;
    blocked: boolean;
    capture: (active: boolean) => void;
  },
) {
  const { chat, nav } = p;
  const { app } = nav;
  const inspected = signal(false);
  const rightPreview = signal<number>();
  const rightWidth = () => Math.min(rightPreview() ?? app.rightWidth(), p.maxRight);
  const branch = signal("");
  const requested = signal<{ path: string; changes: boolean }>();
  const empty = computed(() => !chat.messages().length);
  const inset = () => p.height < 680 ? 16 : 31;
  const greeting = signal(empty());
  const opacity = new AnimatedValue(1);
  let composer: ViewRef;
  let greetingY = 0;
  // A restored conversation starts nonempty. Only a locally accepted first
  // message moves the existing editor; subsequent deltas leave it alone.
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
  function showFile(path: string, changes = false) {
    requested.set({ path, changes });
    if (!app.right()) p.toggleRight();
  }
  effect(() => {
    if (app.right()) inspected.set(true);
  });
  return (
    <>
      <Main {...p} rightInset={app.right() ? rightWidth() + 7 : 0}>
        <View class="flex-1 min-w-0 min-h-0" testID="conversation">
          <If when={!empty()} else={<View class="flex-1" />}>
            <Conversation
              app={app}
              chat={chat}
              height={p.height}
              onFile={showFile}
              onQuote={p.onQuote}
            />
          </If>
          <If when={greeting()}>
            <View
              class="w-full self-center"
              accessibilityElementsHidden={!empty()}
              onLayout={({ bounds }) => {
                if (empty()) greetingY = bounds.origin.y;
              }}
              style={{
                opacity,
                maxWidth: 736 + inset() * 2,
                paddingHorizontal: inset(),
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
            ref={(node) => (composer = node)}
            style={{
              maxWidth: 736 + inset() * 2,
              paddingHorizontal: inset(),
              paddingBottom: empty() && p.height >= 680 ? p.height * 0.1 : p.height < 680 ? 6 : 10,
            }}
          >
            <Decision app={app} chat={chat} onFile={showFile} />
            <Composer
              app={app}
              chat={chat}
              editor={p.editor}
              height={p.height}
              branch={branch()}
              configure={nav.configure}
              onProject={() => (empty() ? nav.chooseProject() : p.toggleRight())}
              blocked={p.blocked}
              capture={p.capture}
            />
          </View>
          <If when={empty()}>
            <View class="flex-1" />
          </If>
        </View>
      </Main>
      <If when={inspected()}>
        <View
          testID="right-panel"
          class="absolute top-0 bottom-0 right-0"
          accessibilityElementsHidden={!app.right()}
          style={p.rightPanel.style(rightWidth())}
        >
          <Inspector
            app={app}
            chat={chat}
            close={p.toggleRight}
            requested={requested()}
            onBranch={branch.set}
          />
          <Resize
            value={app.rightWidth}
            preview={rightPreview}
            size={rightWidth()}
            min={248}
            max={p.maxRight}
            edge="left"
          />
        </View>
      </If>
    </>
  );
}

function Workspace(p: { app: Daily; quit: ReturnType<typeof createQuit> }) {
  const { app, quit } = p;
  const width = signal(1420),
    height = signal(890);
  const right = () => app.right() && !!app.chat();
  // Reserve both insets, the main border and the gap before the inspector.
  const available = () => width() - 16 - minConversationWidth;
  const compact = () => available() < 216 + 248;
  const drawer = signal(false);
  const captured = signal(false);
  const pinned = () => app.left() && !compact();
  const overlay = () => compact() && drawer();
  const leftPanel = panelMotion(() => pinned() || overlay(), "left");
  const rightPanel = panelMotion(right, "right");
  let body: ViewRef;
  const maxLeft = () => (compact() ? 358 : Math.min(358, available() - (right() ? 248 : 0)));
  const leftPreview = signal<number>();
  const leftWidth = () => Math.min(leftPreview() ?? app.leftWidth(), maxLeft());
  const maxRight = () => Math.min(520, available() - (pinned() ? leftWidth() : 7));
  const current = computed(() => {
    const c = app.chat();
    return c ? [c] : [];
  });
  let editor: InputRef | undefined;
  let frame = 0;
  function resume() {
    drawer.set(false);
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (app.chat() && !nav.modal() && !overlay() && !quit.pending()) editor?.focus();
    });
  }
  cleanup(() => cancelAnimationFrame(frame));
  const nav = navigation(app, resume);
  // A background launch can lose the initial autoFocus when macOS activates the window.
  currentWindow().on("focusChange", ({ focused }) => {
    if (focused && app.chat() && !nav.modal() && !overlay() && !captured() && !quit.pending())
      editor?.focus();
  });
  void app.initialized.then(() => {
    if (app.ready() && !app.chat() && !quit.pending()) void nav.standalone();
  });
  function slide(panel: ReturnType<typeof panelMotion>) {
    if (reduceMotion()) return;
    panel.prepare();
    body.animateLayout({ type: "bezier", duration: motion.panel, bezier: motion.drawerBezier });
  }
  function toggleLeft(animate = true) {
    if (animate) slide(leftPanel);
    if (!compact()) return app.left.update((open) => !open);
    if (drawer()) return resume();
    if (animate && right()) rightPanel.prepare();
    app.right.set(false);
    drawer.set(true);
  }
  function toggleRight(animate = true) {
    if (!app.chat()) return;
    if (animate) slide(rightPanel);
    app.right.update((open) => !open);
    drawer.set(false);
  }
  effect(() => {
    if (!compact()) drawer.set(false);
    if (!app.ready() || quit.pending() || nav.modal() || captured()) return;
    return keymap.bind({
      "mod+b": () => toggleLeft(false),
      "mod+alt+b": () => toggleRight(false),
      "mod+k": () => nav.modal.set("search"),
      "mod+,": () => nav.modal.set("settings"),
      "mod+n": () => void nav.create(),
      "mod+alt+n": () => void nav.standalone(),
    });
  });
  effect(() => {
    if (quit.pending() || nav.modal() || captured()) return;
    if (overlay()) return keymap.bind("escape", resume, { when: "always", overFocused: true });
    if (right()) return keymap.bind("escape", () => toggleRight(false), { when: "always" });
  });

  return (
    <View
      class="flex-1 bg-[#0A0A0A]"
      onLayout={(e) => {
        width.set(e.bounds.size.width);
        height.set(e.bounds.size.height);
      }}
    >
      <View
        ref={(node) => (body = node)}
        class="flex-1 min-w-0 flex-row my-[7px] mr-[7px]"
        style={{ marginLeft: pinned() ? leftWidth() : 7 }}
      >
        <If
          when={app.ready() && current().length}
          else={
            <Main
              nav={nav}
              left={pinned()}
              toggleLeft={toggleLeft}
              toggleRight={toggleRight}
              height={height()}
            >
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
            </Main>
          }
        >
          <Each of={current()}>
            {(c) => (
              <Session
                nav={nav}
                left={pinned()}
                toggleLeft={toggleLeft}
                toggleRight={toggleRight}
                chat={c()}
                editor={(node) => (editor = node)}
                maxRight={maxRight()}
                rightPanel={rightPanel}
                height={height()}
                blocked={quit.pending() || !!nav.modal() || overlay()}
                capture={captured.set}
                onQuote={() => {
                  const chat = c();
                  cancelAnimationFrame(frame);
                  frame = requestAnimationFrame(() => {
                    if (app.chat() !== chat || nav.modal() || captured() || quit.pending()) return;
                    editor?.focus();
                    editor?.setSelection(chat.draft().length);
                  });
                }}
              />
            )}
          </Each>
        </If>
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
        class="absolute top-0 bottom-0 left-0"
        accessibilityElementsHidden={!pinned() && !overlay()}
        style={leftPanel.style(leftWidth())}
      >
        <Sidebar nav={nav} toggleLeft={toggleLeft} />
        <Resize
          edge="right"
          value={app.leftWidth}
          preview={leftPreview}
          size={leftWidth()}
          min={216}
          max={maxLeft()}
        />
      </View>
      <Dialogs nav={nav} height={height()} />
      <If when={quit.pending()}>
        <QuitDialog quit={quit} />
      </If>
    </View>
  );
}

function App() {
  setColorScheme("dark");
  // The application owns the connections even when its last window is gone.
  const app = createDaily();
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
          ? { style: "hidden", height: 42, controlsOffset: { x: 14, y: 15 } }
          : {}
      }
    >
      {() => (
        <appearance.Provider value={display}>
          <Workspace app={app} quit={quit} />
        </appearance.Provider>
      )}
    </Window>
  );
}

mount(App);
