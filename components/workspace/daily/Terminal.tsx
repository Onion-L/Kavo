import { Clipboard, cleanup, effect, keymap, signal, View } from "nsh";
import { Terminal, type TerminalRef } from "nsh/base";
import { Tooltip } from "../../ui";
import { Action, font, Label, themePalette, tones } from "../controls";
import symbols from "../../../assets/fonts/SymbolsNerdFontMono-Regular.ttf";
import { displayText, fontSizes } from "../themeBridge";
import type { Chat } from "../daily";
import { Pill } from "../overlays";
import { Resize } from "./Resize";
import { TerminalTools, previousKey, nextKey } from "./TerminalTools";
import type { Pane } from "./terminalState";
import { terminalSource, type Excerpt } from "./excerpts";
import { AddSelection } from "./Quotes";

const minimum = 138;

export function terminalRoom(chat: Chat, height: number) {
  const available = height - (chat.codex.waiting() ? 510 : 380);
  return available < minimum ? 40 : available;
}

function Screen(p: { term: Chat["terminal"]; pane: Pane; blocked: boolean; onExcerpt: (parts: Excerpt[]) => boolean }) {
  const { pane, term } = p;
  const selection = signal<Excerpt>();
  const action = pane.action;
  const enabled = () => pane.running() && !pane.stopping() && !p.blocked;
  let view: TerminalRef | undefined;
  let attached: (() => void) | undefined;
  let frame = 0;

  function focus() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (enabled() && term.active() === pane && term.open()) view?.focus();
    });
  }

  cleanup(() => {
    cancelAnimationFrame(frame);
    attached?.();
    term.focusChanged(pane, false);
  });

  return (
    <View class="flex-1 min-w-0 min-h-0 bg-code-bg overflow-hidden" selectable
      onSelectionChange={({ text, dragging, anchor, focus }) => {
        selection.set(!dragging && text.trim() ? { text, source: terminalSource(pane.number, anchor?.key, focus?.key) } : undefined);
      }}>
      <Terminal
        ref={(node) => (view = node)}
        testID={"terminal-screen-" + pane.id}
        accessibilityLabel={"本机终端 " + pane.number}
        class="flex-1 mx-1 my-1"
        palette={{ foreground: themePalette().terminalInk, background: themePalette().terminalBg }}
        fontFamily={`${font.terminal ?? "Menlo"}, '${symbols}', Menlo, monospace`}
        fontSize={fontSizes().terminal()}
        lineHeight={fontSizes().terminalLine()}
        scrollback={1000}
        readOnly={!enabled()}
        onFocusIn={() => term.focusChanged(pane, true)}
        onFocusOut={() => term.focusChanged(pane, false)}
        onResize={({ rows, cols }) => {
          if (!view) return;
          pane.resize(rows, cols);
          attached ??= pane.attach(view, focus);
        }}
        onData={({ data }) => {
          if (attached && enabled() && term.open()) pane.input(data);
        }}
      />
      <If when={selection() && !p.blocked}>
        <AddSelection id={"terminal-quote-" + pane.id} onPress={() => {
          const part = selection();
          if (!part || p.blocked || !p.onExcerpt([part])) return;
          selection.set(undefined);
          view?.node.clearSelection();
        }} />
      </If>
      <If when={action}>
        {(task) => (
          <View testID={"terminal-action-" + pane.id} class="flex-row h-8 items-center px-2 gap-2 border-t border-line bg-surface">
            <Label size={12} weight={500}>{task().name}</Label>
            <View class="flex-1 min-w-0" tooltip={<Tooltip>{displayText(pane.directory + "\n" + task().command)}</Tooltip>}>
              <Label literal middle color={tones().muted} size={11.5}>
                {displayText(pane.directory.split("/").at(-1) + " · " + task().command)}
              </Label>
            </View>
            <View class="max-w-[36%]" tooltip={<Tooltip>{displayText(pane.state())}</Tooltip>}>
              <Label literal size={12} color={pane.running() ? tones().running : pane.result() === 0 ? tones().added : tones().error}>
                {displayText(pane.state())}
              </Label>
            </View>
            <If when={pane.running()} else={
              <Action label={pane.result() === 0 ? "再次运行" : "重试" + task().name} id={"terminal-retry-" + pane.id}
                icon="refresh" disabled={p.blocked} onPress={() => { pane.start(); term.select(pane); }} />
            }>
              <If when={pane.portInfo()}>
                <View class="max-w-[30%]" tooltip={<Tooltip>{pane.portInfo()}</Tooltip>}>
                  <Label literal color={tones().muted} size={11.5}>{pane.portInfo()}</Label>
                </View>
              </If>
              <Pill id={"terminal-ports-" + pane.id} label={pane.checking() ? "查询中" : "端口"}
                disabled={p.blocked || pane.checking() || pane.stopping()} onPress={() => void pane.ports()} />
            </If>
          </View>
        )}
      </If>
      <If when={!action && (pane.status() || pane.stopping())}>
        <View class="absolute bottom-0 inset-x-0 h-7 px-1 flex-row items-center bg-surface">
          <View class="flex-1 min-w-0 px-1" tooltip={<Tooltip>{pane.status()}</Tooltip>}>
            <Label literal middle size={12} color={tones().waiting}>
              {pane.stopping() ? "正在结束终端…" : pane.status()}
            </Label>
          </View>
          <If when={!pane.running()}>
            <Action label="重新启动终端" icon="play" disabled={p.blocked}
              onPress={() => { pane.start(); term.select(pane); }} />
          </If>
        </View>
      </If>
    </View>
  );
}

export function TerminalPanel(p: {
  chat: Chat; max: number; blocked: boolean; hide: () => void; resume: () => void; onExcerpt: (parts: Excerpt[]) => boolean;
}) {
  const term = p.chat.terminal;
  const closing = signal<number>();
  const confirm = () => closing() === undefined ? undefined : term.all().find((pane) => pane.id === closing());
  const copied = signal("");
  const size = () => Math.min(term.height(), p.max);
  const compact = () => size() < minimum;
  const blocked = () => p.blocked || !!confirm();
  const panes = () => term.group()?.panes ?? [];

  cleanup(() => {
    if (!term.open() && !p.blocked) p.resume();
  });

  async function copy() {
    const pane = term.active();
    const text = await pane?.text()?.catch(() => "");
    if (term.active() !== pane || !text?.trim()) return;
    const result = await Clipboard.writeText(text.trimEnd()).catch(() => "failed");
    if (term.active() === pane) copied.set(result === "written" ? "已复制终端输出" :
      result === "requested" ? "已请求复制" : "复制失败，请选中终端文字复制");
  }
  effect(() => {
    if (!copied()) return;
    const timer = setTimeout(() => copied.set(""), 1500);
    return () => clearTimeout(timer);
  });

  function cancel() {
    closing.set(undefined);
    term.active()?.focus();
  }
  function ask(pane?: Pane) {
    if (pane && !pane.stopping() && !blocked()) closing.set(pane.id);
  }
  effect(() => {
    if (p.blocked) return;
    const keys = { when: "always", overFocused: true } as const;
    if (confirm()) return keymap.bind({ escape: cancel, "mod+w": () => {} }, keys);
    if (!term.focused() || compact()) return;
    return keymap.bind({
      "mod+d": () => term.add("horizontal"),
      "mod+shift+d": () => term.add("vertical"),
      "mod+n": () => term.add(),
      "mod+w": () => ask(term.active()),
      "mod+shift+c": () => void copy(),
      [previousKey]: () => term.cycle(-1),
      [nextKey]: () => term.cycle(1),
    }, keys);
  });

  return (
    <View testID="terminal-panel" class="flex-row bg-code-bg border-t border-line-strong overflow-hidden" style={{ height: size() }}>
      <If when={!compact()} else={
        <View class="flex-1 flex-row items-center px-2">
          <View class="flex-1 pl-1"><Label size={12}>处理审批后恢复终端</Label></View>
          <Action label="结束终端" icon="trash" disabled={blocked()} onPress={() => ask(term.active())} />
          <Action label="收起终端" icon="close" disabled={blocked()} onPress={p.hide} />
        </View>
      }>
        <View class="flex-1 min-w-0 gap-px bg-line-strong" style={{ flexDirection: term.group()?.direction === "vertical" ? "column" : "row" }}>
          <Each of={panes()} key={(pane) => pane.id}>
            {(pane) => <Screen pane={pane()} term={term} blocked={blocked()} onExcerpt={p.onExcerpt} />}
          </Each>
        </View>
        <TerminalTools term={term} blocked={blocked()} hide={p.hide} close={ask} />
        <Resize edge="top" value={term.height} size={size()} min={minimum} max={p.max} />
      </If>
      <If when={copied()}>
        <View class="absolute bottom-1 left-2 bg-surface rounded-md px-2 py-1 pointer-events-none">
          <Label size={12}>{copied()}</Label>
        </View>
      </If>
      <If when={confirm()}>
        {(target) => (
          <View class="absolute top-1 right-1 flex-row items-center rounded-lg border border-line-strong gap-1 bg-surface pl-2 pr-1">
            <Label size={12}>{"结束终端 " + target().number + " 并清除输出？"}</Label>
            <Pill label="取消" id="terminal-cancel" onPress={cancel} disabled={p.blocked} />
            <Pill label="确认结束终端" id="end-terminal" danger disabled={p.blocked} onPress={() => {
              const pane = target();
              closing.set(undefined);
              term.close(pane);
              if (term.active() !== pane) term.active()?.focus();
            }} />
          </View>
        )}
      </If>
    </View>
  );
}
