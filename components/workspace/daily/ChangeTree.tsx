import { computed, effect, linkedSignal, signal, Text, View } from "nsh";
import { Tree, type TreeEntry, type TreeRef } from "nsh/base";
import { Tooltip } from "../../ui";
import { font, foreground, Icon, Label, muted, tc, themePalette, tones } from "../controls";
import { Body } from "../overlays";
import { changeTree, type Change } from "./changeSet";

export function diffColors() {
  const palette = themePalette();
  return palette.scheme === "dark" && palette.canvas.toLowerCase() === "#161616" ? {
    added: "#79DA97", removed: "#FF8D87", addedBg: "#16251D", removedBg: "#2C1B1C",
    addedWord: "#215E37", removedWord: "#862F35",
  } : tones();
}

const kinds: Record<string, string> = {
  ts: "TS", tsx: "TS", js: "JS", jsx: "JS", md: "M↓", rs: "RS", json: "{}", py: "Py",
  sh: "$", css: "#", html: "<>", yaml: "Y", yml: "Y", toml: "T", swift: "S", go: "Go",
};

export function ChangeIcon(p: { file: Change; active: boolean }) {
  const kind = () => kinds[p.file.name.split(".").pop()?.toLowerCase() ?? ""];
  const color = () => !p.active ? muted : p.file.status === "D" ? diffColors().removed
    : p.file.status === "U" ? tones().waiting : p.file.status === "A" ? diffColors().added : tones().running;
  return (
    <View class="w-4 items-center justify-center">
      <If when={kind()} else={<Icon name="document" size={14} color={color()} />}>
        <Label literal weight={700} size={10} color={color()}>{kind()}</Label>
      </If>
    </View>
  );
}

export function Counts(p: { added: number; deleted: number }) {
  return (
    <View class="flex-row items-center gap-2">
      <Text style={{ fontFamily: font.mono, fontSize: 11, color: diffColors().added }}>{"+" + p.added}</Text>
      <Text style={{ fontFamily: font.mono, fontSize: 11, color: diffColors().removed }}>{"−" + p.deleted}</Text>
    </View>
  );
}

export function ChangeTree(p: {
  rows: Change[];
  active: string;
  open: (file: Change) => void;
  seen: (file: Change) => boolean;
  empty: string;
}) {
  let tree: TreeRef;
  const entries = computed(() => changeTree(p.rows));
  const files = computed(() => new Map(p.rows.map((f) => [f.id, f])));
  const expanded = linkedSignal(() => entries().expanded);
  const selection = linkedSignal<string | null>(() => p.active || null);
  effect(() => {
    const id = p.active;
    if (!files().has(id)) return;
    const frame = requestAnimationFrame(() => tree?.revealItem(id));
    return () => cancelAnimationFrame(frame);
  });
  function activate(id: string) {
    const file = files().get(id);
    if (file) p.open(file);
  }
  function row(item: TreeEntry) {
    const clipped = signal(false);
    const file = () => files().get(item.id);
    const active = () => p.active === item.id;
    const read = () => !!file() && p.seen(file()!);
    const color = () => active() ? tones().ink : read() || item.folder ? tones().muted : foreground(tc("#C4C4C4"));
    return (
      <View testID={item.folder ? "folder-" + item.id : item.id}
        class="flex-row min-w-0 w-full h-7 pr-2 items-center gap-[6px]"
        style={{ paddingLeft: 6 + Math.min(item.depth, 5) * 17 }}
        tooltip={<Tooltip disabled={!clipped()} delay={650} class="max-w-[320px] bg-selected text-ink shadow-lg">
          {file()?.path ?? item.label}
        </Tooltip>}>
        <If when={item.folder}>
          <View class="w-4 items-center group-aria-expanded:rotate-90">
            <Icon name="right" size={12} color={muted} />
          </View>
        </If>
        <If when={file()}>{(f) => <ChangeIcon file={f()} active={active()} />}</If>
        <Text style={{ fontFamily: font.regular, fontSize: 12.5, numberOfLines: 1, textOverflow: "ellipsis-middle",
          color: color(), flex: 1 }} onTextLayout={(e) => clipped.set(e.lines[0]?.text !== item.label)}>
          {item.label}
        </Text>
        <If when={read()}><Icon name="check" size={12} color={diffColors().added} /></If>
      </View>
    );
  }
  return (
    <Tree ref={(ref) => (tree = ref)} testID="change-tree" accessibilityLabel="变更文件"
      class="flex-1 min-h-0" listClass="pl-2 pb-4"
      itemClass="group h-7 rounded-l-md hover:bg-hover selected:bg-elevated focus-visible:bg-active"
      items={entries().roots} expanded={expanded()} selected={selection()}
      onExpandedChange={(e) => expanded.set(e.expanded)}
      onSelectedChange={(e) => selection.set(e.selected)}
      onItemPress={(e) => { if (e.clicks < 2) activate(e.id); }}
      onAction={(e) => activate(e.id)}
      renderItem={row}
      empty={<View class="p-3"><Body>{p.empty}</Body></View>} />
  );
}
