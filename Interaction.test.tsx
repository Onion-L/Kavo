import { expect, open, test } from "nsh/test";

const project = decodeURIComponent(new URL("./tests", import.meta.url).pathname);

async function openQuestions() {
  const app = await open("./App.tsx", { platform: "macos", width: 1120, height: 740 });
  await app.waitFor("Settings");
  await app.press("Settings");
  await app.press("settings-Providers");
  await app.clear("codex-command");
  await app.paste("codex-command", { text: project + "/app-server.sh" });
  await app.press("confirm");
  await app.press("new-standalone");
  await app.waitFor("message");
  await app.type("message", "structured-input");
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
  await app.waitFor("Pending approvals");
  await app.press("Pending approvals");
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
