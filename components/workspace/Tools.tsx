import { Clipboard, computed, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import {
  Action,
  appearance,
  font,
  tones,
  Icon,
  type Glyph,
  Label,
  muted,
  row,
  t,
} from "./controls";
import type { Approval, ToolGroup, ToolRecord, ToolState } from "./codex";

function phase(tool: ToolState, waiting: boolean) {
  if (tool.state === "running" && waiting) return "waiting";
  if (tool.state === "failed" || (tool.state === "done" && tool.exitCode)) return "failed";
  if (tool.state === "denied" || tool.verdict === "deny" || tool.verdict === "cancel")
    return "denied";
  if (tool.state === "running" || tool.state === "done" || tool.state === "stopped")
    return tool.state;
  return "unknown";
}
type Phase = ReturnType<typeof phase>;

function statusColor(state: Phase) {
  if (state === "failed" || state === "denied") return tones().error;
  if (state === "unknown" || state === "waiting" || state === "stopped") return tones().waiting;
  return state === "running" ? tones().running : tones().muted;
}

function actions(calls: ToolState[], done: boolean) {
  const zh = appearance().chinese();
  const count = (action: string) => calls.filter((c) => c.action === action).length;
  const parts: string[] = [];
  function add(n: number, verb: string, past: string, noun: string, cn: string) {
    if (!n) return;
    const plural = n === 1 ? "" : noun === "patch" ? "es" : "s";
    parts.push(
      zh
        ? (done ? "已" : "") + cn.replace("#", String(n))
        : `${done ? past : verb} ${n} ${noun}${plural}`,
    );
  }
  add(count("Run"), "Run", "Ran", "command", "执行 # 条命令");
  const patches = calls.filter((c) => c.action === "Patch");
  const paths = new Set(patches.flatMap((c) => c.target.split("\n")).filter(Boolean));
  if (paths.size) add(paths.size, "Edit", "Edited", "file", "修改 # 个文件");
  else add(patches.length, "Apply", "Applied", "patch", "应用 # 个补丁");
  add(count("Read"), "Read", "Read", "file", "读取 # 个文件");
  add(count("Search") + count("Web"), "Search", "Searched", "time", "搜索 # 次");
  add(count("List"), "List", "Listed", "folder", "列出 # 个目录");
  add(count("Tool"), "Call", "Called", "tool", "调用 # 个工具");
  if (count("Permission")) parts.push(t(done ? "Permission granted" : "Permission"));
  return parts.join(" · ");
}

function primary(states: Phase[]) {
  const priority: Phase[] = [
    "waiting",
    "failed",
    "unknown",
    "denied",
    "stopped",
    "running",
    "done",
  ];
  return priority.find((s) => states.includes(s)) ?? "done";
}

function summary(calls: ToolState[], states: Phase[]) {
  const state = states[0];
  const same = states.every((s) => s === state);
  const unknownWrite = calls.some((c, i) => states[i] === "unknown" && c.action === "Patch");
  if (same) {
    if (state === "done") return actions(calls, true);
    if (state === "waiting") return t("Waiting for approval") + " · " + actions(calls, false);
    if (state === "running") {
      const verdict = calls[0].verdict;
      if (
        (verdict === "allow" || verdict === "session") &&
        calls.every((c) => c.verdict === verdict)
      ) {
        return (
          t(verdict === "session" ? "Allowed for session" : "Allowed once") + " · " + t("Running")
        );
      }
      return t("Running") + " · " + actions(calls, false);
    }
    if (unknownWrite) return t("Write result unknown. Check the files.");
    if (state === "unknown") return t("Status unknown");
    if (state === "failed" && calls.length === 1) return t("Failed") + " · " + t(calls[0].action);
    if (state === "denied") return t("⊘ Denied");
    if (state === "stopped") return t("⊘ Interrupted");
  }
  const zh = appearance().chinese();
  const parts = [];
  for (const [kind, en, cn] of [
    ["done", "succeeded", "成功"],
    ["failed", "failed", "失败"],
    ["waiting", "awaiting approval", "等待审批"],
    ["running", "running", "执行中"],
    ["denied", "denied", "已拒绝"],
    ["stopped", "interrupted", "已中断"],
    ["unknown", "unknown", "结果未知"],
  ]) {
    const n = states.filter((s) => s === kind).length;
    if (n) parts.push(n + (zh ? " 个" + cn : " " + en));
  }
  if (unknownWrite) parts.push(t("Write result unknown. Check the files."));
  return parts.join(zh ? "，" : ", ");
}

export function ToolBlock(p: { text: string; truncated?: boolean; diff?: boolean }) {
  const more = signal(false);
  const lines = computed(() => p.text.trimEnd().split("\n"));
  const limit = () => (more() ? 400 : 24);
  const visible = computed(() => lines().slice(0, limit()));
  return (
    <View
      class="rounded-lg p-3 gap-1"
      testID="tool-block"
      style={{ backgroundColor: tones().codeBg }}
    >
      <View class="flex-row items-start gap-2">
        <Text
          class="flex-1"
          style={{ fontFamily: font.mono, fontSize: 12, lineHeight: 18, color: tones().code }}
        >
          <Each of={visible()} key="index">
            {(line, i) => (
              <Text
                style={{
                  color:
                    p.diff && line().startsWith("+")
                      ? tones().added
                      : p.diff && line().startsWith("-")
                        ? tones().removed
                        : tones().code,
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
            {more()
              ? t("Show less")
              : t("Show more") + " · " + (Math.min(400, lines().length) - 24)}
          </Label>
        </Button>
      </If>
      <If when={p.truncated || lines().length > 400}>
        <Label size={11} color={muted}>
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

function ToolRow(p: { call: ToolRecord; state: Phase; onExpand: () => void }) {
  const open = p.call.expanded;
  const tool = p.call.value;
  const target = () => {
    const { target, cwd, action } = tool();
    const [first, ...others] = target.split("\n");
    const path =
      action !== "Run" && cwd && first.startsWith(cwd + "/") ? first.slice(cwd.length + 1) : first;
    return action === "Patch" && others.length ? path + "  +" + others.length : path;
  };
  const badge = () => {
    switch (p.state) {
      case "waiting":
        return t("Waiting for approval");
      case "denied":
        return t("⊘ Denied");
      case "failed":
        return tool().exitCode ? t("Exit code") + " " + tool().exitCode : t("Failed");
      case "stopped":
        return t("⊘ Interrupted");
      case "unknown":
        return t("Status unknown");
      case "running":
        return t("Running…");
      case "done":
        return t(tool().action === "Permission" ? "Permission granted" : "Succeeded");
    }
  };
  return (
    <View>
      <Button
        class={row + " h-7 gap-2 px-2"}
        expanded={open()}
        testID={"tool-" + p.call.id}
        onPress={() => {
          if (!open()) p.onExpand();
          open.update((v) => !v);
        }}
      >
        <View class="size-[18px] items-center justify-center">
          <Icon name={actionIcons[tool().action] ?? "cube"} size={13} color={muted} />
        </View>
        <Label size={12} weight={500} color={muted}>
          {tool().action}
        </Label>
        <Text
          style={{
            fontSize: 12,
            fontFamily: font.mono,
            flex: 1,
            numberOfLines: 1,
            textOverflow: "ellipsis",
            color: tones().code,
          }}
        >
          {target()}
        </Text>
        <Label size={12} color={statusColor(p.state)}>
          {badge()}
        </Label>
        <Icon name={open() ? "expanded" : "caret"} size={10} color={muted} />
      </Button>
      <If when={open()}>
        <View class="pl-[34px] gap-1 pb-2" selectable>
          <If when={tool().cwd}>
            <Text
              style={{ fontFamily: font.mono, fontSize: 12, lineHeight: 18, color: tones().muted }}
            >
              {tool().cwd}
            </Text>
          </If>
          <ToolBlock text={tool().invocation || tool().target} diff={tool().action === "Patch"} />
          <If when={tool().output || tool().truncated}>
            <ToolBlock text={tool().output} truncated={tool().truncated} />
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
  const manual = p.group.expanded;
  const states = computed(() =>
    p.group.calls().map((call) =>
      phase(
        call.value(),
        p.approvals.some((a) => (a.call ? a.call === call : a.itemId === call.id)),
      ),
    ),
  );
  const title = computed(() =>
    summary(
      p.group.calls().map((call) => call.value()),
      states(),
    ),
  );
  const open = () => manual() ?? states().some((s) => s !== "done");
  return (
    <View>
      <Button
        class={row + " min-h-7 gap-2 px-1 self-start max-w-full"}
        expanded={open()}
        onPress={() => manual.set(!open())}
      >
        <Icon name={open() ? "expanded" : "caret"} size={12} color={muted} />
        <Text
          style={{
            fontFamily: font.regular,
            fontSize: 12,
            lineHeight: 18,
            flexShrink: 1,
            color: statusColor(primary(states())),
          }}
        >
          {title()}
        </Text>
      </Button>
      <If when={open()}>
        <View class="mt-0.5 ml-[9px] border-l border-[#e6e6e6] dark:border-[#292929] pl-2">
          <Each of={p.group.calls()}>
            {(call, i) => (
              <ToolRow call={call()} state={states()[i()]} onExpand={() => manual.set(true)} />
            )}
          </Each>
        </View>
      </If>
    </View>
  );
}
