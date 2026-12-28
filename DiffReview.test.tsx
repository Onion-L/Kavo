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
  expect(app.shows("点或拖动行号添加批注")).toBe(false);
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
  await app.waitFor("点或拖动行号添加批注");
  expect(app.accessibility("完整上下文")?.pressed).toBe("true");
  await app.press("并排对比");
  expect(app.accessibility("并排对比")?.pressed).toBe("true");
  await app.press("上一处变更");
  await app.waitFor("已跳至 3 / 3");
  await app.press("复制补丁");
  await app.waitUntil(() => !!app.clipboard()?.includes("line 1000"));
});

async function historyReview(payload: string, direct = false) {
  const settings = { model: "saved", effort: "", mode: "confirm" };
  const draft = { id: "d", revision: 2, text: "已有内容", files: [], settings };
  const history = {
    snapshot: {
      revision: 3, current: "s", preferences: {
        left: true, right: false, leftWidth: 250, rightWidth: 390, command: "/missing/codex", favorites: [],
      },
      projects: [{ id: "p", path: "/missing/project", name: "project", identity: "1:2" }],
      sessions: [{
        id: "s", projectId: "p", identity: "1:2", title: "Offline", updated: 20, draft,
        needsReview: false, activeBindingId: "b",
        bindings: [{ id: "b", harness: "codex", command: "/missing/codex", threadId: "orig", confirmedModel: "saved" }],
        turns: [{
          key: "turn-key", sentAt: 10, bindingId: "b", turnId: "native-id", request: settings,
          consumed: { ...draft, revision: 1, text: "first message" }, confirmedModel: "saved", status: "completed",
          items: [
            { id: "k/0", nativeId: "", kind: "user", text: "first message" },
            { id: "k/1", nativeId: "answer", kind: "reply", text: "recorded answer" },
          ],
        }],
      }],
    }, receipts: [],
  };
  const reads: string[] = [];
  const app = await open("./App.tsx", {
    platform: "macos", width: 1180, height: 680, reducedMotion: true,
    modules: {
      "kavo-native": {
        "LocalStore.load": () => JSON.stringify(history),
        "LocalStore.save": () => {},
        "LocalStore.select": () => {},
        "LocalStore.turnDiff": (session: string, key: string) => { reads.push(session + "/" + key); return payload; },
        "Projects.standalone": () => ({ path: "/isolated", identity: "solo:3:1" }),
        "CodexModels.cached": () => "",
        "CodexModels.list": () => "[]",
      },
    },
  });
  await app.waitFor("message");
  if (direct) {
    await app.hover("message-0");
    await app.press("查看本轮差异");
  } else {
    await app.press("Toggle right sidebar");
    await app.waitFor("逐轮");
    expect(reads).toEqual([]);
    await app.press("逐轮");
    await app.press("turn-diff-turn-key");
  }
  await app.waitUntil(() => reads.length === 1);
  expect(reads).toEqual(["s/turn-key"]);
  return app;
}

test("review: missing history never falls back to current workspace changes", async () => {
  const app = await historyReview("null", true);
  await app.waitFor("本轮没有可用的历史快照。");
  expect(app.shows("git-diff")).toBe(false);
  expect(app.value("message")).toBe("已有内容");
});

test("review: collect versioned multiline comments across files into the existing draft", async () => {
  const app = await historyReview(JSON.stringify({
    files: [
      { path: "one.ts", before: "", after: "alpha\nbeta\n", oldMode: null, newMode: 420 },
      { path: "two.ts", before: "deleted\n", after: "", oldMode: 420, newMode: null },
      { path: "logo", oldMode: null, newMode: 420, reason: "binary" },
    ], omitted: 0,
  }));
  await app.waitFor("history-file-one.ts");
  await app.press("history-file-one.ts");
  await app.waitFor("git-diff");
  expect(app.shows("复制补丁")).toBe(false);
  await app.press("text:1 >> nth=0");
  await app.keyboard.down("shift");
  await app.press("text:2 >> nth=0");
  await app.keyboard.up("shift");
  await app.waitFor("添加批注");
  await app.press("添加批注");
  await app.paste("diff-comment", { text: "合并这两行" });
  await app.press("加入草稿");
  await app.waitUntil(() => app.value("message")?.includes("合并这两行") ?? false);
  await app.press("下一个文件");
  await app.waitFor("−1");
  await app.press("text:1 >> nth=0");
  await app.waitFor("添加批注");
  await app.press("添加批注");
  await app.paste("diff-comment", { text: "为什么删除？" });
  await app.press("加入草稿");
  await app.waitUntil(() => app.value("message")?.includes("为什么删除？") ?? false);
  const text = app.value("message") ?? "";
  for (const part of ["已有内容", "one.ts:1-2", "第 1 轮", "turn-key", "新", "> alpha\n> beta", "合并这两行", "two.ts:1", "旧", "> deleted"]) {
    expect(text.includes(part)).toBe(true);
  }
  await app.press("下一个文件");
  await app.waitFor("二进制文件，无法逐行比较");
  expect(app.shows("添加批注")).toBe(false);
});

test("review: live patch comments use gutter offsets and quote only the selected side", async () => {
  const app = await review();
  await app.press("change-long.txt");
  await app.waitFor("git-diff");
  await app.press("text:10 >> nth=1");
  await app.waitFor("添加批注");
  await app.press("添加批注");
  await app.waitFor("diff-comment");
  expect(app.accessibility("加入草稿")?.disabled).toBe(true);
  await app.paste("diff-comment", { text: "请检查" });
  await app.press("加入草稿");
  await app.waitUntil(() => app.value("message")?.includes("请检查") ?? false);
  const text = app.value("message") ?? "";
  expect(text.includes("long.txt:10（未暂存 · 新")).toBe(true);
  expect(text.includes("> updated 10")).toBe(true);
  expect(text.includes("> line 10")).toBe(false);
});
