import { expect, open, test } from "nsh/test";
import type { Recovery, StoredTool, Turn } from "../components/workspace/contracts";

const settings = { model: "saved", effort: "high", mode: "confirm" as const };
const agent = (id: string, target: string, invocation: string, states: object): StoredTool => ({
  id, action: "Tool", target, invocation, cwd: "", output: JSON.stringify(states), state: "done",
});

function history(calls: StoredTool[], needsReview = false): Recovery {
  const draft = { id: "d", revision: 2, text: "", files: [], settings };
  const turn: Turn = {
    key: "k", bindingId: "b", turnId: "t", consumed: { ...draft, text: "first" }, request: settings,
    confirmedModel: "saved", status: "completed",
    items: [
      { id: "k/0", nativeId: "", kind: "user", text: "first" },
      ...(calls.length ? [{ id: "k/1", nativeId: "", kind: "tools" as const, calls }] : []),
      { id: "k/2", nativeId: "", kind: "reply", text: "recorded answer" },
    ],
  };
  return {
    receipts: [],
    snapshot: {
      revision: 7,
      current: "s",
      preferences: { left: true, right: false, leftWidth: 254, rightWidth: 344, command: "/missing/codex", favorites: [] },
      projects: [{ id: "p", path: "/repo/app", name: "app", identity: "1:2" }],
      sessions: [{
        id: "s", projectId: "p", identity: "1:2", title: "Offline", updated: 20, draft, needsReview,
        activeBindingId: "b",
        bindings: [{ id: "b", harness: "codex", command: "/missing/codex", threadId: "orig", confirmedModel: "saved" }],
        turns: [turn],
      }],
    },
  };
}

async function boot(record: Recovery, { width = 1180, height = 760 } = {}) {
  const calls: string[] = [];
  const state = { branch: "main", failOpen: false, failHook: false };
  const app = await open("../App.tsx", {
    platform: "macos", width, height, reducedMotion: true, storage: {},
    modules: { "kavo-native": {
      "LocalStore.load": () => JSON.stringify(record),
      "LocalStore.save": () => {},
      "LocalStore.select": () => {},
      "CodexModels.cached": () => "",
      "Projects.workspace": () => ({
        computer: "Fixture Mac", editors: ["zed", "cursor", "vscode", "finder", "antigravity"], repository: "/repo", linked: false,
        branch: state.branch, branches: ["main", "topic/card"], base: "origin/main", added: 120640, removed: 13365,
      }),
      "Projects.openIn": (path: string, _identity: string, editor: string) => {
        if (state.failOpen) throw new Error("应用未能打开此目录。");
        calls.push("open " + path + " " + editor);
      },
      "Projects.switchBranch": (path: string, _identity: string, branch: string) => {
        calls.push("switch " + path + " " + branch);
        state.branch = branch;
        if (state.failHook) throw new Error("当前已在 topic/card 分支，但 Git 返回错误。");
      },
      "Projects.changes": () => {
        calls.push("changes");
        return { branch: state.branch, files: [" M src/a.ts"], originals: [""] };
      },
      "Projects.comparison": (_path: string, _identity: string, target: string) => {
        calls.push(target);
        return { branch: state.branch, base: "origin/main", revision: "abc...workspace",
          added: 2064, removed: 365, files: [" M src/a.ts", " A committed.ts"], originals: ["", ""] };
      },
      "Projects.entries": () => [],
    } },
  });
  await app.waitFor("message");
  return { app, calls, state };
}

test("workspace card: stays beside the conversation with Git totals and past agents", async () => {
  const { app } = await boot(history([
    agent("1", "spawnAgent", "核对审批流程\n细节", { a: { status: "running", message: null } }),
    agent("2", "spawnAgent", "查找布局问题", { b: { status: "pendingInit", message: null } }),
    agent("3", "wait", "", { a: { status: "errored", message: "超出限额" }, b: { status: "completed", message: "ok" } }),
    agent("4", "closeAgent", "", { b: { status: "shutdown", message: null } }),
    agent("5", "wait", "", { c: { status: "running", message: null } }),
    agent("6", "wait", "", { other: { status: "fine" } }),
  ]), { width: 1512, height: 949 });
  expect(app.shows("workspace-card")).toBe(true);
  await app.waitFor("workspace-changes");
  expect(app.shows("Fixture Mac")).toBe(false);
  expect(app.shows("workspace-computer")).toBe(false);
  const frame = app.layout("workspace")!;
  const card = app.layout("workspace-card")!;
  const composer = app.layout("composer")!;
  expect(card.width).toBe(280);
  expect(app.layout("id:workspace-changes >> text:更改")!.width).toBeGreaterThanOrEqual(26);
  expect(frame.x + frame.width - card.x - card.width).toBe(13);
  expect(card.y - app.layout("conversation")!.y).toBe(12);
  expect(composer.x + composer.width).toBeLessThanOrEqual(card.x - 32);
  expect(composer.width).toBe(736);
  for (const text of ["本地工作副本", "在 Zed 中打开", "添加项目脚本", "对比 origin/main", "+120,640", "−13,365", "会话关系", "1 失败"])
    expect(app.shows(text)).toBe(true);
  expect(app.shows("id:previous-agents >> text:3")).toBe(true);
  expect(app.shows("核对审批流程")).toBe(false);
  await app.press("previous-agents");
  for (const text of ["核对审批流程", "失败", "查找布局问题", "已完成", "智能体 3", "状态未知"])
    expect(app.shows("id:agent-list >> text:" + text)).toBe(true);
  expect(app.layout("workspace-card")!.clipped).toBe(false);
  await app.press("Toggle left sidebar");
  await app.type("message", "继续输入");
  await app.keyboard.press("escape");
  expect(app.layout("workspace-card")!.x).toBe(card.x);
  await app.press("workspace-card-toggle");
  await app.waitFor("workspace-card", { state: "gone" });
  await app.press("workspace-card-toggle");
  await app.waitFor("workspace-changes");
  expect(app.accessibility("workspace-card-toggle")?.selected).toBe(true);
  await app.hover("workspace-card-toggle");
  expect(app.viewStyle("workspace-card-toggle")?.backgroundColor).toBeTruthy();
  await app.hover("message");
  expect(app.viewStyle("workspace-card-toggle")?.backgroundColor).toBeFalsy();
  expect(app.value("message")).toBe("继续输入");
});

test("workspace card: the transcript scrolls at the workspace edge while messages align with the composer", async () => {
  const record = history([]);
  const turn = record.snapshot!.sessions[0].turns[0];
  turn.items.push({ id: "k/3", nativeId: "", kind: "reply", text: "Long reply\n\n".repeat(60) });
  const { app } = await boot(record, { width: 1512, height: 949 });
  await app.waitFor("workspace-card");
  await app.scroll("transcript", -5000);
  function checkAlignment() {
    const frame = app.layout("workspace")!;
    const transcript = app.layout("transcript")!;
    const message = app.layout("message-0")!;
    const composer = app.layout("composer")!;
    expect(transcript.x + transcript.width).toBe(frame.x + frame.width - 1);
    expect(message.x + message.width).toBe(composer.x + composer.width);
    const bar = app.layout("会话滚动条")!;
    expect(bar.x + bar.width).toBe(transcript.x + transcript.width);
  }
  checkAlignment();
  const before = app.layout("message-1")!.y;
  await app.drag("会话滚动条", { x: 0, y: 80 });
  expect(app.layout("message-1")!.y).toBeLessThan(before);
  await app.scroll("transcript", -5000);
  await app.press("workspace-card-toggle");
  await app.waitFor("workspace-card", { state: "gone" });
  checkAlignment();
  await app.setViewport(1080, 760);
  checkAlignment();
});

test("workspace card: narrow popover omits the machine and shows each actual app icon", async () => {
  const { app, calls, state } = await boot(history([]));
  expect(app.shows("workspace-card")).toBe(false);
  await app.press("workspace-card-toggle");
  await app.waitFor("在 Zed 中打开");
  expect(app.shows("Fixture Mac")).toBe(false);
  expect(app.shows("id:workspace-open >> id:editor-logo-zed")).toBe(true);
  expect(app.shows("会话关系")).toBe(false);
  const cardHeight = app.layout("workspace-card")!.height;
  await app.press("选择其他应用");
  await app.waitFor("editor-menu");
  expect(app.layout("workspace-card")!.height).toBe(cardHeight);
  for (const id of ["cursor", "vscode", "zed", "antigravity", "finder"])
    expect(app.shows("id:open-" + id + " >> id:editor-logo-" + id)).toBe(true);
  await app.press("open-vscode");
  await app.waitFor("workspace-card", { state: "gone" });
  await app.press("workspace-card-toggle");
  await app.waitFor("在 VS Code 中打开");
  expect(app.shows("id:workspace-open >> id:editor-logo-vscode")).toBe(true);
  state.failOpen = true;
  await app.press("workspace-open");
  await app.waitFor("应用未能打开此目录。");
  expect(calls).toEqual(["open /repo/app vscode"]);
});

test("workspace card: editor dropdown floats below its split row and mod+o opens the remembered editor", async () => {
  const { app, calls } = await boot(history([]), { width: 1512, height: 949 });
  await app.waitFor("workspace-open");
  const cardHeight = app.layout("workspace-card")!.height;
  await app.press("选择其他应用");
  await app.waitFor("editor-menu");
  const menu = app.layout("editor-menu")!;
  const split = app.layout("workspace-open-split")!;
  expect(app.layout("workspace-card")!.height).toBe(cardHeight);
  expect(menu.y).toBe(split.y + split.height + 6);
  expect(menu.x + menu.width).toBe(split.x + split.width);
  expect(app.shows("id:open-zed >> text:⌘O")).toBe(true);
  expect(app.texts()).toContain("Antigravity");
  expect(app.texts()).toContain("Finder");
  await app.keyboard.press("escape");
  await app.waitFor("editor-menu", { state: "gone" });
  expect(app.shows("workspace-card")).toBe(true);

  await app.press("选择其他应用");
  await app.press("open-antigravity");
  await app.waitFor("在 Antigravity 中打开");
  expect(app.shows("editor-menu")).toBe(false);
  expect(calls).toEqual(["open /repo/app antigravity"]);

  await app.press("workspace-card-toggle");
  await app.waitFor("workspace-card", { state: "gone" });
  await app.keyboard.press("mod+o");
  await app.waitUntil(() => calls.length === 2);
  expect(calls).toEqual(["open /repo/app antigravity", "open /repo/app antigravity"]);
});

test("workspace card: an open picker becomes resident when room returns and never covers the editor", async () => {
  const { app, calls } = await boot(history([]), { width: 800, height: 600 });
  await app.press("workspace-card-toggle");
  await app.waitFor("workspace-open");
  await app.press("选择其他应用");
  await app.setViewport(1512, 949);
  await app.press("open-cursor");
  await app.waitFor("在 Cursor 中打开");
  expect(app.shows("open-cursor")).toBe(false);
  expect(app.shows("workspace-card")).toBe(true);
  expect(calls).toEqual(["open /repo/app cursor"]);
  await app.press("Toggle right sidebar");
  await app.waitFor("workspace-card", { state: "gone" });
  await app.press("workspace-card-toggle");
  await app.waitFor("workspace-open");
  const popup = app.layout("workspace-card")!;
  const panel = app.layout("right-panel")!;
  expect(panel.x - popup.x - popup.width).toBeGreaterThanOrEqual(12);
  expect(panel.x - popup.x - popup.width).toBeLessThanOrEqual(26);
  await app.keyboard.press("escape");
  await app.waitFor("workspace-card", { state: "gone" });
  await app.press("Toggle right sidebar");
  await app.waitFor("workspace-card");
  await app.setViewport(1820, 949);
  const area = app.layout("workspace")!;
  const composer = app.layout("composer")!;
  expect(Math.abs(composer.x + composer.width / 2 - area.x - area.width / 2)).toBeLessThanOrEqual(1);
});

test("workspace card: switching to a standalone session keeps its own visibility and directory", async () => {
  const record = history([]);
  const { projects, sessions } = record.snapshot!;
  const id = "solo:other";
  projects.push({ id, name: "No project", path: "/isolated", identity: "solo:1:3" });
  sessions.push({ ...sessions[0], id: "other", title: "Standalone", projectId: id, identity: "solo:1:3" });
  const { app, calls } = await boot(record, { width: 1512 });
  await app.waitFor("workspace-branch");
  await app.press("workspace-card-toggle");
  await app.press("session-other");
  await app.waitFor("workspace-open");
  expect(app.shows("独立工作目录")).toBe(true);
  expect(app.shows("workspace-branch")).toBe(false);
  expect(app.shows("script-add")).toBe(false);
  expect(app.shows("workspace-computer")).toBe(false);
  await app.press("workspace-open");
  expect(calls).toEqual(["open /isolated zed"]);
  expect(app.shows("workspace-card")).toBe(true);
  await app.press("session-s");
  expect(app.shows("workspace-card")).toBe(false);
  await app.press("workspace-card-toggle");
  await app.waitFor("workspace-branch");
  await app.press("session-other");
  await app.waitFor("独立工作目录");
  expect(app.shows("workspace-branch")).toBe(false);
});

test("workspace card: opening the totals includes committed files even after filtering another scope", async () => {
  const { app, calls } = await boot(history([]));
  await app.press("workspace-card-toggle");
  await app.waitFor("workspace-changes");
  await app.press("workspace-changes");
  await app.waitFor("change-src/a.ts");
  expect(app.shows("change-committed.ts")).toBe(true);
  expect(app.shows("id:right-panel >> text:+2064")).toBe(true);
  expect(app.shows("id:right-panel >> text:−365")).toBe(true);
  await app.press("审查范围");
  await app.press("Git 变更");
  await app.waitFor("change-committed.ts", { state: "gone" });
  await app.type("change-filter", "a.ts");
  await app.press("workspace-card-toggle");
  await app.waitFor("workspace-changes");
  await app.press("workspace-changes");
  await app.waitFor("change-committed.ts");
  expect(app.value("change-filter")).toBe("");
  expect(calls).toEqual(["workspace", "changes", "workspace"]);
});

test("workspace card: switching a branch refreshes the open panel", async () => {
  const { app, calls } = await boot(history([]));
  await app.press("workspace-card-toggle");
  await app.waitFor("workspace-changes");
  await app.press("workspace-changes");
  await app.waitFor("change-src/a.ts");
  expect(app.shows("workspace-card")).toBe(false);
  await app.press("workspace-card-toggle");
  await app.waitFor("workspace-branch");
  await app.press("workspace-branch");
  await app.press("branch-topic/card");
  await app.waitFor("id:right-panel >> text:origin/main → topic/card（含未提交）");
  expect(app.shows("branch-list")).toBe(false);
  expect(app.shows("id:workspace-branch >> text:topic/card")).toBe(true);
  expect(calls).toEqual(["workspace", "switch /repo/app topic/card", "workspace"]);
});

test("workspace card: refresh after a failing post-checkout hook without a second switch", async () => {
  const { app, calls, state } = await boot(history([]));
  state.failHook = true;
  await app.press("workspace-card-toggle");
  await app.waitFor("workspace-branch");
  await app.press("workspace-branch");
  await app.press("branch-topic/card");
  await app.waitFor("workspace-card-error");
  await app.waitFor("id:workspace-branch >> text:topic/card");
  expect(calls).toEqual(["switch /repo/app topic/card"]);
});

test("workspace card: an unresolved turn in the repository blocks branch changes", async () => {
  const { app, calls } = await boot(history([], true));
  await app.press("workspace-card-toggle");
  await app.waitFor("workspace-branch");
  await app.press("workspace-branch");
  await app.press("branch-topic/card");
  await app.waitFor("workspace-card-error");
  expect(app.texts().some((text) => text.includes("工作区正在被「Offline」使用"))).toBe(true);
  expect(calls).toEqual([]);
});

test("workspace card: scripts run in the chat's terminal on the smallest window", async () => {
  const app = await open("../App.tsx", {
    platform: "macos", width: 1180, height: 680, reducedMotion: true, storage: {},
    modules: { "kavo-native": {
      "LocalStore.load": () => JSON.stringify({ snapshot: null, receipts: [] }),
      "LocalStore.save": () => {},
      "LocalStore.select": () => {},
      "Projects.standalone": () => ({ path: "/isolated", identity: "solo:3:1" }),
      "CodexModels.cached": () => "",
      "CodexModels.list": () => "[]",
    } },
  });
  await app.waitFor("message");
  await app.press("Add project");
  await app.waitFor("aa");
  await app.paste("folder-search", { text: "~/.kavo-diff" });
  await app.press("add-folder");
  await app.waitFor("folder-search", { state: "gone" });
  await app.setViewport(780, 520);
  await app.press("workspace-card-toggle");
  await app.waitFor("workspace-branch");
  expect(app.shows("未提交")).toBe(true);
  await app.press("workspace-branch");
  await app.press("branch-incoming");
  await app.waitFor("workspace-card-error");
  expect(app.shows("id:workspace-branch >> text:main")).toBe(true);
  await app.press("script-add");
  expect(app.accessibility("script-save")?.disabled).toBe(true);
  await app.type("script-name", "开发服务");
  const command = "  bun run dev -- --watch  ";
  const received = "received [" + command + "]";
  await app.type("script-command", command);
  expect(app.layout("workspace-card")!.clipped).toBe(false);
  await app.press("script-save");
  await app.press("script-0");
  await app.waitFor(received);
  expect(app.shows("workspace-card")).toBe(false);
  expect(app.value("message")).toBe("");
  await app.press("workspace-card-toggle");
  await app.press("script-0");
  await app.waitUntil(() => app.texts().join("\n").split(received).length === 3);
  await app.press("左右分屏");
  await app.waitFor("id:terminal-screen-2 >> text:PTY ready");
  await app.press("workspace-card-toggle");
  await app.press("script-0");
  await app.waitFor("id:terminal-screen-2 >> text:" + received);
  expect(app.texts().join("\n").split(received).length).toBe(4);
  await app.press("workspace-card-toggle");
  await app.press("移除脚本 开发服务");
  expect(app.shows("script-0")).toBe(false);
  await app.press("Toggle terminal");
  await app.waitFor("terminal-panel", { state: "gone" });
}, 30000);
