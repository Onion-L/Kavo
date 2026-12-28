import { displayText } from "../themeBridge";
import { Button } from "nsh/base";
import { cleanup, effect, reduceMotion, signal, Text, View } from "nsh";
import { Tooltip } from "../../ui";
import { appearance, font, Icon, type Glyph, t, selectionColor, tones } from "../controls";
import type { ToolRecord } from "../codex";
import { motion } from "../motion";
import { goalStatusLabel, type Goal } from "./goal";
import { taskCommand, taskDuration, taskElapsed, taskState, taskStatusLabel, taskTitle, type TaskState } from "./tasks";

const glyphs: Partial<Record<TaskState, Glyph>> = { done: "circleCheck", failed: "close" };
const glyphSize: Partial<Record<TaskState, number>> = { failed: 14 };
const glyphColor = (state: TaskState) =>
  state === "running" ? tones().running : state === "done" ? tones().added : state === "failed" ? tones().error : tones().muted;

/** Claude's status marks: a live dot, a stop square, a check, a cross. */
export function TaskGlyph(p: { state: TaskState; size?: number; spinning?: boolean; stroke?: number }) {
  const size = p.size ?? 14;
  const color = () => glyphColor(p.state);
  if (p.state === "running" && !p.spinning) {
    return (
      <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
        <View style={{ width: size / 2, height: size / 2, borderRadius: size / 4, backgroundColor: color() }} />
      </View>
    );
  }
  if (p.state === "running") {
    // A ring whose bright quarter turns; a static ring with reduced motion.
    return (
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          borderWidth: p.stroke ?? size / 9,
          borderColor: selectionColor("#ffffff1c"),
          borderTopColor: color(),
          animationName: reduceMotion() ? "none" : "spin",
          animationDuration: 900,
          animationTimingFunction: "linear",
          animationIterationCount: "infinite",
        }}
      />
    );
  }
  const dot = p.state === "stopped" || p.state === "unknown";
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      {dot ? (
        <View style={{ width: 6, height: 6, borderRadius: 1, backgroundColor: color(), opacity: p.state === "unknown" ? 0.6 : 1 }} />
      ) : (
        <Icon name={glyphs[p.state]!} size={glyphSize[p.state] ?? size} color={color()} />
      )}
    </View>
  );
}

/** Re-reads live durations once a second while any task runs. */
export function taskClock(running: () => boolean) {
  const now = signal(Date.now());
  effect(() => {
    if (!running()) return;
    const timer = setInterval(() => now.set(Date.now()), 1000);
    cleanup(() => clearInterval(timer));
  });
  return now;
}

export function BackgroundTasks(p: {
  records: () => ToolRecord[];
  onOpen: (record: ToolRecord) => void;
  onStop?: (record: ToolRecord) => void;
}) {
  const now = taskClock(() => p.records().some((record) => taskState(record.value()) === "running"));
  const hovered = signal<ToolRecord>();
  const running = () => p.records().filter((record) => taskState(record.value()) === "running").length;
  // A row is as wide as the card's content box; its title gets what the other parts leave.
  const width = signal<number>();
  const room = () => {
    const measured = width();
    return measured === undefined ? undefined : measured - 2 * 16.5 - 1;
  };
  return (
    <View
      testID="background-tasks"
      class="select-none"
      onLayout={(e) => width.set(e.bounds.size.width)}
      style={{
        borderWidth: 0.5,
        borderColor: selectionColor("#ffffff1c"),
        borderRadius: 12,
        backgroundColor: tones().codeBg,
        marginHorizontal: 4,
        paddingTop: 12.5,
        paddingBottom: 14,
        paddingHorizontal: 16.5,
      }}
    >
      <View testID="task-header" class="flex-row items-center" style={{ height: 28, paddingLeft: 2 }}>
        <Icon name="terminal" size={16} color={tones().ink} />
        <Text style={{ fontFamily: font.regular, fontSize: 14, fontWeight: 500, color: tones().ink, marginLeft: 6.5 }}>
          {t("Background Bash")}
        </Text>
        <If when={running()}>
          {(count) => (
            <>
              <Text testID="task-header-count" style={{ fontFamily: font.regular, fontSize: 13, color: tones().muted, marginLeft: 4.5 }}>
                {count()}
              </Text>
              <Text testID="task-header-state" style={{ fontFamily: font.regular, fontSize: 13, color: tones().ink, marginLeft: 3.5 }}>
                {t("running")}
              </Text>
            </>
          )}
        </If>
      </View>
      <View style={{ marginTop: 4.5 }}>
        <Each of={p.records()} key={(record) => record.id}>
          {(record) => {
            const tool = () => record().value();
            const state = () => taskState(tool());
            const title = () => displayText(taskTitle(tool()));
            const elapsed = () => taskElapsed(tool(), now());
            const open = () => p.onOpen(record());
            // The duration's width decides how far the title may run.
            const duration = signal(0);
            const command = () => (taskTitle(tool()) === taskCommand(tool()) ? undefined : taskCommand(tool()));
            const titleRoom = () => {
              const width = room();
              if (width === undefined) return undefined;
              const fixed = 8.5 + 14 + 9 + (command() ? 9.5 + 24 : 0) + 9 + duration() + 6.5
                + (state() === "running" && p.onStop ? 24 + 8 : 0) + 14 + 8.5;
              return Math.max(0, width - fixed);
            };
            return (
              <Button
                testID={"task-" + record().id}
                accessibilityLabel={title()}
                tooltip={<Tooltip>{title()}</Tooltip>}
                class="flex-row items-center"
                style={{ minHeight: hovered() === record() ? 34 : 32.5, paddingLeft: 8.5, paddingRight: 8.5 }}
                onPress={open}
                onMouseEnter={() => hovered.set(record())}
                onMouseLeave={() => { if (hovered() === record()) hovered.set(undefined); }}
              >
                <View
                  style={{
                    pointerEvents: "none",
                    position: "absolute",
                    left: 0,
                    right: 0,
                    borderRadius: 10,
                    backgroundColor: tones().inlineBg,
                    opacity: hovered() === record() ? 1 : 0,
                    transitionProperty: "opacity",
                    transitionDuration: motion.hover,
                  }}
                />
                <View style={{ width: 14, height: 14, alignItems: "center", justifyContent: "center" }}>
                  <TaskGlyph state={state()} />
                </View>
                <Text
                  testID={"task-title-" + record().id}
                  style={{
                    numberOfLines: 1,
                    textOverflow: "ellipsis",
                    fontFamily: taskTitle(tool()) === taskCommand(tool()) ? font.mono : font.regular,
                    fontSize: 14,
                    lineHeight: 18,
                    color: state() === "failed" ? tones().error : tones().ink,
                    marginLeft: 9,
                    // Only the command gives way; the title stops at its room, with an ellipsis.
                    flexShrink: 0,
                    maxWidth: titleRoom(),
                  }}
                >
                  {title()}
                </Text>
                {/* As T3's row: the title keeps its width and the command gives way, down to "$ …". */}
                <If when={command()}>
                  {(command) => (
                    <Text
                      testID={"task-line-" + record().id}
                      style={{
                        numberOfLines: 1,
                        textOverflow: "ellipsis",
                        fontFamily: font.mono,
                        fontSize: 13,
                        lineHeight: 18,
                        color: tones().muted,
                        marginLeft: 9.5,
                        marginRight: 9,
                        flexShrink: 1,
                        minWidth: 24,
                      }}
                    >
                      {"$ " + displayText(command())}
                    </Text>
                  )}
                </If>
                <View class="flex-1" />
                <If when={elapsed() !== undefined}>
                  {() => (
                    <View onLayout={(e) => duration.set(e.bounds.size.width)}>
                    <Text
                      testID={"task-time-" + record().id}
                      style={{
                        fontFamily: font.regular,
                        fontSize: 13,
                        color: tones().muted,
                        fontVariant: ["tabular-nums"],
                        marginRight: state() === "running" && p.onStop ? 9.5 : 6.5,
                      }}
                    >
                      {taskDuration(elapsed() ?? 0, chinese())}
                    </Text>
                    </View>
                  )}
                </If>
                <If when={state() === "running" && p.onStop}>
                  <View
                    tooltip={<Tooltip>{t("Ask the agent to stop this task")}</Tooltip>}
                    style={{ width: 24, height: 24, marginRight: 8, alignItems: "center", justifyContent: "center" }}
                    onMouseEnter={() => hovered.set(record())}
                    onPress={() => p.onStop?.(record())}
                    role="button"
                    accessibilityLabel={t("Stop task") + " " + title()}
                    testID={"task-stop-" + record().id}
                  >
                    <View style={{ width: 6, height: 6, borderRadius: 1.5, backgroundColor: tones().muted }} />
                  </View>
                </If>
                <Icon name="right" size={14} color={tones().muted} />
              </Button>
            );
          }}
        </Each>
      </View>
    </View>
  );
}

const chinese = () => appearance().chinese();

/** The chips above the editor: live background work, then the plan's progress. */
export function TaskChips(p: {
  running: () => number;
  /** The thread's goal, shown first as T3 Code does. */
  goal?: () => Goal | undefined;
  progress?: () => { done: number; total: number } | undefined;
  onPress?: () => void;
}) {
  const chip = {
    height: 28,
    borderRadius: 10,
    paddingLeft: 10,
    flexDirection: "row" as const,
    alignItems: "center" as const,
  };
  // As in T3 Code's chip row, only the first chip is raised; the others rest on the page tone.
  const lead = (first: boolean) => (first ? tones().inlineBg : tones().codeBg);
  const text = (size: number, color: string) => ({ fontFamily: font.regular, fontSize: size, color });
  // Read in the JSX only: a signal read in the body would not run again.
  const hasGoal = () => !!p.goal?.();
  return (
    <If when={p.running() > 0 || hasGoal() || !!p.progress?.()}>
      <View testID="task-chips" class="select-none flex-row" style={{ gap: 4, marginLeft: 16, marginBottom: 5 }}>
        <If when={p.goal?.()}>
          {(goal) => (
            <View testID="chip-goal" style={{ ...chip, paddingRight: 9, backgroundColor: lead(true) }}>
              <Icon name="goal" size={16} color={tones().ink} />
              <Text style={{ ...text(14, tones().ink), marginLeft: 8 }}>{t("Goal")}</Text>
              <Text
                testID="chip-goal-status"
                style={{ ...text(14, goal().status === "active" ? tones().added : tones().muted), marginLeft: 7 }}
              >
                {goalStatusLabel(goal().status, chinese())}
              </Text>
            </View>
          )}
        </If>
        <If when={p.running() > 0}>
          <View
            testID="chip-background"
            role={p.onPress ? "button" : undefined}
            accessibilityLabel={t("Background Bash") + " " + p.running()}
            style={{ ...chip, paddingLeft: 9, paddingRight: 8, backgroundColor: lead(!hasGoal()) }}
            onPress={p.onPress}
          >
            <Icon name="terminal" size={16.5} color={tones().ink} />
            <Text style={{ ...text(14, tones().ink), marginLeft: 7 }}>{t("Background Bash")}</Text>
            <View style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: tones().running, marginLeft: 3.5 }} />
            <Text style={{ ...text(14, tones().ink), marginLeft: 7 }}>{p.running()}</Text>
          </View>
        </If>
        <If when={p.progress?.()}>
          {(progress) => (
            <View
              testID="chip-progress"
              style={{ ...chip, paddingRight: 8, backgroundColor: lead(!hasGoal() && !(p.running() > 0)) }}
            >
              <Icon name="listChecks" size={14} color={tones().ink} />
              <Text style={{ ...text(14, tones().ink), marginLeft: 9.5 }}>{t("Current progress")}</Text>
              <Text style={{ ...text(14, tones().muted), marginLeft: 3.5 }}>
                {progress().done + "/" + progress().total}
              </Text>
            </View>
          )}
        </If>
      </View>
    </If>
  );
}

export const taskStatusLabelOf = (state: TaskState) => taskStatusLabel(state, chinese());
