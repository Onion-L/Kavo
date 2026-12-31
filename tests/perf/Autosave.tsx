import { mount, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { createDaily } from "../../components/workspace/daily";

function Autosave() {
  const app = createDaily({ isolated: true });
  const completed = signal("");
  let n = 0;
  let finish: () => void;
  async function start() {
    const c = app.chat()!;
    c.codex.send = async () => {
      await new Promise<void>((resolve) => { finish = resolve; });
      return { status: "completed", restoreDraft: false };
    };
    c.draft.set("test");
    await app.send(c);
  }
  async function send() {
    const c = app.chat()!;
    c.codex.send = async (_, __, text) => {
      c.messages.update((list) => [...list, { kind: "reply", text: "ok " + text, nativeId: "reply" }]);
      return { status: "completed", restoreDraft: false };
    };
    c.draft.set("send-" + ++n);
    await app.send(c);
    completed.set("sent-" + n);
  }
  function update() {
    const c = app.chat()!;
    c.messages.update((list) => [
      ...list.slice(0, c.log.offset + 1), { kind: "reply", text: "x".repeat(++n * 256), nativeId: "reply" },
    ]);
  }
  return <View>
    <Text>{app.ready() ? "ready" : "loading"}</Text>
    <Text>{completed()}</Text>
    <Button onPress={start}><Text>start</Text></Button>
    <Button onPress={send}><Text>send</Text></Button>
    <Button onPress={update}><Text>update</Text></Button>
    <Button onPress={() => finish()}><Text>finish</Text></Button>
    <Button onPress={() => app.rename(app.chat()!, "title" + ++n)}><Text>rename</Text></Button>
  </View>;
}

mount(Autosave);
