import { expect, open, test } from "nsh/test";
import type { RecordRow, Snapshot } from "../components/workspace/contracts";

function example(): Snapshot {
  const projects = ["Atlas", "Beacon", "Canvas"].map((name) => ({
    name, id: name, path: "/work/" + name, identity: "dir-" + name,
  }));
  function row(id: string, title: string, project = projects[0]): RecordRow {
    return {
      id, title, projectId: project.id, identity: project.identity, updated: 42,
      draft: { id: "draft-" + id, revision: 1, harness: "codex", text: "", files: [],
        settings: { model: "", effort: "", mode: "confirm" } },
      turns: [], bindings: [], activeBindingId: null, needsReview: false,
    };
  }
  const active = row("api", "整理接口文档");
  active.draft.text = "再检查一下分页参数";
  active.draft.settings.mode = "autoEdit";
  active.activeBindingId = "binding";
  active.bindings = [{ id: "binding", harness: "codex", command: "codex", threadId: "old-thread", confirmedModel: "model" }];
  active.turns = [{
    key: "first", bindingId: "binding", turnId: "turn", status: "completed", confirmedModel: "model",
    request: active.draft.settings, consumed: { ...active.draft, text: "整理一下接口文档。" },
    items: [
      { id: "u", nativeId: "", kind: "user", text: "整理一下接口文档。" },
      { id: "r", nativeId: "reply", kind: "reply", text: "已整理接口列表，补充了请求参数和响应示例。" },
    ],
  }];
  return {
    revision: 1, projects, current: active.id,
    sessions: [active, row("theme", "调整深色主题"), row("search", "优化搜索结果"),
      row("login", "改进登录流程", projects[1]), row("events", "新增事件统计", projects[1])],
    preferences: { left: true, right: false, leftWidth: 254, rightWidth: 344, command: "codex", favorites: [] },
  };
}

async function workspace(snapshot = example()) {
  const writes: Snapshot[] = [];
  const validated: string[] = [];
  const catalogs: string[][] = [];
  let fail = false;
  const app = await open("../App.tsx", {
    platform: "macos", width: 1090, height: 710, reducedMotion: true, clock: {},
    modules: {
      "kavo-native": {
        "LocalStore.load": () => JSON.stringify({ snapshot, receipts: [] }),
        "LocalStore.save": (json: string) => {
          if (fail) throw new Error("store.readOnly");
          writes.push(JSON.parse(json));
        },
        "LocalStore.select": () => {},
        "Projects.validate": (path: string) => { validated.push(path); },
        "CodexModels.cached": () => "",
        "OpenCodeModels.cached": () => "",
        "OpenCodeModels.list": (path: string, _command: string, identity: string, binding: string) => {
          catalogs.push([path, identity, binding]);
          return "[]";
        },
      },
    },
  });
  await app.waitFor("session-api");
  const top = (id: string) => app.layout("session-" + id)!.y;
  return { app, top, validated, catalogs, saved: () => writes.at(-1) ?? snapshot, fail: () => { fail = true; } };
}

test("session move: OpenCode requires explicit consent before starting in the destination", async () => {
  const snapshot = example();
  const row = snapshot.sessions[0];
  row.draft.harness = row.turns[0].consumed.harness = row.bindings[0].harness = "opencode";
  row.bindings[0].command = "opencode";
  const { app, catalogs, saved } = await workspace(snapshot);
  await app.drag("session-api", "project-/work/Beacon");
  await app.waitFor("move-opencode");
  expect(app.accessibility("confirm-move")?.disabled).toBe(true);
  await app.keyboard.press("enter");
  expect(saved().sessions[0].bindings[0].threadId).toBe("old-thread");
  await app.press("move-opencode");
  await app.press("confirm-move");
  await app.waitFor("move-project-search", { state: "gone" });
  const moved = saved().sessions.find((s) => s.id === "api")!;
  expect(moved.bindings[0].threadId).toBe("");
  expect(moved.opencodeRetained).toBe(1);
  await app.press("Settings");
  await app.press("settings-Providers");
  await app.press("provider-expand-opencode");
  await app.press("opencode-refresh");
  await app.waitUntil(() => !!catalogs.length);
  expect(catalogs).toEqual([["/work/Beacon", "dir-Beacon", ""]]);
});

test("session move: an OpenCode transition does not reset the native Codex thread or rewind markers", async () => {
  const snapshot = example();
  const row = snapshot.sessions[0];
  row.bindings.push({ id: "other", harness: "opencode", command: "opencode", threadId: "oc1", confirmedModel: "basic" });
  const { app, saved } = await workspace(snapshot);
  await app.drag("session-api", "project-/work/Beacon");
  await app.waitFor("move-opencode");
  await app.press("move-opencode");
  await app.press("confirm-move");
  await app.waitFor("move-project-search", { state: "gone" });
  const moved = saved().sessions.find((s) => s.id === "api")!;
  expect(moved.bindings.find((b) => b.id === "binding")).toEqual(row.bindings[0]);
  expect(moved.bindings.find((b) => b.id === "other")?.threadId).toBe("");
  expect(moved.retained).toBeUndefined();
  expect(moved.opencodeRetained).toBe(1);
});

test("session move: reorder both ways, cancel and reopen without selecting the dragged row", async () => {
  const { app, top, saved, validated } = await workspace();
  await app.dragAndHold("session-search", { y: top("api") - top("search") - 6 });
  expect(app.shows("session-insert-before-api")).toBe(true);
  await app.drop();
  await app.waitUntil(() => top("search") < top("api"));
  await app.drag("session-search", { y: top("theme") - top("search") + 6 });
  await app.waitUntil(() => top("search") > top("theme"));
  await app.drag("session-theme", "session-api");
  await app.waitUntil(() => top("theme") < top("api"));
  await app.dragAndHold("session-theme", "session-login");
  await app.keyboard.press("escape");
  await app.drop();
  expect(app.shows("move-project-search")).toBe(false);
  expect(saved().sessions.map((c) => c.id)).toEqual(["theme", "api", "search", "login", "events"]);
  expect(saved().current).toBe("api");
  expect(validated).toEqual([]);
  const reopened = await workspace(saved());
  expect(reopened.top("theme") < reopened.top("api")).toBe(true);
  expect(reopened.app.value("message")).toBe("再检查一下分页参数");
});

test("session move: cross-project drop keeps its insertion point, draft and history on reopen", async () => {
  const { app, top, saved, validated } = await workspace();
  await app.drag("session-api", { y: top("login") - top("api") + 6 });
  await app.waitFor("move-project-search");
  expect(saved().sessions[0].projectId).toBe("Atlas");
  expect(app.shows("放在「改进登录流程」之后")).toBe(true);
  await app.hover("move-to-Canvas");
  expect(app.shows("放在「改进登录流程」之后")).toBe(true);
  await app.keyboard.press("enter");
  await app.waitUntil(() => top("api") > top("login"));
  expect(top("api") < top("events")).toBe(true);
  expect(validated).toEqual(["/work/Beacon"]);
  const row = saved().sessions.find((s) => s.id === "api")!;
  expect(row.projectId).toBe("Beacon");
  expect(row.identity).toBe("dir-Beacon");
  expect(row.bindings).toEqual(example().sessions[0].bindings);
  expect(row.retained).toBeUndefined();
  expect(row.draft.settings.mode).toBe("confirm");
  expect(row.turns).toEqual(example().sessions[0].turns);
  expect(app.value("message")).toBe("再检查一下分页参数");
  const reopened = await workspace(saved());
  expect(reopened.top("api") > reopened.top("login")).toBe(true);
  expect(reopened.app.shows("已整理接口列表，补充了请求参数和响应示例。")).toBe(true);
});

test("session move: collapsed and empty projects accept drops, cancel makes no change", async () => {
  const { app, saved } = await workspace();
  await app.press("project-/work/Beacon");
  await app.drag("session-theme", "project-/work/Beacon");
  await app.waitFor("move-project-search");
  await app.keyboard.press("escape");
  expect(saved().sessions[1].projectId).toBe("Atlas");
  await app.drag("session-theme", "project-/work/Beacon");
  await app.press("confirm-move");
  await app.waitFor("session-login");
  expect(saved().sessions.find((s) => s.id === "theme")?.projectId).toBe("Beacon");
  await app.drag("session-theme", "project-/work/Canvas");
  await app.press("confirm-move");
  await app.waitUntil(() => saved().sessions.find((s) => s.id === "theme")?.projectId === "Canvas");
  expect(saved().current).toBe("api");
});

test("session move: menu searches by path, excludes current project and reports a failed save", async () => {
  const { app, top, fail } = await workspace();
  await app.rightClick("session-api");
  await app.press("移至项目…");
  expect(app.shows("move-to-Atlas")).toBe(false);
  await app.type("move-project-search", "/work/Can");
  expect(app.shows("move-to-Beacon")).toBe(false);
  fail();
  await app.press("move-to-Canvas");
  await app.press("confirm-move");
  await app.waitFor("未保存 · 历史库只读，请检查目录权限。");
  expect(top("api") < top("theme")).toBe(true);
  expect(app.value("message")).toBe("再检查一下分页参数");
});

test("session move: project references block reassignment but allow reordering", async () => {
  const snapshot = example();
  snapshot.sessions[0].draft.files = ["README.md"];
  const { app, top, validated } = await workspace(snapshot);
  await app.drag("session-api", "project-/work/Canvas");
  await app.waitFor("请先移除草稿中的项目文件、技能和差异批注。");
  expect(app.accessibility("confirm-move")?.disabled).toBe(true);
  await app.keyboard.press("escape");
  await app.drag("session-api", { y: top("theme") - top("api") + 6 });
  await app.waitUntil(() => top("api") > top("theme"));
  expect(validated).toEqual([]);
});

test("session move: reorder pins from different projects without moving, then drop into a project", async () => {
  const snapshot = example();
  snapshot.sessions[0].pinned = true;
  snapshot.sessions[3].pinned = true;
  const { app, top, saved, validated } = await workspace(snapshot);
  await app.drag("session-login", { y: top("api") - top("login") - 5 });
  await app.waitUntil(() => top("login") < top("api"));
  expect(saved().sessions[0].projectId).toBe("Beacon");
  expect(validated).toEqual([]);
  await app.drag("session-login", "project-/work/Atlas");
  await app.press("confirm-move");
  await app.waitFor("move-project-search", { state: "gone" });
  expect(app.shows("id:pinned-sessions >> id:session-login")).toBe(false);
  expect(top("login") < top("theme")).toBe(true);
  expect(saved().sessions.find((s) => s.id === "login")?.projectId).toBe("Atlas");
});

test("session move: standalone chat joins the selected project without changing its neighbors", async () => {
  const snapshot = example();
  const standalone = { name: "No project", id: "solo:one", path: "/solo", identity: "solo:1:2" };
  snapshot.projects.push(standalone);
  const row = snapshot.sessions[1];
  row.projectId = standalone.id;
  row.identity = standalone.identity;
  const { app, validated, saved } = await workspace(snapshot);
  await app.rightClick("session-theme");
  await app.press("移至项目…");
  await app.press("move-to-Canvas");
  expect(validated).toEqual([]);
  await app.press("confirm-move");
  await app.waitFor("move-project-search", { state: "gone" });
  expect(validated).toEqual(["/work/Canvas"]);
  expect(saved().sessions.find((s) => s.id === "theme")?.projectId).toBe("Canvas");
  expect(saved().projects.some((p) => p.id === standalone.id)).toBe(false);
  expect(saved().current).toBe("api");
});
