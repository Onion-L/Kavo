import { displayText } from "../themeBridge";
import { cleanup, effect, type JSX, Scroll, signal, untracked, View } from "nsh";
import { Button, Tab, Tabs } from "nsh/base";
import { Tooltip } from "../../ui";
import { Action, Icon, Label, muted, row, selectionColor, t, themePalette, tones } from "../controls";
import { isStandalone, type Chat, type Daily } from "../daily";
import { pressClass, pressTransition } from "../motion";
import { Body } from "../overlays";
import type { ToolRecord } from "../codex";
import { taskTitle } from "./tasks";
import { TaskPanel } from "./TaskPanel";
import { TurnReview } from "./TurnReview";
import { ChangesPanel } from "./ChangesPanel";
import { FilePreview, isMarkdown } from "./FilePreview";
import { fileTree } from "./FileTree";
import { panelHeader } from "./layout";
import type { FileLocation } from "./findText";
import type { Finder } from "./FindBar";
import type { Excerpt } from "./excerpts";

export type InspectorRequest = {
  path: string; changes: boolean; turnKey?: string; workspace?: boolean; location?: FileLocation; returnToChat?: boolean;
};

export function Inspector(p: {
  app: Daily;
  chat: Chat;
  onExcerpt: (parts: Excerpt[]) => boolean;
  close: () => void;
  requested?: InspectorRequest;
  finder?: Finder;
  revision?: number;
  width: number;
  reviewing: (active: boolean) => void;
  onBranch: (name: string) => void;
  tasks?: {
    open: () => string[];
    active: () => string | undefined;
    record: (id: string) => ToolRecord | undefined;
    select: (id: string) => void;
    close: (id: string) => void;
  };
}) {
  const { app, chat } = p;
  const standalone = isStandalone(chat.project);
  const turnKey = signal<string>();
  const tab = signal<"Files" | "Changes" | "逐轮">(!standalone && app.device.values().changesFirst ? "Changes" : "Files");
  const file = signal(""),
    content = signal("");
  const location = signal<FileLocation>();
  const tree = fileTree(app, chat, (path) => {
    location.set(undefined);
    file.set(path);
    void load();
  });
  const refresh = signal(0);
  const requestChange = signal<InspectorRequest>();
  const loading = signal(false),
    error = signal("");
  const target = () => JSON.stringify([tab(), file()]);
  const displayed = signal("");
  const ready = () => displayed() === target();
  const browsing = () => ready() && !file() && tab() === "Files";
  const previewing = () => ready() && !!file() && tab() === "Files";
  const markdown = () => previewing() && isMarkdown(file()) && !!content();
  const rendered = signal(false);
  const toggleLabel = () => rendered() ? "查看 Markdown 源码" : "预览 Markdown";
  let generation = 0;
  cleanup(() => {
    generation++;
  });

  async function load() {
    const id = ++generation;
    if (tab() !== "Files") {
      loading.set(false);
      return;
    }
    const key = target();
    if (displayed() !== key) displayed.set("");
    loading.set(true);
    error.set("");
    try {
      if (file()) {
        const text = await app.read(chat, file());
        if (generation === id) content.set(text);
      } else {
        const result = await app.entries(chat, "");
        if (generation === id) tree.setRoot(result);
      }
      if (generation === id) displayed.set(key);
    } catch (e) {
      if (generation === id) {
        displayed.set("");
        error.set(e instanceof Error ? e.message : String(e));
      }
    } finally {
      if (generation === id) loading.set(false);
    }
  }
  function back() {
    if (location() && p.requested?.returnToChat) p.close();
    location.set(undefined);
    file.set("");
    void load();
  }
  effect(() => {
    const request = p.requested;
    untracked(() => {
      if (request) {
        location.set(request.location);
        if (request.location) rendered.set(false);
        turnKey.set(request.turnKey);
        tab.set(request.turnKey && !standalone ? "逐轮" : request.changes && !standalone ? "Changes" : "Files");
        if (tab() === "Files") tree.select(request.path);
        file.set(tab() === "Files" ? request.path : "");
        requestChange.set(request.changes ? request : undefined);
      }
      void load();
    });
  });
  effect(() => {
    if (p.revision) untracked(() => void load());
  });
  const taskMode = () => !!p.tasks?.active();
  effect(() => p.reviewing(!taskMode() && tab() === "Changes"));
  function header(extra?: () => JSX.Element) {
    return (
      <>
        <View class="flex-row items-center gap-1 pl-3 pr-[14px]" style={panelHeader()} desktop={{ windowDrag: true }}>
          <Tabs
            orientation="horizontal"
            accessibilityLabel={t("Inspector views")}
            class="flex-row items-center gap-1"
            indicatorClass="inset-y-0 rounded-[7px] bg-elevated"
          >
            <Each of={standalone ? (["Files"] as const) : (["Files", "Changes", "逐轮"] as const)}>
              {(name) => (
                <Tab
                  class={row + " h-7 px-1.5 focus-visible:ring-1 focus-visible:ring-focus"}
                  accessibilityLabel={name()}
                  selected={name() === tab()}
                  onPress={() => {
                    if (name() === tab() && !file()) return;
                    turnKey.set(undefined);
                    requestChange.set(undefined);
                    tab.set(name());
                    file.set("");
                    void load();
                  }}
                >
                  <Label color={name() === tab() ? "#FFFFFF" : muted}>{name()}</Label>
                </Tab>
              )}
            </Each>
          </Tabs>
          {extra ? extra() : <View class="flex-1" />}
          <If when={loading() && ready()}>
            <Label size={12} color={muted}>刷新中</Label>
          </If>
          <If when={tab() !== "逐轮"}><Action label="Refresh" icon="refresh" onPress={() => tab() === "Changes" ? refresh.update((n) => n + 1) : void load()} /></If>
          <Action label="Close panel" icon="close" onPress={p.close} />
        </View>
        <View class="h-px bg-hover" />
      </>
    );
  }
  return (
    <View class="flex-1 min-h-0 bg-canvas border border-line rounded-[13px] overflow-hidden">
      <If when={taskMode()}>
        {() => {
          const tasks = p.tasks!;
          return (
            <>
              <View class="flex-row items-center pl-1 pr-[14px]" style={panelHeader()} desktop={{ windowDrag: true }}>
                <Each of={tasks.open()} key="index">
                  {(id) => {
                    const selected = () => tasks.active() === id();
                    const record = () => tasks.record(id());
                    const color = () => (selected() ? tones().ink : tones().muted);
                    return (
                      <View
                        testID={"task-tab-" + id()}
                        class="flex-row items-center"
                        style={{
                          height: 28,
                          width: 167.5,
                          borderRadius: 8,
                          paddingLeft: 10.5,
                          paddingRight: 2.5,
                          gap: 2.5,
                          marginRight: 2.5,
                          backgroundColor: selected() ? themePalette().lineStrongSolid : tones().inlineBg,
                        }}
                      >
                        <Button
                          testID={"task-open-" + id()}
                          class="flex-row items-center"
                          style={{ gap: 7, minHeight: 28, paddingRight: 2, flexShrink: 1 }}
                          accessibilityLabel={record() ? displayText(taskTitle(record()!.value())) : id()}
                          tooltip={record() ? <Tooltip>{displayText(taskTitle(record()!.value()))}</Tooltip> : undefined}
                          onPress={() => tasks.select(id())}
                        >
                          <Icon name="bot" size={14} color={color()} />
                          <View style={{ maxWidth: 110 }}>
                            <Label literal size={14} color={color()}>
                              {record() ? displayText(taskTitle(record()!.value())) : id()}
                            </Label>
                          </View>
                        </Button>
                        <Action
                          label={t("Close task")}
                          icon="close"
                          glyphSize={14}
                          size={20}
                          onPress={() => tasks.close(id())}
                        />
                      </View>
                    );
                  }}
                </Each>
                <View class="flex-1" />
                <Action label="Close panel" icon="close" onPress={p.close} />
              </View>
              <View class="h-px" style={{ backgroundColor: selectionColor("#ffffff1c") }} />
              <TaskPanel record={() => p.tasks?.record(p.tasks.active() ?? "")} />
            </>
          );
        }}
      </If>
      <If when={!taskMode()}>
        <If when={tab() !== "Changes"}>{() => header()}</If>
      <If when={tab() === "逐轮"}>
        <TurnReview app={app} chat={chat} initial={turnKey()} finder={p.finder} />
      </If>
      <If when={tab() === "Changes"}>
        <ChangesPanel app={app} chat={chat} width={p.width} requested={requestChange()} finder={p.finder}
          revision={refresh() + (p.revision ?? 0)} onBranch={p.onBranch} header={header}
          turns={() => { turnKey.set(undefined); tab.set("逐轮"); }} />
      </If>
      <If when={tab() === "Files"}>
      <If when={file()}>
        <View class="flex-row items-center gap-1 px-3 h-[38px]">
          <Action label="Back" icon="back" onPress={back} />
          <View class="flex-1" tooltip={<Tooltip>{file()}</Tooltip>}>
            <Label literal middle color={muted} size={12}>
              {file()}
            </Label>
          </View>
          <If when={previewing() && p.finder}>
            <Action label="查找文件内容" icon="search" onPress={() => p.finder?.open("panel")} />
          </If>
          <If when={markdown()}>
            <Button
              class={row + " size-7 justify-center " + pressClass}
              style={pressTransition}
              accessibilityLabel={toggleLabel()}
              tooltip={<Tooltip align="end">{toggleLabel()}</Tooltip>}
              onPress={() => rendered.update((v) => !v)}
            >
              <Icon name={rendered() ? "vscode" : "eye"} />
            </Button>
          </If>
        </View>
      </If>
      <If when={browsing()}>
        <tree.Browser />
      </If>
      <If when={previewing()}>
        <FilePreview path={file()} text={content()} rendered={rendered()} location={location()} finder={p.finder}
          active={app.right() && !loading()} onExcerpt={p.onExcerpt}
          wrap={app.device.values().wordWrap} math={app.device.values().mathRendering} />
      </If>
      <Scroll class="flex-1" testID={browsing() ? undefined : "inspector-content"}
        style={{ display: ready() ? "none" : "flex" }}>
        <View class="px-3 pt-[7px] pb-4">
          <If when={loading() && !ready()}>
            <Body>Loading…</Body>
          </If>
          <If when={error()}>
            <View class="px-2 py-2 gap-1">
              <Icon name="info" color={tones().error} />
              <Body color={tones().error}>{error()}</Body>
            </View>
          </If>
        </View>
      </Scroll>
      </If>
      </If>
    </View>
  );
}
