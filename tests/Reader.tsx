import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { Button } from "nsh/base";
import { Conversation } from "../components/workspace/Conversation";
import { createDaily } from "../components/workspace/daily";

function Reader() {
  const app = createDaily(),
    visible = signal(true);
  const more = () =>
    app
      .chat()
      ?.messages.update((messages) => [
        ...messages,
        { kind: "reply", text: "更多内容\n\n".repeat(30) },
      ]);
  return (
    <View class="flex-1">
      <View class="flex-row gap-3">
        <Button
          onPress={async () => {
            await app.add("/example");
            app.chat()?.messages.set([
              { kind: "user", text: "问题" },
              { kind: "reply", text: "段落\n\n".repeat(100) },
              { kind: "reply", text: "最后一行\n\n```ts\nconst x = 42;\n```" },
            ]);
          }}
        >
          <Text>load</Text>
        </Button>
        <Button
          onPress={() => {
            const chat = app.chat()!;
            chat.codex.options.set([
              { id: "reader", name: "reader", isDefault: true, defaultEffort: "", efforts: [] },
            ]);
            app.apply(chat, "reader", "");
            chat.draft.set("仍在原处");
            chat.codex.source = async () => {
              await new Promise((resolve) => setTimeout(resolve, 1500));
              return "/fixture";
            };
            chat.codex.send = async () => "completed";
            void app.send(chat);
          }}
        >
          <Text>send-next</Text>
        </Button>
        <Button onPress={more}>
          <Text>more</Text>
        </Button>
        <Button onPress={() => visible.update((v) => !v)}>
          <Text>toggle</Text>
        </Button>
      </View>
      <If when={visible() && !!app.chat()}>
        <Conversation app={app} chat={app.chat()!} />
      </If>
    </View>
  );
}
mount(() => (
  <Window id="main" title="Reader">
    {Reader}
  </Window>
));
