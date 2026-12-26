import {
  Canvas,
  cleanup,
  computed,
  effect,
  keymap,
  mount,
  Path2D,
  platform,
  setColorScheme,
  signal,
  View,
  type InputRef,
  type JSX,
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

function Greeting(p: { short: boolean }) {
  return (
    <View
      testID="greeting"
      class="items-center"
      style={{ gap: p.short ? 10 : 17, marginBottom: p.short ? 16 : 26 }}
    >
      <Canvas
        class={p.short ? "size-8" : "size-12"}
        draw={(ctx, size) => {
          ctx.scale(size.width / 48, size.height / 48);
          const silver = ctx.createLinearGradient(0, 3, 0, 45);
          silver.addColorStop(0, "#FBFBFB");
          silver.addColorStop(1, "#A1A1A1");
          ctx.fillStyle = silver;
          ctx.fill(new Path2D("M4 5 L15 5 L15 43 L4 43 Z"));
          const fold = ctx.createLinearGradient(22, 23, 35, 43);
          fold.addColorStop(0, "#737373");
          fold.addColorStop(1, "#D8D8D8");
          ctx.fillStyle = fold;
          ctx.fill(new Path2D("M15 24 L29 24 L45 43 L31 43 Z"));
          ctx.fillStyle = silver;
          ctx.fill(new Path2D("M15 24 L31 5 L45 5 L29 24 Z"));
        }}
      />
      <Label size={p.short ? 22 : 26} weight={450} color="#EAEAEA">
        今天想做什么？
      </Label>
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

function Main(p: Shell & { children: JSX.Element }) {
  const { app } = p.nav;
  return (
    <View
      class="flex-1 min-w-0 bg-[#161616] border border-[#FFFFFF16] rounded-[13px] overflow-hidden"
      testID="workspace"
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
    rightWidth: number;
    maxRight: number;
    onQuote: () => void;
    blocked: boolean;
    capture: (active: boolean) => void;
  },
) {
  const { chat, nav } = p;
  const { app } = nav;
  const inspected = signal(false);
  const branch = signal("");
  const requested = signal<{ path: string; changes: boolean }>();
  const empty = () => !chat.messages().length;
  function showFile(path: string, changes = false) {
    requested.set({ path, changes });
    app.right.set(true);
  }
  effect(() => {
    if (app.right()) inspected.set(true);
  });
  return (
    <>
      <Main {...p}>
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
          <View
            class="w-full self-center"
            style={{
              maxWidth: p.height < 680 ? 784 : 814,
              paddingHorizontal: p.height < 680 ? 16 : 31,
              paddingBottom: empty() && p.height >= 680 ? p.height * 0.09 : p.height < 680 ? 6 : 10,
            }}
          >
            <If when={empty() && isStandalone(chat.project)}>
              <Greeting short={p.height < 680} />
            </If>
            <If when={empty() && !isStandalone(chat.project)}>
              <View
                class="items-center justify-center flex-row"
                style={{ marginBottom: p.height < 680 ? 12 : 22 }}
              >
                <Label weight={500} size={p.height < 680 ? 22 : 26}>
                  要在
                </Label>
                <Button
                  testID="choose-project"
                  accessibilityLabel={t("Choose project")}
                  tooltip={<Tooltip>{chat.project.path}</Tooltip>}
                  class={row + " shrink min-w-0 gap-1 mx-1 px-1.5 py-0.5"}
                  onPress={nav.chooseProject}
                >
                  <View class="shrink">
                    <Label literal middle weight={500} size={p.height < 680 ? 22 : 26}>
                      {chat.project.name}
                    </Label>
                  </View>
                  <Icon name="down" size={18} />
                </Button>
                <Label weight={500} size={p.height < 680 ? 22 : 26}>
                  中构建什么？
                </Label>
              </View>
            </If>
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
          class="ml-[7px]"
          style={{ width: p.rightWidth, display: app.right() ? "flex" : "none" }}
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
            size={p.rightWidth}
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
  const maxLeft = () => (compact() ? 358 : Math.min(358, available() - (right() ? 248 : 0)));
  const leftWidth = () => Math.min(app.leftWidth(), maxLeft());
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
  function toggleLeft() {
    if (!compact()) return app.left.update((open) => !open);
    if (drawer()) return resume();
    app.right.set(false);
    drawer.set(true);
  }
  function toggleRight() {
    if (app.chat()) app.right.update((open) => !open);
    drawer.set(false);
  }
  effect(() => {
    if (!compact()) drawer.set(false);
    if (!app.ready() || quit.pending() || nav.modal() || captured()) return;
    return keymap.bind({
      "mod+b": toggleLeft,
      "mod+alt+b": toggleRight,
      "mod+k": () => nav.modal.set("search"),
      "mod+,": () => nav.modal.set("settings"),
      "mod+n": () => void nav.create(),
      "mod+alt+n": () => void nav.standalone(),
    });
  });
  effect(() => {
    if (quit.pending() || nav.modal() || captured()) return;
    if (overlay()) return keymap.bind("escape", resume, { when: "always", overFocused: true });
    if (right()) return keymap.bind("escape", toggleRight, { when: "always" });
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
                rightWidth={Math.min(app.rightWidth(), maxRight())}
                maxRight={maxRight()}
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
      <If when={overlay()}>
        <Button
          class="absolute inset-0 bg-black/40"
          accessibilityLabel="Close sidebar"
          onPress={resume}
        />
      </If>
      <View
        class="absolute top-0 bottom-0 left-0"
        style={{ width: leftWidth(), display: pinned() || overlay() ? "flex" : "none" }}
      >
        <Sidebar nav={nav} toggleLeft={toggleLeft} />
        <Resize edge="right" value={app.leftWidth} size={leftWidth()} min={216} max={maxLeft()} />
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
