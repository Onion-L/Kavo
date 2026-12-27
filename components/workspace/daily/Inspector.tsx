import { cleanup, effect, Scroll, signal, Text, untracked, View } from "nsh";
import { Button } from "nsh/base";
import { Tooltip } from "../../ui";
import { Action, font, Icon, Label, muted, row, tones } from "../controls";
import { isStandalone, type Chat, type Daily } from "../daily";
import { Body, Pill } from "../overlays";
import { DiffReview } from "./DiffReview";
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
  requested?: { path: string; changes: boolean };
  onBranch: (name: string) => void;
}) {
  const { app, chat } = p;
  const standalone = isStandalone(chat.project);
  const tab = signal<"Files" | "Changes">(!standalone && app.device.values().changesFirst ? "Changes" : "Files");
  const dir = signal(""),
    file = signal(""),
    content = signal("");
  const entries = signal<{ name: string; directory: boolean }[]>([]);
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
  const target = () => JSON.stringify([tab(), dir(), file(), staged()]);
  const displayed = signal("");
  const ready = () => displayed() === target();
  let generation = 0;
  cleanup(() => {
    generation++;
  });

  async function load() {
    const id = ++generation;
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
        const result = await app.entries(chat, dir());
        if (generation === id) entries.set(result);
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
  function open(path: string, directory: boolean) {
    if (directory) dir.set(path);
    else file.set(path);
    void load();
  }
  function back() {
    if (file()) file.set("");
    else dir.set(dir().split("/").slice(0, -1).join("/"));
    void load();
  }
  effect(() => {
    const request = p.requested;
    untracked(() => {
      if (request) {
        tab.set(request.changes && !standalone ? "Changes" : "Files");
        dir.set(request.path.split("/").slice(0, -1).join("/"));
        file.set(request.path);
      }
      void load();
    });
  });
  return (
    <View class="flex-1 min-h-0 bg-[#161616] border border-[#FFFFFF14] rounded-[13px] overflow-hidden">
      <View class="flex-row items-center gap-1 pl-3 pr-[14px]" style={panelHeader()} desktop={{ windowDrag: true }}>
        <Each of={standalone ? (["Files"] as const) : (["Files", "Changes"] as const)}>
          {(name) => (
            <Button
              class={row + " h-7 px-2"}
              accessibilityLabel={name()}
              selected={name() === tab()}
              selectedStyle={{ backgroundColor: "#2A2A2A" }}
              onPress={() => {
                tab.set(name());
                file.set("");
                void load();
              }}
            >
              <Label color={name() === tab() ? "#FFFFFF" : muted}>{name()}</Label>
            </Button>
          )}
        </Each>
        <View class="flex-1" />
        <If when={loading() && ready()}>
          <Label size={12} color={muted}>刷新中</Label>
        </If>
        <Action label="Refresh" icon="refresh" onPress={load} />
        <Action label="Close panel" icon="close" onPress={p.close} />
      </View>
      <View class="h-px bg-[#FFFFFF14]" />
      <If when={file() || (tab() === "Files" && dir())}>
        <View class="flex-row items-center gap-1 px-3 h-[38px]">
          <Action label="Back" icon="back" onPress={back} />
          <View class="flex-1" tooltip={<Tooltip>{file() || dir()}</Tooltip>}>
            <Label literal middle color={muted} size={12}>
              {file() || dir()}
            </Label>
          </View>
          <If when={reviewing()}>
            <Action label="上一个文件" icon="left" disabled={index() <= 0} onPress={() => review(index() - 1)} />
            <Action label="下一个文件" icon="right" disabled={index() + 1 >= changes().length} onPress={() => review(index() + 1)} />
          </If>
        </View>
      </If>
      <If when={reviewing() && ready()}>
        <DiffReview chat={chat} patch={content()} path={file()} stage={changes()[index()]?.label ?? ""}
          full={full()} context={() => { full.update((v) => !v); void load(); }} />
      </If>
      <Scroll class="flex-1" testID="inspector-content" style={{ display: reviewing() && ready() ? "none" : "flex" }}>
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
            <If when={file() && !reviewing()}>
              <View
                selectable
                class="p-2.5 rounded-lg bg-[#111111] border border-[#FFFFFF14]"
                testID="file-preview"
              >
                <If when={content()} else={<Body>Empty file</Body>}>
                  <Text
                    style={{
                      fontFamily: font.mono,
                      fontSize: 12.5,
                      lineHeight: 19,
                      color: "#CCCCCC",
                    }}
                  >
                    {content()}
                  </Text>
                </If>
              </View>
            </If>
            <If when={!file() && tab() === "Files"}>
              <Each of={entries()}>
                {(e) => (
                  <Button
                    class={row + " h-8 px-2 gap-2"}
                    testID={"file-" + e().name}
                    tooltip={<Tooltip>{e().name}</Tooltip>}
                    onPress={() => open((dir() ? dir() + "/" : "") + e().name, e().directory)}
                  >
                    <Icon name={e().directory ? "folder" : "document"} size={15} />
                    <Label literal middle flex size={12.5} color="#C4C4C4">
                      {e().name}
                    </Label>
                    <If when={e().directory}>
                      <Icon name="right" size={13} />
                    </If>
                  </Button>
                )}
              </Each>
              <If when={!entries().length}>
                <View class="px-2 py-2">
                  <Body>Empty folder</Body>
                </View>
              </If>
            </If>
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
                        color: change().status.includes("D") ? "#E6A699" : "#ADC68A",
                      }}
                    >
                      {change().status}
                    </Text>
                    <View class="flex-1 min-w-0 gap-0.5">
                      <Label literal middle size={12.5} color="#C4C4C4">{change().title}</Label>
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
    </View>
  );
}
