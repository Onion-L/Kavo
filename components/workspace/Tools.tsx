import { Clipboard, computed, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import {
  Action,
  appearance,
  font,
  foreground,
  Icon,
  type Glyph,
  Label,
  muted,
  row,
  subtle,
  t,
} from "./controls";
import type { Approval, ToolGroup, ToolRecord } from "./codex";

function summary(group: ToolGroup) {
  const calls = group.calls().map((call) => call.value());
  const count = (action: string) => calls.filter((c) => c.action === action).length;
  const parts: string[] = [];
  const zh = appearance().chinese();
  function add(n: number, verb: string, noun: string, cn: string) {
    if (n)
      parts.push(zh ? cn.replace("#", String(n)) : `${verb} ${n} ${noun}${n === 1 ? "" : "s"}`);
  }
  add(count("Run"), "ran", "command", "执行了 # 条命令");
  const paths = new Set(
    calls.filter((c) => c.action === "Patch").flatMap((c) => c.target.split("\n")),
  );
  add(paths.size, "edited", "file", "编辑了 # 个文件");
  add(count("Read"), "read", "file", "读取了 # 个文件");
  add(count("Search") + count("Web"), "searched", "time", "搜索了 # 次");
  add(count("Tool") + count("List") + count("Permission"), "called", "tool", "调用了 # 个工具");
  for (const [state, en, cn] of [
    ["failed", "failed", "失败"],
    ["denied", "denied", "被拒绝"],
    ["stopped", "stopped", "已停止"],
    ["unknown", "unknown", "状态未知"],
  ]) {
    const n = calls.filter((c) => c.state === state).length;
    if (n) parts.push(zh ? n + " 项" + cn : n + " " + en);
  }
  const label = parts.join(" · ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function Block(p: { text: string; truncated?: boolean; diff?: boolean }) {
  const more = signal(false);
  const lines = computed(() => p.text.trimEnd().split("\n"));
  const limit = () => (more() ? 400 : 24);
  const visible = computed(() => lines().slice(0, limit()));
  return (
    <View class="rounded-xl bg-[#f6f6f6] dark:bg-[#111111] p-3 gap-1 mb-1">
      <View class="flex-row items-start gap-2">
        <Text
          class="flex-1"
          style={{ fontFamily: font.mono, fontSize: 12, lineHeight: 18, color: foreground(muted) }}
        >
          <Each of={visible()} key="index">
            {(line, i) => (
              <Text
                style={{
                  color:
                    p.diff && line().startsWith("+")
                      ? "#46ac78"
                      : p.diff && line().startsWith("-")
                        ? "#d96661"
                        : foreground(muted),
                }}
              >
                {(i() ? "\n" : "") + line()}
              </Text>
            )}
          </Each>
        </Text>
        <Action
          label="Copy"
          icon="copy"
          glyphSize={14}
          size={22}
          onPress={() => void Clipboard.writeText(p.text)}
        />
      </View>
      <If when={lines().length > 24}>
        <Button class={row + " px-1 h-6 self-start"} onPress={() => more.update((v) => !v)}>
          <Label size={12} color={muted}>
            {more() ? t("Show less") : t("Show more") + " · " + (lines().length - 24)}
          </Label>
        </Button>
      </If>
      <If when={p.truncated || lines().length > 400}>
        <Label size={11} color={subtle}>
          Output truncated
        </Label>
      </If>
    </View>
  );
}

const actionIcons: Record<string, Glyph> = {
  Run: "terminal",
  Read: "document",
  Patch: "pen",
  Search: "search",
  Web: "cloud",
  List: "folder",
  Tool: "cube",
  Permission: "shield",
};

function ToolRow(p: { call: ToolRecord; waiting: boolean }) {
  const open = signal(false);
  const tool = p.call.value;
  const target = () => {
    const { target, cwd, action } = tool();
    const first = target.split("\n")[0];
    return action !== "Run" && cwd && first.startsWith(cwd + "/")
      ? first.slice(cwd.length + 1)
      : first;
  };
  const failed = () => tool().state === "failed" || tool().state === "denied";
  const badge = () => {
    const { state, verdict, exitCode } = tool();
    if (p.waiting) return "";
    if (verdict === "deny" || verdict === "cancel" || state === "denied") return t("⊘ Denied");
    if (state === "failed") return exitCode == null ? t("Failed") : t("Exit code") + " " + exitCode;
    if (state === "stopped") return t("⊘ Interrupted");
    if (state === "unknown") return t("Status unknown");
    if (verdict === "session") return t("✓ Always allowed");
    if (verdict) return t("✓ Approved");
    return state === "running" ? t("Running…") : "";
  };
  return (
    <View>
      <Button
        class={row + " h-7 gap-2 px-2"}
        expanded={open()}
        onPress={() => open.update((v) => !v)}
      >
        <View class="size-[18px] items-center justify-center">
          <Icon name={actionIcons[tool().action] ?? "cube"} size={13} color="#898989" />
        </View>
        <Label size={12} weight={500} color={failed() ? "#dc6965" : muted}>
          {tool().action}
        </Label>
        <Text
          style={{
            fontSize: 12,
            fontFamily: font.regular,
            flexShrink: 1,
            numberOfLines: 1,
            textOverflow: "ellipsis",
            color: failed() ? "#dc6965" : foreground("#c9c9c9"),
          }}
        >
          {target()}
        </Text>
        <If
          when={p.waiting}
          else={
            <Label size={11} color={failed() ? "#dc6965" : tool().verdict ? "#46ac78" : muted}>
              {badge()}
            </Label>
          }
        >
          <Icon name="clock" size={12} color={muted} />
        </If>
        <Icon name={open() ? "expanded" : "caret"} size={10} color={subtle} />
      </Button>
      <If when={open()}>
        <View class="pl-[34px] gap-1 pb-2" selectable>
          <If when={tool().cwd}>
            <Label literal size={11} color={muted}>
              {"cwd: " + tool().cwd}
            </Label>
          </If>
          <Block text={tool().invocation || tool().target} diff={tool().action === "Patch"} />
          <If when={tool().output}>
            <Block text={tool().output} truncated={tool().truncated} />
          </If>
          <If when={tool().exitCode != null}>
            <Label size={11} color={muted}>
              {t("Exit code") + " " + tool().exitCode}
            </Label>
          </If>
        </View>
      </If>
    </View>
  );
}

export function Tools(p: { group: ToolGroup; approvals: Approval[] }) {
  const manual = signal<boolean>();
  const open = () => manual() ?? p.group.calls().some((c) => c.value().state === "running");
  return (
    <View>
      <Button
        class={row + " h-7 gap-2 px-1 self-start"}
        expanded={open()}
        onPress={() => manual.set(!open())}
      >
        <View class="size-[18px] items-center justify-center">
          <Icon name={open() ? "expanded" : "caret"} size={11} color={subtle} />
        </View>
        <Label size={12} color={muted}>
          {summary(p.group)}
        </Label>
      </Button>
      <If when={open()}>
        <View class="mt-0.5 ml-3 border-l border-[#e6e6e6] dark:border-[#222222] pl-3">
          <Each of={p.group.calls()}>
            {(call) => (
              <ToolRow
                call={call()}
                waiting={p.approvals.some(
                  (a) => a.itemId === call().id && call().value().state === "running",
                )}
              />
            )}
          </Each>
        </View>
      </If>
    </View>
  );
}
