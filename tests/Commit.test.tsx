import { expect, open, test } from "nsh/test";
import { patchCounts } from "../components/workspace/daily/changeSet";

test("commit: patch counts keep hunk ranges separate from changed lines", () => {
  for (const newline of ["\n", "\r\n", "\r", "\u2028", "\u2029"]) {
    const patch = [
      "--- a/file", "+++ b/file", "@@ -1,2 +1,3 @@ title", " context", "-old", "+new", "++plus",
      "@@ -7 +8,0 @@", "--minus", "@@ -10,0 +11 @@", "+last", "@@ invalid",
    ].join(newline);
    expect(patchCounts(patch)).toEqual({ added: 3, deleted: 2, old: 3, next: 4 });
  }
  for (const patch of ["", "Binary files a/image and b/image differ\n", "--- a/file\n+++ b/file\n"]) {
    expect(patchCounts(patch)).toEqual({ added: 0, deleted: 0, old: 0, next: 0 });
  }
});

async function changes(path: string, overrides = {}) {
  const app = await open("../App.tsx", {
    platform: "macos", width: 1180, height: 680, reducedMotion: true, storage: {},
    modules: { "kavo-native": {
      "LocalStore.load": () => JSON.stringify({ snapshot: null, receipts: [] }),
      "LocalStore.save": () => {},
      "LocalStore.select": () => {},
      "Projects.standalone": () => ({ path: "/isolated", identity: "solo:3:1" }),
      "CodexModels.cached": () => "",
      "CodexModels.list": () => "[]",
      ...overrides,
    } },
  });
  await app.waitFor("message");
  await app.press("Add project");
  await app.waitFor("aa");
  await app.paste("folder-search", { text: path });
  await app.press("add-folder");
  await app.waitFor("folder-search", { state: "gone" });
  await app.press("Toggle right sidebar");
  await app.press("Changes");
  await app.waitFor("changes-commit");
  return app;
}

test("commit: select a single working hunk, verify the real patch and keep excluded staged and working files", async () => {
  const app = await changes("~/.kavo-picks");
  await app.waitFor("change-example.txt");
  await app.press("change-example.txt");
  await app.waitFor("seen-change-example.txt");
  await app.press("seen-change-example.txt");
  await app.press("changes-commit");
  await app.waitFor("commit-file-change-example.txt");
  await app.press("commit-file-change-example.txt");
  await app.waitFor("commit-hunk-1");
  await app.type("commit-message", "commit just the late edit");
  expect(app.accessibility("commit-preview")?.disabled).toBe(true);
  await app.press("commit-hunk-1");
  expect(app.accessibility("commit-pick-change-example.txt")?.checked).toBe("mixed");
  expect(app.accessibility("commit-hunk-1")?.role).toBe("checkbox");
  expect(app.accessibility("commit-hunk-1")?.checked).toBe("true");
  await app.press("commit-preview");
  await app.waitFor("commit-confirm");
  await app.press("commit-raw");
  expect(app.texts().some((line) => line.includes("+late"))).toBe(true);
  expect(app.texts().some((line) => line.includes("+early"))).toBe(false);
  await app.press("commit-back");
  expect(app.value("commit-message")).toBe("commit just the late edit");
  await app.press("commit-preview");
  await app.waitFor("commit-confirm");
  await app.press("commit-confirm");
  await app.waitFor("已提交到本地");
  await app.press("复制提交号");
  await app.waitUntil(() => /^[0-9a-f]{40}$/.test(app.clipboard() ?? ""));
  expect(app.shows("commit-confirm")).toBe(false);
  await app.press("commit-done");
  await app.waitFor("commit-result", { state: "gone" });
  await app.press("changes-commit");
  await app.waitFor("commit-file-staged-other.txt");
  expect(app.shows("commit-file-change-other.txt")).toBe(true);
  expect(app.shows("commit-file-change-untracked.txt")).toBe(true);
  await app.press("commit-file-change-example.txt");
  await app.press("commit-raw");
  expect(app.texts().some((line) => line.includes("+late"))).toBe(false);
  expect(app.texts().some((line) => line.includes("+early"))).toBe(true);
}, 30000);

test("commit: a conflicted repository never reaches confirmation", async () => {
  const app = await changes("~/.kavo-diff");
  await app.press("changes-commit");
  await app.waitFor("commit-pick-change-both");
  expect(app.accessibility("commit-pick-change-both")?.disabled).toBe(true);
  await app.press("commit-pick-staged-shared.txt");
  await app.type("commit-message", "blocked");
  await app.press("commit-preview");
  await app.waitFor("commit-error");
  expect(app.shows("commit-confirm")).toBe(false);
  await app.press("关闭提交窗口");
  await app.waitFor("commit-message", { state: "gone" });
});

test("commit: a stale preview expires and an interrupted follow-up keeps the commit id without retry", async () => {
  let writes = 0;
  let previews = 0;
  const app = await changes("~/.kavo-diff", {
    "Projects.previewCommit": (_path: string, _id: string, data: string) => ({
      branch: "current", files: ["shared.txt"], repository: _path, head: "abc12345", patch: JSON.parse(data)[0].patch, token: "preview-" + ++previews,
    }),
    "Projects.commitSelected": (_path: string, _id: string, _data: string, _message: string, token: string) => {
      writes++;
      if (token === "preview-1") throw new Error("暂存区已改变");
      return { commit: "ab12".repeat(10), warning: "提交完成，请核对暂存区" };
    },
  });
  await app.press("changes-commit");
  await app.waitFor("commit-pick-staged-shared.txt");
  await app.press("commit-pick-staged-shared.txt");
  await app.type("commit-message", "review before commit");
  await app.press("commit-preview");
  await app.waitFor("commit-confirm");
  expect(writes).toBe(0);
  await app.press("commit-confirm");
  await app.waitFor("暂存区已改变");
  expect(app.shows("commit-confirm")).toBe(false);
  await app.press("commit-preview");
  await app.waitFor("commit-confirm");
  await app.press("commit-confirm");
  await app.waitFor("提交完成，请核对暂存区");
  expect(app.shows("commit-preview")).toBe(false);
  expect(app.shows("commit-confirm")).toBe(false);
  await app.press("复制提交号");
  await app.waitUntil(() => app.clipboard() === "ab12".repeat(10));
  await app.press("commit-done");
  expect(previews).toBe(2);
  expect(writes).toBe(2);
});
