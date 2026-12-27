import { expect, open, test } from "nsh/test";

async function review() {
  const app = await open("./App.tsx", {
    platform: "macos", width: 1180, height: 680, reducedMotion: true,
    modules: {
      "kavo-native": {
        "LocalStore.load": () => JSON.stringify({ snapshot: null, receipts: [] }),
        "LocalStore.save": () => {},
        "LocalStore.select": () => {},
        "Projects.standalone": () => ({ path: "/isolated", identity: "solo:3:1" }),
        "CodexModels.cached": () => "",
        "CodexModels.list": () => "[]",
      },
    },
  });
  await app.waitFor("message");
  await app.press("Add project");
  await app.waitFor("aa");
  await app.paste("folder-search", { text: "~/.kavo-diff" });
  await app.press("add-folder");
  await app.waitFor("folder-search", { state: "gone" });
  await app.press("Toggle right sidebar");
  await app.press("Changes");
  await app.waitFor("change-keep");
  return app;
}

test("review: unmerged files compare against ours including a missing local copy", async () => {
  const app = await review();
  expect(app.shows("staged-both")).toBe(false);
  await app.press("change-both");
  await app.waitFor("git-diff");
  await app.press("复制补丁");
  await app.waitUntil(() => !!app.clipboard()?.includes("+<<<<<<< HEAD\n ours\n+=======\n+incoming"));
  await app.press("Back");
  await app.waitFor("change-deleted-here");
  await app.press("change-deleted-here");
  await app.waitFor("git-diff");
  await app.press("复制补丁");
  await app.waitUntil(() => !!app.clipboard()?.includes("--- /dev/null"));
  expect(app.clipboard()?.includes("+incoming")).toBe(true);
  expect(app.value("message")).toBe("");
});

test("review: unchanged ours and binary files have no line actions", async () => {
  const app = await review();
  await app.press("change-keep");
  await app.waitFor("冲突尚未解决，工作区与 ours 没有可显示的差异。");
  expect(app.shows("git-diff")).toBe(false);
  expect(app.accessibility("复制补丁")?.disabled).toBe(true);
  await app.press("下一个文件");
  await app.waitFor("二进制文件，无法逐行比较");
  expect(app.shows("点击行号可引用到草稿")).toBe(false);
  for (const name of ["上一处变更", "下一处变更", "完整上下文", "并排对比"]) {
    expect(app.accessibility(name)?.disabled).toBe(true);
  }
  await app.press("复制补丁");
  await app.waitUntil(() => !!app.clipboard()?.includes("Binary files a/logo and b/logo differ"));
});

test("review: an oversized full patch can be retried with three context lines", async () => {
  const app = await review();
  await app.press("change-oversized");
  await app.waitFor("git-diff");
  await app.press("完整上下文");
  await app.waitFor("仅查看变更附近");
  expect(app.shows("git-diff")).toBe(false);
  expect(app.shows("复制补丁")).toBe(false);
  expect(app.texts().some((line) => line.includes("4 MiB"))).toBe(true);
  await app.press("仅查看变更附近");
  await app.waitFor("git-diff");
  await app.press("复制补丁");
  await app.waitUntil(() => !!app.clipboard()?.includes("+append"));
});

test("review: jump both ways and wrap through a long real Git patch", async () => {
  const app = await review();
  await app.waitFor("change-long.txt");
  await app.press("change-long.txt");
  await app.waitFor("git-diff");
  await app.waitFor("+3");
  await app.press("上一处变更");
  await app.waitFor("已跳至 3 / 3");
  await app.press("下一处变更");
  await app.waitFor("已跳至 1 / 3");
  await app.press("下一处变更");
  await app.waitFor("已跳至 2 / 3");
  await app.press("复制补丁");
  await app.waitUntil(() => !!app.clipboard()?.includes("+updated 2500"));
  expect(app.clipboard()?.includes("line 1000")).toBe(false);
  expect(app.accessibility("完整上下文")?.pressed).toBe("false");
  expect(app.accessibility("并排对比")?.pressed).toBe("false");
  await app.press("完整上下文");
  await app.waitFor("点击行号可引用到草稿");
  expect(app.accessibility("完整上下文")?.pressed).toBe("true");
  await app.press("并排对比");
  expect(app.accessibility("并排对比")?.pressed).toBe("true");
  await app.press("上一处变更");
  await app.waitFor("已跳至 3 / 3");
  await app.press("复制补丁");
  await app.waitUntil(() => !!app.clipboard()?.includes("line 1000"));
});
