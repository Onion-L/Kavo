import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { Button } from "nsh/base";
import { Conversation } from "../../components/workspace/Conversation";
import { trackTools } from "../../components/workspace/codex";
import { createDaily } from "../../components/workspace/daily";
import { ProgressDock } from "../../components/workspace/daily/ProgressDock";
import { withMessage } from "../../components/workspace/turns";

function Live() {
  const app = createDaily({ isolated: true });
  const visible = signal(false);
  let n = 0;
  let tools: ReturnType<typeof trackTools>;
  const command = { action: "Run", target: "echo", invocation: "echo", cwd: "/perf", output: "", state: "running" };
  function start() {
    const c = app.chat()!;
    tools = trackTools(c);
    c.messages.update((list) => withMessage(list, list.length, { kind: "user", text: "hello" }));
    tools.item("current", command);
    c.messages.update((list) => withMessage(list, list.length, { kind: "reply", text: "value " }));
    c.codex.status.set("working");
  }
  function update() {
    const text = "value " + ++n;
    app.chat()!.messages.update((list) => withMessage(list, list.length - 1, { kind: "reply", text }));
  }
  return <View class="flex-1">
    <View class="flex-row gap-3">
      <Button onPress={start}><Text>start</Text></Button>
      <Button onPress={() => visible.set(true)}><Text>show</Text></Button>
      <Button onPress={update}><Text>update</Text></Button>
      <Button onPress={() => tools.item("current", { ...command, state: "done" })}><Text>finish</Text></Button>
    </View>
    <If when={app.ready() ? app.chat() : undefined}>
      {(chat) => <>
        <If when={visible()}><Conversation app={app} chat={chat()} /></If>
        <ProgressDock chat={chat()} />
        <If when={!visible()}><Text>{chat().messages().at(-1)?.text}</Text></If>
      </>}
    </If>
  </View>;
}

mount(() => <Window id="main" title="Stream">{Live}</Window>);
