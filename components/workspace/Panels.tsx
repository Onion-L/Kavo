import {
  Action,
  Choices,
  Icon,
  Label,
  font,
  foreground,
  ink,
  muted,
  row,
  selectionColor,
  subtle,
  t,
  tones,
  type Glyph,
} from "./controls";
import {
  AnimatedValue,
  Clipboard,
  cleanup,
  computed,
  keymap,
  Scroll,
  signal,
  Text,
  View,
  type Signal,
} from "nsh";
import { Tooltip } from "../ui";
import { Button, DiffView, Editor, Input } from "nsh/base";
import { Body, Caption, field, Find, Item, Pill, Popup } from "./overlays";
import type { Preview } from "./preview";

type Props = { app: Preview };
export const minConversationWidth = 474;

export function Resize(p: {
  value: Signal<number>;
  size?: number;
  min: number;
  max: number;
  edge: "top" | "left" | "right";
}) {
  const delta = new AnimatedValue(0);
  const vertical = p.edge === "top";
  let original = 0,
    origin = 0,
    frame = 0,
    drag = 0;
  function resize(distance: number) {
    const next = origin + (p.edge === "right" ? distance : -distance);
    p.value.set(Math.max(p.min, Math.min(p.max, Math.round(next))));
  }
  // The pan value lives on the UI thread. Sample only during a drag and ignore late reads.
  function start() {
    original = p.value();
    origin = p.size ?? Math.min(original, p.max);
    const token = ++drag;
    async function tick() {
      const value = await delta.getValue();
      if (drag !== token) return;
      resize(value);
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
  }
  function end() {
    drag++;
    cancelAnimationFrame(frame);
  }
  cleanup(end);
  return (
    <View
      testID={"resize-" + p.edge}
      class={
        "absolute hover:bg-[#598be88c] " +
        (vertical
          ? "h-1 left-0 right-0 top-0"
          : "w-1 top-0 bottom-0 " + (p.edge === "left" ? "left-0" : "right-0"))
      }
      style={{ cursor: vertical ? "row-resize" : "col-resize" }}
      pan={vertical ? { y: delta } : { x: delta }}
      onPanStart={start}
      onPanEnd={(e) => {
        end();
        if (e.cancelled) p.value.set(original);
        else resize(vertical ? e.translation.y : e.translation.x);
        delta.set(0);
      }}
    />
  );
}

export function Terminal(p: Props & { inDock?: boolean }) {
  const panel = () => p.app.chat().panel;
  const active = () =>
    panel()
      .shells()
      .find((s) => s.id === panel().selected()) ?? panel().shells()[0];
  const find = signal(false),
    query = signal("");
  const matches = computed(
    () =>
      active()
        ?.lines()
        .filter((line) => line.toLowerCase().includes(query().toLowerCase())) ?? [],
  );
  function submit() {
    const terminal = active(),
      cmd = terminal.input().trim();
    if (!cmd) return;
    let output = "Preview only · command was not executed";
    if (cmd === "pwd") output = p.app.path(p.app.chat().project()) || "~";
    if (cmd === "ls")
      output = Object.keys(panel().entries())
        .filter((n) => !n.includes("/"))
        .join("   ");
    if (cmd === "git status")
      output =
        "On branch " +
        p.app.chat().branch() +
        "\n" +
        (panel().changes().join("\n") || "Working tree clean");
    terminal.lines.update((lines) => (cmd === "clear" ? [] : [...lines, "❯ " + cmd, output]));
    terminal.input.set("");
  }
  return (
    <View
      class="flex-1 min-h-0 bg-[#fafafa] dark:bg-[#080808] border-t border-[#dedede] dark:border-[#222]"
      testID="terminal-panel"
    >
      <View class="flex-row items-center gap-1 px-2 h-9">
        <Scroll horizontal class="flex-1" scrollbar={false}>
          <View class="flex-row items-center gap-1">
            <Each of={panel().shells()}>
              {(term) => (
                <Button
                  class={row + " h-7 px-2 gap-1.5"}
                  selected={panel().selected() === term().id}
                  selectedStyle={{ backgroundColor: selectionColor("#242424") }}
                  onPress={() => panel().selected.set(term().id)}
                >
                  <Icon name="terminal" size={13} />
                  <Label size={12}>Terminal {term().id}</Label>
                  <Action
                    label={"Close terminal " + term().id}
                    icon="close"
                    glyphSize={11}
                    size={17}
                    onPress={() => panel().closeTerminal(term().id)}
                  />
                </Button>
              )}
            </Each>
          </View>
        </Scroll>
        <Action
          label="New terminal"
          icon="plus"
          size={24}
          glyphSize={14}
          onPress={() => panel().addTerminal()}
        />
        <Action
          label="Find in terminal"
          icon="search"
          size={24}
          glyphSize={14}
          onPress={() => {
            query.set("");
            find.update((v) => !v);
          }}
        />
        <If when={!p.inDock}>
          <Action
            label="Close terminal"
            icon="close"
            size={24}
            glyphSize={14}
            onPress={() => panel().terminal.set(false)}
          />
        </If>
      </View>
      <If when={find()}>
        <View class="self-end flex-row items-center w-[272px] bg-[#fdfdfd] dark:bg-[#191919] rounded-lg mr-3">
          <View class="flex-1">
            <Find placeholder="Find in terminal" value={query()} set={query.set} />
          </View>
          <Label size={12} color={muted}>
            {matches().length}
          </Label>
          <Action
            icon="close"
            label="Close search"
            onPress={() => {
              find.set(false);
              query.set("");
            }}
          />
        </View>
      </If>
      <Scroll class="flex-1 px-3 py-1">
        <Text style={{ fontFamily: font.mono, fontSize: 12, color: subtle, lineHeight: 20 }}>
          {t("Kavo · local preview · no shell connected")}
        </Text>
        <Each of={matches()}>
          {(line) => (
            <Text
              style={{
                fontFamily: font.mono,
                fontSize: 12,
                lineHeight: 20,
                color: foreground(ink),
              }}
            >
              {line()}
            </Text>
          )}
        </Each>
        <View class="flex-row gap-2 items-center">
          <Label color="#81cfa3" size={12}>
            {p.app.projectName(p.app.chat().project())} ❯
          </Label>
          <Input
            testID="terminal-command"
            autoFocus
            value={active()?.input() ?? ""}
            onChange={(e) => active().input.set(e.value)}
            onSubmit={submit}
            style={{
              fontFamily: font.mono,
              fontSize: 12,
              color: foreground(ink),
              height: 22,
              flex: 1,
            }}
          />
        </View>
      </Scroll>
    </View>
  );
}
function FileRow(p: Props & { path: string; depth: number }) {
  const panel = () => p.app.chat().panel;
  const hover = signal(false),
    menu = signal(false);
  const name = () => p.path.split("/").at(-1)!;
  function rename() {
    const state = panel(),
      old = p.path;
    const full = (v: string) => old.slice(0, old.lastIndexOf("/") + 1) + v;
    p.app.prompt.set({
      title: "Rename",
      action: "Rename",
      field: "Name",
      value: name(),
      validate: (v) =>
        v.includes("/") || (Object.hasOwn(state.entries(), full(v)) && old !== full(v))
          ? "Invalid or duplicate name"
          : undefined,
      accept: (v) => {
        if (full(v) === old) return;
        const files = { ...state.entries(), [full(v)]: state.entries()[old] };
        delete files[old];
        state.entries.set(files);
        if (state.drafts()[old] !== undefined) {
          state.drafts.update((ds) => ({ ...ds, [full(v)]: ds[old] }));
          state.discard(old);
        }
        if (state.tabs().includes(old)) {
          state.close(old);
          state.open(full(v));
        }
      },
    });
  }
  function trash() {
    const file = p.path,
      state = panel();
    p.app.prompt.set({
      title: "Move “" + name() + "” to Trash?",
      action: "Move to Trash",
      danger: true,
      accept: () => {
        state.close(file);
        state.discard(file);
        const files = { ...state.entries() };
        delete files[file];
        state.entries.set(files);
      },
    });
  }
  return (
    <View
      class={row + " h-7 pr-1"}
      style={{ paddingLeft: 22 + p.depth * 14 }}
      onMouseEnter={() => hover.set(true)}
      onMouseLeave={() => hover.set(false)}
      onContextMenu={() => menu.set(true)}
    >
      <Button
        class="flex-1 h-full flex-row items-center gap-1.5"
        testID={"file-" + p.path}
        tooltip={<Tooltip>{p.path}</Tooltip>}
        onPress={() => panel().open(p.path)}
      >
        <Icon name="document" size={14} color={p.path.endsWith(".ts") ? "#75a7da" : muted} />
        <Label size={12} flex literal>
          {name()}
        </Label>
        <If when={panel().changes().includes(p.path)}>
          <Label color="#daa866" size={11}>
            M
          </Label>
        </If>
      </Button>
      <If when={hover() || menu()}>
        <Popup
          label={"File menu " + p.path}
          end
          open={menu()}
          change={menu.set}
          width={190}
          class="size-6 justify-center"
          trigger={<Icon name="dots" size={14} />}
        >
          <Item
            name="Add to Chat"
            icon="plus"
            onPress={() => {
              p.app.attach(p.app.chat(), [p.path]);
              menu.set(false);
            }}
          />
          <Item
            name="Copy path"
            icon="copy"
            onPress={() => {
              Clipboard.writeText(p.path);
              menu.set(false);
            }}
          />
          <Item
            name="Rename…"
            icon="pen"
            onPress={() => {
              menu.set(false);
              rename();
            }}
          />
          <Item
            name="Move to Trash"
            danger
            icon="trash"
            onPress={() => {
              menu.set(false);
              trash();
            }}
          />
        </Popup>
      </If>
    </View>
  );
}
function Tree(p: Props) {
  const panel = () => p.app.chat().panel;
  const expanded = signal<string[]>([]),
    query = signal(""),
    search = signal(false);
  const entries = computed(() =>
    [...panel().directories(), ...Object.keys(panel().entries())].sort((a, b) =>
      a.localeCompare(b),
    ),
  );
  const visible = computed(() =>
    entries().filter((n) => {
      if (query()) return n.toLowerCase().includes(query().toLowerCase());
      return !n.includes("/") || expanded().includes(n.slice(0, n.lastIndexOf("/")));
    }),
  );
  function create(folder: boolean) {
    const state = panel();
    p.app.prompt.set({
      title: folder ? "New directory" : "New file",
      field: "Name",
      action: "Create",
      validate: (v) =>
        entries().includes(v) || v.startsWith("/") || v.includes("..")
          ? "Invalid or duplicate name"
          : undefined,
      accept: (v) => {
        const dirs = v
          .split("/")
          .slice(0, folder ? undefined : -1)
          .map((_, i) =>
            v
              .split("/")
              .slice(0, i + 1)
              .join("/"),
          );
        state.directories.update((ds) => [...new Set([...ds, ...dirs])]);
        expanded.update((ds) => [...ds, ...dirs]);
        if (!folder) {
          state.entries.update((files) => ({ ...files, [v]: "" }));
          state.open(v);
        }
      },
    });
  }
  return (
    <View class="flex-1 min-w-0 bg-[#f5f5f5] dark:bg-[#0c0c0c] px-2">
      <View class="h-9 flex-row gap-0.5 items-center pl-1.5">
        <Label color={muted} size={12} weight={500} flex>
          {p.app.projectName(p.app.chat().project())}
        </Label>
        <Action
          label="Find files"
          icon="search"
          size={23}
          glyphSize={14}
          onPress={() => {
            search.update((v) => !v);
            query.set("");
          }}
        />
        <Action
          label="New file"
          icon="add"
          size={23}
          glyphSize={14}
          onPress={() => create(false)}
        />
        <Action
          label="New directory"
          icon="folder"
          size={23}
          glyphSize={14}
          onPress={() => create(true)}
        />
        <Action
          label="Collapse folders"
          icon="collapse"
          size={23}
          glyphSize={13}
          onPress={() => expanded.set([])}
        />
      </View>
      <If when={search()}>
        <Find placeholder="Search files…" value={query()} set={query.set} />
      </If>
      <Scroll class="flex-1">
        <Each of={visible()}>
          {(path) => (
            <If
              when={panel().directories().includes(path())}
              else={<FileRow path={path()} app={p.app} depth={path().split("/").length - 1} />}
            >
              <Button
                class={row + " h-7 gap-1"}
                style={{ paddingLeft: 4 + (path().split("/").length - 1) * 14 }}
                onPress={() =>
                  expanded.update((ns) =>
                    ns.includes(path())
                      ? ns.filter((n) => n !== path() && !n.startsWith(path() + "/"))
                      : [...ns, path()],
                  )
                }
              >
                <Icon name={expanded().includes(path()) ? "down" : "right"} size={12} />
                <Icon name="folder" size={14} />
                <Label size={12}>{path().split("/").at(-1)}</Label>
              </Button>
            </If>
          )}
        </Each>
        <If when={!visible().length}>
          <Caption>No matching files</Caption>
        </If>
      </Scroll>
    </View>
  );
}
function FileEditor(p: Props) {
  const panel = () => p.app.chat().panel,
    file = () => panel().current();
  const find = signal(false),
    query = signal(""),
    preview = signal(false);
  const contents = () => panel().drafts()[file()] ?? panel().entries()[file()] ?? "";
  const save = () => panel().save(file());
  keymap.bind("mod+s", save, { when: "always" });
  keymap.bind("mod+f", () => find.set(true), { when: "always" });
  return (
    <View class="flex-1">
      <View class="h-9 px-2 flex-row items-center gap-1 border-b border-[#dedede] dark:border-[#242424]">
        <View class="flex-1" tooltip={<Tooltip>{file()}</Tooltip>}>
          <Label literal size={12} color={muted}>
            {file().slice(0, file().lastIndexOf("/") + 1)}
          </Label>
        </View>
        <If when={file().endsWith(".md")}>
          <Pill
            label={preview() ? "Source" : "Preview"}
            onPress={() => preview.update((v) => !v)}
          />
        </If>
        <Action
          icon="search"
          label="Find in file"
          size={23}
          glyphSize={14}
          onPress={() => find.update((v) => !v)}
        />
        <Action
          icon="clip"
          label="Add to Chat"
          size={23}
          glyphSize={14}
          onPress={() => p.app.attach(p.app.chat(), [file()])}
        />
        <Pill label="Save" disabled={panel().drafts()[file()] === undefined} onPress={save} />
      </View>
      <If when={find()}>
        <Find placeholder="Find in file" value={query()} set={query.set} />
      </If>
      <If
        when={preview() && file().endsWith(".md")}
        else={
          <Editor
            testID="file-editor"
            class="flex-1 bg-[#fafafa] dark:bg-[#0d0d0d] text-[#171717] dark:text-[#ededed]"
            value={contents()}
            lineNumbers
            softWrap
            fontFamily={font.mono}
            fontSize={12}
            lineHeight={20}
            classes={{
              gutter: "bg-[#fafafa] dark:bg-[#0d0d0d]",
              lineNumber: "text-[#777777]",
              content: "text-[#171717] dark:text-[#ededed]",
            }}
            language={
              file().endsWith(".rs")
                ? "rust"
                : file().endsWith(".ts")
                  ? "typescript"
                  : file().endsWith(".json")
                    ? "json"
                    : "markdown"
            }
            search={find() ? { query: query() } : null}
            onChange={(e) => {
              if (e.value === panel().entries()[file()]) panel().discard(file());
              else panel().drafts.update((ds) => ({ ...ds, [file()]: e.value }));
            }}
          />
        }
      >
        <Scroll class="flex-1 p-4">
          <Each of={contents().split("\n")}>
            {(line) => (
              <Body
                size={line().startsWith("# ") ? 19 : line().startsWith("## ") ? 15 : 13}
                color={ink}
              >
                {line().replace(/^#+ /, "") || " "}
              </Body>
            )}
          </Each>
        </Scroll>
      </If>
    </View>
  );
}

function FileDiff(p: {
  path: string;
  before: string;
  after: string;
  folded: boolean;
  toggle: () => void;
  comment: () => void;
  restore?: () => void;
}) {
  const height = signal(20);
  const stats = signal({ added: 0, deleted: 0 });
  const styles = computed(() => {
    const c = tones();
    return {
      side: { backgroundColor: c.codeBg, color: c.code },
      gutter: { backgroundColor: c.codeBg, color: c.muted },
      lineNumber: { color: c.muted },
      lineNumberAdded: { color: c.added },
      lineNumberDeleted: { color: c.removed },
      content: { color: c.code },
      lineAdded: { backgroundColor: c.addedBg },
      lineDeleted: { backgroundColor: c.removedBg },
      wordAdded: { backgroundColor: c.addedWord },
      wordDeleted: { backgroundColor: c.removedWord },
      indicatorAdded: { color: c.added },
      indicatorDeleted: { color: c.removed },
    };
  });
  return (
    <View>
      <View class="h-9 flex-row items-center gap-1 px-1">
        <Button
          class={row + " h-7 flex-1 gap-2 px-1"}
          expanded={!p.folded}
          onPress={p.toggle}
          tooltip={<Tooltip>{p.path}</Tooltip>}
        >
          <Icon name={p.folded ? "right" : "down"} size={12} />
          <Label literal flex size={12} weight={500}>
            {p.path}
          </Label>
          <If when={stats().added > 0}>
            <Label size={12} color={tones().added}>
              {"+" + stats().added}
            </Label>
          </If>
          <If when={stats().deleted > 0}>
            <Label size={12} color={tones().removed}>
              {"−" + stats().deleted}
            </Label>
          </If>
        </Button>
        <Action
          icon="chat"
          size={26}
          glyphSize={14}
          label={"Comment " + p.path}
          onPress={p.comment}
        />
        <If when={p.restore}>
          <Action
            icon="undo"
            size={26}
            glyphSize={14}
            label={"Restore " + p.path}
            onPress={() => p.restore?.()}
          />
        </If>
      </View>
      <If when={!p.folded}>
        <DiffView
          testID={"diff-" + p.path}
          oldValue={p.before}
          newValue={p.after}
          layout="unified"
          softWrap
          indicators="classic"
          inline="word"
          fontFamily={font.mono}
          fontSize={12}
          lineHeight={20}
          style={{ height: height(), backgroundColor: tones().codeBg }}
          styles={styles()}
          onStatsChange={(e) => stats.set(e.stats)}
          onScroll={({ contentSize }) =>
            height.set(Math.min(440, Math.max(20, contentSize.height)))
          }
        />
      </If>
    </View>
  );
}

function Git(p: Props) {
  const state = () => p.app.chat().panel;
  const mode = signal(state().current() === "Git" ? "Working tree" : "Latest turn");
  const sample = () => mode() !== "Working tree";
  const folded = signal<string[]>([]),
    note = signal(""),
    comment = signal(""),
    history = signal("Fix model request path");
  const files = computed(() => {
    if (!sample()) return state().changes();
    if (mode() === "History" && history() === "Add regression tests")
      return ["tests/models.test.ts"];
    return ["src/api/models.ts", "tests/models.test.ts"];
  });
  const allFolded = () => files().length > 0 && files().every((file) => folded().includes(file));
  function restore(file: string) {
    const panel = state();
    p.app.prompt.set({
      title: "Restore file?",
      body: file + " will return to its original contents.",
      action: "Restore",
      danger: true,
      accept: () => {
        const entries = { ...panel.entries() };
        if (panel.original[file] === undefined) {
          delete entries[file];
          panel.close(file);
        } else entries[file] = panel.original[file];
        panel.entries.set(entries);
        panel.discard(file);
      },
    });
  }
  function original(path: string) {
    if (!sample()) return state().original[path] ?? "";
    return path === "src/api/models.ts"
      ? (state().original[path] ?? "").replace('"/models"', '"/v1/models"')
      : "";
  }
  return (
    <View class="flex-1 min-h-0">
      <View class="flex-row items-center gap-2 py-2 px-2">
        <Choices
          label="Diff mode"
          class="gap-2 px-2 h-7 bg-[#ffffff] dark:bg-[#181818]"
          options={["Working tree", "Branch changes", "Latest turn", "History"].map((n) => ({
            title: n,
            selected: mode() === n,
            run: () => mode.set(n),
          }))}
        >
          <Icon name="branch" size={14} />
          <Label size={12}>{mode()}</Label>
          <Icon name="down" size={12} />
        </Choices>
        <Label flex size={12} color={muted}>
          {files().length === 1
            ? t("1 changed file")
            : t("# changed files").replace("#", String(files().length))}
        </Label>
        <Action
          icon={allFolded() ? "expand" : "collapse"}
          label={allFolded() ? "Expand files" : "Fold files"}
          disabled={!files().length}
          onPress={() => folded.set(allFolded() ? [] : files())}
        />
      </View>
      <If when={mode() === "History"}>
        <View class="px-2">
          <Choices
            label="Commit"
            class="h-8 px-2 gap-2"
            options={["Fix model request path", "Add regression tests"].map((n) => ({
              title: n,
              run: () => history.set(n),
            }))}
          >
            <Label flex>{history()}</Label>
            <Icon name="down" />
          </Choices>
        </View>
      </If>
      <Scroll class="flex-1">
        <View class="gap-3 p-2">
          <If when={!files().length}>
            <View class="items-center pt-16 gap-2">
              <Icon name="branch" size={20} />
              <Body>No uncommitted changes</Body>
            </View>
          </If>
          <Each of={files()}>
            {(path) => (
              <View class="border border-[#dedede] dark:border-[#292929] bg-white dark:bg-[#151515] rounded-lg overflow-hidden">
                <FileDiff
                  path={path()}
                  before={original(path())}
                  after={state().entries()[path()] ?? ""}
                  folded={folded().includes(path())}
                  toggle={() =>
                    folded.update((ns) =>
                      ns.includes(path()) ? ns.filter((n) => n !== path()) : [...ns, path()],
                    )
                  }
                  comment={() => {
                    comment.set(comment() === path() ? "" : path());
                    note.set("");
                  }}
                  restore={sample() ? undefined : () => restore(path())}
                />
                <If when={comment() === path()}>
                  <View class="p-2 gap-2">
                    <Input
                      autoFocus
                      class={field + " h-16 py-1"}
                      multiline
                      value={note()}
                      placeholder={t("Request a change…")}
                      onChange={(e) => note.set(e.value)}
                    />
                    <View class="self-end">
                      <Pill
                        label="Add to Chat"
                        disabled={!note().trim()}
                        onPress={() => {
                          p.app
                            .chat()
                            .draft.update((v) => (v ? v + "\n" : "") + "@" + path() + " " + note());
                          comment.set("");
                        }}
                      />
                    </View>
                  </View>
                </If>
              </View>
            )}
          </Each>
        </View>
      </Scroll>
    </View>
  );
}

const surfaces: Record<string, Glyph> = {
  File: "document",
  Terminal: "terminal",
  Git: "branch",
  Diff: "split",
  Review: "chat",
};
export function RightPanel(p: Props & { available: number }) {
  const state = () => p.app.chat().panel;
  const width = signal(520),
    side = signal(260);
  const active = () => state().current();
  const maxWidth = () => p.available - minConversationWidth;
  const size = () =>
    state().expanded() ? p.available : Math.min(maxWidth(), active() ? width() : side());
  function close(name: string) {
    const panel = state();
    if (panel.drafts()[name] !== undefined)
      p.app.prompt.set({
        title: "Discard changes?",
        body: name + " has unsaved changes.",
        action: "Discard changes",
        danger: true,
        accept: () => {
          panel.discard(name);
          panel.close(name);
        },
      });
    else panel.close(name);
  }
  function open(n: string) {
    if (n === "File") state().tree.set(true);
    else state().open(n);
  }
  return (
    <View
      testID="right-panel"
      style={{ width: size() }}
      class="border-l border-[#dedede] dark:border-[#242424] bg-[#f5f5f5] dark:bg-[#0c0c0c]"
    >
      <View class="h-9 flex-row items-center gap-1 px-2 border-b border-[#dedede] dark:border-[#242424]">
        <Scroll horizontal scrollbar={false} class="flex-1">
          <View class="flex-row items-center gap-1">
            <Each of={state().tabs()}>
              {(n) => (
                <View
                  class={row + " w-[112px] h-7 px-1"}
                  style={{
                    backgroundColor: active() === n() ? selectionColor("#272727") : undefined,
                  }}
                >
                  <Button
                    class="flex-row gap-1 h-full items-center flex-1"
                    testID={"panel-tab-" + n()}
                    tooltip={surfaces[n()] ? undefined : <Tooltip>{n()}</Tooltip>}
                    onPress={() => state().current.set(n())}
                  >
                    <Icon name={surfaces[n()] ?? "document"} size={13} />
                    <Label flex size={12} literal={!surfaces[n()]}>
                      {n().split("/").at(-1)}
                    </Label>
                  </Button>
                  <Action
                    label={"Close " + n()}
                    size={18}
                    glyphSize={11}
                    icon={state().drafts()[n()] !== undefined ? "stop" : "close"}
                    onPress={() => close(n())}
                  />
                </View>
              )}
            </Each>
          </View>
        </Scroll>
        <Choices
          label="Add panel"
          class="size-6 justify-center"
          end
          options={Object.entries(surfaces).map(([name, icon]) => ({
            title: name,
            icon,
            run: () => open(name),
          }))}
        >
          <Icon name="plus" size={14} />
        </Choices>
        <If when={active()}>
          <Action
            icon="tree"
            label="Show file sidebar"
            selected={state().tree()}
            size={24}
            glyphSize={14}
            onPress={() => state().tree.update((v) => !v)}
          />
        </If>
        <Action
          icon={state().expanded() ? "collapse" : "expand"}
          label="Expand panel"
          size={24}
          glyphSize={14}
          onPress={() => state().expanded.update((v) => !v)}
        />
        <Action
          icon="close"
          label="Close panel"
          size={24}
          glyphSize={14}
          onPress={() => {
            state().expanded.set(false);
            state().dock.set(false);
          }}
        />
      </View>
      <View class="px-3 py-1">
        <Label size={12} color={muted}>
          Preview · in memory only
        </Label>
      </View>
      <View class="flex-row flex-1 min-h-0">
        <If when={active() && (!state().tree() || size() >= 480)}>
          <View class="flex-1 min-w-0">
            <Each of={[active()]}>
              {(name) => (
                <If
                  when={name() === "Terminal"}
                  else={
                    <If
                      when={["Git", "Diff", "Review"].includes(name())}
                      else={<FileEditor app={p.app} />}
                    >
                      <Git app={p.app} />
                    </If>
                  }
                >
                  <Terminal inDock app={p.app} />
                </If>
              )}
            </Each>
          </View>
        </If>
        <If when={state().tree() || !active()}>
          <View
            style={
              active() && size() >= 480 ? { width: Math.min(side(), size() - 260) } : { flex: 1 }
            }
          >
            <Tree app={p.app} />
            <If when={active() && size() >= 480}>
              <Resize value={side} min={180} max={size() - 260} edge="left" />
            </If>
          </View>
        </If>
      </View>
      <If when={!state().expanded()}>
        <Resize
          value={active() ? width : side}
          min={active() ? 300 : 210}
          max={maxWidth()}
          edge="left"
        />
      </If>
    </View>
  );
}
