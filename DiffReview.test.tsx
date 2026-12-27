import { expect, open, test } from "nsh/test";

async function review(files: string[], patch: (file: string, full: boolean) => string) {
  const app = await open("./App.tsx", {
    platform: "macos", width: 1180, height: 680, reducedMotion: true,
    modules: {
      "kavo-native": {
        "LocalStore.load": () => JSON.stringify({ snapshot: null, receipts: [] }),
        "LocalStore.save": () => {},
        "LocalStore.select": () => {},
        "Projects.standalone": () => ({ path: "/isolated", identity: "solo:3:1" }),
        "Projects.folders": () => ({ path: "~/", entries: ["work"] }),
        "Projects.inspect": () => ({ path: "/work", identity: "3:81" }),
        "Projects.entries": () => [],
        "Projects.changes": () => ({ branch: "review", files }),
        "Projects.patch": (_path: string, _id: string, name: string, _staged: boolean, full: boolean) =>
          patch(name, full),
      },
    },
  });
  await app.waitFor("message");
  await app.press("Add project");
  await app.waitFor("work");
  await app.paste("folder-search", { text: "/work" });
  await app.press("add-folder");
  await app.waitFor("project-/work");
  await app.press("Toggle right sidebar");
  await app.press("Changes");
  await app.waitFor("change-" + files[0].slice(3));
  return app;
}

test("review: unchanged ours and binary files have no line actions", async () => {
  const app = await review(["UD keep", " M logo"], (name) => name === "keep"
    ? "* Unmerged path keep\n"
    : "diff --git a/logo b/logo\nBinary files a/logo and b/logo differ\n");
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
