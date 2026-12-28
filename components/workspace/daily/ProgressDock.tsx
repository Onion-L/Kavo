import { signal, Scroll, View } from "nsh";
import { Button } from "nsh/base";
import { Icon, Label } from "../controls";
import { displayText } from "../themeBridge";
import type { Chat } from "../daily";
import { pressClass, pressTransition } from "../motion";
import { todoProgress, type TodoItem } from "./progress";

function runningBash(chat: Chat) {
  let count = 0;
  for (const message of chat.messages()) {
    if (message.kind !== "tools") continue;
    for (const call of message.calls()) {
      const tool = call.value();
      // Confirmed background launches already have their own task chip.
      if (tool.action === "Run" && tool.state === "running" && !tool.background) count++;
    }
  }
  return count;
}

function Glyph(p: { status: TodoItem["status"] }) {
  if (p.status === "done") return <Icon name="circleCheck" size={16} color="#3fb950" />;
  if (p.status === "in_progress") {
    return <View class="size-4 rounded-full border-2 border-[#1a88ff]" />;
  }
  return <View class="size-4 rounded-full border border-[#FFFFFF47]" />;
}

export function ProgressDock(p: { chat: Chat }) {
  const open = signal(true);
  const todos = () => p.chat.codex.todos();
  const bash = () => runningBash(p.chat);
  const progress = () => todoProgress(todos());
  const visible = () => todos().length > 0 || bash() > 0;
  return (
    <If when={visible()}>
      <View class="mb-1 select-none" testID="progress-dock">
        <If when={open() && todos().length > 0}>
          <View
            testID="progress-card"
            class="mb-1 rounded-[20px] border px-4 pt-4 pb-4"
            style={{
              backgroundColor: "#121212e6",
              borderColor: "#FFFFFF2e",
            }}
          >
            <View class="flex-row items-center gap-1.5">
              <Icon name={progress().done === progress().total ? "progressDone" : "progressList"} size={18} color="#D6D6D6" />
              <Label size={14} weight={500} color="#D6D6D6">当前进度</Label>
              <Label size={14} color="#8F8F8F">{progress().done + "/" + progress().total}</Label>
            </View>
            <Scroll class="mt-2 max-h-[180px]">
              <Each of={todos()}>
                {(item) => (
                  <View class="flex-row items-center gap-2 py-[5px]">
                    <Glyph status={item().status} />
                    <View class="flex-1 min-w-0">
                      <Label literal size={14} color="#D6D6D6">{displayText(item().title)}</Label>
                    </View>
                  </View>
                )}
              </Each>
            </Scroll>
          </View>
        </If>
        <View class="flex-row items-center gap-1 px-1">
          <If when={bash() > 0}>
            <View
              testID="progress-bash"
              class="flex-row items-center gap-1.5 h-7 px-2 rounded-[10px]"
              style={{ backgroundColor: "#FFFFFF0d" }}
            >
              <Icon name="terminal" size={18} color="#D6D6D6" />
              <Label size={14} color="#D6D6D6">后台 Bash</Label>
              <View class="size-1.5 rounded-full bg-[#1a88ff]" />
              <Label size={14} color="#D6D6D6">{String(bash())}</Label>
            </View>
          </If>
          <If when={todos().length > 0}>
            <Button
              testID="progress-pill"
              accessibilityLabel={"当前进度 " + progress().done + "/" + progress().total}
              class={"flex-row items-center gap-1.5 h-7 px-2 rounded-[10px] " + pressClass}
              style={{ ...pressTransition, backgroundColor: "#FFFFFF0d" }}
              onPress={() => open.update((value) => !value)}
            >
              <Icon name={progress().done === progress().total ? "progressDone" : "progressList"} size={18} color="#D6D6D6" />
              <Label size={14} color="#D6D6D6">当前进度</Label>
              <Label size={14} color="#8F8F8F">{progress().done + "/" + progress().total}</Label>
            </Button>
          </If>
        </View>
      </View>
    </If>
  );
}
