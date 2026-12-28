import { Clipboard, cleanup, effect, signal, View } from "nsh";
import { Terminal, type TerminalRef } from "nsh/base";
import { Tooltip } from "../../ui";
import { Action, font, Icon, Label, muted, themePalette } from "../controls";
import symbols from "../../../assets/fonts/SymbolsNerdFontMono-Regular.ttf";
import { fontSizes } from "../themeBridge";
import type { Chat } from "../daily";
import { Pill } from "../overlays";
import { Resize } from "./Resize";

const minimum = 138;

// Keep a compact approval and the composer reachable on the smallest window.
export function terminalRoom(chat: Chat, height: number) {
  const available = height - (chat.codex.approvals().length ? 510 : 380);
  return available < minimum ? 40 : available;
}

export function TerminalPanel(p: { chat: Chat; max: number; blocked: boolean; hide: () => void }) {
  const { chat } = p;
  const term = chat.terminal;
  const confirm = signal(false);
  const copied = signal("");
  effect(() => {
    if (!copied()) return;
    const timer = setTimeout(() => copied.set(""), 1500);
    return () => clearTimeout(timer);
  });
  const size = () => Math.min(term.height(), p.max);
  const enabled = () => term.running() && !term.stopping() && !confirm() && !p.blocked;
  let view: TerminalRef | undefined;
  let animation = 0;

  function focus() {
    cancelAnimationFrame(animation);
    animation = requestAnimationFrame(() => {
      if (enabled()) view?.focus();
    });
  }
  cleanup(() => cancelAnimationFrame(animation));

  function Screen() {
    let attached: (() => void) | undefined;
    cleanup(() => {
      attached?.();
      attached = undefined;
      view = undefined;
    });
    return (
      <Terminal
        ref={(node) => (view = node)}
        testID="terminal-screen"
        accessibilityLabel="本机终端"
        class="flex-1 mx-3 mb-2"
        palette={{ foreground: themePalette().terminalInk, background: themePalette().terminalBg }}
        fontFamily={`${font.terminal ?? "Menlo"}, '${symbols}', Menlo, monospace`}
        fontSize={fontSizes().terminal()}
        lineHeight={fontSizes().terminalLine()}
        scrollback={1000}
        readOnly={!enabled()}
        onFocusIn={() => term.focused.set(true)}
        onFocusOut={() => term.focused.set(false)}
        onResize={({ rows, cols }) => {
          if (!view) return;
          term.resize(rows, cols);
          attached ??= term.attach(view, focus);
        }}
        onData={({ data }) => {
          if (attached && enabled() && term.open()) term.input(data);
        }}
      />
    );
  }

  async function copy() {
    if (!view) return;
    const screen = view;
    const text = await screen.text().catch(() => "");
    if (view !== screen || !text.trim()) return;
    const result = await Clipboard.writeText(text.trimEnd()).catch(() => "failed");
    if (view === screen) copied.set(result === "written" ? "已复制终端输出" :
      result === "requested" ? "已请求复制" : "复制失败，请选中终端文字复制");
  }
  return (
    <View
      testID="terminal-panel"
      class="bg-code-bg border-t border-line-strong overflow-hidden"
      style={{ height: size() }}
    >
      <View class="flex-row items-center gap-1 h-[39px] pl-3 pr-2">
        <Icon name="terminal" size={15} color={term.focused() ? "#EEEEEE" : muted} />
        <View class="flex-1 min-w-0 px-1" tooltip={<Tooltip>{term.status() || chat.project.path}</Tooltip>}>
          <Label literal middle size={12} color={term.status() && term.running() ? "#E7B380" : muted}>
            {term.stopping() ? "正在结束终端…" : term.status() || copied() ||
              (size() < minimum ? "处理审批后恢复终端" : "本机终端 · " + chat.project.path)}
          </Label>
        </View>
        <If when={confirm() && term.running()} else={
          <>
            <Action label="复制终端输出" icon="copy" disabled={size() < minimum} onPress={() => void copy()} />
            <If when={term.running()} else={
              <Action label="重新启动终端" icon="play" disabled={p.blocked} onPress={() => { confirm.set(false); term.start(); focus(); }} />
            }>
              <Action label="中断前台程序 (Ctrl+C)" icon="stop" disabled={term.stopping()}
                onPress={() => { term.input("\x03"); focus(); }} />
              <Action label="结束终端" icon="trash" disabled={term.stopping()} onPress={() => confirm.set(true)} />
            </If>
            <Action label="收起终端" icon="bottom" onPress={p.hide} />
          </>
        }>
          <Pill label="取消" onPress={() => { confirm.set(false); focus(); }} />
          <Pill label="确认结束终端" id="end-terminal" danger onPress={() => {
            confirm.set(false);
            void term.stop();
          }} />
        </If>
      </View>
      <If when={size() >= minimum}>
        <Screen />
        <Resize edge="top" value={term.height} size={size()} min={minimum} max={p.max} />
      </If>
    </View>
  );
}
