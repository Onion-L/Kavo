import { displayText } from "../themeBridge";
import { cleanup, effect, Scroll, signal, Text, View } from "nsh";
import { font, selectionColor, tones } from "../controls";
import type { ToolRecord } from "../codex";
import { taskCommand, taskState } from "./tasks";
import { TaskGlyph, taskStatusLabelOf } from "./BackgroundTasks";

const block = () => ({
  borderWidth: 0.5,
  borderColor: selectionColor("#ffffff1c"),
  borderRadius: 8,
  backgroundColor: tones().inlineBg,
} as const);
const code = () => ({ fontFamily: font.mono, fontSize: 13, lineHeight: 19.5, color: tones().code } as const);

/** A background task in the inspector: its command, its output so far, and how it stands. */
export function TaskPanel(p: { record: () => ToolRecord | undefined }) {
  const scroll = signal<{ scrollToEnd: (o?: { animated?: boolean }) => void }>();
  // Follow the output while the task runs; leave reading alone once it ended.
  effect(() => {
    const tool = p.record()?.value();
    if (!tool || taskState(tool) !== "running") return;
    const timer = setInterval(() => scroll()?.scrollToEnd({ animated: false }), 400);
    cleanup(() => clearInterval(timer));
  });
  const tool = () => p.record()?.value();
  const state = () => (tool() ? taskState(tool()!) : undefined);
  return (
    <View testID="task-panel" class="flex-1 min-h-0 select-none" style={{ paddingHorizontal: 3.5, paddingBottom: 8 }}>
      <View style={{ ...block(), marginTop: 14, paddingTop: 9.5, paddingBottom: 5.5, paddingHorizontal: 13 }}>
        <Text testID="task-command" style={code()}>
          <Text style={{ color: tones().muted }}>{"$ "}</Text>
          {tool() ? displayText(taskCommand(tool()!)) : ""}
        </Text>
      </View>
      <Scroll
        testID="task-output"
        class="flex-1 min-h-0"
        style={{ ...block(), marginTop: 8, paddingTop: 2, paddingBottom: 2, paddingHorizontal: 13 }}
        ref={(node) => scroll.set(node)}
        onLayout={() => scroll()?.scrollToEnd({ animated: false })}
      >
        <View selectable>
          <Text style={code()}>{displayText(tool()?.output ?? "")}</Text>
        </View>
      </Scroll>
      <View class="flex-row items-center" style={{ gap: 9.5, paddingHorizontal: 2, height: 24, marginTop: 6 }}>
        <If when={state()}>
          {(value) => <TaskGlyph state={value()} size={12} stroke={2} spinning />}
        </If>
        <Text testID="task-status" style={{ fontFamily: font.regular, fontSize: 13, color: tones().muted }}>
          {state() ? taskStatusLabelOf(state()!) : ""}
        </Text>
      </View>
    </View>
  );
}
