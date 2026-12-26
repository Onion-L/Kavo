import { cleanup, computed, keymap, Scroll, signal, View, type JSX, type ScrollRef } from "nsh";
import { Button, Dialog } from "nsh/base";
import { Tooltip } from "../../ui";
import { Action, Icon, Label, muted, row, selectionColor, t, tones } from "../controls";
import type { Daily } from "../daily";
import { menuKeys, menuRows, ranked, step } from "../menu";
import { Find, Pill } from "../overlays";

export function PickerDialog(p: {
  title: string;
  height: number;
  close: () => void;
  children: JSX.Element;
}) {
  return (
    <Dialog
      open
      accessibilityLabel={t(p.title)}
      animation="none"
      onOpenChange={(e) => {
        if (!e.open) p.close();
      }}
      backdropClass="bg-black/35"
      class="mx-auto mb-auto w-[540px] max-w-[90%] bg-[#1E1E1E] rounded-[14px] overflow-hidden border border-[#FFFFFF24] shadow-xl"
      style={{ marginTop: Math.max(12, Math.min(p.height * 0.15, p.height - 462)) }}
    >
      {p.children}
    </Dialog>
  );
}

export function KeyHint(p: { keys: string; action: string }) {
  return (
    <View class="flex-row gap-1 items-center">
      <View class="px-1.5 h-[21px] rounded border border-[#FFFFFF14] justify-center">
        <Label literal size={12} color={muted}>
          {p.keys}
        </Label>
      </View>
      <Label size={12} color={muted}>
        {p.action}
      </Label>
    </View>
  );
}

export const pickerHeader =
  "h-[50px] flex-row items-center px-2 gap-1 border-b border-[#FFFFFF14]";
export const pickerFooter =
  "px-3 flex-row gap-3 items-center bg-[#1B1B1B] border-t border-[#FFFFFF14]";

export function FolderBrowser(p: {
  height: number;
  initial: string;
  folders: Daily["folders"];
  add: (path: string) => Promise<boolean> | boolean;
  error?: string;
  close: () => void;
}) {
  const adding = signal(false);
  const query = signal(""),
    folder = signal(p.initial),
    active = signal(0);
  const folders = signal<string[]>([]);
  const loading = signal(false);
  const error = signal("");
  let scroll: ScrollRef;
  const rows = menuRows(active);
  let generation = 0;
  cleanup(() => {
    generation++;
  });
  const matches = computed(() => ranked(folders(), query()));
  async function go(path: string, initial = false): Promise<boolean> {
    if (adding()) return false;
    const id = ++generation;
    const input = query();
    const stale = () => id !== generation || (!initial && input !== query());
    loading.set(true);
    error.set("");
    function failed(kind?: string) {
      if (stale()) return false;
      if (initial && path !== "~") return go("~", true);
      if (!query() && !initial) query.set(path);
      error.set(
        kind === "notFound"
          ? "Folder not found. Check the path."
          : "Cannot open this folder. Check access and try again.",
      );
      return false;
    }
    try {
      const result = await p.folders(path);
      if (stale()) return false;
      if (result.errorKind) return failed(result.errorKind);
      folder.set(result.path);
      folders.set(result.entries);
      if (!initial) query.set("");
      active.set(0);
      scroll?.scrollTo({ y: 0, animated: false });
      return true;
    } catch {
      return failed();
    } finally {
      if (id === generation) loading.set(false);
    }
  }
  void go(folder(), true);
  function up() {
    void go(folder() === "~" ? "/" : folder().split("/").slice(0, -1).join("/") || "/");
  }
  function path() {
    const q = query().trim();
    if (!q) return folder();
    if (/^(~$|~\/|\/|[a-z]:[\\/])/i.test(q)) return q;
    return (folder() === "/" ? "" : folder()) + "/" + (matches()[active()] ?? q);
  }
  function enter() {
    const child = matches()[active()];
    if (query().trim()) void go(path());
    else if (child) void go((folder() === "/" ? "" : folder()) + "/" + child);
  }
  function edit(value: string) {
    if (adding()) return;
    error.set("");
    active.set(0);
    query.set(value);
    scroll.scrollTo({ y: 0, animated: false });
    if (value.endsWith("/") && value.length > 1) void go(path());
  }
  async function add() {
    if (adding()) return;
    if (query().trim() && !(await go(path()))) return;
    if (loading() || error()) return;
    const full = folder();
    const base = full.split("/").filter(Boolean).at(-1);
    if (!base || base === "~") return;
    adding.set(true);
    try {
      if (await p.add(full)) p.close();
      else error.set(p.error || "Cannot open this folder. Check access and try again.");
    } finally {
      adding.set(false);
    }
  }
  function close() {
    if (!adding()) p.close();
  }
  function move(delta: number) {
    const next = step(active(), matches().length, delta);
    if (next < 0) return;
    active.set(next);
    rows.reveal(next);
  }
  menuKeys(() => true, move, {
    escape: close,
    left: up,
    right: enter,
    "mod+enter": add,
    tab: () => {
      const n = matches()[active()];
      if (n) edit(n);
    },
  });
  return (
    <PickerDialog title="New project" height={p.height} close={close}>
      <View class={pickerHeader}>
        <View class="flex-1">
          <Find
            id="folder-search"
            placeholder="Folder name or path…"
            value={query()}
            set={edit}
            submit={enter}
            back={up}
          />
        </View>
        <View class="pr-2">
          <Label size={12} color={muted}>
            New project
          </Label>
        </View>
      </View>
      <View class="px-3 h-10 gap-1 flex-row items-center">
        <Action label="Up" icon="left" size={28} onPress={up} disabled={folder() === "/"} />
        <View class="flex-1" tooltip={<Tooltip>{folder()}</Tooltip>}>
          <Label literal middle weight={500}>
            {folder()}
          </Label>
        </View>
        <Button class={row + " px-2 h-7 gap-1.5"} onPress={() => go("~")}>
          <Icon name="home" size={14} />
          <Label size={12} color={muted}>
            Home
          </Label>
        </Button>
        <Button class={row + " px-2 h-7 gap-1.5"} onPress={() => go("/")}>
          <Icon name="drive" size={14} />
          <Label size={12} color={muted}>
            Locations
          </Label>
        </Button>
      </View>
      <Scroll ref={(node) => (scroll = node)} class="max-h-[252px]">
        <View class="px-1.5">
          <If when={!error() && !loading()}>
            <Each of={matches()} key="index">
              {(n, i) => (
                <Button
                  ref={(node) => rows.bind(i(), node)}
                  class={row + " px-3 h-9 gap-2"}
                  selected={active() === i()}
                  selectedStyle={{ backgroundColor: selectionColor("#303030") }}
                  onMouseEnter={() => active.set(i())}
                  onPress={() => {
                    active.set(i());
                    enter();
                  }}
                >
                  <Icon name="folder" />
                  <Label literal middle flex>
                    {n()}
                  </Label>
                  <Icon name="right" size={13} />
                </Button>
              )}
            </Each>
          </If>
          <If when={loading() || error() || !matches().length}>
            <View class="items-center justify-center h-[88px] gap-1.5">
              <Icon
                name={error() ? "info" : "folder"}
                color={error() ? tones().error : muted}
                size={18}
              />
              <Label weight={500} color={error() ? tones().error : muted}>
                {loading()
                  ? "Loading…"
                  : error() ||
                    (query().trim() ? "Press Enter to open this path." : "No folders here")}
              </Label>
            </View>
          </If>
        </View>
      </Scroll>
      <View class="h-10 px-4 flex-row gap-3 items-center">
        <KeyHint keys="↑ ↓" action="Move" />
        <KeyHint keys="←" action="Up" />
        <KeyHint keys="↵" action="Open" />
        <KeyHint keys="Tab" action="Complete" />
        <KeyHint keys="Esc" action="Close" />
      </View>
      <View class={pickerFooter + " h-[60px]"}>
        <View class="flex-1 gap-0.5" tooltip={<Tooltip>{path()}</Tooltip>}>
          <Label size={12} color={muted}>
            Folder to add
          </Label>
          <Label literal middle weight={500}>
            {path()}
          </Label>
        </View>
        <Label size={12} color={muted} literal>
          {keymap.label("mod+enter")}
        </Label>
        <Pill
          id="add-folder"
          primary
          label="Add project"
          disabled={adding() || loading() || !!error() || path() === "~" || path() === "/"}
          onPress={add}
        />
      </View>
    </PickerDialog>
  );
}
