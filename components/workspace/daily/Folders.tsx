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
  const listHeight = () => 34 * (p.height < 600 ? 6 : 7);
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
      folder.set(result.path === "~/" ? "~" : result.path);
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
    if (/^(~$|~\/|\/|[a-z]:[\\/])/i.test(q)) return q.replace(/^~\/+/, "~/");
    return (folder() === "/" ? "" : folder()) + "/" + (matches()[active()] ?? q);
  }
  const canAdd = () => !["~", "~/", "/"].includes(path());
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
    if ((query().trim() || error()) && !(await go(path()))) return;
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
    <PickerDialog title="Choose project folder" height={p.height} close={close}>
      <View class="h-[48px] pl-[18px] pr-3 flex-row items-center">
        <View class="flex-1">
          <Label size={15} weight={500}>Choose project folder</Label>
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
        <View class="w-px h-[14px] mx-1.5 bg-[#FFFFFF24]" />
        <Action label="Close" icon="close" glyphSize={15} onPress={close} disabled={adding()} />
      </View>
      <View class="mx-3.5 rounded-[9px] bg-[#151515] border border-[#FFFFFF1A] focus-within:border-[#FFFFFF3B]">
        <Find
          id="folder-search"
          placeholder="Folder name or path…"
          value={query()}
          set={edit}
          submit={enter}
          back={up}
        />
      </View>
      <View class="h-[42px] pl-3 pr-[18px] flex-row gap-1 items-center">
        <Action label="Up" icon="up" glyphSize={15} onPress={up} disabled={folder() === "/"} />
        <View class="flex-1 min-w-0 mr-2" tooltip={<Tooltip>{folder()}</Tooltip>}>
          <Label literal middle size={12.5} weight={500}>
            {folder() === "~" ? "~/" : folder()}
          </Label>
        </View>
        <View class="flex-row gap-3">
          <KeyHint keys="↑ ↓" action="Move" />
          <KeyHint keys="↵" action="Open" />
          <KeyHint keys="Tab" action="Complete" />
        </View>
      </View>
      <Scroll ref={(node) => (scroll = node)} class="mb-2" style={{ height: listHeight() }}>
        <View class="px-2">
          <If when={!error() && !loading()}>
            <Each of={matches()} key="index">
              {(n, i) => (
                <Button
                  ref={(node) => rows.bind(i(), node)}
                  class={row + " px-2.5 h-[34px] gap-2.5"}
                  selected={active() === i()}
                  selectedStyle={{ backgroundColor: selectionColor("#343434") }}
                  onMouseEnter={() => active.set(i())}
                  onPress={() => {
                    active.set(i());
                    enter();
                  }}
                >
                  <Icon name="folder" color={active() === i() ? "#B8D7FF" : "#8FB4DF"} />
                  <Label literal middle flex>
                    {n()}
                  </Label>
                  <Icon name="right" size={13} color={active() === i() ? "#D4D4D4" : "#717171"} />
                </Button>
              )}
            </Each>
          </If>
          <If when={loading() || error() || !matches().length}>
            <View class="items-center justify-center gap-2" style={{ height: listHeight() }}>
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
      <View class={pickerFooter + " h-[60px] pl-[18px] pr-3.5"}>
        <Icon name="finder" size={18} color={canAdd() ? "#B8D7FF" : muted} />
        <View class="flex-1 min-w-0 gap-0.5" testID="folder-target" tooltip={<Tooltip>{path()}</Tooltip>}>
          <If when={canAdd()} else={<Label color={muted}>Open a folder to add it</Label>}>
            <Label size={11.5} color={muted}>Folder to add</Label>
            <Label literal middle weight={500}>{path()}</Label>
          </If>
        </View>
        <Label size={12} color={muted} literal>
          {keymap.label("mod+enter")}
        </Label>
        <Pill
          id="add-folder"
          primary
          label="Add project"
          disabled={adding() || loading() || !canAdd()}
          onPress={add}
        />
      </View>
    </PickerDialog>
  );
}
