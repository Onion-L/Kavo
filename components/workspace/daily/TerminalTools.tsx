import { effect, keymap, platform, Scroll, View, type ViewRef } from "nsh";
import { Button } from "nsh/base";
import { Tooltip } from "../../ui";
import { Icon, Label, tones, type Glyph } from "../controls";
import type { Chat } from "../daily";
import { maxPanes, type Pane } from "./terminalState";

export const previousKey = platform.os === "macos" ? "mod+shift+[" : "ctrl+alt+[";
export const nextKey = platform.os === "macos" ? "mod+shift+]" : "ctrl+alt+]";

type Tools = {
  term: Chat["terminal"];
  blocked: boolean;
  hide: () => void;
  close: (pane?: Pane) => void;
};

function Tool(p: { label: string; icon: Glyph; keys: string; disabled: boolean; hint?: string; run: () => void }) {
  return (
    <Button
      class="size-[22px] items-center justify-center hover:bg-hover active:bg-active disabled:opacity-40"
      accessibilityLabel={p.label}
      tooltip={<Tooltip>{p.hint ?? p.label + "  " + keymap.label(p.keys)}</Tooltip>}
      disabled={p.disabled}
      onPress={p.run}
    >
      <Icon name={p.icon} size={13} />
    </Button>
  );
}

function PaneRow(p: { term: Chat["terminal"]; pane: Pane; blocked: boolean; close: () => void }) {
  const { term, pane } = p;
  const active = () => pane === term.active();
  const name = pane.action ? pane.action.name + " " + pane.number : "终端 " + pane.number;
  let row: ViewRef;
  effect(() => {
    if (!active()) return;
    const frame = requestAnimationFrame(() => row.reveal({ vertical: "nearest", animated: false }));
    return () => cancelAnimationFrame(frame);
  });
  return (
    <View ref={(view) => (row = view)} class="group h-6">
      <Button testID={"terminal-select-" + pane.id}
        class={"flex-row items-center h-full pl-6 pr-1.5 rounded " + (active() ? "bg-selected" : "hover:bg-hover")}
        selected={active()} disabled={p.blocked} onPress={() => term.select(pane)}>
        <Label flex size={11.5} color={active() ? tones().ink : tones().muted}>{name}</Label>
      </Button>
      <Button testID={"terminal-close-" + pane.id} accessibilityLabel={"结束" + name}
        tooltip={<Tooltip>{"结束" + name}</Tooltip>} disabled={p.blocked || pane.stopping()}
        class="absolute left-0 top-0 size-6 items-center justify-center rounded hover:bg-hover"
        onPress={p.close}>
        <View class="group-hover:opacity-0 group-focus-within:opacity-0">
          <Icon name={pane.result() === 0 ? "check" : "terminal"} size={12}
            color={pane.result() === 0 ? tones().added : !pane.running() ? tones().error : active() ? tones().ink : tones().muted} />
        </View>
        <View class="absolute opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
          <Icon name="close" size={12} />
        </View>
      </Button>
    </View>
  );
}

export function TerminalTools(p: Tools) {
  const { term } = p;
  const sidebar = () => term.groups().length > 1 || (term.group()?.panes.length ?? 0) > 1;
  const hint = () => term.canSplit() ? undefined : "每组最多 " + maxPanes + " 个终端";
  return (
    <View testID="terminal-tools" class={sidebar()
      ? "w-36 shrink-0 bg-code-bg border-l border-line-strong"
      : "absolute right-2 top-2 rounded-md bg-code-bg border border-line-strong overflow-hidden"}>
      <View class={"flex-row items-center justify-end " + (sidebar() ? "border-b border-line" : "")}>
        <Tool label="左右分屏" icon="splitHorizontal" keys="mod+d" hint={hint()}
          disabled={p.blocked || !term.canSplit()} run={() => term.add("horizontal")} />
        <View class="w-px h-4 bg-line" />
        <Tool label="上下分屏" icon="splitVertical" keys="mod+shift+d" hint={hint()}
          disabled={p.blocked || !term.canSplit()} run={() => term.add("vertical")} />
        <View class="w-px h-4 bg-line" />
        <Tool label="新建终端" icon="plus" keys="mod+n" disabled={p.blocked} run={() => term.add()} />
        <View class="w-px h-4 bg-line" />
        <Tool label="结束终端" icon="trash" keys="mod+w"
          disabled={p.blocked || !!term.active()?.stopping()} run={() => p.close(term.active())} />
        <View class="w-px h-4 bg-line" />
        <Tool label="收起终端" icon="close" keys="ctrl+`" disabled={p.blocked} run={p.hide} />
      </View>
      <If when={sidebar()}>
        <Scroll testID="terminal-sidebar" class="flex-1">
          <View class="p-1 gap-0.5">
            <Each of={term.groups()} key={(group) => group.id}>
              {(group) => {
                const single = () => group().panes.length === 1;
                const stacked = () => group().direction === "vertical";
                const selected = () => group() === term.group();
                return (
                  <View class="gap-0.5">
                    <Button testID={"terminal-group-" + group().id}
                      class={"h-[22px] rounded flex-row items-center px-1.5 gap-1 " + (selected() ? "bg-hover" : "hover:bg-hover")}
                      disabled={p.blocked} onPress={() => term.select(selected() ? term.active()! : group().panes[0])}>
                      <Icon name={single() ? "stop" : stacked() ? "splitVertical" : "splitHorizontal"} size={12} />
                      <Label flex size={11}>{single() ? "独立" : stacked() ? "上下分屏" : "左右分屏"}</Label>
                      <Label size={10} color={tones().muted}>{String(group().panes.length)}</Label>
                    </Button>
                    <Each of={group().panes} key={(pane) => pane.id}>
                      {(pane) => <PaneRow term={term} pane={pane()} blocked={p.blocked} close={() => p.close(pane())} />}
                    </Each>
                  </View>
                );
              }}
            </Each>
          </View>
        </Scroll>
      </If>
    </View>
  );
}
