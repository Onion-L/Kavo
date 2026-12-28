import { displayText } from "../themeBridge";
import { cleanup, effect, Scroll, signal, Text, untracked, View } from "nsh";
import { Button, Tab, Tabs } from "nsh/base";
import { Tooltip } from "../../ui";
import { Action, font, Icon, Label, muted, row, selectionColor, t, themePalette, tones, tc } from "../controls";
import { isStandalone, type Chat, type Daily } from "../daily";
import { pressClass, pressTransition } from "../motion";
import { Body, Pill } from "../overlays";
import type { ToolRecord } from "../codex";
import { taskTitle } from "./tasks";
import { TaskPanel } from "./TaskPanel";
import { TurnReview } from "./TurnReview";
import { DiffReview } from "./DiffReview";
import { FilePreview, isMarkdown } from "./FilePreview";
import { fileTree } from "./FileTree";
import { panelHeader } from "./layout";

// Middle truncation can hide the only difference between two paths.
function changeRows(lines: string[], originals: string[] = []) {
  const counts = new Map<string, number>();
  const rows = lines.map((line, i) => {
    const path = line.slice(3);
    const name = path.slice(path.lastIndexOf("/") + 1);
    counts.set(name, (counts.get(name) ?? 0) + 1);
    return { path, name, status: line.slice(0, 2), from: originals[i] };
  });
  const files = rows.map(({ path, name, status, from }) => {
    const parent = counts.get(name)! > 1 ? path.slice(0, path.lastIndexOf("/") + 1) : "";
    return { path, status, title: parent ? name : path, parent, from };
  });
  return [false, true].flatMap((staged) => files.flatMap((file) => {
    const conflict = /^(DD|AU|UD|UA|DU|AA|UU)$/.test(file.status);
    const untracked = file.status === "??";
    const code = file.status[staged ? 0 : 1];
    if (code === " " || (staged && (conflict || untracked))) return [];
    const label = conflict ? "冲突 · 对比 ours" : staged ? "已暂存" : untracked ? "未跟踪" : "未暂存";
    const parent = staged && file.from ? "原路径 " + file.from : file.parent;
    return [{ ...file, parent, staged, label, status: conflict ? file.status : code }];
  }));
}

export function Inspector(p: {
  app: Daily;
  chat: Chat;
  close: () => void;
  requested?: { path: string; changes: boolean; turnKey?: string };
  revision?: number;
  onBranch: (name: string) => void;
  /** Background commands opened from the conversation, shown as tabs in place of the files. */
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
  const tree = fileTree(app, chat, (path) => {
    file.set(path);
    void load();
  });
  const branch = signal(""),
    changes = signal<ReturnType<typeof changeRows>>([]);
  const staged = signal(false), full = signal(false);
  const reviewing = () => tab() === "Changes" && !!file();
  const index = () => changes().findIndex((v) => v.path === file() && v.staged === staged());
  function review(i: number) {
    const item = changes()[i];
    if (!item) return;
    file.set(item.path);
    staged.set(item.staged);
    full.set(false);
    void load();
  }
  const loading = signal(false),
    error = signal("");
  // Only a successful read of this exact target can stay visible during refresh.
  const target = () => JSON.stringify([tab(), file(), staged()]);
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
    if (tab() === "逐轮") {
      loading.set(false);
      return;
    }
    const key = target();
    if (displayed() !== key) displayed.set("");
    loading.set(true);
    error.set("");
    try {
      if (file()) {
        const text = reviewing() ? await app.patch(chat, file(), staged(), full()) : await app.read(chat, file());
        if (generation === id) content.set(text);
      } else if (tab() === "Changes") {
        const result = await app.changes(chat);
        if (generation !== id) return;
        branch.set(result.branch);
        p.onBranch(result.branch);
        changes.set(changeRows(result.files, result.originals));
      } else {
        const result = await app.entries(chat, "");
        if (generation === id) tree.setRoot(result);
      }
      if (generation === id) displayed.set(key);
    } catch (e) {
      if (generation === id) {
        displayed.set("");
        if (!file() && tab() === "Changes") p.onBranch("");
        error.set(e instanceof Error ? e.message : String(e));
      }
    } finally {
      if (generation === id) loading.set(false);
    }
  }
  function back() {
    file.set("");
    void load();
  }
  effect(() => {
    const request = p.requested;
    untracked(() => {
      if (request) {
        turnKey.set(request.turnKey);
        tab.set(request.turnKey && !standalone ? "逐轮" : request.changes && !standalone ? "Changes" : "Files");
        if (tab() === "Files") tree.select(request.path);
        file.set(request.path);
      }
      void load();
    });
  });
  // Another view changed the working tree. Keep the current tab and file.
  effect(() => {
    if (p.revision) untracked(() => void load());
  });
  const taskMode = () => !!p.tasks?.open().length;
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
                          // As T3's right-panel tabs: one fixed width, a hair of a gap between them.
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
        <View class="flex-1" />
        <If when={loading() && ready()}>
          <Label size={12} color={muted}>刷新中</Label>
        </If>
        <If when={tab() !== "逐轮"}><Action label="Refresh" icon="refresh" onPress={load} /></If>
        <Action label="Close panel" icon="close" onPress={p.close} />
      </View>
      <View class="h-px bg-hover" />
      <If when={tab() === "逐轮"}>
        <TurnReview app={app} chat={chat} initial={turnKey()} />
      </If>
      <If when={tab() !== "逐轮"}>
      <If when={file()}>
        <View class="flex-row items-center gap-1 px-3 h-[38px]">
          <Action label="Back" icon="back" onPress={back} />
          <View class="flex-1" tooltip={<Tooltip>{file()}</Tooltip>}>
            <Label literal middle color={muted} size={12}>
              {file()}
            </Label>
          </View>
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
          <If when={reviewing()}>
            <Action label="上一个文件" icon="left" disabled={index() <= 0} onPress={() => review(index() - 1)} />
            <Action label="下一个文件" icon="right" disabled={index() + 1 >= changes().length} onPress={() => review(index() + 1)} />
          </If>
        </View>
      </If>
      <If when={reviewing() && ready()}>
        <DiffReview chat={chat} markers={app.device.values().diffMarkers} wrap={app.device.values().wordWrap} patch={content()} path={file()} staged={staged()} stage={changes()[index()]?.label ?? ""}
          full={full()} context={() => { full.update((v) => !v); void load(); }} />
      </If>
      <If when={browsing()}>
        <tree.Browser />
      </If>
      <If when={previewing()}>
        <FilePreview path={file()} text={content()} rendered={rendered()} wrap={app.device.values().wordWrap} math={app.device.values().mathRendering} />
      </If>
      <Scroll class="flex-1" testID={browsing() ? undefined : "inspector-content"}
        style={{ display: ready() && (file() || tab() === "Files") ? "none" : "flex" }}>
        <View class="px-3 pt-[7px] pb-4">
          <If when={loading() && !ready()}>
            <Body>Loading…</Body>
          </If>
          <If when={error()}>
            <View class="px-2 py-2 gap-1">
              <Icon name="info" color={tones().error} />
              <Body color={tones().error}>{error()}</Body>
              <If when={reviewing() && full()}>
                <Pill label="仅查看变更附近" onPress={() => { full.set(false); void load(); }} />
              </If>
            </View>
          </If>
          <If when={ready()}>
            <If when={!file() && tab() === "Changes"}>
              <If when={branch()}>
                <View class="flex-row h-8 px-2 items-center gap-2" tooltip={<Tooltip>{branch()}</Tooltip>}>
                  <Icon name="branch" size={15} />
                  <Label flex middle literal size={12} color={muted}>
                    {branch()}
                  </Label>
                </View>
              </If>
              <Each of={changes()}>
                {(change, i) => (
                  <>
                  <If when={!i() || changes()[i()-1]?.label !== change().label}>
                    <View class="px-2 pt-3 pb-1">
                      <Label size={12} color={muted}>{change().label}</Label>
                    </View>
                  </If>
                  <Button
                    class={row + " px-2 gap-2"}
                    style={{ height: change().parent ? 48 : 32 }}
                    testID={(change().staged ? "staged-" : "change-") + change().path}
                    accessibilityLabel={change().status.trim() + " " + change().path}
                    tooltip={<Tooltip>{change().path}</Tooltip>}
                    onPress={() => review(i())}
                  >
                    <Text
                      style={{
                        width: 16,
                        fontFamily: font.mono,
                        fontSize: 12,
                        color: change().status.includes("D") ? tc("#E6A699") : tc("#ADC68A"),
                      }}
                    >
                      {change().status}
                    </Text>
                    <View class="flex-1 min-w-0 gap-0.5">
                      <Label literal middle size={12.5} color={tc("#C4C4C4")}>{change().title}</Label>
                      <If when={change().parent}>
                        <Label literal middle size={12} color={muted}>{change().parent}</Label>
                      </If>
                    </View>
                  </Button>
                  </>
                )}
              </Each>
              <If when={!changes().length}>
                <View class="px-2 py-2">
                  <Body>No uncommitted changes</Body>
                </View>
              </If>
            </If>
          </If>
        </View>
      </Scroll>
      </If>
      </If>
    </View>
  );
}
