import {
  cleanup,
  computed,
  effect,
  keymap,
  mount,
  platform,
  setColorScheme,
  signal,
  View,
  type InputRef,
} from "nsh";
import { Button } from "nsh/base";
import { Window } from "nsh/desktop";
import { Tooltip } from "./components/ui";
import { appearance, Icon, Label, t, tones } from "./components/workspace/controls";
import { createDaily, type Chat, type Daily } from "./components/workspace/daily";
import { Conversation, Decision } from "./components/workspace/Conversation";
import { Composer } from "./components/workspace/daily/Composer";
import { Inspector } from "./components/workspace/daily/Inspector";
import { Dialogs, Header, navigation, Sidebar } from "./components/workspace/daily/Navigation";
import { createQuit, QuitDialog } from "./components/workspace/daily/Quit";
import { minConversationWidth, Resize } from "./components/workspace/daily/Resize";
import { Body } from "./components/workspace/overlays";

const display = {
  chinese: () => true,
  font: () => "Geist",
  accent: () => "#7ADBC3",
  canvas: () => "#161719",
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

function Welcome(p: { add: () => void }) {
  return (
    <View class="items-center gap-6" testID="welcome">
      <Label size={26} weight={500} color="#E9EAEC">
        Start with a local folder
      </Label>
      <Button
        class="h-10 flex-row items-center gap-2 px-5 rounded-[10px] bg-[#E9EAEC] hover:bg-[#FFFFFF] active:bg-[#CCCCCC]"
        testID="add-project"
        accessibilityLabel={t("Add project")}
        onPress={p.add}
      >
        <Icon name="dashed" color="#161719" />
        <Label color="#161719" weight={500} size={14}>
          Add project
        </Label>
      </Button>
    </View>
  );
}

function Session(p: {
  app: Daily;
  chat: Chat;
  editor: (ref: InputRef) => void;
  rightWidth: number;
  maxRight: number;
  closePanel: () => void;
  height: number;
  blocked: boolean;
  capture: (active: boolean) => void;
}) {
  const { app, chat } = p;
  const inspected = signal(false);
  const branch = signal("");
  const requested = signal<{ path: string }>();
  const empty = () => !chat.messages().length;
  function showFile(path: string) {
    requested.set({ path });
    app.right.set(true);
  }
  effect(() => {
    if (app.right()) inspected.set(true);
  });
  return (
    <View class="flex-1 min-h-0 flex-row">
      <View class="flex-1 min-w-0 min-h-0" testID="conversation">
        <If when={!empty()} else={<View class="flex-1" />}>
          <Conversation app={app} chat={chat} onFile={showFile} />
        </If>
        <View
          class="w-full max-w-[768px] px-4 self-center"
          style={{ paddingBottom: empty() ? 44 : p.height < 660 ? 6 : 12 }}
        >
          <If when={empty()}>
            <View class="items-center mb-6" tooltip={<Tooltip>{chat.project.path}</Tooltip>}>
              <Label literal middle weight={500} size={p.height < 660 ? 22 : 26} color="#E9EAEC">
                {t("What would you like to do in {project}?").replace(
                  "{project}",
                  () => chat.project.name,
                )}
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
            blocked={p.blocked}
            capture={p.capture}
          />
        </View>
        <If when={empty()}>
          <View class="flex-1" />
        </If>
      </View>
      <If when={inspected()}>
        <View
          testID="right-panel"
          style={{ width: p.rightWidth, display: app.right() ? "flex" : "none" }}
        >
          <Inspector
            app={app}
            chat={chat}
            close={p.closePanel}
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
    </View>
  );
}

function Workspace(p: { app: Daily; quit: ReturnType<typeof createQuit> }) {
  const { app, quit } = p;
  const width = signal(1420),
    height = signal(890);
  const right = () => app.right() && !!app.chat();
  const available = () => width() - 10 - minConversationWidth;
  const compact = () => right() && available() < 216 + 248;
  const drawer = signal(false);
  const captured = signal(false);
  const pinned = () => app.left() && !compact();
  const overlay = () => compact() && drawer();
  const maxLeft = () => (compact() ? 396 : Math.min(396, available() - (right() ? 248 : 0)));
  const leftWidth = () => Math.min(app.leftWidth(), maxLeft());
  const maxRight = () => Math.min(520, available() - (pinned() ? leftWidth() : 8));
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
  function toggleLeft() {
    if (compact()) drawer.update((open) => !open);
    else app.left.update((open) => !open);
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
      "mod+n": () => nav.create(),
    });
  });
  effect(() => {
    if (quit.pending() || nav.modal() || captured()) return;
    if (overlay()) return keymap.bind("escape", resume, { when: "always", overFocused: true });
    if (right()) return keymap.bind("escape", toggleRight, { when: "always" });
  });

  return (
    <View
      class="flex-1 bg-[#0E0F10]"
      onLayout={(e) => {
        width.set(e.bounds.size.width);
        height.set(e.bounds.size.height);
      }}
    >
      <View
        class="flex-1 min-w-0 my-2 mr-2 rounded-xl border border-[#FFFFFF14] bg-[#161719] overflow-hidden"
        style={{ marginLeft: pinned() ? leftWidth() : 8 }}
        testID="workspace"
      >
        <Header nav={nav} left={pinned()} toggleLeft={toggleLeft} toggleRight={toggleRight} />
        <If when={app.unsaved()}>
          <Button
            testID="save-retry"
            class="self-center flex-row items-center gap-2"
            onPress={() => void app.flush()}
          >
            <Notice text={app.unsaved()} />
            <Label color="#7ADBC3">重试保存</Label>
          </Button>
        </If>
        <If when={app.error() && !nav.modal()}>
          <Notice text={app.error()} />
        </If>
        <If
          when={app.ready() && current().length}
          else={
            <View class="flex-1 items-center justify-center pb-[44px] px-6" testID="conversation">
              <If
                when={app.ready()}
                else={
                  <If when={!app.error()}>
                    <Label>Loading…</Label>
                  </If>
                }
              >
                <Welcome add={nav.add} />
              </If>
            </View>
          }
        >
          <Each of={current()}>
            {(c) => (
              <Session
                app={app}
                chat={c()}
                editor={(node) => (editor = node)}
                rightWidth={Math.min(app.rightWidth(), maxRight())}
                maxRight={maxRight()}
                height={height()}
                blocked={quit.pending() || !!nav.modal() || overlay()}
                capture={captured.set}
                closePanel={toggleRight}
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
        <Sidebar nav={nav} />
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
          ? { style: "hidden", height: 42, controlsOffset: { x: 14, y: 14 } }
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
