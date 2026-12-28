import { Clipboard, computed, reduceMotion, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { Tooltip } from "../ui";
import { fontSizes, fontWeights, streamerMode } from "./themeBridge";
import { maskSensitiveText } from "./redaction";
import { Action, appearance, font, tones, Icon, type Glyph, Label, muted, row, t, tc } from "./controls";
import { motion } from "./motion";
import type { Approval, ToolGroup, ToolRecord, ToolState } from "./codex";

function phase(tool: ToolState, waiting: boolean) {
  if (tool.state === "running" && waiting) return "waiting";
  // OpenCode also reports a rejected operation as a failed tool call.
  if (tool.verdict === "deny" && tool.state === "failed") return "denied";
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
  return tones().muted;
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
        ? (done && !parts.length ? "已" : "") + cn.replace("#", String(n))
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

function activity(calls: ToolState[], states: Phase[], active: boolean) {
  if (states.includes("waiting")) return "";
  if (!active) return actions(calls.filter((_, i) => states[i] === "done"), true);
  const verdict = calls[0]?.verdict;
  if (
    (verdict === "allow" || verdict === "session") &&
    calls.every((c, i) => c.verdict === verdict && states[i] === "running")
  ) {
    return t(verdict === "session" ? "Allowed for session" : "Allowed once") + " · " + t("Running");
  }
  const exploring = calls.every((c) => ["Read", "Search", "Web", "List"].includes(c.action));
  return t(exploring ? "Exploring project…" : "Running…");
}

function notice(calls: ToolState[], states: Phase[], active: boolean) {
  const parts: string[] = [];
  if (states.includes("waiting")) {
    const pending = calls.filter((_, i) => states[i] === "waiting");
    parts.push(t("Waiting for approval") + " · " + actions(pending, false));
  }
  if (states.includes("unknown")) {
    const write = calls.some((c, i) => states[i] === "unknown" && c.action === "Patch");
    parts.push(t(write ? "Write result unknown. Check the files." : "Status unknown"));
  }
  if (states.includes("denied")) parts.push(t("⊘ Denied"));
  if (states.includes("stopped")) parts.push(t("⊘ Interrupted"));
  if (states.includes("failed")) {
    if (active) parts.push(t("Some actions failed"));
    else {
      const n = states.filter((s) => s === "failed").length;
      parts.push(n + (appearance().chinese() ? " 次失败" : " failed"));
    }
  }
  return parts.join(" · ");
}

export function ToolBlock(p: { text: string; truncated?: boolean; diff?: boolean }) {
  const more = signal(false);
  const lines = computed(() => (streamerMode() ? maskSensitiveText(p.text) : p.text).trimEnd().split("\n"));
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
          style={{ fontFamily: font.mono, fontWeight: fontWeights().code(), fontSize: fontSizes().code(), lineHeight: Math.round(fontSizes().code() * 1.5), color: tones().code }}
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
  const open = () => p.call.expanded();
  const tool = () => p.call.value();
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
          p.call.expanded.update((v) => !v);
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
            fontSize: fontSizes().code(),
            fontWeight: fontWeights().code(),
            fontFamily: font.mono,
            flex: 1,
            numberOfLines: 1,
            textOverflow: "ellipsis",
            color: tones().code,
          }}
        >
          {streamerMode() ? maskSensitiveText(target()) : target()}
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
              style={{
                fontFamily: font.mono,
                fontSize: fontSizes().code(),
                lineHeight: Math.round(fontSizes().code() * 1.5),
                color: tones().muted,
              }}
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

export function Tools(p: {
  group: ToolGroup | ToolGroup[];
  approvals: Approval[];
  turnActive?: boolean;
  defaultOpen?: boolean;
  fold?: { start: number; label: string; expanded: ToolGroup["expanded"] };
}) {
  // The conversation presents one summary, even if text separates the calls.
  // Keep the original records and their expansion state across stream updates.
  const groups = () => (Array.isArray(p.group) ? p.group : [p.group]);
  const calls = computed(() => groups().flatMap((group) => group.calls()).filter((call) => !call.value().background));
  const states = computed(() =>
    calls().map((call) =>
      phase(
        call.value(),
        p.approvals.some((a) => (a.call ? a.call === call : a.itemId === call.id)),
      ),
    ),
  );
  // A gap between calls isn't the end of a turn. The preview only has individual groups.
  const active = computed(() => p.turnActive ?? states().includes("running"));
  const values = computed(() => calls().map((call) => call.value()));
  const label = computed(() => activity(values(), states(), active()));
  const warning = computed(() => notice(values(), states(), active()));
  const pulse = computed(() => active() && !states().includes("waiting") && !reduceMotion());
  const warningColor = computed(() => states().includes("failed") ? tones().error : tones().waiting);
  const title = () => [label(), warning()].filter(Boolean).join(" · ");
  const expansion = () => p.fold?.expanded ?? groups()[0]?.expanded;
  const open = () =>
    expansion()?.() ?? p.defaultOpen ??
    (!Array.isArray(p.group) &&
      states().some((s, i) => s !== "done" && (s !== "running" || !!calls()[i].value().verdict)));
  return (
    <View>
      <Button
        testID={p.fold && "turn-fold-" + p.fold.start}
        style={{ flexDirection: p.fold ? "row-reverse" : "row" }}
        class="select-none flex-row items-center min-h-[25px] gap-1.5 self-start max-w-full hover:opacity-80"
        tooltip={<Tooltip>{title() || p.fold?.label}</Tooltip>}
        expanded={open()}
        onPress={() => expansion()?.set(!open())}
      >
        <View
          style={{

            animationName: pulse() ? "pulse" : "none",
            animationDuration: 2000,
            animationTimingFunction: "ease-in-out",
            animationIterationCount: "infinite",
            animationFrameRate: 30,
          }}
        >
          <View
            style={{
              transform: open() ? "rotate(90deg)" : "none",
              transitionProperty: reduceMotion() ? "none" : "transform",
              transitionDuration: motion.popup,
              transitionTimingFunction: motion.out,
            }}
          >
            <Icon name="caret" size={14} color={muted} />
          </View>
        </View>
        <Text
          style={{
            fontFamily: font.regular,
            fontSize: 13,
            lineHeight: 18,
            flexShrink: 1,
            numberOfLines: warning() ? undefined : 1,
            textOverflow: "ellipsis",
            color: tones().muted,
          }}
        >
          {p.fold?.label ?? label()}
          {(p.fold || label()) && warning() ? " · " : ""}
          <Text style={{ color: warningColor() }}>{warning()}</Text>
        </Text>
      </Button>
      <If when={open() && calls().length}>
        <View class="mt-0.5 ml-[5px] border-l border-line border-line-strong pl-2">
          <Each of={calls()}>
            {(call, i) => (
              <ToolRow call={call()} state={states()[i()]} onExpand={() => groups()[0].expanded.set(true)} />
            )}
          </Each>
        </View>
      </If>
    </View>
  );
}

function changedPaths(groups: ToolGroup[], root: string) {
  const paths = new Set<string>();
  const prefix = root.endsWith("/") ? root : root + "/";
  for (const group of groups) {
    for (const call of group.calls()) {
      const tool = call.value();
      if (tool.action !== "Patch" || phase(tool, false) !== "done") continue;
      for (const target of tool.target.split("\n")) {
        // The native tool record represents a move as "source → destination".
        const name = target.split(" → ").at(-1)!;
        const full = name.startsWith("/")
          ? name
          : (tool.cwd || root).replace(/\/$/, "") + "/" + name;
        if (!full.startsWith(prefix)) continue;
        const path = full.slice(prefix.length).replace(/^\.\//, "");
        if (path.split("/").some((part) => !part || part === ".." || part === ".")) continue;
        paths.add(path);
      }
    }
  }
  return [...paths];
}

export function ChangedFiles(p: {
  groups: ToolGroup[];
  root: string;
  compact: boolean;
  onFile: (path: string, changes?: boolean) => void;
}) {
  const files = computed(() => changedPaths(p.groups, p.root));
  return (
    <If when={files().length}>
      <View class="bg-surface border border-line-strong rounded-[11px] overflow-hidden">
        <Each of={files()}>
          {(path, i) => (
            <Button
              class="flex-row items-center gap-2 px-[14px] hover:bg-hover border-line"
              style={{ height: p.compact ? 35 : 39, borderTopWidth: i() ? 1 : 0 }}
              testID={"patch-" + path()}
              accessibilityLabel={"查看 " + path() + " 的变更"}
              tooltip={<Tooltip>{path()}</Tooltip>}
              onPress={() => p.onFile(path(), true)}
            >
              <Icon name="pycharm" size={16} color={tc("#98b6ee")} />
              <View class="max-w-[60%]">
                <Label literal middle>
                  {path().split("/").at(-1)}
                </Label>
              </View>
              <Label literal middle flex size={12} color={tc("#8f8f8f")}>
                {path().split("/").slice(0, -1).join("/")}
              </Label>
              <Icon name="right" size={14} color={tc("#888888")} />
            </Button>
          )}
        </Each>
      </View>
    </If>
  );
}
