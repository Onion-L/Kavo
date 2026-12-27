import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { Button } from "nsh/base";
import { Conversation } from "../components/workspace/Conversation";
import { createDaily } from "../components/workspace/daily";
import { trackTools } from "../components/workspace/codex";
import { appearance } from "../components/workspace/controls";

function Reader() {
  const app = createDaily(),
    visible = signal(true);
  const opened = signal("");
  let scan: ReturnType<typeof trackTools>;
  const read = { action: "Read", target: "README.md", cwd: "/example", invocation: "", output: "" };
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
            chat.codex.models().setModels([
              { id: "reader", name: "reader", isDefault: true, defaultEffort: "", efforts: [] },
            ]);
            app.apply(chat, "reader", "");
            chat.draft.set("仍在原处");
            chat.codex.models().source = async () => {
              await new Promise((resolve) => setTimeout(resolve, 1500));
              return "/fixture";
            };
            chat.codex.send = async () => ({ status: "completed", restoreDraft: false });
            void app.send(chat);
          }}
        >
          <Text>send-next</Text>
        </Button>
        <Button onPress={more}>
          <Text>more</Text>
        </Button>
        <Button
          onPress={async () => {
            await app.add("/example");
            const chat = app.chat()!;
            chat.messages.set([
              {
                kind: "user",
                text: "检查这个项目",
                requested: { model: "gpt-5.4-mini", effort: "xhigh", mode: "confirm" },
              },
            ]);
            const tools = trackTools(chat);
            const command = {
              action: "Run",
              target: "pwd",
              invocation: "pwd",
              state: "done",
              output: "/example",
              cwd: "/example",
            };
            tools.item("before", command);
            chat.messages.update((list) => [...list, { kind: "reply", text: "检查中" }]);
            tools.item("after", command);
            tools.item("patch", {
              ...command,
              action: "Patch",
              target: "/example/src/test.ts",
              invocation: "update src/test.ts",
            });
            chat.messages.update((list) => [...list, { kind: "reply", text: "已完成" }]);
          }}
        >
          <Text>tools</Text>
        </Button>
        <Button
          onPress={() => {
            const tools = trackTools(app.chat()!);
            const patch = {
              action: "Patch",
              target: "unchecked.ts",
              cwd: "/example",
              state: "unknown",
              invocation: "update unchecked.ts",
              output: "",
            };
            tools.item("unconfirmed", patch);
            tools.item("escaped", { ...patch, state: "done", target: "../outside.ts" });
          }}
        >
          <Text>uncertain</Text>
        </Button>
        <Button onPress={() => visible.update((v) => !v)}>
          <Text>toggle</Text>
        </Button>
        <Each of={["codex", "opencode"] as const}>
          {(provider) => (
            <Button onPress={() => {
              const { codex } = app.chat()!;
              codex.harness.set(provider());
              codex.status.set("working");
            }}>
              <Text>{provider()}</Text>
            </Button>
          )}
        </Each>
        <Button onPress={() => app.chat()!.codex.status.set("stopping")}><Text>stop</Text></Button>
        <Button onPress={() => app.chat()!.codex.status.set("idle")}><Text>done</Text></Button>
        <Button onPress={async () => {
          if (!app.chat()) await app.add("/example");
          const chat = app.chat()!;
          chat.messages.update((list) => [...list, { kind: "user", text: "查看项目" }]);
          chat.codex.status.set("working");
          scan = trackTools(chat);
          scan.item("read", { ...read, state: "running" });
        }}><Text>scan</Text></Button>
        <Button onPress={() => scan.item("read", { ...read, state: "done" })}><Text>read</Text></Button>
        <Button onPress={() => {
          scan.item("find", { ...read, action: "Search", target: "src", state: "running" });
        }}><Text>find</Text></Button>
        <Button onPress={() => {
          scan.finish("done");
          scan.item("missing", { ...read, target: "missing.md", state: "failed" });
        }}><Text>fail</Text></Button>
        <Button onPress={() => {
          for (let i = 1; i <= 24; i++) {
            scan.item("file-" + i, { ...read, target: i + ".md", state: "done" });
          }
        }}><Text>batch</Text></Button>
      </View>
      <Text>{opened()}</Text>
      <If when={visible() && !!app.chat()}>
        <appearance.Provider value={{ ...appearance(), chinese: () => true }}>
          <Conversation
            app={app}
            chat={app.chat()!}
            onFile={(path, changed) => opened.set((changed ? "change:" : "file:") + path)}
          />
        </appearance.Provider>
      </If>
    </View>
  );
}
mount(() => (
  <Window id="main" title="Reader">
    {Reader}
  </Window>
));
