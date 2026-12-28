import {
  cleanup,
  computed,
  effect,
  keymap,
  Overlay,
  Scroll,
  signal,
  View,
  type ViewRef,
} from "nsh";
import { Button } from "nsh/base";
import { Tooltip } from "../../ui";
import { Action, Icon, Label, muted, row, t, tones, tc } from "../controls";
import type { Chat, Daily } from "../daily";
import { popupMotion } from "../motion";
import { composerMenuRoom } from "./layout";
import { menuCursor, ranked } from "../menu";
import { Body, Find } from "../overlays";
import { mention } from "./mention";

type Entry = { name: string; directory: boolean };
type Trigger = "attachment" | { start: number; end: number };
const pathOf = (dir: string, entry: Entry) => (dir ? dir + "/" : "") + entry.name;

export function references(
  app: Daily,
  chat: Chat,
  composing: () => boolean,
  focus: (caret?: number) => void,
) {
  const trigger = signal<Trigger>();
  const dir = signal(""),
    query = signal("");
  const entries = signal<Entry[]>([]);
  const loading = signal(false),
    checking = signal(false),
    error = signal("");
  const nested = signal<string[]>([]);
  const scanning = signal(false);
  const matches = computed(() => {
    const direct = ranked(entries(), query(), (e) => e.name);
    if (dir() || !query().trim()) return direct;
    const files = ranked(nested(), query(), (path) => path.slice(path.lastIndexOf("/") + 1));
    return direct.concat(files.slice(0, 80).map((name) => ({ name, directory: false })));
  });
  const active = () => !!trigger() && !composing();
  let generation = 0,
    scanned = -1,
    prefix = "";
  cleanup(() => {
    generation++;
  });
  const cursor = menuCursor(
    active,
    () => matches().length,
    () => 0,
    (i) => void select(matches()[i]),
  );
  function close() {
    generation++;
    trigger.set(undefined);
    checking.set(false);
  }
  function dismiss() {
    close();
    focus();
  }
  function search(value: string) {
    query.set(value);
    cursor.reset(value);
    if (!dir() && value.trim() && scanned !== generation) void scan(generation);
  }
  async function scan(id: number) {
    scanned = id;
    scanning.set(true);
    try {
      const paths = await app.references(chat);
      if (generation !== id) return;
      nested.set(paths);
      if (cursor.active() < 0) cursor.reset(query());
    } catch (e) {
      if (generation === id) error.set(e instanceof Error ? e.message : String(e));
    } finally {
      if (generation === id) scanning.set(false);
    }
  }
  async function visit(folder: string, typed = "") {
    const id = ++generation;
    dir.set(folder);
    prefix = typed;
    error.set("");
    entries.set([]);
    nested.set([]);
    scanning.set(false);
    loading.set(true);
    checking.set(false);
    search("");
    try {
      const list = await app.entries(chat, folder);
      if (generation !== id) return;
      entries.set(list);
      cursor.reset(query());
    } catch (e) {
      if (generation === id) error.set(e instanceof Error ? e.message : String(e));
    } finally {
      if (generation === id) loading.set(false);
    }
  }
  function browse() {
    if (trigger() === "attachment") return dismiss();
    trigger.set("attachment");
    void visit("");
  }
  function up() {
    if (dir()) void visit(dir().split("/").slice(0, -1).join("/"));
  }
  function edit(text: string, selection?: { start: number; end: number }) {
    const token = mention(chat.draft(), text, selection);
    chat.editDraft(text);
    if (!token) return close();
    const { start, end, query: value } = token;
    const previous = trigger();
    if (
      !previous ||
      previous === "attachment" ||
      previous.start !== start ||
      !value.startsWith(prefix)
    )
      void visit("");
    const slash = value.lastIndexOf("/");
    if (slash >= prefix.length) void visit(value.slice(0, slash), value.slice(0, slash + 1));
    trigger.set({ start, end });
    checking.set(false);
    search(value.slice(prefix.length));
  }
  async function select(entry: Entry) {
    const source = trigger();
    if (!source || checking() || loading() || !entry) return;
    const path = pathOf(dir(), entry);
    const draft = chat.draft();
    if (entry.directory) {
      await visit(path, source === "attachment" ? "" : draft.slice(source.start + 1, source.end));
      return;
    }
    const id = generation;
    const current = () =>
      generation === id && trigger() === source && app.chat() === chat && chat.draft() === draft;
    checking.set(true);
    const ok = await app.attach(chat, path, current);
    if (!current()) return;
    close();
    if (ok && source !== "attachment") {
      chat.editDraft(draft.slice(0, source.start) + draft.slice(source.end));
      focus(source.start);
    } else focus();
  }
  effect(() => {
    if (!active()) return;
    return keymap.bind(
      { escape: dismiss, tab: cursor.submit },
      { when: "always", overFocused: true },
    );
  });
  return {
    trigger,
    active,
    edit,
    close,
    dismiss,
    up,
    browse,
    dir,
    matches,
    query,
    search,
    loading: () => loading() || (scanning() && !matches().length),
    checking,
    error,
    cursor,
    select,
  };
}

export function ReferencePicker(p: {
  picker: ReturnType<typeof references>;
  anchor: ViewRef;
  buttonAnchor?: ViewRef;
  height: number;
  pick: () => void;
}) {
  const r = p.picker;
  const attached = () => r.trigger() === "attachment";
  const target = () => attached() && p.buttonAnchor ? p.buttonAnchor : p.anchor;
  const room = composerMenuRoom(target);
  const popup = popupMotion("left", attached(), room.ready);
  return (
    <Overlay
      anchor={target()}
      align="start"
      placement="top"
      offset={attached() ? 6 : 8}
      margin={10}
      testID="file-suggestions"
      onPosition={(e) => {
        void room.measure();
        popup.position(e);
      }}
      style={[popup.style(), popup.start(), !attached() && room.pending()]}
      onPressOutside={r.close}
      onCancel={r.dismiss}
      class="w-[368px] rounded-xl border border-line-strong bg-elevated shadow-xl overflow-hidden"
    >
      <If when={attached()}>
        <View class="px-1 pt-1">
          <Find
            id="reference-search"
            placeholder="Search project files…"
            value={r.query()}
            set={r.search}
            submit={r.cursor.submit}
            back={r.up}
          />
        </View>
      </If>
      <View class="h-8 pr-1.5 gap-2 flex-row items-center" style={{ paddingLeft: r.dir() ? 8 : 14 }}>
        <If when={r.dir()} else={<Icon name="folder" size={14} />}>
          <Action label="Up" icon="left" onPress={r.up} />
        </If>
        <Label flex literal middle color={muted} size={12}>
          {r.dir() || t("Reference a project file")}
        </Label>
        <If when={attached()}>
          <Button
            testID="pick-attachment"
            class="flex-row gap-1 items-center px-2 h-7 rounded-md hover:bg-hover"
            tooltip={<Tooltip>图片或 UTF-8 文本，将发送文件内容</Tooltip>}
            onPress={() => { r.close(); p.pick(); }}
          >
            <Icon name="plus" size={13} />
            <Label size={12}>添加本机附件</Label>
          </Button>
        </If>
        <Action label="Close" icon="close" glyphSize={14} onPress={r.dismiss} />
      </View>
      <Scroll
        onLayout={r.cursor.revealActive}
        style={{
          maxHeight: Math.min(
            244,
            Math.floor(p.height * 0.31) - (attached() ? 54 : 18),
            room.height() - (attached() ? 73 : 34),
          ),
        }}
      >
        <View class="px-1.5 pb-1.5">
          <If when={r.error() || r.loading() || !r.matches().length}>
            <View class="px-2 py-2">
              <Body color={r.error() ? tones().error : muted}>
                {r.error() || (r.loading() ? "Loading…" : "No matching files")}
              </Body>
            </View>
          </If>
          <Each of={r.matches()} key="index">
            {(entry, i) => (
              <Button
                ref={(node) => r.cursor.row(i(), node)}
                class={row + " px-2 gap-2"}
                style={{ height: entry().name.includes("/") ? 48 : 34 }}
                tooltip={<Tooltip>{pathOf(r.dir(), entry())}</Tooltip>}
                accessibilityLabel={pathOf(r.dir(), entry())}
                testID={"reference-" + pathOf(r.dir(), entry())}
                selected={r.cursor.active() === i()}
                selectedStyle={{ backgroundColor: tc("#FFFFFF12") }}
                disabled={r.checking()}
                onMouseEnter={() => r.cursor.active.set(i())}
                onPress={() => r.select(entry())}
              >
                <Icon name={entry().directory ? "folder" : "document"} size={15} />
                <View class="flex-1 min-w-0 gap-0.5">
                  <Label literal middle>
                    {entry().name.slice(entry().name.lastIndexOf("/") + 1)}
                  </Label>
                  <If when={entry().name.includes("/")}>
                    <Label literal middle size={12} color={muted}>
                      {entry().name.slice(0, entry().name.lastIndexOf("/"))}
                    </Label>
                  </If>
                </View>
                <If when={entry().directory}>
                  <Icon name="right" size={14} />
                </If>
              </Button>
            )}
          </Each>
        </View>
      </Scroll>
    </Overlay>
  );
}

export function References(p: { chat: Chat; focus: () => void }) {
  const { chat } = p;
  return (
    <If when={chat.files().length}>
      <Scroll horizontal class="h-8 mb-1">
        <View class="flex-row gap-1.5 items-center">
          <Each of={chat.files()}>
            {(file) => (
              <Button
                class={row + " h-7 pl-2 pr-1.5 gap-1.5 bg-hover max-w-[226px]"}
                tooltip={<Tooltip>{file()}</Tooltip>}
                testID={"remove-reference-" + file()}
                accessibilityLabel={t("Remove {name}?").replace("{name}", () => file())}
                onPress={() => {
                  const path = file();
                  chat.files.update((list) => list.filter((f) => f !== path));
                  p.focus();
                }}
              >
                <Icon name="document" size={14} />
                <View class="shrink">
                  <Label literal middle size={12}>
                    {file()}
                  </Label>
                </View>
                <Icon name="close" size={13} />
              </Button>
            )}
          </Each>
        </View>
      </Scroll>
    </If>
  );
}
