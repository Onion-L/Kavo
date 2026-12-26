import { expect, open, test } from "nsh/test";
const project = import.meta.url.replace(/^asset:/, "").replace(/[^/]+$/, "") + "tests";

// With the catalog on disk the first and second turns are RPCs 3 and 4.
async function setup() {
  const app = await open("./tests/DailyFlow.tsx", {
    platform: "macos",
    width: 720,
    height: 640,
  });
  await app.waitFor("ready");
  await app.type("root", project);
  await app.press("add");
  await app.waitFor("only-here/low");
  return app;
}

async function standalone(list?: (cwd: string, command: string) => string) {
  const app = await open("./tests/DailyFlow.tsx", {
    platform: "macos",
    width: 920,
    height: 820,
    modules: list ? { "kavo-native": { "CodexModels.cached": () => "", "CodexModels.list": list } } : {},
  });
  await app.waitFor("ready");
  await app.type("root", project);
  await app.press("standalone");
  await app.waitFor("independent");
  return app;
}

test("daily standalone: direct sends start from separate workspaces and preserve each draft", async () => {
  const app = await standalone();
  expect(app.shows("unbound")).toBe(true);
  expect(app.shows("other-folder/low")).toBe(false);
  await app.press("direct");
  await app.waitFor("messages=expect-low|final3");
  await app.waitFor("idle");
  expect(app.shows("other-folder requested low")).toBe(true);
  expect(app.shows("policy=readOnly")).toBe(true);
  await app.press("save-draft");
  await app.press("B");
  await app.waitFor("unbound");
  expect(app.shows("messages=")).toBe(true);
  expect(app.shows("draft=")).toBe(true);
  expect(app.shows("next=readOnly")).toBe(true);
  await app.press("direct");
  await app.waitFor("messages=expect-low|final3");
  await app.waitFor("idle");
  await app.press("check-roots");
  await app.waitFor("separate-roots");
  await app.press("A");
  expect(app.shows("draft=first draft")).toBe(true);
  await app.press("as-project");
  await app.waitFor("这是独立对话的工作目录，请从独立对话中打开。");
  expect(app.shows("draft=first draft")).toBe(true);
  expect(app.shows("independent")).toBe(true);
});

test("daily standalone: the first dispatch cannot inherit later model or permission edits", async () => {
  const app = await standalone();
  await app.press("edit-default");
  await app.waitFor("messages=expect-low|final3");
  await app.waitFor("idle");
  expect(app.shows("other-folder requested low")).toBe(true);
  expect(app.shows("policy=readOnly")).toBe(true);
  expect(app.shows("next=confirm")).toBe(true);
  expect(app.shows("no-effort/")).toBe(true);
});

test("daily standalone: a removed choice is never replaced with the default", async () => {
  const app = await standalone();
  await app.press("removed");
  await app.waitFor("原模型或推理强度不可用，请重新选择。");
  expect(app.shows("removed-model/high")).toBe(true);
  expect(app.shows("unbound")).toBe(true);
  expect(app.shows("draft=blocked")).toBe(true);
  expect(app.shows("messages=")).toBe(true);
});

test("daily standalone: switching CLI revalidates the chosen model and effort", async () => {
  const commands: string[] = [];
  const app = await standalone((_, command) => {
    commands.push(command);
    return JSON.stringify([
      {
        id: command === "/previous-cli" ? "only-here" : "replacement",
        name: "Test",
        isDefault: true,
        efforts: [{ id: "low" }, { id: "high" }],
        defaultEffort: "low",
      },
    ]);
  });
  await app.press("switch-cli");
  await app.waitFor("原模型或推理强度不可用，请重新选择。");
  expect(commands).toEqual(["/previous-cli", project + "/app-server.sh"]);
  expect(app.shows("only-here/high")).toBe(true);
  expect(app.shows("draft=blocked")).toBe(true);
  expect(app.shows("messages=")).toBe(true);
  expect(app.shows("unbound")).toBe(true);
});

test("daily standalone: no default keeps the first message for explicit model selection", async () => {
  let queries = 0;
  const app = await standalone(() => {
    queries++;
    return JSON.stringify([
      { id: "no-effort", name: "Test", isDefault: false, efforts: [], defaultEffort: "" },
    ]);
  });
  await app.wait(150);
  expect(queries).toBe(0);
  await app.press("direct");
  await app.waitFor("请先选择可用的 Codex 模型");
  expect(queries).toBe(1);
  expect(app.shows("messages=")).toBe(true);
  expect(app.shows("draft=expect-low")).toBe(true);
  expect(app.shows("unbound")).toBe(true);
  await app.press("default");
  expect(app.shows("no-effort/")).toBe(true);
  expect(app.shows("draft=expect-low")).toBe(true);
});

test("daily bridge: model and effort follow each send, not the latest selection", async () => {
  const app = await setup();
  expect(app.shows("only-here,no-effort")).toBe(true);
  await app.press("invalid");
  expect(app.shows("only-here/low")).toBe(true);
  await app.press("high");
  await app.press("change-during-send");
  await app.waitFor("messages=expect-high|final3");
  expect(app.shows("only-here requested high")).toBe(true);
  expect(app.shows("policy=readOnly")).toBe(true);
  expect(app.shows("no-effort/")).toBe(true);
  await app.press("again");
  await app.waitFor("messages=expect-high|final3|expect-default|final3");
  expect(app.shows("no-effort/")).toBe(true);
});
test("daily bridge: an escaped reference keeps the draft and prevents sending", async () => {
  const app = await setup();
  await app.press("lost");
  await app.waitFor("请输入项目内的相对路径");
  expect(app.shows("messages=")).toBe(true);
  expect(app.shows("draft=blocked")).toBe(true);
});
test("daily bridge: unknown delivery must be checked before a second turn", async () => {
  const app = await setup();
  await app.press("disconnect");
  await app.waitFor("unknown");
  await app.press("submit");
  expect(app.shows("unknown")).toBe(true);
  expect(app.shows("draft=expect-high")).toBe(true);
  await app.press("reviewed");
  await app.waitFor("idle");
  expect(app.shows("draft=expect-high")).toBe(true);
});

test("daily bridge: editing the CLI during preflight cannot redirect an in-flight send", async () => {
  const app = await setup();
  await app.press("high");
  await app.press("change-source");
  await app.waitFor("执行端已变化，请核对后重新发送。");
  expect(app.shows("draft=expect-high")).toBe(true);
  expect(app.shows("messages=")).toBe(true);
});

test("daily bridge: a second writer keeps the draft and never queues behind a pending approval", async () => {
  const app = await setup();
  await app.press("ask");
  await app.waitFor("decide-deny");
  await app.press("B");
  await app.waitFor("only-here/low");
  await app.press("ask");
  await app.waitFor("工作区正在被「ask-before-completing」使用，请等待完成或核对结果。");
  expect(app.shows("draft=ask-before-completing")).toBe(true);
  expect(app.shows("messages=")).toBe(true);
  expect(app.shows("pending=1")).toBe(true);
  await app.press("A");
  await app.press("decide-deny");
  await app.waitFor("idle");
  await app.press("B");
  await app.wait(250);
  expect(app.shows("pending=0")).toBe(true);
  expect(app.shows("messages=")).toBe(true);
  expect(app.shows("draft=ask-before-completing")).toBe(true);
});

test("daily bridge: a pending approval and an interrupt stay in the sending chat", async () => {
  const app = await setup();
  await app.press("ask");
  await app.waitFor("decide-deny");
  await app.press("B");
  await app.waitFor("only-here/low");
  expect(app.shows("approval-bar")).toBe(false);
  expect(app.shows("pending=1")).toBe(true);
  await app.press("slow");
  await app.waitFor("messages=slow-reply|final3");
  expect(app.shows("pending=1")).toBe(true);
  await app.press("A");
  await app.press("decide-deny");
  await app.waitFor("pending=0");
  await app.waitFor("idle");
  await app.press("B");
  await app.press("slow");
  await app.waitFor("B-start");
  await app.press("A");
  await app.press("long");
  await app.waitFor("running");
  await app.waitFor("waiting-for-stop");
  await app.press("stop");
  await app.press("stop");
  await app.waitFor("idle");
  expect(app.shows("Stopped")).toBe(true);
  await app.press("B");
  expect(app.shows("running")).toBe(true);
  await app.waitFor("messages=slow-reply|final3|slow-reply|final4");
  expect(app.shows("pending=0")).toBe(true);
});

test("daily approvals: a later command reusing the same item ID never displays an earlier patch", async () => {
  const app = await setup();
  await app.press("prior");
  await app.press("ask");
  await app.waitFor("decide-deny");
  expect(app.texts().some((t) => !t.startsWith("messages=") && t.includes("old-diff-42"))).toBe(
    false,
  );
  await app.press("decide-deny");
  await app.waitFor("idle");
});

function reader() {
  return open("./tests/Reader.tsx", {
    platform: "macos",
    width: 800,
    height: 600,
    clock: {},
    modules: {
      "kavo-native": {
        "LocalStore.load": () => JSON.stringify({ snapshot: null, receipts: [] }),
        "LocalStore.save": () => {},
        "Projects.validate": () => {},
        "Projects.inspect": () => ({ path: "/example", identity: "3:7" }),
        "CodexModels.list": () => JSON.stringify([]),
      },
    },
  });
}

test("daily reading: interleaved replies share one tool summary without a model header", async () => {
  const app = await reader();
  await app.press("tools");
  await app.waitFor("patch-src/test.ts");
  expect(app.texts().some((t) => t === "Codex" || t.includes("已请求"))).toBe(false);
  expect(app.shows("检查中")).toBe(true);
  expect(app.shows("已完成")).toBe(true);
  expect(app.shows("tool-before")).toBe(false);
  expect(app.shows("tool-after")).toBe(false);
  await app.press("已执行 2 条命令 · 已修改 1 个文件");
  expect(app.shows("tool-before")).toBe(true);
  expect(app.shows("tool-after")).toBe(true);
  await app.press("patch-src/test.ts");
  expect(app.shows("text:change:src/test.ts")).toBe(true);
  await app.hover("已完成");
  await app.press("复制回复");
  expect(app.clipboard()).toBe("已完成");
  await app.press("已执行 2 条命令 · 已修改 1 个文件");
  await app.press("uncertain");
  expect(app.texts().some((t) => t.includes("写入结果未知，请核对文件"))).toBe(true);
  expect(app.shows("tool-unconfirmed")).toBe(false);
  expect(app.shows("patch-unchecked.ts")).toBe(false);
  expect(app.shows("patch-../outside.ts")).toBe(false);
  expect(app.shows("patch-src/test.ts")).toBe(true);
});

test("daily reading: copying code and switching away preserve scroll during output", async () => {
  const app = await reader();
  await app.press("load");
  await app.waitFor("transcript");
  await app.wait(70);
  await app.press("复制代码");
  expect(app.clipboard()?.trim()).toBe("const x = 42;");
  await app.press("send-next");
  await app.scroll("transcript", -600);
  const y = app.layout("message-0")!.y;
  expect(app.shows("仍在原处")).toBe(false);
  await app.wait(1700);
  expect(app.shows("仍在原处")).toBe(true);
  expect(app.layout("message-0")!.y).toBe(y);
  await app.press("more");
  await app.wait(80);
  expect(app.layout("message-0")!.y).toBe(y);
  await app.press("toggle");
  await app.press("toggle");
  await app.wait(80);
  expect(app.layout("message-0")!.y).toBe(y);
  expect(app.shows("回到底部")).toBe(true);
});

test("daily references: late validation cannot modify the new draft", async () => {
  const app = await setup();
  await app.press("late-reference");
  await app.waitFor("draft=false/0/new draft");
});

test("daily bridge: the final item commits with the terminal status", async () => {
  const app = await setup();
  await app.press("hold");
  await app.waitFor("final3");
  await app.wait(200);
  await app.press("inspect");
  await app.waitFor("disk=pending/partial");
  await app.waitFor("idle");
  await app.press("inspect");
  await app.waitFor("disk=completed/final3");
});

test("daily bridge: switching the CLI while saving cancels first dispatch", async () => {
  const app = await setup();
  await app.press("high");
  await app.press("during-commit");
  await app.waitFor("执行端已变化，请核对后重新发送。");
  await app.waitFor("idle");
  expect(app.shows("draft=expect-high")).toBe(true);
  expect(app.shows("messages=")).toBe(true);
  await app.press("inspect");
  await app.waitFor("disk=notSent/expect-high");
});

test("daily bridge: a first message can end the generated title with an emoji", async () => {
  const app = await setup();
  await app.press("unicode");
  await app.waitFor("final3");
  await app.waitFor("idle");
  await app.press("read-title");
  await app.waitFor("title=" + "文".repeat(47) + "😀");
  expect(app.shows("messages=" + "文".repeat(47) + "😀后续正文|final3")).toBe(true);
});

test("daily bridge: truncating a long tool result keeps complete Unicode characters", async () => {
  const app = await setup();
  await app.press("long-output");
  await app.waitFor("output=65535/true");
});
