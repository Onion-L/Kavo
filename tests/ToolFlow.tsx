import { batch, mount, setColorScheme, untracked, View } from "nsh";
import { Window } from "nsh/desktop";
import { Button } from "nsh/base";
import { appearance, Label } from "../components/workspace/controls";
import { trackTools } from "../components/workspace/codex";
import { createPreview } from "../components/workspace/preview";
import { Transcript } from "../components/workspace/Transcript";

// Feed local events through the same records as the CLI, with no session or file access.
function ToolFlow() {
  const app = createPreview();
  const chat = untracked(() => app.newChat("Kavo"));
  const tools = trackTools(chat);
  const patch = {
    action: "Patch",
    target: "src/api/models.ts\ntests/models.test.ts",
    invocation:
      'update src/api/models.ts\n-  const path = "/v1/models";\n+  const path = "/models";\nupdate tests/models.test.ts\n+  expect(path).toBe("/models");',
    cwd: "/work/Kavo",
    output: "",
    state: "running",
  };
  const request = {
    id: "decision",
    itemId: "edit",
    title: "Apply this patch?",
    target: patch.target,
    cwd: patch.cwd,
    reason: "",
    choices: ["allow", "deny"],
  };
  setColorScheme("light");
  untracked(() => {
    chat.title.set("Models");
    chat.messages.set([
      { kind: "user", text: "修复模型请求路径，再跑一下测试。" },
      { kind: "reply", text: "我会调整请求路径，并补上代理地址的回归测试。" },
    ]);
    tools.item("edit", patch);
    tools.approval(request);
    chat.codex.approvals.set([request]);
  });
  function decide(choice: string) {
    batch(() => {
      tools.verdict("edit", choice);
      chat.codex.approvals.set([]);
    });
  }
  const actions = {
    allow: () => decide("allow"),
    deny: () => decide("deny"),
    stream: () => tools.output("edit", "checking paths"),
    long: () =>
      tools.output("edit", Array.from({ length: 410 }, (_, i) => "line-" + (i + 1)).join("\n")),
    append: () =>
      chat.messages.update((list) => [...list, { kind: "reply", text: "New response" }]),
    finish: () => tools.item("edit", { ...patch, state: "done" }),
    unknown: () => {
      tools.item("edit", { ...patch, target: "", invocation: "", state: "unknown" });
      tools.finish("unknown");
    },
    late: () => {
      tools.item("edit", patch);
      tools.item("edit", { ...patch, state: "failed" });
    },
    disconnect: () => tools.finish("unknown"),
    stop: () => tools.finish("stopped"),
    fail: () =>
      tools.item("test", {
        action: "Run",
        target: "bun test",
        invocation: "bun test",
        cwd: patch.cwd,
        output: "1 test failed",
        state: "done",
        exitCode: 1,
      }),
  };
  return (
    <View class="flex-1 bg-white">
      <appearance.Provider value={{ ...appearance(), chinese: () => true }}>
        <Transcript app={app} chat={chat} />
      </appearance.Provider>
      <View class="flex-row gap-3 h-9">
        <Each of={Object.entries(actions)}>
          {(entry) => (
            <Button onPress={() => entry()[1]()}>
              <Label>{entry()[0]}</Label>
            </Button>
          )}
        </Each>
      </View>
    </View>
  );
}

mount(() => (
  <Window id="main" title="Tool flow" defaultSize={{ width: 680, height: 560 }}>
    {ToolFlow}
  </Window>
));
