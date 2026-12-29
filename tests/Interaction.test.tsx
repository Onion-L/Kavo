import { expect, open, test } from "nsh/test";

const project = decodeURIComponent(new URL(".", import.meta.url).pathname.slice(0, -1));

async function openQuestions(prompt = "structured-input", source = "codex") {
  const app = await open("../App.tsx", { platform: "macos", width: 1120, height: 740 });
  await app.waitFor("Settings");
  await app.press("Settings");
  await app.press("settings-Providers");
  await app.clear("codex-command");
  await app.paste("codex-command", { text: project + "/app-server.sh" });
  if (source !== "codex") {
    await app.clear(source + "-command");
    await app.paste(source + "-command", { text: project + (source === "claude" ? "/claude.py" : "/acp.py") });
  }
  await app.press("confirm");
  await app.hover("project-no-project");
  await app.press("new-standalone");
  await app.waitFor("message");
  if (source !== "codex") {
    await app.keyboard.press("alt+m");
    await app.press(source + "-filter");
    const item = "model-local/basic";
    await app.waitFor(item);
    await app.press(item);
    await app.keyboard.press("escape");
  }
  await app.type("message", prompt);
  await app.press("send");
  await app.waitFor("codex-question");
  return app;
}

test("daily Codex input: multi-question requests stay in the original chat and preserve the draft", async () => {
  const app = await openQuestions();
  expect(app.shows("approval-bar")).toBe(false);
  await app.type("message", "原草稿");
  await app.press("question-choice-0");
  await app.press("question-next");
  await app.type("question-free", "中文");
  await app.keyboard.press("mod+alt+n");
  await app.waitFor("send");
  expect(app.shows("codex-question")).toBe(false);
  await app.press("session-inbox");
  await app.press("id:inbox-list >> text:structured-input");
  await app.waitFor("question-submit");
  expect(app.value("question-free")).toBe("中文");
  await app.press("question-previous");
  await app.press("question-next");
  expect(app.value("question-free")).toBe("中文");
  await app.press("question-submit");
  await app.waitFor("final3");
  await app.waitFor("send");
  expect(app.value("message")).toBe("原草稿");
  expect(app.shows("codex-question")).toBe(false);
});

test("daily Codex input: narrow window keeps stop available and invalidates the prompt", async () => {
  const app = await openQuestions();
  await app.setViewport(780, 520);
  expect(app.layout("question-next")?.clipped).toBe(false);
  expect(app.layout("stop")?.clipped).toBe(false);
  await app.press("stop");
  await app.waitFor("send");
  expect(app.shows("已停止")).toBe(true);
  expect(app.shows("codex-question")).toBe(false);
});

async function restart(app: Awaited<ReturnType<typeof open>>) {
  await app.quitRequest();
  await app.waitUntil(() => app.quit());
  return open("../App.tsx", { platform: "macos", width: 1120, height: 740 });
}

test("Codex async question survives completion and restart, sends once without consuming draft", async () => {
  const app = await openQuestions("question-async-probe");
  await app.waitFor("send");
  await app.type("message", "草稿");
  const again = await restart(app);
  await again.waitFor("question-choice-1");
  await again.press("question-choice-1");
  await again.press("question-submit");
  await again.waitFor("final4");
  expect(again.shows("回答「Which branch?」\ndev")).toBe(true);
  await again.waitFor("send");
  expect(again.value("message")).toBe("草稿");
  expect(again.shows("codex-question")).toBe(false);
  const last = await restart(again);
  await last.waitFor("final4");
  expect(last.shows("codex-question")).toBe(false);
});

test("Codex async question closes locally across restart", async () => {
  const app = await openQuestions("question-async-probe");
  await app.press("question-dismiss");
  const again = await restart(app);
  await again.waitFor("Which branch?");
  expect(again.shows("codex-question")).toBe(false);
  expect(again.shows("final3")).toBe(false);
});

test("Codex multi-select includes free text and supports keyboard selection", async () => {
  const app = await openQuestions("question-multi");
  await app.press("question-choice-0");
  await app.type("question-free", "BSD");
  await app.keyboard.press("alt+2");
  await app.keyboard.press("enter");
  await app.waitFor("final3");
});

test("Codex skip replies to the question without stopping the turn", async () => {
  const app = await openQuestions("question-multi");
  await app.press("question-dismiss");
  await app.waitFor("final3");
});

for (const source of ["claude", "opencode"]) {
  test(source + " structured input submits through the original form, separate from approvals", async () => {
    const app = await openQuestions("ask-colors", source);
    expect(app.shows("approval-bar")).toBe(false);
    await app.press("question-choice-0");
    await app.press("question-choice-1");
    await app.press("question-submit");
    await app.waitFor(source === "claude" ? "Claude first" : "text:echo:answered");
    expect(app.shows("codex-question")).toBe(false);
  });
  test(source + " structured input skip does not permit a tool call", async () => {
    const app = await openQuestions("skip-colors", source);
    await app.press("question-dismiss");
    await app.waitFor(source === "claude" ? "Claude first" : "text:echo:skipped");
    expect(app.shows("codex-question")).toBe(false);
  });
}
