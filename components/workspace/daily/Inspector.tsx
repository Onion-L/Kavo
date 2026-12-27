import { cleanup, effect, Scroll, signal, Text, untracked, View } from "nsh";
import { Button } from "nsh/base";
import { Tooltip } from "../../ui";
import { Action, font, Icon, Label, muted, row, tones } from "../controls";
import { isStandalone, type Chat, type Daily } from "../daily";
import { Body } from "../overlays";

export function Inspector(p: {
  app: Daily;
  chat: Chat;
  close: () => void;
  requested?: { path: string; changes: boolean };
  onBranch: (name: string) => void;
}) {
  const { app, chat } = p;
  const standalone = isStandalone(chat.project);
  const tab = signal<"Files" | "Changes">("Files");
  const dir = signal(""),
    file = signal(""),
    content = signal("");
  const entries = signal<{ name: string; directory: boolean }[]>([]);
  const branch = signal(""),
    changes = signal<string[]>([]);
  const loading = signal(false),
    error = signal("");
  // Only a successful read of this exact target can stay visible during refresh.
  const target = () => JSON.stringify([tab(), dir(), file()]);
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
        const text = await app.read(chat, file());
        if (generation === id) content.set(text);
      } else if (tab() === "Changes") {
        const result = await app.changes(chat);
        if (generation !== id) return;
        branch.set(result.branch);
        p.onBranch(result.branch);
        changes.set(result.files);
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
      <View class="flex-row items-center gap-1 h-[62px] px-3 border-b border-[#FFFFFF14]">
        <Each of={standalone ? (["Files"] as const) : (["Files", "Changes"] as const)}>
          {(name) => (
            <Button
              class={row + " h-[30px] px-2.5"}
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
      <If when={file() || (tab() === "Files" && dir())}>
        <View class="flex-row items-center gap-1 px-3 h-[38px]">
          <Action label="Back" icon="back" onPress={back} />
          <View class="flex-1" tooltip={<Tooltip>{file() || dir()}</Tooltip>}>
            <Label literal middle color={muted} size={12}>
              {file() || dir()}
            </Label>
          </View>
        </View>
      </If>
      <Scroll class="flex-1" testID="inspector-content">
        <View class="px-3 pt-2 pb-4">
          <If when={loading() && !ready()}>
            <Body>Loading…</Body>
          </If>
          <If when={error()}>
            <View class="px-2 py-2 gap-1">
              <Icon name="info" color={tones().error} />
              <Body color={tones().error}>{error()}</Body>
            </View>
          </If>
          <If when={ready()}>
            <If when={file()}>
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
                {(line) => (
                  <Button
                    class={row + " h-8 px-2 gap-2"}
                    testID={"change-" + line().slice(3)}
                    tooltip={<Tooltip>{line().slice(3)}</Tooltip>}
                    onPress={() => open(line().slice(3), false)}
                  >
                    <Text
                      style={{
                        width: 22,
                        fontFamily: font.mono,
                        fontSize: 12,
                        color: line().slice(0, 2).includes("D") ? "#E6A699" : "#ADC68A",
                      }}
                    >
                      {line().slice(0, 2)}
                    </Text>
                    <Label flex literal middle size={12.5} color="#C4C4C4">
                      {line().slice(3)}
                    </Label>
                  </Button>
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
