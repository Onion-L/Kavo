import { expect, open, test } from "nsh/test";

const workspace = () =>
  open("./WorkspacePreview.tsx", { platform: "macos", width: 1512, height: 949, clock: {} });

test("desktop layout keeps the conversation and compact composer aligned", async () => {
  const app = await workspace();
  expect(app.windowIds()).toEqual(["main"]);
  expect(app.layout("sidebar")?.width).toBe(267);
  expect(app.layout("pill")?.width).toBe(736);
  expect(app.layout("pill")?.height).toBe(49);
  expect(app.shows("changes")).toBe(false);
  await app.press("Chat controls");
  expect(app.layout("changes")?.width).toBe(294);
  await app.press("Chat controls");
  expect(app.shows("changes")).toBe(false);
  await app.press("Toggle sidebar");
  expect(app.shows("sidebar")).toBe(false);
  expect(app.layout("pill")?.width).toBe(736);
  await app.press("Toggle sidebar");
  await app.setViewport(800, 600);
  expect(app.layout("pill")?.width).toBe(501);
});

test("workspace: pending sessions stay visible through hover, menus and collapsed navigation", async () => {
  const app = await workspace();
  const title = "排查模型列表返回 404 的问题";
  await app.press("Permissions");
  await app.press("Confirm changes");
  await app.type("message", "check");
  await app.submit("message");
  await app.press("Review 未提交的改动");
  await app.type("message", "keep this draft");
  const width = app.layout(title)!.width;
  await app.hover(title);
  expect(app.shows("Pending")).toBe(true);
  expect(app.layout(title)!.width).toBe(width);
  await app.press("Session menu " + title);
  expect(app.shows("Pending")).toBe(true);
  await app.keyboard.press("escape");
  await app.press("project-holt");
  expect(app.shows("1 pending")).toBe(true);
  await app.press("Toggle sidebar");
  expect(app.value("message")).toBe("keep this draft");
  await app.press("Pending approvals");
  expect(app.shows("Run this command?")).toBe(true);
  await app.press("Deny");
  expect(app.shows("Pending approvals")).toBe(false);
  await app.press("Back");
  expect(app.value("message")).toBe("keep this draft");
  await app.press("Toggle sidebar");
  await app.press("project-holt");
  await app.hover(title);
  expect(app.shows("Running " + title)).toBe(true);
  await app.wait(1800);
  expect(app.shows("Running " + title)).toBe(false);
});

async function twoWaitingChats() {
  const app = await workspace();
  for (const name of ["排查模型列表返回 404 的问题", "Review 未提交的改动"]) {
    await app.press(name);
    await app.press("Permissions");
    await app.press("Confirm changes");
    await app.type("message", "check");
    await app.submit("message");
  }
  return app;
}

test("workspace: filtered and folded approvals remain reachable without changing the filter", async () => {
  const app = await twoWaitingChats();
  await app.press("project-holt");
  expect(app.shows("2 pending")).toBe(true);
  await app.press("Filter projects");
  await app.press("Kavo");
  await app.press("搭建 NSH 主窗口");
  expect(app.shows("2 pending")).toBe(true);
  await app.press("Pending approvals");
  expect(app.shows("Run this command?")).toBe(true);
  await app.press("Deny");
  expect(app.shows("1 pending")).toBe(true);
  await app.press("Pending approvals");
  expect(app.shows("Run this command?")).toBe(true);
  expect(app.shows("project-holt")).toBe(false);
});

test("workspace: narrow split converges in either order and restores user sizes", async () => {
  const app = await workspace();
  await app.type("message", "my draft");
  await app.drag("resize-right", { x: 42 });
  await app.press("Toggle files");
  await app.press("file-README.md");
  await app.press("Toggle terminal");
  await app.setViewport(800, 600);
  function split() {
    expect(app.shows("sidebar")).toBe(false);
    expect(app.layout("conversation")?.width).toBe(474);
    expect(app.layout("right-panel")?.width).toBe(326);
    expect(app.layout("terminal-panel")?.height).toBe(166);
    expect(app.layout("transcript")!.height).toBeGreaterThanOrEqual(190);
    expect(app.value("message")).toBe("my draft");
  }
  split();
  await app.setViewport(1512, 949);
  expect(app.layout("sidebar")?.width).toBe(309);
  expect(app.layout("terminal-panel")?.height).toBe(280);
  expect(app.layout("right-panel")?.width).toBe(520);
  await app.press("Close panel");
  await app.setViewport(800, 600);
  await app.press("Toggle files");
  split();
  await app.press("Toggle sidebar");
  expect(app.shows("sidebar")).toBe(true);
  expect(app.shows("right-panel")).toBe(false);
  await app.press("Toggle sidebar");
  await app.press("Toggle files");
  await app.setViewport(1512, 949);
  expect(app.shows("sidebar")).toBe(false);
  expect(app.shows("file-editor")).toBe(true);
  await app.type("message", "!");
  await app.setViewport(800, 600);
  await app.keyboard.press("x");
  expect(app.value("message")).toBe("my draft!x");
  expect(app.value("terminal-command")).toBe("");
});

test("workspace: denial notes belong to the waiting session and never follow Back", async () => {
  const app = await twoWaitingChats();
  await app.press("Deny with a note…");
  await app.type("denial-note", "only for review");
  await app.press("Back");
  await app.press("Deny");
  expect(app.shows("only for review")).toBe(false);
  await app.press("Forward");
  expect(app.value("denial-note")).toBe("only for review");
  await app.press("Cancel");
  await app.press("Deny");
  expect(app.shows("only for review")).toBe(false);
});

test("workspace: a small split keeps preview details, the draft and approval in reach", async () => {
  const app = await workspace();
  await app.setViewport(780, 520);
  await app.press("Toggle files");
  await app.press("file-README.md");
  await app.press("Toggle terminal");
  await app.type("message", "check");
  await app.press("Chat details");
  expect(app.shows("Context Window")).toBe(true);
  expect(app.shows("Local checkout")).toBe(true);
  await app.keyboard.press("escape");
  expect(app.value("message")).toBe("check");
  await app.press("Permissions");
  await app.press("Confirm changes");
  await app.submit("message");
  await app.type("message", "long draft ".repeat(36));
  expect(app.layout("composer")!.y).toBeGreaterThanOrEqual(38);
  expect(app.layout("Allow once")?.clipped).toBe(false);
  expect(app.layout("message")?.clipped).toBe(false);
  expect(app.layout("composer")!.y + app.layout("composer")!.height).toBeLessThanOrEqual(
    app.layout("terminal-panel")!.y,
  );
  await app.press("Deny with a note…");
  expect(app.shows("terminal-panel")).toBe(false);
  expect(app.layout("denial-note")?.clipped).toBe(false);
  await app.press("Cancel");
  expect(app.shows("terminal-panel")).toBe(true);
});

test("workspace: changes return only with edits or an explicit request", async () => {
  const app = await workspace();
  await app.press("Toggle files");
  await app.press("New file");
  await app.type("dialog-input", "local.txt");
  await app.press("confirm");
  await app.press("Close panel");
  expect(app.shows("changes")).toBe(true);
  await app.setViewport(800, 600);
  expect(app.shows("changes")).toBe(false);
  await app.setViewport(1280, 760);
  expect(app.shows("changes")).toBe(true);
  await app.press("Chat controls");
  await app.press("Toggle files");
  await app.press("Close panel");
  expect(app.shows("changes")).toBe(false);
});

test("workspace: a drag starts at the visible divider and does not overwrite the wide size on resize", async () => {
  const app = await workspace();
  await app.press("Toggle files");
  await app.press("file-README.md");
  await app.press("Toggle terminal");
  await app.setViewport(800, 600);
  await app.drag("resize-left", { x: 20 });
  expect(app.layout("right-panel")?.width).toBe(306);
  await app.drag("resize-top", { y: -20 });
  expect(app.layout("terminal-panel")?.height).toBe(186);
  await app.setViewport(780, 520);
  await app.setViewport(1280, 760);
  expect(app.layout("terminal-panel")?.height).toBe(186);
  expect(app.layout("right-panel")?.width).toBe(306);
});

test("project groups and navigation keep drafts with their chats", async () => {
  const app = await workspace();
  await app.type("message", "先检查路径");
  await app.press("project-holt");
  expect(app.shows("Review 未提交的改动")).toBe(false);
  await app.press("project-holt");
  await app.press("Review 未提交的改动");
  expect(app.value("message")).toBe("");
  await app.type("message", "second draft");
  await app.press("Back");
  expect(app.value("message")).toBe("先检查路径");
  await app.press("Forward");
  expect(app.value("message")).toBe("second draft");
});

test("new chats let you pick an agent, submit and stop the local preview", async () => {
  const app = await workspace();
  await app.press("new-chat");
  await app.press("choose-holt");
  expect(app.shows("transcript")).toBe(false);
  expect(app.layout("pill")?.height).toBe(124);
  expect(app.enabled("send")).toBe(false);
  await app.press("Model");
  await app.press("Kimi K3.2");
  expect(app.shows("Reasoning")).toBe(true);
  await app.keyboard.press("escape");
  await app.type("message", "项目入口在哪儿？");
  await app.submit("message");
  expect(app.value("message")).toBe("");
  expect(app.shows("Stop")).toBe(true);
  await app.press("send");
  expect(app.shows("Stop")).toBe(false);
  expect(app.shows("项目入口在哪儿？")).toBe(true);
  expect(app.layout("pill")?.height).toBe(49);
});

test("a missing Codex executable fails visibly without sending a simulated reply", async () => {
  const app = await workspace();
  await app.press("Settings");
  await app.press("settings-Providers");
  await app.press("Configure Codex");
  await app.clear("provider-command");
  await app.type("provider-command", "relative/codex");
  await app.press("Save");
  await app.press("Close settings");
  await app.press("Filter projects");
  await app.press("New project…");
  await app.type("folder-search", localFolder);
  await app.press("Add project");
  await app.waitFor("Read only");
  await app.press("Permissions");
  expect(app.shows("Full access")).toBe(false);
  await app.press("Confirm changes");
  expect(app.shows("Confirm changes")).toBe(true);
  expect(app.shows("Attach files")).toBe(false);
  await app.type("message", "offline check");
  await app.submit("message");
  await app.waitUntil(() => !app.shows("Stop"));
  expect(app.texts().some((text) => text.includes("absolute path"))).toBe(true);
  expect(app.texts().some((text) => text.includes("模拟回复"))).toBe(false);
  await app.press("Settings");
  await app.press("settings-Providers");
  expect(app.shows("Connection failed")).toBe(true);
  await app.press("Configure Codex");
  await app.clear("provider-command");
  await app.type("provider-command", "codex");
  await app.press("Save");
  expect(app.shows("Not checked")).toBe(true);
  await app.press("Close settings");
  await app.type("message", "still editable");
  expect(app.value("message")).toBe("still editable");
});
test("tool details expand inline and disappear when closed", async () => {
  const app = await workspace();
  await app.press("Ran 2 commands");
  expect(app.shows("Copy")).toBe(true);
  await app.press("Ran 2 commands");
  expect(app.shows("Copy")).toBe(false);
});

test("the project picker starts a chat from keyboard search", async () => {
  const app = await workspace();
  await app.keyboard.press("mod+n");
  await app.type("search", "kav");
  expect(app.shows("choose-holt")).toBe(false);
  await app.submit("search");
  expect(app.shows("search")).toBe(false);
  expect(app.shows("Project")).toBe(true);
  await app.press("Model");
  await app.press("Kimi K3.2 Flash");
  await app.keyboard.press("escape");
  await app.type("message", "查看应用入口");
  await app.press("send");
  await app.press("Chat controls");
  expect(app.shows("Kavo · main")).toBe(true);
  await app.press("Back");
  await app.press("Chat controls");
  expect(app.shows("holt · main")).toBe(true);
  await app.wait(1800);
  await app.press("Forward");
  expect(app.shows("Stop")).toBe(false);
  expect(app.texts().some((text) => text.includes("模拟回复"))).toBe(true);
});

test("pickers: new chat keeps search in place, clears misses and opens a project by path", async () => {
  const app = await workspace();
  await app.setViewport(800, 600);
  await app.type("message", "keep this draft");
  await app.keyboard.press("mod+n");
  const top = app.layout("search")!.y;
  await app.type("search", "kavx");
  expect(app.shows("No projects match.")).toBe(true);
  expect(app.layout("search")!.y).toBe(top);
  await app.submit("search");
  expect(app.value("search")).toBe("kavx");
  await app.press("Clear search");
  expect(app.value("search")).toBe("");
  expect(app.shows("choose-holt")).toBe(true);
  await app.type("search", "workbench/kav");
  expect(app.layout("search")!.y).toBe(top);
  expect(app.shows("choose-holt")).toBe(false);
  expect(app.shows("choose-Kavo")).toBe(true);
  await app.submit("search");
  expect(app.shows("Project")).toBe(true);
  expect(app.shows("~/workbench/Kavo")).toBe(true);
  await app.press("Back");
  expect(app.value("message")).toBe("keep this draft");
});

test("pickers: a filter miss never opens the folder picker on Return", async () => {
  const app = await workspace();
  await app.type("message", "preserve");
  await app.press("Filter projects");
  await app.type("Search projects…", "kavx");
  await app.submit("Search projects…");
  expect(app.shows("folder-search")).toBe(false);
  expect(app.shows("No projects match.")).toBe(true);
  expect(app.value("Search projects…")).toBe("kavx");
  await app.press("Clear search");
  await app.type("Search projects…", "/api");
  await app.submit("Search projects…");
  expect(app.shows("project-api")).toBe(true);
  expect(app.shows("project-holt")).toBe(false);
  expect(app.value("message")).toBe("preserve");
});

test("pickers: the draft project can be inspected and switched without losing text", async () => {
  const app = await workspace();
  await app.press("new-chat");
  await app.press("choose-holt");
  await app.type("message", "unsent");
  await app.press("Project");
  await app.type("Search projects…", "kavx");
  expect(app.shows("No projects match.")).toBe(true);
  await app.submit("Search projects…");
  expect(app.shows("Search projects…")).toBe(true);
  await app.press("Clear search");
  await app.type("Search projects…", "/kav");
  expect(app.shows("~/workbench/Kavo")).toBe(true);
  await app.submit("Search projects…");
  expect(app.shows("Search projects…")).toBe(false);
  expect(app.shows("~/workbench/Kavo")).toBe(true);
  expect(app.value("message")).toBe("unsent");
});

function folderWorkspace() {
  const tree: Record<string, string[]> = {
    "~": [],
    "/": ["bin", "sample"],
    "/bin": [],
    "/sample": ["bin", "sbin"],
    "/sample/bin": [],
    "/sample/sbin": [],
  };
  return open("./WorkspacePreview.tsx", {
    platform: "macos",
    width: 1512,
    height: 949,
    clock: {},
    modules: {
      "kavo-native": {
        "Projects.folders": (path: string) =>
          tree[path] ? { path, entries: tree[path] } : { path, entries: [], errorKind: "notFound" },
      },
    },
  });
}

test("pickers: a folder prefix previews the exact add target and follows the cursor", async () => {
  const app = await folderWorkspace();
  await app.press("Filter projects");
  await app.press("New project…");
  await app.type("folder-search", "/sample");
  await app.submit("folder-search");
  await app.waitFor("bin");
  const top = app.layout("folder-search")!.y;
  await app.type("folder-search", "bi");
  expect(app.shows("/sample/bin")).toBe(true);
  await app.keyboard.press("down");
  expect(app.shows("/sample/sbin")).toBe(true);
  expect(app.layout("folder-search")!.y).toBe(top);
  await app.press("Clear search");
  expect(app.shows("/sample/sbin")).toBe(false);
  await app.keyboard.press("escape");
  expect(app.shows("project-sample")).toBe(false);
});

test("pickers: failed folder navigation keeps the query editable in the last valid directory", async () => {
  const app = await folderWorkspace();
  await switchToChinese(app);
  await app.press("Filter projects");
  await app.press("新建项目…");
  await app.type("folder-search", "/sample");
  await app.submit("folder-search");
  await app.waitFor("bin");
  await app.type("folder-search", "kavo-missing");
  await app.submit("folder-search");
  await app.waitFor("找不到此文件夹，请检查路径。");
  expect(app.value("folder-search")).toBe("kavo-missing");
  expect(app.shows("project-kavo-missing")).toBe(false);
  await app.press("Clear search");
  expect(app.shows("找不到此文件夹，请检查路径。")).toBe(false);
  expect(app.shows("bin")).toBe(true);
  await app.keyboard.press("mod+enter");
  await app.waitFor("project-sample");
});

test("pickers: model search keeps the compact choices and the draft separate", async () => {
  const app = await workspace();
  await app.setViewport(800, 600);
  await app.press("new-chat");
  await app.press("choose-Kavo");
  await app.press("Model");
  await app.press("Kimi K3.2 Flash");
  expect(app.layout("Max")!.y + app.layout("Max")!.height).toBeLessThanOrEqual(
    app.layout("Model")!.y,
  );
  await app.press("Medium");
  await app.type("Search models…", "kavx");
  expect(app.shows("No models found")).toBe(true);
  expect(app.shows("Reasoning")).toBe(false);
  await app.submit("Search models…");
  expect(app.shows("Load Codex models")).toBe(false);
  await app.press("Clear search");
  expect(app.shows("Reasoning")).toBe(true);
  await app.submit("Search models…");
  expect(app.shows("Load Codex models")).toBe(false);
  await app.keyboard.press("escape");
  expect(app.shows("Medium")).toBe(true);
  expect(app.value("message")).toBe("");
});

test("pickers: renamed projects remain searchable by path and keep their literal names", async () => {
  const app = await workspace();
  await app.rightClick("project-Kavo");
  await app.press("Rename…");
  await app.clear("dialog-input");
  await app.type("dialog-input", "Home");
  await app.press("confirm");
  await app.press("Settings");
  await app.press("Interface language");
  await app.press("简体中文");
  await app.press("Close settings");
  await app.press("new-chat");
  await app.type("search", "/Kavo");
  expect(app.shows("choose-Home")).toBe(true);
  expect(app.shows("主目录")).toBe(false);
  await app.submit("search");
  expect(app.shows("~/workbench/Kavo")).toBe(true);
  await app.press("Project");
  await app.type("Search projects…", "home");
  expect(app.shows("主目录")).toBe(false);
  expect(app.shows("Home")).toBe(true);
});

test("pickers: reselecting the same project keeps its branch and checkout", async () => {
  const app = await workspace();
  await app.press("new-chat");
  await app.press("choose-Kavo");
  await app.press("Model");
  await app.press("Kimi K3.2 Flash");
  await app.keyboard.press("escape");
  await app.press("Checkout");
  await app.press("New worktree");
  await app.press("Branch");
  await app.press("develop");
  await app.press("Project");
  await app.submit("Search projects…");
  expect(app.shows("develop")).toBe(true);
  expect(app.shows("New worktree")).toBe(true);
  await app.press("Project");
  await app.type("Search projects…", "/holt");
  await app.submit("Search projects…");
  expect(app.shows("main")).toBe(true);
  expect(app.shows("Current checkout")).toBe(true);
});

test("pickers: preview branch creation shows the source, rejects duplicates and keeps the draft", async () => {
  const app = await chineseWorkspace();
  await app.type("message", "先不要发送");
  await app.press("Branch");
  await app.type("Search refs…", "feature/kavo");
  expect(app.shows("没有匹配的分支或标签。")).toBe(true);
  await app.submit("Search refs…");
  expect(app.shows("branch-name")).toBe(false);
  await app.press("新建分支…");
  expect(app.shows("基于分支")).toBe(true);
  expect(app.shows("仅预览")).toBe(true);
  expect(app.value("branch-name")).toBe("feature/kavo");
  await app.clear("branch-name");
  await app.type("branch-name", "main");
  await app.submit("branch-name");
  expect(app.shows("请输入有效且未使用的分支名。")).toBe(true);
  await app.keyboard.press("escape");
  expect(app.value("Search refs…")).toBe("feature/kavo");
  await app.keyboard.press("escape");
  expect(app.value("message")).toBe("先不要发送");
});

test("long drafts grow the composer and shrink again when cleared", async () => {
  const app = await workspace();
  await app.type("message", "检查这个项目的文件结构和现有测试。".repeat(4));
  expect(app.layout("pill")?.height).toBeGreaterThanOrEqual(124);
  await app.clear("message");
  expect(app.layout("pill")?.height).toBe(49);
});

test("mode and attachment names stay with a draft", async () => {
  const app = await workspace();
  await app.press("Permissions");
  await app.press("Auto review");
  await app.dropFiles("conversation", ["file:///tmp/App.tsx"]);
  expect(app.shows("App.tsx")).toBe(true);
  await app.press("Back");
  expect(app.shows("App.tsx")).toBe(false);
  expect(app.shows("Full access")).toBe(true);
  await app.press("Forward");
  expect(app.shows("Auto review")).toBe(true);
  await app.press("App.tsx");
  expect(app.layout("pill")?.height).toBe(49);
});

test("right-click can rename, pin, archive and restore the current chat", async () => {
  const app = await workspace();
  const title = "排查模型列表返回 404 的问题";
  await app.rightClick(title);
  await app.press("Rename...");
  await app.clear("dialog-input");
  await app.type("dialog-input", "API fixes");
  await app.submit("dialog-input");
  expect(app.shows("API fixes")).toBe(true);
  await app.hover("API fixes");
  await app.press("Session menu API fixes");
  await app.press("Pin");
  await app.rightClick("API fixes");
  expect(app.shows("Unpin")).toBe(true);
  await app.press("Archive");
  await app.press("confirm");
  expect(app.shows("API fixes")).toBe(false);
  await app.press("Settings");
  await app.press("settings-Archived sessions");
  await app.press("Unarchive");
  expect(app.shows("Nothing archived")).toBe(true);
  await app.press("Close settings");
  await app.press("API fixes");
  expect(app.shows("transcript")).toBe(true);
});
test("re-adding a hidden folder restores its name and draft", async () => {
  const app = await folderWorkspace();
  await app.press("Filter projects");
  await app.press("New project…");
  await app.type("folder-search", "/sample");
  await app.submit("folder-search");
  await app.waitFor("bin");
  expect(app.shows("folder-search")).toBe(true);
  await app.keyboard.press("mod+enter");
  expect(app.shows("project-sample")).toBe(true);
  await app.rightClick("project-sample");
  await app.press("Rename…");
  await app.clear("dialog-input");
  await app.type("dialog-input", "sandbox-ui");
  await app.press("confirm");
  expect(app.shows("project-sandbox-ui")).toBe(true);
  await app.type("message", "keep this draft");
  await app.hover("project-sandbox-ui");
  await app.press("Project menu sandbox-ui");
  await app.press("Hide project…");
  await app.press("confirm");
  expect(app.shows("project-sandbox-ui")).toBe(false);
  expect(app.shows("project-holt")).toBe(true);
  await app.press("Filter projects");
  await app.press("New project…");
  await app.type("folder-search", "/sample");
  await app.press("Add project");
  await app.waitFor("project-sandbox-ui");
  expect(app.shows("project-sample")).toBe(false);
  expect(app.value("message")).toBe("keep this draft");
});
test("hidden projects keep their chats, drafts and routines out of bulk actions", async () => {
  const app = await workspace();
  const title = "排查模型列表返回 404 的问题";
  await app.type("message", "unsent");
  await app.press("More actions");
  await app.press("Scheduled");
  await app.press("New routine");
  await app.type("routine-name", "Daily check");
  await app.type("routine-prompt", "Check");
  await app.press("Create");
  await app.keyboard.press("escape");
  await app.rightClick("project-holt");
  await app.press("Hide project…");
  expect(app.texts().some((s) => s.includes("7 sessions"))).toBe(true);
  await app.press("confirm");
  expect(app.shows(title)).toBe(false);
  expect(app.shows("Review 未提交的改动")).toBe(false);
  await app.press("More actions");
  await app.press("Chat manager");
  await app.press("Select all sessions");
  expect(app.shows("Delete 7 records")).toBe(true);
  await app.keyboard.press("escape");
  await app.keyboard.press("escape");
  await app.press("Filter projects");
  await app.press("restore-holt");
  expect(app.shows(title)).toBe(true);
  expect(app.shows("Review 未提交的改动")).toBe(true);
  expect(app.value("message")).toBe("unsent");
  await app.press("More actions");
  await app.press("Scheduled");
  expect(app.shows("Daily check")).toBe(true);
});
test("a background approval prevents hiding its project", async () => {
  const app = await workspace();
  await app.press("Permissions");
  await app.press("Confirm changes");
  await app.type("message", "preview");
  await app.submit("message");
  await app.press("搭建 NSH 主窗口");
  await app.rightClick("project-holt");
  await app.press("Hide project…");
  expect(app.shows("confirm")).toBe(false);
  expect(app.shows("Stop active sessions before hiding this project.")).toBe(true);
  await app.press("Back");
  expect(app.shows("Run this command?")).toBe(true);
});
test("view options regroup the sidebar while preserving drafts", async () => {
  const app = await workspace();
  await app.type("message", "unfinished");
  await app.press("Sort chats");
  await app.press("Timeline");
  expect(app.shows("Today")).toBe(true);
  await app.press("Sort chats");
  await app.press("Attention");
  expect(app.shows("Idle")).toBe(true);
  await app.press("Sort chats");
  await app.press("Project");
  expect(app.value("message")).toBe("unfinished");
});
test("settings pages, provider preferences and local MCP form", async () => {
  const app = await workspace();
  await app.keyboard.press("mod+,");
  await app.press("switch-Custom title style");
  expect(app.shows("Restore default")).toBe(true);
  await app.press("settings-Providers");
  for (const logo of ["kimi", "codex", "claude", "antigravity", "opencode"]) {
    expect(app.shows("provider-logo-" + logo)).toBe(true);
  }
  expect(app.shows("Preview only")).toBe(true);
  expect(app.shows("Not checked")).toBe(true);
  expect(app.shows("Connected")).toBe(false);
  await app.press("Default agent");
  await app.press("Codex");
  await app.press("settings-Appearance");
  await app.press("Blue");
  await app.press("settings-Shortcuts");
  expect(app.shows("Restore defaults")).toBe(true);
  await app.press("settings-Skills");
  await app.press("code-review");
  expect(app.shows("Mode Auto")).toBe(true);
  await app.press("settings-MCP Servers");
  await app.press("Add manually");
  await app.type("server-name", "demo");
  await app.type("server-command", "preview");
  await app.press("Save");
  expect(app.shows("demo")).toBe(true);
  await app.press("Remove demo");
  await app.press("confirm");
  expect(app.shows("No servers configured.")).toBe(true);
  await app.press("Close settings");
  await app.press("new-chat");
  await app.press("choose-holt");
  expect(app.shows("Codex")).toBe(true);
  expect(app.shows("Read only")).toBe(true);
});
test("model traits, checkout and refs belong to the selected session", async () => {
  const app = await workspace();
  await app.press("new-chat");
  await app.press("choose-holt");
  await app.press("Model");
  await app.press("Kimi K3.2 Flash");
  await app.keyboard.press("escape");
  await app.press("Checkout");
  await app.press("New worktree");
  await app.press("Model");
  await app.press("High");
  expect(app.shows("Reasoning")).toBe(true);
  await app.keyboard.press("escape");
  await app.press("Branch");
  await app.press("Create branch…");
  await app.type("branch-name", "feature/ui");
  await app.submit("branch-name");
  await app.type("message", "build ui");
  await app.press("send");
  await app.press("Chat controls");
  expect(app.shows("holt · feature/ui")).toBe(true);
  expect(app.shows("Worktree")).toBe(true);
  await app.press("Back");
  await app.press("Chat controls");
  expect(app.shows("holt · main")).toBe(true);
});
test("file completion, approval, and queued messages", async () => {
  const app = await workspace();
  await app.type("message", "@models");
  await app.press("src/api/models.ts");
  await app.press("Permissions");
  await app.press("Confirm changes");
  await app.type("message", "test files");
  await app.submit("message");
  expect(app.shows("Run this command?")).toBe(true);
  await app.type("message", "try again");
  await app.submit("message");
  expect(app.shows("Edit queued message")).toBe(true);
  await app.press("Allow once");
  await app.wait(1900);
  expect(app.shows("Deny")).toBe(true);
  await app.press("Deny");
  await app.wait(1600);
  expect(app.shows("Permission denied. No changes were made.")).toBe(true);
});
test("file, terminal and changes panels can be reopened independently", async () => {
  const app = await workspace();
  await app.press("Toggle files");
  expect(app.shows("Preview · in memory only")).toBe(true);
  await app.press("file-README.md");
  await app.press("Add to Chat");
  await app.press("Preview");
  expect(app.shows("Development")).toBe(true);
  await app.press("Add panel");
  await app.press("Git");
  await app.press("Diff mode");
  await app.press("Latest turn");
  expect(app.shows("src/api/models.ts")).toBe(true);
  await app.press("Toggle terminal");
  await app.press("New terminal");
  await app.type("terminal-command", "pwd");
  await app.submit("terminal-command");
  expect(app.shows("~/workbench/holt")).toBe(true);
  await app.press("Review 未提交的改动");
  expect(app.shows("terminal-panel")).toBe(false);
  await app.press("Back");
  expect(app.shows("Terminal 2")).toBe(true);
  await app.press("Close terminal");
  await app.press("Close panel");
  expect(app.shows("changes")).toBe(false);
  await app.press("Chat controls");
  expect(app.shows("changes")).toBe(true);
});
test("scheduled routines have editable local state and run into a new chat", async () => {
  const app = await workspace();
  await app.press("More actions");
  await app.press("Scheduled");
  expect(app.shows("Preview only · no automatic runs")).toBe(true);
  await app.press("New routine");
  await app.type("routine-name", "Morning");
  await app.type("routine-prompt", "Read the repo");
  await app.press("Create");
  expect(app.shows("Morning")).toBe(true);
  await app.press("Routine actions");
  await app.press("Pause");
  expect(app.shows("holt · Paused")).toBe(true);
  await app.press("Run now");
  expect(app.shows("Read the repo")).toBe(true);
});

test("Usage matches the desktop layout and keeps day details inside the chart", async () => {
  const app = await workspace();
  await app.press("More actions");
  await app.press("Usage");
  expect(app.shows("Sample data")).toBe(true);
  expect(app.shows("55 chats · last 30 days")).toBe(true);
  expect(app.shows("1.6B")).toBe(true);
  expect(app.shows("97.2%")).toBe(true);
  expect(app.layout("usage-hero")?.width).toBe(912);
  expect(app.layout("usage-metrics")?.height).toBe(80);
  const chart = app.layout("usage-chart")!;
  expect(chart.height).toBe(260);
  expect(chart.width).toBe(876);
  const grid = app.layout("usage-heatmap-grid")!;
  expect(grid.x).toBe(chart.x);
  expect(grid.width).toBe(chart.width);
  expect(grid.height).toBeGreaterThanOrEqual(109);
  expect(app.layout("usage-breakdown-table")!.y).toBeGreaterThan(grid.y + grid.height);
  expect(app.shows("kimi-coding/k3.1-pro")).toBe(true);
  expect(app.shows("862.2M")).toBe(true);
  await app.hover("usage-day-10");
  expect(app.shows("Dec 7")).toBe(true);
  expect(app.shows("215.2M")).toBe(true);
  await app.hover("usage-day-29");
  expect(app.shows("No usage")).toBe(true);
  const readout = app.layout("usage-day-readout")!;
  expect(readout.x + readout.width).toBeLessThanOrEqual(chart.x + chart.width);
  await app.hover("usage-heat-52-5");
  await app.wait(550);
  expect(app.shows("usage-day-readout")).toBe(false);
  expect(app.shows("0 tokens on Dec 25, 2026")).toBe(true);
});

test("Usage ranges update the chart and breakdown while keeping activity annual", async () => {
  const app = await workspace();
  await app.press("More actions");
  await app.press("Usage");
  await app.press("7d");
  await app.waitFor("5 chats · last 7 days");
  expect(app.shows("104.4M")).toBe(true);
  expect(app.shows("usage-day-7")).toBe(false);
  expect(app.shows("usage-heat-0-6")).toBe(true);
  expect(app.shows("MODEL")).toBe(true);
  await app.press("By project");
  expect(app.shows("PROJECT")).toBe(true);
  expect(app.shows("76.7M")).toBe(true);
  await app.press("90d");
  await app.waitFor("usage-day-89");
  await app.hover("30d");
  await app.press("Refresh usage stats");
  await app.wait(300);
  expect(app.shows("usage-day-89")).toBe(true);
  expect(app.shows("usage-heat-52-6")).toBe(true);
  expect(app.shows("PROJECT")).toBe(true);
  await app.press("By model");
  expect(app.shows("MODEL")).toBe(true);
  await app.setViewport(800, 640);
  await app.scroll("usage-page", 600);
  expect(app.layout("usage-heatmap-grid")?.width).toBeLessThan(450);
  expect(app.layout("usage-breakdown-row-3")?.clipped).toBe(false);
  await app.press("Back");
  expect(app.shows("transcript")).toBe(true);
});
test("Escape dismisses the manager dialog, selection and search page in order", async () => {
  const app = await workspace();
  await app.press("More actions");
  for (const key of ["down", "down", "enter"]) await app.keyboard.press(key);
  await app.press("Select all sessions");
  await app.press("Delete 14 records");
  await app.keyboard.press("escape");
  expect(app.shows("Clear selection")).toBe(true);
  expect(app.shows("confirm")).toBe(false);
  await app.keyboard.press("escape");
  expect(app.shows("Clear selection")).toBe(false);
  await app.type("Search sessions", "404");
  await app.keyboard.press("escape");
  expect(app.shows("message")).toBe(true);
});
test("search clears bulk selection even for empty results and keyboard deletion", async () => {
  const app = await workspace();
  await app.press("More actions");
  await app.press("Chat manager");
  await app.press("Select all sessions");
  await app.type("Search sessions", "404");
  expect(app.shows("Clear selection")).toBe(false);
  await app.keyboard.press("mod+backspace");
  expect(app.shows("confirm")).toBe(false);
  await app.clear("Search sessions");
  await app.press("Select all sessions");
  await app.type("Search sessions", "no-matches-483");
  expect(app.shows("Nothing matches")).toBe(true);
  expect(app.shows("Clear selection")).toBe(false);
  await app.clear("Search sessions");
  expect(app.shows("Clear selection")).toBe(false);
});
test("Chinese delete confirmation names the visible session and limits deletion to local history", async () => {
  const app = await workspace();
  await app.press("Settings");
  await app.press("Interface language");
  await app.press("简体中文");
  await app.press("Close settings");
  await app.press("More actions");
  await app.press("会话管理器");
  await app.press("Select all sessions");
  expect(app.shows("删除 14 条记录")).toBe(true);
  await app.type("Search sessions", "404");
  expect(app.shows("删除 14 条记录")).toBe(false);
  await app.press("Select all sessions");
  await app.press("删除 1 条记录");
  expect(app.shows("删除 1 条本地会话记录？")).toBe(true);
  expect(app.texts().some((s) => s.includes("项目文件和 CLI 历史会保留"))).toBe(true);
  await app.keyboard.press("escape");
  expect(app.shows("已选 1 条")).toBe(true);
});
test("chat manager search and bulk actions", async () => {
  const app = await workspace();
  await app.press("More actions");
  await app.press("Chat manager");
  await app.type("Search sessions", "404");
  await app.press("Select all sessions");
  await app.press("Archive");
  await app.press("confirm");
  await app.press("Archived");
  await app.press("Select all sessions");
  await app.press("Delete 1 record");
  expect(
    app.texts().some((s) => s.includes("排查模型列表返回 404 的问题") && s.includes("holt")),
  ).toBe(true);
  await app.press("confirm");
  expect(app.shows("Nothing matches")).toBe(true);
  await app.press("All");
  await app.clear("Search sessions");
  await app.press("Select all sessions");
  expect(app.shows("Delete 13 records")).toBe(true);
});

test("rewinding a user turn restores the question as a draft", async () => {
  const app = await workspace();
  await app.press("Review 未提交的改动");
  await app.hover("message-0");
  await app.press("Rewind to this message");
  await app.press("confirm");
  expect(app.value("message")).toBe("Review 未提交的改动");
});
test("sidebar divider follows a drag and remains bounded", async () => {
  const app = await workspace();
  await app.drag("resize-right", { x: 42 });
  expect(app.layout("sidebar")?.width).toBe(309);
  await app.drag("resize-right", { x: 170 });
  expect(app.layout("sidebar")?.width).toBe(400);
});
test("branch and permissions can be opened in a narrow split view", async () => {
  const app = await workspace();
  await app.setViewport(800, 600);
  await app.press("Toggle files");
  await app.press("file-README.md");
  expect(app.layout("pill")?.width).toBeGreaterThanOrEqual(280);
  expect(app.shows("Preview · no execution")).toBe(true);
  expect(app.shows("Full access")).toBe(false);
  await app.press("Permissions");
  await app.press("Auto review");
  await app.press("Branch");
  await app.press("develop");
  await app.press("Branch");
  expect(app.shows("develop")).toBe(true);
});
test("preview identity survives resizing and never follows a real CLI selection", async () => {
  const app = await workspace();
  await app.press("Review 未提交的改动");
  await app.press("Toggle files");
  await app.press("file-README.md");
  await app.press("Toggle terminal");
  await app.setViewport(800, 600);
  expect(app.shows("Preview · no execution")).toBe(true);
  expect(app.shows("Simulation")).toBe(true);
  await app.press("New session");
  await app.press("choose-holt");
  expect(app.shows("Preview · no execution")).toBe(false);
  expect(app.shows("Read only")).toBe(true);
  await app.press("Model");
  await app.press("Kimi K3.2 Flash");
  await app.keyboard.press("escape");
  expect(app.shows("Preview · no execution")).toBe(true);
});

test("nested menus and confirmation dialogs dismiss without changing a chat", async () => {
  const app = await workspace();
  const name = "Review 未提交的改动";
  await app.rightClick(name);
  await app.hover("Copy");
  expect(app.shows("Copy as Markdown")).toBe(true);
  await app.press("Copy");
  expect(app.shows("Copy as Markdown")).toBe(true);
  await app.keyboard.press("escape");
  expect(app.shows("Delete...")).toBe(false);
  await app.rightClick(name);
  await app.press("Delete...");
  await app.press("Cancel");
  expect(app.shows(name)).toBe(true);
  await app.press("Model");
  await app.press("Configure provider");
  expect(app.shows("Default agent")).toBe(true);
  await app.keyboard.press("escape");
  expect(app.shows("Close settings")).toBe(false);
});
test("a new shortcut is active after closing Settings", async () => {
  const app = await workspace();
  await app.press("Settings");
  await app.press("settings-Shortcuts");
  await app.press("Shortcut Toggle left sidebar");
  expect(app.shows("record-shortcut")).toBe(true);
  await app.keyboard.press("mod+k");
  expect(app.shows("record-shortcut")).toBe(false);
  await app.press("Close settings");
  await app.keyboard.press("mod+k");
  expect(app.shows("sidebar")).toBe(false);
  await app.keyboard.press("mod+b");
  expect(app.shows("sidebar")).toBe(false);
});
test("switching language and appearance preserves the active conversation", async () => {
  const app = await workspace();
  await app.type("message", "保留草稿");
  await app.press("Settings");
  await app.press("settings-Appearance");
  await app.press("Light");
  await app.press("settings-General");
  await app.press("Interface language");
  await app.press("简体中文");
  expect(app.shows("自动会话标题")).toBe(true);
  await app.press("Close settings");
  expect(app.value("message")).toBe("保留草稿");
});

test("theme import stays inside the appearance dialog", async () => {
  const app = await workspace();
  await app.press("Settings");
  await app.press("settings-Appearance");
  await app.press("Add theme");
  await app.type("theme-name", "Night");
  await app.type("theme-background", "#101215");
  await app.press("Import selected");
  expect(app.shows("Night")).toBe(true);
  await app.press("Close settings");
  expect(app.shows("composer")).toBe(true);
});
test("new files, changes and restore stay in the preview", async () => {
  const app = await workspace();
  await app.press("Toggle files");
  await app.press("New file");
  await app.type("dialog-input", "demo.ts");
  await app.press("confirm");
  await app.press("Add panel");
  await app.press("Git");
  expect(app.shows("Restore demo.ts")).toBe(true);
  await app.press("Restore demo.ts");
  await app.press("confirm");
  expect(app.shows("No uncommitted changes")).toBe(true);
});

test("session shortcuts follow the filtered sidebar", async () => {
  const app = await workspace();
  await app.press("Filter projects");
  await app.press("Kavo");
  await app.keyboard.press("mod+1");
  await app.press("Chat controls");
  expect(app.shows("Kavo · main")).toBe(true);
  await app.type("message", "draft");
  await app.keyboard.press("ctrl+tab");
  expect(app.value("message")).toBe("");
  await app.keyboard.press("ctrl+shift+tab");
  expect(app.value("message")).toBe("draft");
});
test("permission prompts and queued messages do not cross sessions", async () => {
  const app = await workspace();
  await app.press("Permissions");
  await app.press("Confirm changes");
  await app.type("message", "hold");
  await app.submit("message");
  await app.press("Review 未提交的改动");
  expect(app.shows("Run this command?")).toBe(false);
  await app.press("Back");
  expect(app.shows("Run this command?")).toBe(true);
});

test("each Codex approval requires an explicit choice and accepts only one submission", async () => {
  const app = await open("./ApprovalFlow.tsx", {
    platform: "macos",
    width: 800,
    height: 600,
    clock: {},
  });
  await app.keyboard.press("enter");
  expect(app.shows("No decisions")).toBe(true);
  await app.keyboard.press("up");
  await app.keyboard.press("enter");
  expect(app.shows("text:first:deny")).toBe(true);
  expect(app.shows("Submitting decision…")).toBe(true);
  expect(app.enabled("Allow once")).toBe(false);
  await app.keyboard.press("enter");
  await app.wait(510);
  expect(app.shows("second")).toBe(true);
  await app.keyboard.press("enter");
  expect(app.shows("text:first:deny")).toBe(true);
  await app.keyboard.press("1");
  expect(app.shows("text:first:deny")).toBe(true);
  await app.keyboard.press("enter");
  expect(app.shows("text:first:deny,second:allow")).toBe(true);
  await app.wait(510);
  expect(app.shows("approval-bar")).toBe(false);
});

test("Escape cancels only the topmost routine dialog", async () => {
  const app = await workspace();
  await app.press("More actions");
  await app.press("Scheduled");
  await app.press("New routine");
  await app.keyboard.press("escape");
  expect(app.shows("No routines yet")).toBe(true);
  expect(app.shows("routine-name")).toBe(false);
});

test("project filtering navigates from the selected row and prioritizes prefix matches", async () => {
  const app = await workspace();
  await app.press("Filter projects");
  await app.keyboard.press("down");
  await app.submit("Search projects…");
  expect(app.shows("project-Kavo")).toBe(false);
  expect(app.shows("project-holt")).toBe(true);
  await app.press("Filter projects");
  await app.keyboard.press("ctrl+p");
  await app.submit("Search projects…");
  expect(app.shows("project-Kavo")).toBe(true);
  await app.press("Filter projects");
  await app.type("Search projects…", "a");
  await app.submit("Search projects…");
  expect(app.shows("project-api")).toBe(true);
  expect(app.shows("project-Kavo")).toBe(false);
});
test("the session menu owns the keyboard without sending or switching the current chat", async () => {
  const app = await workspace();
  const title = "Review 未提交的改动";
  await app.type("message", "still here");
  await app.rightClick(title);
  for (const key of ["down", "down", "down", "down", "right"]) await app.keyboard.press(key);
  expect(app.shows("Copy deep link")).toBe(true);
  for (const key of ["left", "up", "up", "enter"]) await app.keyboard.press(key);
  expect(app.value("dialog-input")).toBe(title);
  await app.keyboard.press("escape");
  expect(app.shows("dialog-input")).toBe(false);
  expect(app.value("message")).toBe("still here");
});
test("branch creation cancels one level at a time and preserves the search", async () => {
  const app = await workspace();
  await app.press("Branch");
  await app.type("Search refs…", "fea");
  await app.press("Create branch…");
  expect(app.value("branch-name")).toBe("fea");
  await app.keyboard.press("escape");
  expect(app.value("Search refs…")).toBe("fea");
  await app.keyboard.press("escape");
  expect(app.shows("Search refs…")).toBe(false);
});
test("the folder picker completes a name before entering and adding the open folder", async () => {
  const app = await folderWorkspace();
  await app.press("Filter projects");
  await app.press("New project…");
  await app.press("Locations");
  await app.waitFor("sample");
  await app.type("folder-search", "sample");
  await app.keyboard.press("right");
  await app.waitFor("bin");
  await app.type("folder-search", "bi");
  await app.keyboard.press("tab");
  expect(app.value("folder-search")).toBe("bin");
  await app.clear("folder-search");
  await app.keyboard.press("left");
  await app.waitFor("sample");
  await app.type("folder-search", "sample");
  await app.submit("folder-search");
  await app.waitFor("bin");
  await app.keyboard.press("mod+enter");
  expect(app.shows("project-sample")).toBe(true);
  expect(app.shows("/sample")).toBe(true);
});
test("model and reasoning changes share the same popup until dismissed", async () => {
  const app = await workspace();
  await app.type("message", "hold");
  await app.press("Model");
  await app.keyboard.press("down");
  await app.submit("Search models…");
  expect(app.shows("Reasoning")).toBe(true);
  await app.press("Medium");
  await app.keyboard.press("escape");
  expect(app.shows("Reasoning")).toBe(false);
  expect(app.shows("Kimi K3.2")).toBe(true);
  expect(app.shows("Medium")).toBe(true);
  expect(app.value("message")).toBe("hold");
});
test("permission and view options wrap and activate without leaking Enter to the draft", async () => {
  const app = await workspace();
  await app.type("message", "draft");
  await app.press("Permissions");
  await app.keyboard.press("down");
  await app.keyboard.press("enter");
  expect(app.shows("Confirm changes")).toBe(true);
  await app.press("Sort chats");
  await app.keyboard.press("down");
  await app.keyboard.press("enter");
  expect(app.shows("Today")).toBe(true);
  expect(app.value("message")).toBe("draft");
});

function contrast(a: string, b: string) {
  const luminance = (color: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(color.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

test("transcript: inline paths and commands stay legible on both themes without closing details", async () => {
  const app = await workspace();
  await app.press("Ran 2 commands");
  function verify() {
    const command = app.spanStyle("text:bun test models.test.ts");
    const path = app.spanStyle("text:v1/v1/models");
    const body = app.spanStyle("text:已经复现");
    expect(body.fontSize).toBe(14);
    expect(body.lineHeight).toBe(22);
    expect(path.fontFamily).toBe("Geist Mono");
    expect(command.fontFamily).toBe(path.fontFamily);
    expect(command.lineHeight).toBe(18);
    expect(command.color).toBe(path.color);
    expect(
      contrast(command.color, app.viewStyle("tool-block")!.backgroundColor!),
    ).toBeGreaterThanOrEqual(4.5);
    expect(contrast(path.color, path.backgroundColor!)).toBeGreaterThanOrEqual(4.5);
    return command.color;
  }
  const dark = verify();
  await app.press("Settings");
  await app.press("settings-Appearance");
  await app.press("Light");
  await app.press("settings-General");
  await app.press("Interface language");
  await app.press("简体中文");
  await app.press("Close settings");
  expect(app.shows("已执行 2 条命令")).toBe(true);
  expect(verify() !== dark).toBe(true);
});

test("transcript: request paths align and hover leaves room for copy in a narrow split", async () => {
  const app = await workspace();
  await app.press("Toggle files");
  await app.press("Add panel");
  await app.press("Diff");
  await app.setViewport(800, 600);
  const path = app.layout("route-/proxy/v1/models")!;
  expect(path.x).toBe(app.layout("route-/v1/models")!.x);
  expect(path.height).toBe(22);
  expect(path.clipped).toBe(false);
  await app.hover("route-/proxy/v1/models");
  expect(app.layout("route-/proxy/v1/models")).toEqual(path);
  expect(app.layout("Copy message")!.x).toBeGreaterThanOrEqual(path.x + path.width);
});

const toolFlow = () =>
  open("./ToolFlow.tsx", {
    platform: "macos",
    width: 680,
    height: 560,
    clock: {},
  });

test("tool records: pending, allowed, streamed and confirmed are distinct and expansion survives", async () => {
  const app = await toolFlow();
  expect(app.shows("等待审批 · 修改 2 个文件")).toBe(true);
  expect(app.shows("已修改 2 个文件")).toBe(false);
  expect(
    contrast(app.spanStyle("id:tool-edit >> text:等待审批").color, "#ffffff"),
  ).toBeGreaterThanOrEqual(4.5);
  await app.press("tool-edit");
  await app.press("allow");
  expect(app.shows("已允许本次操作 · 执行中")).toBe(true);
  expect(app.shows("成功")).toBe(false);
  await app.press("stream");
  expect(app.shows("checking paths")).toBe(true);
  await app.press("finish");
  expect(app.shows("已修改 2 个文件")).toBe(true);
  expect(app.shows("checking paths")).toBe(true);
  expect(app.shows("成功")).toBe(true);
  expect(app.shows("执行中…")).toBe(false);
  await app.press("late");
  expect(app.shows("已修改 2 个文件")).toBe(true);
  expect(app.shows("成功")).toBe(true);
});

test("tool records: nonzero exits reopen a completed group and remain visible in its summary", async () => {
  const app = await toolFlow();
  await app.press("allow");
  await app.press("finish");
  expect(app.shows("tool-edit")).toBe(false);
  await app.press("fail");
  expect(app.shows("退出码 1")).toBe(true);
  expect(app.shows("已修改 2 个文件 · 1 次失败")).toBe(true);
  expect(contrast(app.spanStyle("text:退出码 1").color, "#ffffff")).toBeGreaterThanOrEqual(4.5);
  await app.press("已修改 2 个文件 · 1 次失败");
  expect(app.shows("tool-edit")).toBe(false);
  expect(app.shows("已修改 2 个文件 · 1 次失败")).toBe(true);
});

test("tool records: an unconfirmed write still needs verification when collapsed", async () => {
  const app = await toolFlow();
  await app.press("allow");
  await app.press("已允许本次操作 · 执行中");
  await app.press("disconnect");
  expect(app.shows("写入结果未知，请核对文件")).toBe(true);
  expect(app.shows("已修改 2 个文件")).toBe(false);
  await app.press("写入结果未知，请核对文件");
  expect(app.shows("执行状态未知")).toBe(true);
});

test("tool records: a completed turn cannot confirm an unknown patch result", async () => {
  const app = await toolFlow();
  await app.press("allow");
  await app.press("unknown");
  const warning = "写入结果未知，请核对文件";
  expect(app.shows(warning)).toBe(true);
  expect(app.shows("执行状态未知")).toBe(true);
  await app.press("tool-edit");
  expect(app.texts().some((text) => text.includes("update src/api/models.ts"))).toBe(true);
  expect(app.shows("已修改 2 个文件")).toBe(false);
  expect(app.shows("成功")).toBe(false);
  await app.press(warning);
  expect(app.shows("tool-edit")).toBe(false);
  expect(app.shows(warning)).toBe(true);
  expect(app.shows("已修改 2 个文件")).toBe(false);
});

test("tool records: denial and interruption never become successful writes", async () => {
  const denied = await toolFlow();
  await denied.press("deny");
  await denied.press("disconnect");
  expect(denied.shows("⊘ 已拒绝")).toBe(true);
  expect(denied.shows("已修改 2 个文件")).toBe(false);
  const stopped = await toolFlow();
  await stopped.press("allow");
  await stopped.press("stop");
  expect(stopped.shows("⊘ 已中断")).toBe(true);
  expect(stopped.shows("已允许本次操作 · 执行中")).toBe(false);
});

test("tool records: long output reports the visible limit and new replies respect scroll position", async () => {
  const app = await toolFlow();
  await app.press("allow");
  await app.press("tool-edit");
  await app.press("long");
  expect(app.shows("输出已截断")).toBe(true);
  const output = (n: number) => Array.from({ length: n }, (_, i) => "line-" + (i + 1)).join("\n");
  expect(app.texts()).toContain(output(24));
  expect(app.texts().some((t) => t.endsWith("line-24"))).toBe(true);
  await app.press("展开更多 · 376");
  expect(app.texts()).toContain(output(400));
  expect(app.texts().some((t) => t.endsWith("line-400"))).toBe(true);
  await app.scroll("transcript", -650);
  const y = app.layout("message-0")!.y;
  await app.press("append");
  await app.wait(80);
  expect(app.layout("message-0")!.y).toBe(y);
});

test("Git diff: replacement stays in context with line signs, blank lines and theme-aware wrapping", async () => {
  const app = await workspace();
  await app.press("Toggle files");
  await app.press("Add panel");
  await app.press("Diff");
  const view = "diff-src/api/models.ts";
  const lines = app.texts();
  const start = lines.indexOf("export async function models(base: string) {");
  expect(lines.slice(start + 1, start + 4)).toEqual([
    '  const url = endpoint(base) + "/v1/models";',
    '  const url = endpoint(base) + "/models";',
    "  return (await fetch(url)).json();",
  ]);
  expect(lines.includes("+") && lines.includes("−")).toBe(true);
  expect(lines.includes("+1") && lines.includes("−1")).toBe(true);
  expect(lines.includes("+6")).toBe(true);
  const wide = app.layout(view)!;
  expect(wide.height).toBe(7 * 20);
  const dark = app.viewStyle(view)!.backgroundColor!;
  await app.press("Settings");
  await app.press("settings-Appearance");
  await app.press("Light");
  await app.press("Close settings");
  const light = app.viewStyle(view)!.backgroundColor!;
  expect(contrast(dark, light)).toBeGreaterThan(4.5);
  expect(contrast(app.spanStyle("text:+1").color, light)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(app.spanStyle("text:−1").color, light)).toBeGreaterThanOrEqual(4.5);
  await app.setViewport(800, 600);
  expect(app.layout(view)!.height).toBeGreaterThan(wide.height);
  expect(app.layout(view)!.width).toBeLessThan(wide.width);
});

test("Git diff: history count and fold actions follow the visible files", async () => {
  const app = await workspace();
  await app.press("Toggle files");
  await app.press("Add panel");
  await app.press("Diff");
  await app.press("src/api/models.ts");
  expect(app.shows("diff-src/api/models.ts")).toBe(false);
  expect(app.shows("diff-tests/models.test.ts")).toBe(true);
  await app.press("Diff mode");
  await app.press("History");
  await app.press("Commit");
  await app.press("Add regression tests");
  expect(app.shows("1 changed file")).toBe(true);
  await app.press("Fold files");
  expect(app.shows("diff-tests/models.test.ts")).toBe(false);
  await app.press("Expand files");
  expect(app.shows("diff-tests/models.test.ts")).toBe(true);
});

async function chineseWorkspace() {
  const app = await workspace();
  await switchToChinese(app);
  return app;
}

async function switchToChinese(app: Awaited<ReturnType<typeof workspace>>) {
  await app.press("Settings");
  await app.press("Interface language");
  await app.press("简体中文");
  await app.press("Close settings");
}

test("Settings: language, preview and new chat scope are distinct in a narrow window", async () => {
  const app = await workspace();
  await app.setViewport(800, 600);
  await app.type("message", "keep this draft");
  await app.press("Settings");
  expect(app.shows("Applies immediately in this window.")).toBe(true);
  expect(app.shows("Preview only. No system notifications are sent.")).toBe(true);
  const toggle = app.layout("switch-Custom title style")!;
  expect(toggle.height).toBeGreaterThanOrEqual(28);
  await app.press("switch-Custom title style");
  expect(app.layout("switch-Custom title style")).toEqual(toggle);
  expect(app.shows("Restore default")).toBe(true);
  await app.press("settings-Providers");
  expect(app.shows("Only affects new chats. Existing chats keep their agent.")).toBe(true);
  expect(app.shows("Codex uses your CLI account. New Codex chats start in read-only mode.")).toBe(
    true,
  );
  await app.press("Default agent");
  await app.press("Kimi Code");
  await app.press("Close settings");
  expect(app.value("message")).toBe("keep this draft");
  await app.press("new-chat");
  await app.press("choose-holt");
  expect(app.value("message")).toBe("");
  expect(app.shows("Preview · no execution")).toBe(true);
  await app.press("Back");
  expect(app.value("message")).toBe("keep this draft");
});

test("Settings: theme names are reserved and removing the active custom theme restores Kavo", async () => {
  const app = await workspace();
  await app.press("Settings");
  await app.press("settings-Appearance");
  expect(app.shows("Kavo Dark")).toBe(true);
  expect(app.shows("Kavo Light")).toBe(true);
  await app.press("Light");
  await app.press("Add theme");
  await app.type("theme-name", "Kavo Light");
  await app.type("theme-background", "#f8fafc");
  await app.press("Import selected");
  expect(app.shows("Name conflict")).toBe(true);
  await app.clear("theme-name");
  await app.type("theme-name", "Daylight");
  await app.press("Import selected");
  expect(app.shows("id:Light theme >> text:Daylight")).toBe(true);
  expect(app.shows("Kavo Dark")).toBe(true);
  await app.press("Remove");
  expect(app.shows("Kavo Light")).toBe(true);
  expect(app.shows("Daylight")).toBe(false);
});

test("Settings: Chinese theme library, skills and transport details preserve literal names", async () => {
  const app = await chineseWorkspace();
  await app.press("设置");
  await app.press("settings-Appearance");
  expect(app.shows("主题库")).toBe(true);
  expect(app.shows("添加主题")).toBe(true);
  expect(app.shows("Theme library")).toBe(false);
  await app.press("Add theme");
  await app.type("theme-name", "Search");
  await app.type("theme-background", "#121212");
  await app.press("Import selected");
  expect(app.shows("id:Dark theme >> text:Search")).toBe(true);
  await app.press("settings-Skills");
  expect(app.shows("已启用 8 / 8 项")).toBe(true);
  await app.press("code-review");
  expect(app.shows("模式 自动")).toBe(true);
  await app.press("Mode code-review");
  await app.press("已禁用");
  expect(app.shows("已启用 7 / 8 项")).toBe(true);
  await app.press("settings-Providers");
  await app.press("Configure Codex");
  expect(app.shows("传输方式")).toBe(true);
  expect(app.shows("App Server")).toBe(true);
  expect(app.value("provider-command")).toBe("codex");
});

test("Usage: Chinese dates and 365-day activity stay independent of the selected period", async () => {
  const app = await chineseWorkspace();
  await app.press("More actions");
  await app.press("用量");
  expect(app.shows("示例数据")).toBe(true);
  expect(app.shows("11月27日 – 12月26日")).toBe(true);
  await app.hover("usage-day-10");
  expect(app.shows("12月7日")).toBe(true);
  const metrics = app.layout("usage-metrics");
  await app.press("7 天");
  expect(app.shows("usage-day-readout")).toBe(false);
  expect(app.shows("12月20日 – 12月26日")).toBe(true);
  expect(app.shows("5 个会话 · 最近 7 天")).toBe(true);
  expect(app.layout("usage-metrics")).toEqual(metrics);
  await app.press("90 天");
  expect(app.shows("9月28日 – 12月26日")).toBe(true);
  expect(app.shows("最近 90 天")).toBe(true);
  expect(app.shows("过去 365 天")).toBe(true);
  expect(app.shows("2025年12月27日 – 2026年12月26日")).toBe(true);
  await app.hover("usage-heat-52-5");
  await app.wait(550);
  expect(app.shows("2026年12月25日 · 0 个 token")).toBe(true);
});

test("Usage: month and day labels stay separated inside both chart widths", async () => {
  const app = await workspace();
  await app.press("More actions");
  await app.press("Usage");
  for (const width of [1512, 800]) {
    await app.setViewport(width, 800);
    const chart = app.layout("usage-chart")!;
    function checkLabels(prefix: string, start: number, end: number) {
      let right = chart.x - 1,
        count = 0;
      for (let index = start; index <= end; index++) {
        const label = app.layout(prefix + index);
        if (!label) continue;
        expect(label.x).toBeGreaterThan(right);
        right = label.x + label.width;
        expect(right).toBeLessThanOrEqual(chart.x + chart.width);
        count++;
      }
      return count;
    }
    expect(checkLabels("usage-month-", 1, 12)).toBe(12);
    expect(app.texts().filter((s) => s === "Dec").length).toBe(1);
    for (const days of [7, 30, 90]) {
      await app.press(days + "d");
      expect(checkLabels("usage-tick-", 0, days - 1)).toBeGreaterThanOrEqual(5);
      expect(app.shows("usage-tick-" + (days - 1))).toBe(true);
    }
  }
});

test("Usage: sample source and range controls remain visible over the scrolled breakdown", async () => {
  const app = await workspace();
  await app.setViewport(800, 600);
  await app.press("More actions");
  await app.press("Usage");
  const source = app.layout("Sample data")!;
  await app.scroll("usage-page", 650);
  expect(app.layout("Sample data")).toEqual(source);
  expect(app.layout("usage-breakdown-row-3")!.clipped).toBe(false);
  await app.press("By project");
  await app.press("7d");
  expect(app.shows("PROJECT")).toBe(true);
  expect(app.shows("76.7M")).toBe(true);
  expect(app.shows("Last 7 days")).toBe(true);
  expect(app.shows("Last 365 days")).toBe(true);
});

test("Scheduled: a single empty state leads to a localized manual routine and back", async () => {
  const app = await chineseWorkspace();
  await app.press("More actions");
  await app.press("定时任务");
  expect(app.shows("仅预览 · 不会自动运行")).toBe(true);
  expect(app.shows("暂无定时任务")).toBe(false);
  expect(app.texts().filter((s) => s === "新建定时任务").length).toBe(1);
  await app.press("新建定时任务");
  await app.type("routine-name", "Daily check");
  await app.type("routine-prompt", "Read the repo");
  await app.press("创建");
  expect(app.shows("1 个定时任务")).toBe(true);
  expect(app.shows("holt · 每天 09:00")).toBe(true);
  await app.press("Routine actions");
  await app.press("暂停");
  expect(app.shows("holt · 已暂停")).toBe(true);
  await app.press("Routine actions");
  await app.press("删除");
  expect(app.shows("删除定时任务「Daily check」？")).toBe(true);
  await app.press("confirm");
  expect(app.shows("还没有定时任务")).toBe(true);
  expect(app.shows("Daily check")).toBe(false);
});

test("Chat manager: Chinese bulk archive names the count and recovery location", async () => {
  const app = await chineseWorkspace();
  await app.press("More actions");
  await app.press("会话管理器");
  await app.press("Select all sessions");
  await app.press("归档");
  expect(app.shows("归档 14 个会话？")).toBe(true);
  expect(app.texts().some((s) => s.includes("设置 → 已归档会话"))).toBe(true);
  await app.keyboard.press("escape");
  expect(app.shows("已选 14 条")).toBe(true);
});

test("File panel: narrow tabs show the file once and reveal the full path on hover", async () => {
  const app = await workspace();
  await app.setViewport(800, 600);
  await app.press("Toggle files");
  await app.press("New file");
  const file = "src/nested/example.ts";
  await app.type("dialog-input", file);
  await app.press("confirm");
  expect(app.shows("src/nested/")).toBe(true);
  expect(app.texts().filter((s) => s === "example.ts").length).toBe(1);
  await app.hover("panel-tab-" + file);
  await app.wait(650);
  expect(app.shows(file)).toBe(true);
});

test("queue resume preserves the next draft and its separate attachments", async () => {
  const app = await workspace();
  await app.press("Permissions");
  await app.press("Confirm changes");
  await app.type("message", "first");
  await app.submit("message");
  await app.type("message", "queued");
  await app.submit("message");
  await app.press("Allow once");
  await app.press("send");
  await app.type("message", "@models");
  await app.press("src/api/models.ts");
  await app.type("message", "separate draft");
  await app.press("Resume the message queue");
  expect(app.value("message")).toBe("separate draft");
  expect(app.shows("queued")).toBe(true);
  expect(app.shows("src/api/models.ts")).toBe(true);
  expect(app.texts().some((t) => t.includes("@src/api/models.ts") && t.includes("queued"))).toBe(false);
});

test("drafts remain reachable after Back and a different new chat", async () => {
  const app = await workspace();
  await app.press("new-chat");
  await app.press("choose-Kavo");
  await app.type("message", "draft text");
  await app.press("Back");
  await app.press("new-chat");
  await app.press("choose-holt");
  expect(app.value("message")).toBe("");
  await app.press("draft text");
  expect(app.value("message")).toBe("draft text");
  expect(app.shows("Kavo")).toBe(true);
});

test("project identity keeps an All projects folder separate from the global filter", async () => {
  const app = await workspace();
  await app.rightClick("project-Kavo");
  await app.press("Rename…");
  await app.clear("dialog-input");
  await app.type("dialog-input", "All projects");
  await app.press("confirm");
  await app.press("Filter projects");
  await app.type("Search projects…", "All projects");
  await app.submit("Search projects…");
  expect(app.shows("project-All projects")).toBe(true);
  expect(app.shows("project-holt")).toBe(false);
  await app.press("More actions");
  await app.press("Chat manager");
  await app.press("Manager project");
  await app.press("All projects · ~/workbench/Kavo");
  await app.keyboard.press("mod+a");
  expect(app.shows("2 selected")).toBe(true);
  expect(app.shows("Review 未提交的改动")).toBe(false);
});

async function configureCli(app: Awaited<ReturnType<typeof workspace>>, command: string) {
  await app.press("Settings");
  await app.press("settings-Providers");
  await app.press("Configure Codex");
  await app.clear("provider-command");
  await app.type("provider-command", command);
  expect(app.value("provider-command")).toBe(command);
  await app.press("Save");
  await app.press("Close settings");
}

test("project identity requires checking an example path before a lookup or send", async () => {
  const app = await workspace();
  await configureCli(app, "invalid/test-cli");
  await app.press("new-chat");
  await app.press("choose-Kavo");
  await app.type("message", "keep draft");
  await app.submit("message");
  expect(app.shows("Confirm project folder")).toBe(true);
  expect(app.texts().some((s) => s.includes("~/workbench/Kavo"))).toBe(true);
  await app.press("Cancel");
  expect(app.value("message")).toBe("keep draft");
  await app.press("Model");
  await app.press("Load Codex models");
  expect(app.shows("Confirm project folder")).toBe(true);
  await app.press("confirm");
  expect(app.value("message")).toBe("keep draft");
  expect(app.shows("Stop")).toBe(false);
});

const root = decodeURIComponent(new URL("..", import.meta.url).pathname);
const localFolder = root + "tests";
const peer = localFolder + "/app-server.sh";
const probe = localFolder + "/no-launch.sh";
async function addFolder(app: Awaited<ReturnType<typeof workspace>>, folder: string) {
  await app.press("Filter projects");
  await app.press("New project…");
  await app.type("folder-search", folder);
  await app.press("Add project");
  await app.waitFor("Read only");
}

test("Codex source changes discard the previous model list and selection", async () => {
  const app = await workspace();
  await configureCli(app, peer);
  await addFolder(app, localFolder);
  await app.press("Model");
  await app.press("Load Codex models");
  await app.waitFor("only-here");
  await app.press("only-here");
  await app.keyboard.press("escape");
  await app.press("Project");
  await app.press("Kavo");
  await app.press("Model");
  expect(app.shows("only-here")).toBe(false);
  expect(app.shows("Load Codex models")).toBe(true);
  await app.keyboard.press("escape");
  await app.press("Project");
  await app.press("tests");
  await app.press("Model");
  await app.press("Load Codex models");
  await app.waitFor("only-here");
  await app.keyboard.press("escape");
  await configureCli(app, "invalid/new-cli");
  await app.press("Model");
  expect(app.shows("only-here")).toBe(false);
});

async function localChat() {
  const app = await workspace();
  await configureCli(app, peer);
  await addFolder(app, localFolder);
  return app;
}

test("Codex final messages reject late deltas and permit item reuse next turn", async () => {
  const app = await localChat();
  for (const n of [3, 4]) {
    await app.type("message", "message " + n);
    await app.submit("message");
    await app.waitUntil(() => !app.shows("Stop"));
    expect(app.shows("final" + n)).toBe(true);
    expect(app.shows("final" + n + "tail")).toBe(false);
  }
  expect(app.shows("final3")).toBe(true);
});

for (const when of ["drop-before-id", "drop-after-id"]) {
  test("Codex disconnect requires review before another send: " + when, async () => {
    const app = await localChat();
    await app.type("message", when);
    await app.submit("message");
    await app.waitUntil(() => !app.shows("Stop"));
    expect(app.shows("Review previous turn")).toBe(true);
    expect(app.value("message")).toBe("");
    expect(app.shows(when)).toBe(true);
    await app.type("message", "send-two");
    await app.submit("message");
    expect(app.enabled("send")).toBe(false);
    expect(app.value("message")).toBe("send-two");
    expect(app.shows("final3")).toBe(false);
    await app.press("Review previous turn");
    expect(app.texts().some((s) => s.includes("Thread a") && s.includes("/tests"))).toBe(true);
    await app.press("Cancel");
    expect(app.enabled("send")).toBe(false);
    await app.press("Review previous turn");
    await app.press("confirm");
    expect(app.value("message")).toBe("send-two");
    expect(app.shows("Stop")).toBe(false);
    await app.submit("message");
    await app.waitFor("final3");
  });
}

test("Codex confirmed failure does not require unknown-result review", async () => {
  const app = await localChat();
  await app.type("message", "fail-turn");
  await app.submit("message");
  await app.waitFor("failed normally");
  expect(app.shows("Review previous turn")).toBe(false);
  await app.type("message", "new turn");
  await app.submit("message");
  await app.waitFor("final3");
});

test("Codex output reports native truncation after the command completes", async () => {
  const app = await localChat();
  await app.type("message", "output-flood");
  await app.submit("message");
  await app.waitFor("final3");
  await app.press("tool-c");
  expect(app.shows("Output truncated")).toBe(true);
});

test("Codex source ignores a slower project lookup after switching folders", async () => {
  const app = await open("./WorkspacePreview.tsx", { platform: "macos", width: 1512, height: 949 });
  await configureCli(app, peer);
  await addFolder(app, root + "ext");
  await addFolder(app, localFolder);
  await app.waitFor("project-tests");
  await app.press("Model");
  await app.press("Load Codex models");
  await app.keyboard.press("escape");
  await app.press("Project");
  await app.press("ext");
  await app.press("Model");
  await app.press("Load Codex models");
  await app.waitFor("other-folder");
  await app.wait(350);
  expect(app.shows("only-here")).toBe(false);
  expect(app.shows("other-folder")).toBe(true);
});

test("Codex connection follows the latest event after manual sidebar reordering", async () => {
  const app = await localChat();
  await app.type("message", "first");
  await app.submit("message");
  await app.waitFor("final3");
  await app.press("new-chat");
  await app.press("choose-tests");
  await app.type("message", "drop-after-id");
  await app.submit("message");
  await app.waitFor("Review previous turn");
  await app.press("Sort chats");
  await app.press("Manual");
  await app.drag("drag-drop-after-id", { y: 40 });
  expect(app.layout("drag-first")!.y).toBeLessThan(app.layout("drag-drop-after-id")!.y);
  await app.press("Settings");
  await app.press("settings-Providers");
  expect(app.shows("Disconnected")).toBe(true);
});

test("Codex bound thread keeps its CLI when provider preferences change", async () => {
  const app = await localChat();
  await app.type("message", "first");
  await app.submit("message");
  await app.waitFor("final3");
  await configureCli(app, "invalid/new-cli");
  await app.press("Model");
  await app.press("Load Codex models");
  await app.waitFor("only-here");
  await app.keyboard.press("escape");
  await app.type("message", "second");
  await app.submit("message");
  await app.waitFor("final4");
});

test("project identity separates same-basename folders and the No project choice", async () => {
  const app = await folderWorkspace();
  await addFolder(app, "/bin");
  await app.waitFor("project-bin");
  await addFolder(app, "/sample/bin");
  await app.waitFor("project-bin (2)");
  await app.type("message", "second path");
  await app.rightClick("project-bin (2)");
  await app.press("Rename…");
  await app.clear("dialog-input");
  await app.type("dialog-input", "No project");
  await app.press("confirm");
  await app.press("Project");
  await app.press("No project · /sample/bin");
  expect(app.shows("/sample/bin")).toBe(true);
  await app.press("Project");
  await app.press("No project");
  expect(app.shows("/sample/bin")).toBe(false);
  expect(app.value("message")).toBe("second path");
  await app.press("Project");
  await app.press("bin");
  expect(app.shows("/bin")).toBe(true);
});

test("Codex disconnect before dispatch and an explicit rejection leave no uncertain turn", async () => {
  const app = await workspace();
  await configureCli(app, peer);
  await addFolder(app, root + "ext");
  await app.type("message", "never dispatched");
  await app.submit("message");
  await app.waitFor("Codex disconnected");
  expect(app.shows("Review previous turn")).toBe(false);
  await addFolder(app, localFolder);
  await app.waitFor("project-tests");
  await app.type("message", "reject-turn");
  await app.submit("message");
  await app.waitFor("turn/start: rejected turn");
  expect(app.shows("Review previous turn")).toBe(false);
});

test("pickers: an invalid path is not a missing folder even with misleading text", async () => {
  const app = await workspace();
  await app.press("Filter projects");
  await app.press("New project…");
  const invalid = "/Project folder not found:" + "x".repeat(300);
  await app.type("folder-search", invalid);
  await app.submit("folder-search");
  await app.waitFor("Cannot open this folder. Check access and try again.");
  expect(app.value("folder-search")).toBe(invalid);
});

test("Codex stop stays disabled while waiting for confirmation", async () => {
  const app = await open("./ApprovalFlow.tsx", {
    platform: "macos",
    width: 800,
    height: 600,
  });
  expect(app.shows("Confirm changes")).toBe(true);
  await app.press("Stop");
  expect(app.shows("approval-bar")).toBe(false);
  expect(app.enabled("send")).toBe(false);
});

test("Scheduled: a Codex draft requires an explicit preview model", async () => {
  const app = await workspace();
  await configureCli(app, probe);
  await addFolder(app, localFolder);
  await app.press("More actions");
  await app.press("Scheduled");
  await app.press("New routine");
  await app.type("routine-name", "Demo");
  await app.type("routine-prompt", "Preview only");
  expect(app.shows("Choose a preview model")).toBe(true);
  expect(app.enabled("Create")).toBe(false);
  await app.keyboard.press("mod+enter");
  expect(app.shows("routine-name")).toBe(true);
  await app.press("Routine model");
  await app.press("GPT-5 Mini");
  await app.press("Create");
  await app.press("Run now");
  await app.wait(2500);
  expect(app.shows("Preview · no execution")).toBe(true);
  expect(app.texts().some((s) => s.includes("GPT-5 Mini 的模拟回复"))).toBe(true);
});

test("Scheduled: an unavailable model reopens the original routine without running it", async () => {
  const app = await workspace();
  await app.press("More actions");
  await app.press("Scheduled");
  await app.press("New routine");
  await app.type("routine-name", "Daily");
  await app.type("routine-prompt", "Only on the chosen model");
  await app.press("Create");
  await app.press("Settings");
  await app.press("settings-Providers");
  await app.press("Configure Kimi Code");
  await app.press("switch-Kimi K3.2 Flash");
  await app.press("Save");
  await app.press("Close settings");
  await app.press("Run now");
  expect(app.shows("Choose a preview model")).toBe(true);
  expect(app.value("routine-prompt")).toBe("Only on the chosen model");
  expect(app.enabled("Save")).toBe(false);
  expect(app.shows("Open run")).toBe(false);
  await app.press("Routine model");
  expect(app.shows("Kimi K3.2 Flash")).toBe(false);
  await app.press("Kimi K3.2");
  await app.press("Save");
  await app.press("Run now");
  await app.wait(2500);
  expect(app.texts().some((s) => s.includes("Kimi K3.2 的模拟回复"))).toBe(true);
});

test("preview sends, timer continuation and manual queue resume stay local", async () => {
  const app = await workspace();
  await configureCli(app, probe);
  await addFolder(app, localFolder);
  await app.press("Model");
  await app.press("Kimi K3.2");
  await app.keyboard.press("escape");
  for (const text of ["one", "two", "three"]) {
    await app.type("message", text);
    await app.submit("message");
  }
  await app.wait(1800);
  expect(app.shows("two")).toBe(true);
  await app.press("send");
  await app.press("Resume the message queue");
  await app.wait(2000);
  expect(app.shows("three")).toBe(true);
  expect(app.texts().filter((s) => s.includes("模拟回复")).length).toBeGreaterThanOrEqual(2);
});

test("Codex approval keeps the pending request through a language change", async () => {
  const app = await localChat();
  await app.press("Permissions");
  await app.press("Confirm changes");
  await app.type("message", "ask-before-completing");
  await app.submit("message");
  await app.waitFor("Run this command?");
  await switchToChinese(app);
  expect(app.shows("运行此命令？")).toBe(true);
  await app.keyboard.press("up");
  await app.keyboard.press("enter");
  await app.waitFor("final3");
  expect(app.shows("approval-bar")).toBe(false);
  await app.press("设置");
  await app.press("settings-Providers");
  expect(app.shows("上次连接成功")).toBe(true);
});
