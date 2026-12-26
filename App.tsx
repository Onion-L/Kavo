import { Gallery } from "./components/workspace/Images";
import { Resize, RightPanel, Terminal } from "./components/workspace/Panels";
import { Pages } from "./components/workspace/Pages";
import { Confirm } from "./components/workspace/overlays";
import {
  computed,
  effect,
  setColorScheme,
  colorScheme,
  Image,
  keymap,
  mount,
  platform,
  signal,
  View,
} from "nsh";
import { Button } from "nsh/base";
import { Window } from "nsh/desktop";
import { Settings } from "./components/workspace/Settings";
import {
  appearance,
  Action,
  Choices,
  type Glyph,
  Icon,
  ink,
  Label,
  muted,
  PanelIcon,
  row,
} from "./components/workspace/controls";
import { Composer } from "./components/workspace/Composer";
import { createPreview, type Preview } from "./components/workspace/preview";
import { ProjectPicker, FolderPicker, Sidebar } from "./components/workspace/Sidebar";
import { Transcript } from "./components/workspace/Transcript";

function Changes(p: { app: Preview; show: () => void }) {
  const chat = p.app.chat;
  return (
    <View class="w-[294px] pr-[14px] pt-2" testID="changes">
      <View class="rounded-xl border border-[#dedede] dark:border-[#303030] bg-[#ffffff] dark:bg-[#181818] px-3 py-2">
        <Button class={row + " h-[27px] px-[4px]"} onPress={p.show}>
          <Label color={muted}>Changes</Label>
        </Button>
        <Button class={row + " h-[32px] px-[6px] gap-4"} onPress={p.show}>
          <Icon name="branch" size={14} color={ink} />
          <Label flex>
            {chat().project()} · {chat().branch()}
          </Label>
          <Label color="#868686">
            {chat().panel.changes().length ? chat().panel.changes().length + " files" : "+0 -0"}
          </Label>
        </Button>
      </View>
    </View>
  );
}

const editors: Record<string, Glyph> = {
  Finder: "finder",
  "VS Code": "vscode",
  Cursor: "cursor",
  Zed: "zed",
  PyCharm: "pycharm",
  Terminal: "shell",
  Ghostty: "ghostty",
};
function App() {
  const app = createPreview();
  const { chat, index, history } = app;
  const width = signal(1440),
    height = signal(890);
  const sidebar = signal(true);
  const controls = signal(true);
  const files = () => chat().panel.dock();
  const terminal = () => chat().panel.terminal();
  const sidebarWidth = signal(267),
    terminalHeight = signal(280);
  const leftWidth = () => (sidebar() ? Math.min(sidebarWidth(), width() - 500) : 0);
  const available = () => width() - leftWidth();
  const takeover = () => files() && chat().panel.expanded();
  const toggleTerminal = () => chat().panel.terminal.update((v) => !v);
  function git() {
    if (available() < 720) sidebar.set(false);
    chat().panel.open("Git");
  }
  const { settings, picker } = app;
  const chooseProject = () => picker.set("projects");
  const editor = signal("Zed");
  const hasChat = () => !!chat().title();
  const canFit = computed(() => available() >= 757);
  const showChanges = () => !chat().live() && controls() && hasChat() && canFit() && !files();
  const toggleFiles = () => {
    if (!files() && !canFit()) sidebar.set(false);
    chat().panel.expanded.set(false);
    chat().panel.dock.update((v) => !v);
  };
  const toggleControls = () => {
    const show = !showChanges();
    if (show && !canFit()) sidebar.set(false);
    chat().panel.dock.set(false);
    chat().panel.expanded.set(false);
    controls.set(show);
  };

  const blocked = () =>
    !!(settings() || picker() || app.prompt() || app.gallery() || app.routineDraft());
  function navigate(delta: number) {
    const list = app.navigation();
    if (list.length) app.select(list[(list.indexOf(chat()) + delta + list.length) % list.length]);
  }
  const commands: Record<string, () => void> = {
    "Toggle left sidebar": () => sidebar.update((v) => !v),
    "Toggle right sidebar": toggleFiles,
    "Toggle terminal": toggleTerminal,
    "New session": chooseProject,
    "Next session": () => navigate(1),
    "Previous session": () => navigate(-1),
    "Archive session": () => {
      if (hasChat()) app.archive([chat()]);
    },
  };
  effect(() => {
    const unbind = Object.entries(app.shortcuts()).map(([name, combo]) =>
      keymap.bind(
        combo,
        () => {
          if (blocked()) return;
          if (commands[name]) commands[name]();
          else {
            const target = app.navigation()[Number(name.split(" ").at(-1)) - 1];
            if (target) app.select(target);
          }
        },
        { when: combo.endsWith("+tab") ? "always" : undefined },
      ),
    );
    return () => unbind.forEach((off) => off());
  });
  keymap.bind("mod+,", () => {
    if (!blocked()) settings.set("General");
  });
  effect(() => {
    if (!blocked() && (app.page() === "Scheduled" || app.page() === "Usage"))
      return keymap.bind("escape", () => app.page.set("Chat"), {
        when: "always",
        overFocused: true,
      });
  });
  const display = {
    chinese: app.chinese,
    font: () => app.pref("Font", "Geist"),
    accent: () => app.pref("accent", "#f1f1f1"),
  };
  effect(() => {
    const theme = app.pref("Appearance", "Dark");
    setColorScheme(theme === "Dark" ? "dark" : theme === "Light" ? "light" : "system");
  });
  const canvas = () => {
    const light = colorScheme() === "light";
    const name = app.pref(light ? "Light theme" : "Dark theme");
    return (
      app.themes().find((t) => t.name === name)?.canvas ??
      (light ? (name === "Paper" ? "#faf7f0" : "#fff") : name === "Graphite" ? "#16171a" : "#000")
    );
  };
  return (
    <appearance.Provider value={display}>
      <View
        class="flex-1 flex-row"
        style={{ backgroundColor: canvas() }}
        onLayout={(e) => {
          width.set(e.bounds.size.width);
          height.set(e.bounds.size.height);
        }}
      >
        <If when={sidebar()}>
          <View class="bg-[#f5f5f5] dark:bg-[#0c0c0c]" style={{ width: leftWidth() }}>
            <Sidebar app={app} chooseProject={chooseProject} />
            <Resize
              edge="right"
              value={sidebarWidth}
              min={208}
              max={Math.min(width() - 500, 400)}
            />
          </View>
        </If>
        <If when={app.page() === "Chat"} else={<Pages app={app} blocked={blocked()} />}>
          <View class="flex-1 min-w-0">
            <View
              class="h-[38px] flex-row items-center pt-0.5 pr-[6px] gap-1"
              desktop={{ windowDrag: true }}
              style={{ paddingLeft: sidebar() ? 16 : 214 }}
            >
              <If when={hasChat()}>
                <Icon name={chat().model().agent} size={14} />
                <View class="shrink max-w-[48%] ml-0.5">
                  <Label literal size={12} color="#c9c9c9" weight={500}>
                    {chat().title()}
                  </Label>
                </View>
                <View class="ml-0.5">
                  <Label literal size={12} color="#555555">
                    {chat().project()}
                  </Label>
                </View>
              </If>
              <View class="flex-1" />
              <View class="flex-row h-7 items-center bg-[#f8f8f8] dark:bg-[#0f0f0f] rounded-lg">
                <Action
                  label={"Open workspace in " + editor()}
                  icon={editors[editor()]}
                  size={26}
                  onPress={() =>
                    app.notify("Preview · " + editor() + " · " + app.path(chat().project()))
                  }
                />
                <View class="h-[18px] w-px bg-[#dedede] dark:bg-[#292929]" />
                <Choices
                  label="Preferred editor"
                  class="h-7 px-1"
                  end
                  options={Object.entries(editors).map(([name, icon]) => ({
                    title: name,
                    icon,
                    selected: editor() === name,
                    run: () => editor.set(name),
                  }))}
                >
                  <Icon name="down" size={14} />
                </Choices>
              </View>
              <If when={hasChat()}>
                <Action
                  icon="tuning"
                  label="Chat controls"
                  selected={showChanges()}
                  onPress={toggleControls}
                />
                <Action
                  icon="terminal"
                  label="Toggle terminal"
                  selected={terminal()}
                  onPress={toggleTerminal}
                />
              </If>
              <Action label="Toggle files" onPress={toggleFiles}>
                <PanelIcon right open={files()} />
              </Action>
            </View>
            <View class="flex-1 min-h-0 flex-row">
              <If when={!takeover()}>
                <View
                  class="flex-1 min-w-0"
                  testID="conversation"
                  onFileDrop={({ uris, files }) =>
                    files.length
                      ? app.attachFiles(chat(), files)
                      : app.attach(
                          chat(),
                          uris.map((uri) => decodeURIComponent(uri.split("/").at(-1) ?? "")),
                        )
                  }
                >
                  <If when={app.background()}>
                    {(src) => (
                      <Image
                        src={src()}
                        class="absolute inset-0 w-full h-full"
                        style={{
                          pointerEvents: "none",
                          objectFit: "cover",
                          opacity:
                            app.pref("Intensity") === "Bold"
                              ? 0.45
                              : app.pref("Intensity") === "Balanced"
                                ? 0.25
                                : 0.12,
                        }}
                      />
                    )}
                  </If>
                  <If when={hasChat()} else={<View class="flex-1" />}>
                    <Transcript chat={chat()} app={app} />
                    <View class="h-6 justify-center px-4 w-full max-w-[768px] self-center">
                      <If
                        when={
                          chat().running() &&
                          !(chat().codex.answering() && chat().codex.approvals().length)
                        }
                      >
                        <Label color={muted} size={12}>
                          {chat().codex.approvals().length
                            ? "Waiting for approval"
                            : chat().codex.status() || "Working…"}
                        </Label>
                      </If>
                    </View>
                  </If>
                  <Composer app={app} />
                  <If when={!hasChat()}>
                    <View class="flex-1 mb-[38px]" />
                  </If>
                </View>
              </If>
              <If when={showChanges()}>
                <Changes app={app} show={git} />
              </If>
              <If when={files()}>
                <RightPanel app={app} available={available()} />
              </If>
            </View>
            <If when={terminal() && hasChat() && !takeover()}>
              <View style={{ height: Math.min(terminalHeight(), height() * 0.55) }}>
                <Terminal app={app} />
                <Resize edge="top" value={terminalHeight} min={160} max={height() * 0.55} />
              </View>
            </If>
          </View>
        </If>
        <View
          class="absolute top-0 h-[38px] pt-0.5 flex-row items-center"
          style={{ left: platform.os === "macos" ? 88 : 10 }}
        >
          <Action label="Toggle sidebar" size={24} onPress={() => sidebar.update((v) => !v)}>
            <PanelIcon open={sidebar()} />
          </Action>
          <View class="w-2" />
          <Action
            label="Back"
            size={24}
            icon="back"
            disabled={index() === 0 && app.page() === "Chat"}
            onPress={() =>
              app.page() !== "Chat" ? app.page.set("Chat") : index.update((i) => i - 1)
            }
          />
          <View class="w-0.5" />
          <Action
            label="Forward"
            size={24}
            icon="forward"
            disabled={index() >= history().length - 1}
            onPress={() => index.update((i) => i + 1)}
          />
          <View class="w-2" />
          <Action label="New session" size={24} icon="plus" onPress={chooseProject} />
        </View>
        <If when={picker() === "projects"}>
          <ProjectPicker app={app} close={() => picker.set(null)} />
        </If>
        <If when={picker() === "folders"}>
          <FolderPicker app={app} />
        </If>
        <If when={settings()}>
          <Settings app={app} width={width()} height={height()} />
        </If>
        <If when={app.prompt()}>
          {(item) => <Confirm prompt={item()} close={() => app.prompt.set(null)} />}
        </If>
        <If when={app.gallery()}>
          {(data) => (
            <Gallery
              files={data().files}
              index={data().index}
              close={() => app.gallery.set(null)}
            />
          )}
        </If>
        <If when={app.notice()}>
          <View
            class="absolute bottom-6 left-0 right-0 items-center"
            style={{ pointerEvents: "none" }}
          >
            <View class="bg-[#eeeeee] dark:bg-[#252525] rounded-xl px-4 py-2 border border-[#dedede] dark:border-[#383838]">
              <Label>{app.notice()}</Label>
            </View>
          </View>
        </If>
      </View>
    </appearance.Provider>
  );
}

mount(() => (
  <Window
    id="main"
    title="Kavo"
    defaultSize={{ width: 1420, height: 890 }}
    minSize={{ width: 780, height: 520 }}
    titleBar={
      platform.os === "macos"
        ? { style: "hidden", height: 42, controlsOffset: { x: 14, y: 14 } }
        : {}
    }
  >
    {App}
  </Window>
));
