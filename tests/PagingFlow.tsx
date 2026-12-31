import { mount, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { createDaily } from "../components/workspace/daily";

function PagingFlow() {
  const app = createDaily({ isolated: true });
  const result = signal("");
  async function send() {
    const c = app.chat()!;
    let sent = "";
    c.codex.send = async (_, __, text) => {
      sent = text;
      return { status: "completed", restoreDraft: false };
    };
    c.draft.set("A");
    const page = app.loadEarlier(c);
    const job = app.send(c);
    c.draft.set("B");
    await Promise.all([page, job]);
    result.set("sent=" + sent + ",draft=" + c.draft());
  }
  async function rewind() {
    const c = app.chat()!;
    const job = app.rewind(c, c.log.turns[0], true);
    const locked = app.managing();
    const done = await job;
    result.set("locked=" + locked + ",done=" + done + ",released=" + !app.managing());
  }
  async function stream() {
    const c = app.chat()!;
    c.codex.send = async () => {
      c.messages.update((list) => [...list, { kind: "reply", text: "answer", nativeId: "live" }]);
      await app.loadEarlier(c, true);
      await app.flush();
      return { status: "completed", restoreDraft: false };
    };
    c.draft.set("third");
    await app.send(c);
    result.set("messages=" + c.messages().map((m) => m.text).join("|"));
  }
  async function submit(combined: boolean) {
    const [other, c] = app.sessions();
    if (app.chat() !== c) app.select(c);
    if (combined) app.rename(other, "before dispatch");
    c.codex.send = async () => {
      if (combined) app.rename(other, "during dispatch");
      c.messages.update((list) => [...list, { kind: "reply", text: "answer", nativeId: "live" }]);
      return { status: "completed", restoreDraft: false };
    };
    c.draft.set("next");
    await app.send(c);
    result.set(combined ? "combined" : "saved");
  }
  return (
    <View>
      <Text>{app.ready() ? "message" : "loading"}</Text>
      <Button onPress={send}><Text>send</Text></Button>
      <Button onPress={rewind}><Text>rewind</Text></Button>
      <Button onPress={stream}><Text>stream</Text></Button>
      <Button onPress={() => app.chat()!.draft.set("stored")}><Text>draft</Text></Button>
      <Button onPress={() => submit(false)}><Text>submit</Text></Button>
      <Button onPress={() => submit(true)}><Text>both</Text></Button>
      <Text>{result()}</Text>
    </View>
  );
}

mount(PagingFlow);
