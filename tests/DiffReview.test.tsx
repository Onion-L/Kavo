import { expect, open, test } from "nsh/test";
import { reviewAnchors } from "../components/workspace/daily/reviewAnchors";
import type { ReviewComment } from "../components/workspace/contracts";

async function review(patch?: () => string, width = 1180) {
  const app = await open("../App.tsx", {
    platform: "macos", width, height: 680, reducedMotion: true,
    modules: {
      "kavo-native": {
        ...(patch && { "Projects.patch": patch }),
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
  const app = await open("../App.tsx", {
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
  const comment = "    merge(a, b)\n    return result\n";
  await app.paste("diff-comment", { text: comment });
  await app.press("加入草稿");
  expect(app.value("message")).toBe("已有内容");
  await app.waitFor("review-edit-0");
  await app.waitFor("review-anchor-0");
  await app.press("下一个文件");
  await app.waitFor("−1");
  await app.press("text:1 >> nth=0");
  await app.waitFor("添加批注");
  await app.press("添加批注");
  await app.paste("diff-comment", { text: "为什么删除？" });
  await app.press("加入草稿");
  expect(app.value("message")).toBe("已有内容");
  await app.waitFor("review-edit-1");
  await app.press("review-edit-0");
  expect(app.value("diff-comment")).toBe(comment);
  expect(app.texts().some((t) => t.includes("one.ts:1-2") && t.includes("第 1 轮") && t.includes("turn-key") && t.includes("新"))).toBe(true);
  expect(app.shows("alpha\nbeta")).toBe(true);
  await app.clear("diff-comment");
  await app.type("diff-comment", "合并前确认");
  await app.press("保存批注");
  await app.press("review-edit-1");
  expect(app.value("diff-comment")).toBe("为什么删除？");
  expect(app.texts().some((t) => t.includes("two.ts:1") && t.includes("旧"))).toBe(true);
  expect(app.shows("deleted")).toBe(true);
  await app.keyboard.press("escape");
  await app.press("review-remove-1");
  expect(app.shows("review-edit-1")).toBe(false);
  expect(app.shows("review-anchor-0")).toBe(false);
  await app.press("review-edit-0");
  expect(app.value("diff-comment")).toBe("合并前确认");
  await app.keyboard.press("escape");
  expect(app.value("message")).toBe("已有内容");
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
  expect(app.value("message")).toBe("");
  await app.press("review-anchor-0");
  await app.waitFor("已选 1 行");
  await app.press("Close panel");
  await app.press("review-edit-0");
  expect(app.value("diff-comment")).toBe("请检查");
  expect(app.texts().some((t) => t.includes("long.txt:10（未暂存 · 新"))).toBe(true);
  expect(app.shows("updated 10")).toBe(true);
  expect(app.shows("line 10")).toBe(false);
});

test("review: anchors verify both sides, skipped context, revision and source before pinning", () => {
  const file = {
    path: "f", source: "worktree" as const,
    patch: "index aaaa..bbbb 100644\n@@ -2 +2 @@\n-old\n+new\n@@ -50,2 +50,2 @@\n same\n-old2\n+new2\n",
  };
  const comment: ReviewComment = {
    id: "note", source: "worktree", path: "f", start: 50, end: 51, side: "new", version: "bbbb",
    location: "f:50-51（未暂存 · 新 · bbbb）", code: "same\nnew2", comment: "why",
  };
  const [matched] = reviewAnchors([comment], file);
  expect(matched.range).toEqual({ side: "new", start: 1, end: 2 });
  expect(matched.changed).toBe(false);
  expect(reviewAnchors([{ ...comment, side: "old" }], file)[0].range).toBe(undefined);
  expect(reviewAnchors([{ ...comment, side: "old", code: "same\nold2" }], file)[0].range?.start).toBe(1);
  expect(reviewAnchors([comment], { ...file, patch: file.patch.replace("new2", "modified") })[0].range).toBe(undefined);
  expect(reviewAnchors([comment], { ...file, patch: file.patch.replace("bbbb", "cccc") })[0].changed).toBe(true);
  expect(reviewAnchors([comment], { ...file, source: "index" })).toEqual([]);
  expect(reviewAnchors([{ ...comment, source: "turn" }], {
    ...file, source: "turn", saved: { key: "another-turn", before: "", after: "" },
  })).toEqual([]);
});

test("review: refresh flags changed code and only moves the anchor after explicit confirmation", async () => {
  let changed = false;
  const app = await review(() => [
    "diff --git a/long.txt b/long.txt", changed ? "index aaaa..cccc 100644" : "index aaaa..bbbb 100644",
    "--- a/long.txt", "+++ b/long.txt", "@@ -10 +10 @@", "-before", changed ? "+altered" : "+original", "",
  ].join("\n"));
  await app.press("change-long.txt");
  await app.waitFor("git-diff");
  await app.press("text:10 >> nth=1");
  await app.press("添加批注");
  await app.paste("diff-comment", { text: "check" });
  await app.press("加入草稿");
  await app.waitFor("编辑行内批注");
  await app.press("编辑行内批注");
  expect(app.value("diff-comment")).toBe("check");
  await app.keyboard.press("escape");
  changed = true;
  await app.press("Refresh");
  await app.waitFor("无法定位 · 新 10");
  expect(app.shows("编辑行内批注")).toBe(false);
  await app.press("review-anchor-0");
  expect(app.shows("original")).toBe(true);
  await app.keyboard.press("escape");
  await app.press("text:10 >> nth=1");
  await app.press("用选区更新批注");
  expect(app.value("diff-comment")).toBe("check");
  await app.press("保存批注");
  await app.waitFor("编辑行内批注");
  await app.press("Close panel");
  await app.press("review-edit-0");
  expect(app.shows("original")).toBe(false);
  expect(app.shows("altered")).toBe(true);
  expect(app.shows("review-edit-1")).toBe(false);
});

const config = { platform: "macos" as const, width: 1250, height: 900 };

async function queueReview(name: string) {
  const app = await open("../App.tsx", config);
  const command = decodeURIComponent(new URL("./app-server.sh", import.meta.url).pathname);
  await app.waitFor("Settings");
  await app.press("Settings");
  await app.press("settings-Providers");
  await app.clear("codex-command");
  await app.paste("codex-command", { text: command });
  await app.press("confirm");
  await app.press("Add project");
  await app.waitFor("aa");
  await app.paste("folder-search", { text: "~/.kavo-diff" });
  await app.press("add-folder");
  await app.waitFor("folder-search", { state: "gone" });
  await app.keyboard.press("mod+n");
  await app.waitUntil(() => app.value("message") === "");
  await app.keyboard.press("alt+m");
  await app.press("codex-filter");
  await app.waitFor("model-other-folder");
  await app.press("model-other-folder");
  await app.keyboard.press("escape");
  await app.type("message", "ask-before-completing " + name);
  await app.press("send");
  await app.waitFor("decide-allow");
  if (!app.shows("right-panel")) await app.press("Toggle right sidebar");
  await app.press("Changes");
  await app.waitFor("change-long.txt");
  await app.press("change-long.txt");
  await app.waitFor("git-diff");
  await app.press("text:10 >> nth=1");
  await app.press("添加批注");
  await app.paste("diff-comment", { text: "待编辑" });
  await app.press("加入草稿");
  return app;
}

test("excerpt: send queued code and terminal text with a review, leaving the new draft alone", async () => {
  const app = await queueReview("excerpt-queue");
  await app.press("Files");
  await app.waitFor("file-long.txt");
  await app.press("file-long.txt");
  await app.waitFor("file-source");
  await app.drag("id:file-source >> text:line 2", { x: 20, y: 0 });
  await app.keyboard.press("mod+up");
  await app.keyboard.press("down");
  await app.keyboard.press("shift+down");
  await app.press("file-quote");
  await app.waitFor("quote-chip-1");
  await app.press("Toggle terminal");
  await app.waitFor("PTY ready");
  await app.drag("text:PTY ready", { x: 82, y: 0 });
  await app.press("terminal-quote-1");
  await app.waitFor("quote-chip-2");
  await app.press("收起终端");
  await app.press("quote-chip-2");
  await app.waitFor("excerpt-text");
  expect(app.value("excerpt-text")).toBe("read");
  await app.type("quote-comment-input", "检查终端");
  await app.press("quote-comment-save");
  await app.press("queue-send");
  await app.waitFor("queue-active");
  expect(app.shows("quote-chip-1")).toBe(false);
  await app.type("message", "独立草稿");
  await app.press("queue-edit");
  expect(app.shows("review-edit-0")).toBe(true);
  expect(app.shows("quote-chip-2")).toBe(true);
  await app.press("queue-send");
  await app.press("decide-allow");
  await app.waitFor("final4");
  await app.waitFor("review-view-0");
  expect(app.value("message")).toBe("独立草稿");
  await app.quitRequest();
  await app.press("quit-confirm");
  await app.waitUntil(() => app.quit());
});

test("review: queue review alone, edit it, send frozen code once, reopen and rewind", async () => {
  const app = await queueReview("review-queue");
  await app.waitFor("queue-send");
  await app.press("queue-send");
  await app.waitFor("queue-active");
  expect(app.shows("review-edit-0")).toBe(false);
  await app.type("message", "review-followup");
  await app.press("queue-edit");
  expect(app.value("message")).toBe("");
  await app.press("review-edit-0");
  await app.clear("diff-comment");
  await app.type("diff-comment", "review-probe");
  await app.press("保存批注");
  await app.press("queue-send");
  expect(app.value("message")).toBe("review-followup");
  await app.press("decide-allow");
  await app.waitFor("final4");
  await app.waitFor("review-view-0");
  expect(app.value("message")).toBe("review-followup");
  await app.press("send");
  await app.waitFor("final5");
  await app.waitFor("send");
  await app.quitRequest();
  await app.waitUntil(() => app.quit());
  const restored = await open("../App.tsx", config);
  await restored.waitFor("review-view-0");
  await restored.press("review-view-0");
  expect(restored.shows("updated 10")).toBe(true);
  expect(restored.shows("diff-comment")).toBe(false);
  await restored.keyboard.press("escape");
  await restored.hover("请处理差异批注。");
  await restored.press("从这里编辑");
  await restored.press("rewind-keep");
  await restored.waitFor("review-edit-0");
  expect(restored.value("message")).toBe("");
  await restored.press("review-edit-0");
  expect(restored.value("diff-comment")).toBe("review-probe");
  await restored.keyboard.press("escape");
  await restored.quitRequest();
  await restored.waitUntil(() => restored.quit());
  const draft = await open("../App.tsx", config);
  await draft.waitFor("review-edit-0");
  expect(draft.value("message")).toBe("");
  expect(draft.accessibility("send")?.disabled).toBe(false);
});

test("review: continuous Git patches keep navigation, selections and unread state per file", async () => {
  const app = await review(undefined, 1560);
  await app.waitFor("git-diff");
  await app.waitFor("diff-header-change-both");
  expect(app.layout("change-tree")!.x).toBeLessThan(app.layout("git-diff")!.x);
  await app.press("change-long.txt");
  await app.waitFor("diff-header-change-long.txt");
  await app.press("复制补丁");
  await app.waitUntil(() => !!app.clipboard()?.includes("+updated 2500"));
  expect(app.clipboard()?.includes("<<<<<<<")).toBe(false);
  await app.press("text:10 >> nth=1");
  await app.waitFor("添加批注");
  await app.press("添加批注");
  await app.waitFor("diff-comment");
  expect(app.texts().some((t) => t.includes("long.txt:10（未暂存 · 新"))).toBe(true);
  expect(app.shows("updated 10")).toBe(true);
  await app.paste("diff-comment", { text: "第二个文件" });
  await app.press("加入草稿");
  await app.waitFor("编辑行内批注");
  await app.press("review-anchor-0");
  await app.waitFor("已选 1 行");
  await app.press("seen-change-long.txt");
  await app.press("仅显示未阅文件");
  await app.waitFor("change-long.txt", { state: "gone" });
  await app.press("仅显示未阅文件");
  await app.type("change-filter", "long");
  await app.waitFor("change-both", { state: "gone" });
  await app.waitFor("change-long.txt");
  expect(app.accessibility("上一个文件")?.disabled).toBe(true);
  expect(app.accessibility("下一个文件")?.disabled).toBe(true);
  await app.press("打开文件标签页");
  await app.waitFor("open-tab-change-both");
  await app.press("open-tab-change-both");
  await app.waitFor("pin-change-both");
  await app.waitFor("Back");
  await app.press("全部变更");
  await app.waitFor("diff-header-change-both");
  await app.press("pin-change-both");
  await app.waitFor("Back");
  await app.press("关闭 both");
  await app.waitFor("pin-change-both", { state: "gone" });
  await app.press("隐藏文件树");
  await app.waitFor("change-tree", { state: "gone" });
  await app.press("显示文件树");
  await app.waitFor("change-tree");
});

test("review: compare Git branches and commits without changing the working tree", async () => {
  const app = await review(undefined, 1560);
  await app.press("审查范围");
  await app.press("分支对比");
  await app.waitFor("compare-refs/heads/incoming");
  await app.press("compare-refs/heads/incoming");
  await app.waitFor("change-both");
  await app.waitFor("change-long.txt", { state: "gone" });
  await app.press("复制补丁");
  await app.waitUntil(() => !!app.clipboard()?.includes("-base\n+ours"));
  await app.press("审查范围");
  await app.press("单次提交");
  await app.waitFor("modified");
  await app.press("modified");
  await app.waitFor("change-both");
  await app.press("审查范围");
  await app.press("Git 变更");
  await app.waitFor("change-long.txt");
});

test("review: workspace without a remote compares to HEAD once and keeps index and work views separate", async () => {
  const app = await review(undefined, 1560);
  await app.press("审查范围");
  await app.press("工作区总览");
  await app.waitFor("main · 未提交净变更");
  await app.type("change-filter", "shared.txt");
  await app.waitFor("diff-header-change-shared.txt");
  expect(app.shows("staged-shared.txt")).toBe(false);
  await app.press("复制补丁");
  await app.waitUntil(() => !!app.clipboard()?.includes("+working"));
  expect(app.clipboard()?.includes("staged")).toBe(false);
  await app.press("seen-change-shared.txt");
  await app.press("审查范围");
  await app.press("Git 变更");
  await app.waitFor("staged-shared.txt");
  await app.press("仅显示未阅文件");
  await app.waitFor("change-shared.txt");
  await app.press("审查范围");
  await app.press("工作区总览");
  await app.waitFor("main · 未提交净变更");
  await app.waitFor("change-shared.txt");
  await app.waitFor("change-long.txt");
  await app.press("仅显示未阅文件");
  await app.waitFor("change-long.txt");
  await app.waitFor("change-shared.txt", { state: "gone" });
  expect(app.shows("change-long.txt")).toBe(true);
});

test("review: shared paths have independent staging, reading and copy targets", async () => {
  const app = await review(undefined, 1560);
  await app.type("change-filter", "shared.txt");
  await app.waitFor("diff-header-change-shared.txt");
  await app.waitFor("diff-header-staged-shared.txt");
  await app.press("staged-shared.txt");
  await app.press("复制补丁");
  await app.waitUntil(() => !!app.clipboard()?.includes("+staged"));
  expect(app.clipboard()?.includes("+working")).toBe(false);
  await app.press("seen-staged-shared.txt");
  await app.press("仅显示未阅文件");
  await app.waitFor("staged-shared.txt", { state: "gone" });
  await app.waitFor("change-shared.txt");
  await app.press("Refresh");
  await app.waitFor("diff-header-change-shared.txt");
  await app.press("复制补丁");
  await app.waitUntil(() => !!app.clipboard()?.includes("-staged\n+working"));
  await app.press("Files");
  await app.press("Changes");
  await app.waitFor("change-shared.txt");
  await app.press("仅显示未阅文件");
  await app.waitFor("staged-shared.txt", { state: "gone" });
  expect(app.shows("change-shared.txt")).toBe(true);
});

test("find: loaded Git changes include both sides, count context once and reveal a folded file", async () => {
  const app = await review(undefined, 1560);
  await app.waitFor("git-diff");
  await app.press("change-long.txt");
  await app.waitFor("diff-header-change-long.txt");
  await app.press("fold-change-long.txt");
  await app.waitFor("updated 10", { state: "gone" });
  await app.keyboard.press("mod+f");
  await app.type("find-input", "updated");
  await app.waitFor("1 / 3");
  await app.waitFor("updated 10");
  await app.submit("find-input");
  await app.waitFor("2 / 3");
  await app.waitFor("updated 2500");
  await app.clear("find-input");
  await app.type("find-input", "line 2499");
  await app.waitFor("1 / 1");
  await app.clear("find-input");
  await app.type("find-input", "line 4995");
  await app.waitFor("1 / 1");
  await app.waitFor("line 4995");
  await app.clear("find-input");
  await app.type("find-input", "line 1100");
  await app.waitFor("无匹配");
  expect(app.shows("仅查找已加载的差异")).toBe(true);
  expect(app.shows("添加批注")).toBe(false);
  await app.keyboard.press("escape");
  expect(app.shows("find-input")).toBe(false);
  expect(app.shows("git-diff")).toBe(true);
});

test("find: single-file Git search navigates repeated keywords with shift enter", async () => {
  const app = await review();
  await app.press("change-long.txt");
  await app.waitFor("git-diff");
  await app.press("查找差异内容");
  await app.type("find-input", "UPDATED");
  await app.waitFor("1 / 3");
  await app.keyboard.press("shift+enter");
  await app.waitFor("3 / 3");
  await app.waitFor("updated 4995");
  await app.press("Back");
  expect(app.shows("find-input")).toBe(false);
});

test("find: turn snapshots reveal collapsed context once and include deleted lines", async () => {
  const common = Array.from({ length: 120 }, (_, i) => "same-row-" + i + "\n").join("");
  const app = await historyReview(JSON.stringify({
    files: [{ path: "one.ts", before: "old-key\n" + common, after: "new-key\n" + common, oldMode: 420, newMode: 420 }],
    omitted: 0,
  }));
  await app.press("history-file-one.ts");
  await app.waitFor("git-diff");
  await app.keyboard.press("mod+f");
  await app.type("find-input", "-key");
  await app.waitFor("1 / 2");
  await app.clear("find-input");
  await app.paste("find-input", { text: "same-row-80" });
  await app.waitFor("1 / 1");
  await app.waitFor("same-row-80");
  await app.keyboard.press("escape");
  expect(app.shows("git-diff")).toBe(true);
  expect(app.value("message")).toBe("已有内容");
});
