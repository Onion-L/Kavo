import { expect, open, test } from "nsh/test";
import { contextFor, handoffOptions, sideActivity } from "../components/workspace/handoff";
import { incremental, writer } from "../components/workspace/history";
import { fileLink } from "../components/workspace/daily/findText";
import type {
  Draft,
  Harness,
  Item,
  Receipt,
  Recovery,
  Settings,
  Snapshot,
} from "../components/workspace/contracts";

const settings: Settings = { model: "saved", effort: "high", mode: "confirm" };
function fixture(phase: Receipt["phase"] | "prepared" | "finished", next = "", harness: Harness = "codex"): Recovery {
  const command = "/missing/" + harness;
  const draft: Draft = { id: "d", revision: 2, text: next, files: [], settings };
  if (harness === "opencode") draft.harness = harness;
  const submitted: Draft = { ...draft, revision: 1, text: "first message", files: ["draft.md"] };
  const done = phase === "finished";
  const snapshot: Snapshot = {
    revision: 7,
    current: "s",
    preferences: {
      left: true,
      right: false,
      leftWidth: 282,
      rightWidth: 370,
      command: "/missing/codex",
      favorites: ["saved"],
    },
    projects: [{ id: "p", path: "/missing/project", name: "project", identity: "1:2" }],
    sessions: [
      {
        id: "s",
        projectId: "p",
        identity: "1:2",
        title: "Offline",
        updated: 20,
        draft,
        needsReview: false,
        activeBindingId: "b",
        bindings: [{
          id: "b",
          harness,
          command,
          threadId: done ? "orig" : "",
          confirmedModel: done ? "saved" : "",
        }],
        turns: [
          {
            key: "k",
            bindingId: "b",
            turnId: done ? "t" : "",
            consumed: submitted,
            request: settings,
            confirmedModel: done ? "saved" : "",
            status: done ? "completed" : "pending",
            items: [
              { id: "k/0", nativeId: "", kind: "user", text: "first message" },
              ...(done
                ? [
                    {
                      id: "k/1",
                      nativeId: "answer",
                      kind: "reply" as const,
                      text: "recorded answer",
                    },
                  ]
                : []),
            ],
          },
        ],
      },
    ],
  };
  return {
    snapshot,
    receipts:
      phase === "bound" || phase === "possible"
        ? [
            {
              phase,
              harness,
              turnKey: "k",
              sessionId: "s",
              bindingId: "b",
              identity: "1:2",
              threadId: "orig",
              command,
            },
          ]
        : [],
  };
}

type Fault = "write" | "directory" | "writer";

function boot(history: Recovery, fault?: Fault, urlScheme?: string, fileText?: string) {
  return openHistory("../App.tsx", history, fault, urlScheme, fileText);
}

async function openHistory(screen: string, history: Recovery, fault?: Fault, urlScheme?: string, fileText?: string) {
  const lookups: string[] = [];
  const saves: Snapshot[] = [];
  const edits: unknown[][] = [];
  const selections: { current: string; revision: number }[] = [];
  const pages: unknown[][] = [];
  const patches: { snapshot: Snapshot; prefixes: Record<string,number> }[] = [];
  let fail = fault === "write";
  const app = await open(screen, {
    platform: "macos",
    width: 1060,
    height: 720,
    urlScheme,
    clock: {},
    modules: {
      "kavo-native": {
        "LocalStore.load": () => JSON.stringify(history),
        "LocalStore.page": (...args: unknown[]) => {
          pages.push(args);
          return JSON.stringify({ start: 0, turns: fixture("finished").snapshot!.sessions[0].turns });
        },
        "LocalStore.searchHistory": () => JSON.stringify([["s", 0, "b", false, [["reply", "recorded answer", "answer"]]]]),
        "LocalStore.saveChanges": (raw: string) => patches.push(JSON.parse(raw)),
        ...(fileText && { "Projects.read": () => fileText, "Projects.entries": () => [] }),
        "Projects.standalone": () => ({ path: "/example", identity: "solo:3:7" }),
        "LocalStore.saveDraft": (...args: unknown[]) => {
          if (fail) throw new Error("store.readOnly");
          edits.push(args);
        },
        "LocalStore.select": (current: string, revision: number) => {
          if (fail) throw new Error("store.readOnly");
          selections.push({ current, revision });
        },
        "LocalStore.save": (raw: string) => {
          if (fail) throw new Error("store.readOnly");
          const next: Snapshot = JSON.parse(raw);
          if (fault === "writer" && next.sessions.some((row) => row.turns.at(-1)?.status === "pending")) {
            const owner = next.sessions.find((row) => row.needsReview);
            if (owner) throw new Error("store.writerBusy:" + owner.id);
          }
          saves.push(next);
        },
        "Projects.validate": () => {
          lookups.push("project");
          if (fault === "directory") throw new Error("项目目录已被替换");
        },
        "CodexModels.source": () => {
          lookups.push("source");
          return "/missing/codex";
        },
        "CodexModels.list": () => {
          lookups.push("catalog");
          return JSON.stringify([
            {
              id: "saved",
              name: "saved",
              isDefault: true,
              efforts: [{ id: "low", description: "Quick" }, { id: "high", description: "Thorough" }],
              defaultEffort: "low",
            },
            { id: "other", name: "Other", isDefault: false, efforts: [], defaultEffort: "" },
          ]);
        },
        "OpenCodeModels.cached": () => JSON.stringify([
          { id: "saved", name: "saved", isDefault: false, efforts: [{ id: "high", description: "Thorough" }], defaultEffort: "high" },
        ]),
        "OpenCodeModels.source": (command: string) => {
          lookups.push("source " + command);
          return command;
        },
        "OpenCodeModels.list": () => { lookups.push("catalog"); return "[]"; },
      },
    },
  });
  await app.waitFor("message");
  return {
    app,
    pages,
    patches,
    saves,
    selections,
    edits,
    lookups,
    repair: () => {
      fail = false;
    },
  };
}

function inboxFixture() {
  const history = fixture("finished", "保留这份草稿");
  const { sessions, projects } = history.snapshot!;
  projects.push(
    { id: "second", path: "/second/project", name: "project", identity: "2:3" },
    { id: "solo:third", path: "/third", name: "solo", identity: "solo:3:4" },
  );
  for (const [i, id] of ["unread", "failed", "review", "ask", "archived"].entries()) {
    const c = fixture("finished", id + " draft").snapshot!.sessions[0];
    const project = projects[i % projects.length];
    c.projectId = project.id;
    c.identity = project.identity;
    c.id = id;
    c.title = "任务 " + id;
    c.draft.id = "draft-" + id;
    if (id === "unread") c.unread = true;
    if (id === "archived") c.archived = c.pinned = c.unread = true;
    if (id === "failed") c.turns[0].status = "failed";
    if (id === "review") {
      c.needsReview = true;
      c.turns[0].status = "unknown";
    }
    if (id === "ask") c.pendingQuestions = [{
      turnKey: "k", nativeId: "answer", threadId: "orig", bindingId: "b", prompts: [{ question: "Where?" }],
    }];
    sessions.push(c);
  }
  return history;
}

test("session inbox: a single global entry sits above search and the shortcut works with the sidebar closed", async () => {
  const { app } = await boot(inboxFixture());
  expect(app.count("session-inbox")).toBe(1);
  expect(app.texts("session-inbox").join("")).toBe("");
  expect(app.count("id:sidebar >> id:session-inbox >> id:session-inbox-dot")).toBe(1);
  expect(app.shows("id:workspace >> id:session-inbox")).toBe(false);
  expect(app.shows("下一条待处理任务")).toBe(false);
  const inbox = app.layout("session-inbox")!;
  const dot = app.layout("session-inbox-dot")!;
  expect(dot.x).toBeGreaterThan(inbox.x + inbox.width / 2);
  expect(dot.y + dot.height).toBeLessThan(inbox.y + inbox.height / 2);
  expect(dot.clipped).toBe(false);
  expect(app.viewStyle("session-inbox-dot")?.backgroundColor).toBe("#397af6ff");
  const toggle = app.layout("Toggle left sidebar")!;
  expect(inbox.x).toBeGreaterThanOrEqual(toggle.x + toggle.width);
  expect(inbox.y + inbox.height).toBeLessThanOrEqual(app.layout("Search sessions")!.y);
  await app.keyboard.press("mod+b");
  await app.waitFor("sidebar", { state: "gone" });
  await app.keyboard.press("mod+shift+i");
  await app.waitFor("inbox-list");
  expect(app.shows("inbox-next")).toBe(false);
  await app.press("inbox-session-review");
  await app.waitUntil(() => app.value("message") === "review draft");
  expect(app.shows("sidebar")).toBe(false);
});

test("session inbox: the dot appears and clears without moving the button", async () => {
  const { app } = await boot(fixture("finished"));
  const inbox = app.layout("session-inbox")!;
  expect(app.shows("session-inbox-dot")).toBe(false);
  await app.press("Session menu");
  await app.press("标为未读");
  await app.waitFor("session-inbox-dot");
  expect(app.layout("session-inbox")).toEqual(inbox);
  await app.press("session-inbox");
  await app.press("inbox-read-s");
  await app.keyboard.press("escape");
  expect(app.shows("session-inbox-dot")).toBe(false);
  expect(app.layout("session-inbox")).toEqual(inbox);
});

test("sidebar: idle rows show only the title and reveal the menu on hover without moving it", async () => {
  const history = fixture("finished", "保留草稿");
  const title = "一个很长的会话标题".repeat(4);
  history.snapshot!.sessions[0].title = title;
  const { app } = await boot(history);
  const heading = "id:session-s >> text:" + title;
  const menu = "session-menu-s";
  const before = app.layout(heading)!;
  expect(app.shows("id:session-s >> text:草稿")).toBe(false);
  expect(app.viewStyle(menu)?.opacity).toBe(0);
  await app.hover("session-s");
  expect(app.viewStyle(menu)?.opacity).toBe(1);
  expect(app.layout(heading)).toEqual(before);
  expect(before.x + before.width).toBeLessThanOrEqual(app.layout(menu)!.x);
  await app.hover("message");
  expect(app.viewStyle(menu)?.opacity).toBe(0);
  expect(app.value("message")).toBe("保留草稿");
});

test("sidebar reminders: opening a result clears the reminder without showing a date or draft label", async () => {
  const history = inboxFixture();
  const failed = history.snapshot!.sessions.find((row) => row.id === "failed")!;
  failed.draft.text = "";
  failed.updated = new Date(2010, 0, 2).getTime();
  const { app } = await boot(history);
  for (const [id, status] of [["failed", "失败"], ["review", "待核对"], ["ask", "待回答"]]) {
    expect(app.texts("session-" + id)).toEqual(["任务 " + id]);
    expect(app.accessibility("session-" + id)?.description).toBe(status);
    expect(app.viewStyle("session-status-" + id)?.effectiveOpacity).toBe(1);
  }
  await app.press("session-failed");
  expect(app.shows("session-status-failed")).toBe(false);
  expect(app.texts("session-failed")).toEqual(["任务 failed"]);
  expect(app.shows("session-status-review")).toBe(true);
  await app.press("session-review");
  expect(app.texts("session-review")).toEqual(["任务 review"]);
  expect(app.value("message")).toBe("review draft");
  await app.press("session-ask");
  expect(app.shows("session-status-ask")).toBe(true);
  expect(app.accessibility("session-ask")?.description).toBe("待回答");
  expect(app.shows("session-status-review")).toBe(false);
  expect(app.shows("session-status-failed")).toBe(false);
  await app.press("session-inbox");
  expect(app.shows("inbox-session-review")).toBe(true);
  expect(app.shows("inbox-session-failed")).toBe(true);
});

test("session inbox: pending tasks cross projects without acknowledging requests or changing drafts", async () => {
  const { app, saves, lookups } = await boot(inboxFixture());
  await app.press("project-/missing/project");
  await app.keyboard.press("mod+shift+i");
  await app.waitFor("inbox-list");
  expect(app.shows("inbox-session-archived")).toBe(false);
  expect(app.shows("inbox-session-s")).toBe(false);
  const positions = ["ask", "review", "failed", "unread"].map((id) => app.layout("inbox-session-" + id)!.y);
  expect(positions.every((y, i) => !i || y > positions[i - 1])).toBe(true);
  expect(app.shows("id:inbox-list >> text:结果待核对")).toBe(true);
  await app.press("inbox-session-ask");
  await app.waitFor("codex-question");
  expect(app.value("message")).toBe("ask draft");
  await app.press("session-inbox");
  await app.press("inbox-session-review");
  await app.waitUntil(() => app.value("message") === "review draft");
  await app.press("session-inbox");
  await app.press("inbox-session-failed");
  await app.waitUntil(() => app.value("message") === "failed draft");
  await app.press("session-inbox");
  await app.press("inbox-dismiss-failed");
  expect(app.shows("inbox-session-failed")).toBe(false);
  await app.press("inbox-session-unread");
  await app.waitUntil(() => app.value("message") === "unread draft");
  await app.press("session-s");
  expect(app.value("message")).toBe("保留这份草稿");
  await app.wait(300);
  const rows = saves.at(-1)!.sessions;
  expect(rows.find((c) => c.id === "review")!.needsReview).toBe(true);
  expect(rows.find((c) => c.id === "ask")!.pendingQuestions?.[0].nativeId).toBe("answer");
  expect(rows.find((c) => c.id === "failed")!.dismissedFailure).toBe(true);
  expect(rows.find((c) => c.id === "unread")!.unread).toBe(undefined);
  expect(lookups).toEqual([]);
  await app.press("筛选会话");
  await app.press("失败");
  expect(app.shows("session-failed")).toBe(true);
});

test("session move: load deferred background history and keep the active draft and unread marker", async () => {
  const history = inboxFixture();
  const background = history.snapshot!.sessions[1];
  background.turns = [];
  history.deferred = [{ id: background.id, before: 1, key: "k", status: "completed" }];
  const { app, pages, patches, lookups } = await boot(history);
  await app.hover("session-unread");
  await app.press("session-menu-unread");
  await app.press("移至项目…");
  expect(pages).toEqual([]);
  await app.press("move-to-second");
  await app.press("confirm-move");
  await app.waitFor("move-project-search", { state: "gone" });
  expect(pages.map(([id, before, all]) => [id, before, all])).toEqual([["unread", 1, true]]);
  const patch = patches.find((p) => p.snapshot.moveSession === "unread")!;
  expect(patch.prefixes).toEqual({ unread: 1 });
  expect(patch.snapshot.current).toBe("s");
  const row = patch.snapshot.sessions[0];
  expect(row.projectId).toBe("second");
  expect(row.retained).toBeUndefined();
  expect(row.bindings).toEqual(background.bindings);
  expect(row.turns).toEqual([]);
  expect(row.unread).toBe(true);
  expect(app.value("message")).toBe("保留这份草稿");
  expect(lookups).toEqual(["project"]);
});

test("session move: unresolved tasks and pending questions stay in their original project", async () => {
  const { app, lookups, saves } = await boot(inboxFixture());
  for (const id of ["review", "ask"]) {
    await app.drag("session-" + id, "project-/second/project");
    await app.waitFor("confirm-move");
    expect(app.accessibility("confirm-move")?.disabled).toBe(true);
    await app.press("move-to-second");
    expect(app.shows("confirm-move")).toBe(true);
    await app.keyboard.press("escape");
  }
  expect(lookups).toEqual([]);
  expect(saves.some((s) => s.moveSession)).toBe(false);
});

test("sidebar: project and standalone pins share one list above projects and return to their own groups", async () => {
  const { app, lookups } = await boot(inboxFixture());
  expect(app.shows("pinned-sessions")).toBe(false);
  for (const id of ["failed", "review", "unread"]) {
    await app.hover("session-" + id);
    await app.press("session-menu-" + id);
    await app.press("置顶会话");
    expect(app.shows("取消置顶")).toBe(false);
    expect(app.count("session-" + id)).toBe(1);
    expect(app.shows("id:pinned-sessions >> id:session-" + id)).toBe(true);
    expect(app.layout("session-" + id)!.y).toBeLessThan(app.layout("Add project")!.y);
  }
  expect(app.value("message")).toBe("保留这份草稿");
  await app.press("project-/missing/project");
  expect(app.shows("session-ask")).toBe(false);
  await app.press("session-unread");
  expect(app.value("message")).toBe("unread draft");
  expect(app.shows("session-ask")).toBe(false);
  expect(app.shows("session-unread")).toBe(true);
  await app.press("project-/missing/project");
  for (const [id, group] of [["failed", "/second/project"], ["review", "no-project"], ["unread", "/missing/project"]]) {
    await app.rightClick("session-" + id);
    await app.press("取消置顶");
    expect(app.count("session-" + id)).toBe(1);
    expect(app.layout("session-" + id)!.y).toBeGreaterThan(app.layout("project-" + group)!.y);
  }
  expect(app.shows("pinned-sessions")).toBe(false);
  expect(lookups).toEqual([]);
});

test("sidebar: global pins follow filters and identify the source of matching titles", async () => {
  const history = inboxFixture();
  const { projects, sessions } = history.snapshot!;
  for (const c of sessions) {
    if (c.id === "failed" || c.id === "unread" || c.id === "review") {
      c.pinned = true;
      c.title = "同名会话";
    }
  }
  projects.find((p) => p.id === "solo:third")!.removed = true;
  const { app } = await boot(history);
  await app.press("筛选会话");
  await app.press("已置顶");
  expect(app.shows("已置顶 · 2")).toBe(true);
  expect(app.shows("project-/second/project")).toBe(false);
  expect(app.shows("session-review")).toBe(false);
  expect(app.shows("session-archived")).toBe(false);
  await app.hover("session-failed");
  expect(app.viewStyle("session-status-failed")?.effectiveOpacity).toBe(0);
  expect(app.viewStyle("session-menu-failed")?.opacity).toBe(1);
  await app.waitFor("/second/project · 已置顶 · 失败");
  await app.press("筛选会话");
  await app.press("未读");
  expect(app.shows("id:pinned-sessions >> id:session-unread")).toBe(true);
  expect(app.shows("session-failed")).toBe(false);
  await app.press("筛选会话");
  await app.press("已归档");
  expect(app.shows("pinned-sessions")).toBe(false);
  expect(app.shows("session-archived")).toBe(true);
});

test("session inbox: pinning, marking unread, and clearing unread survive reopening without touching hidden chats", async () => {
  const { app, saves } = await boot(inboxFixture());
  expect(app.layout("session-s")!.y).toBeLessThan(app.layout("session-unread")!.y);
  await app.rightClick("session-unread");
  await app.press("置顶会话");
  expect(app.layout("session-unread")!.y).toBeLessThan(app.layout("session-s")!.y);
  await app.press("Session menu");
  await app.press("标为未读");
  await app.wait(300);
  const snapshot = saves.at(-1)!;
  expect(snapshot.current).toBe("s");
  expect(snapshot.sessions[0].draft.revision).toBe(2);
  const reopened = await boot({ snapshot, receipts: [] });
  const next = reopened.app;
  expect(next.shows("id:pinned-sessions >> id:session-unread")).toBe(true);
  expect(next.shows("session-archived")).toBe(false);
  expect(next.accessibility("session-unread")?.description).toBe("已置顶 · 未读");
  await next.press("筛选会话");
  await next.press("未读");
  expect(next.shows("未读 · 2")).toBe(true);
  await next.press("session-inbox");
  await next.press("已置顶");
  expect(next.shows("inbox-session-unread")).toBe(true);
  expect(next.shows("inbox-session-archived")).toBe(false);
  await next.press("inbox-pin-unread");
  expect(next.shows("inbox-session-unread")).toBe(false);
  await next.press("未读");
  await next.press("inbox-read-all");
  expect(next.shows("没有未读会话")).toBe(true);
  await next.keyboard.press("escape");
  await next.wait(300);
  expect(next.shows("未读 · 0")).toBe(true);
  await next.press("clear-filter");
  expect(next.shows("pinned-sessions")).toBe(false);
  expect(next.layout("session-unread")!.y).toBeGreaterThan(next.layout("project-/missing/project")!.y);
  const rows = reopened.saves.at(-1)!.sessions;
  expect(rows.filter((c) => c.pinned || c.unread).map((c) => c.id)).toEqual(["archived"]);
  expect(rows.find((c) => c.id === "review")!.needsReview).toBe(true);
});

test("session inbox: retrying a failed save keeps the latest selection, draft and markers together", async () => {
  const { app, saves, repair, lookups } = await boot(inboxFixture(), "write");
  await app.rightClick("session-unread");
  await app.press("置顶会话");
  await app.press("session-unread");
  await app.waitFor("save-retry");
  await app.type("message", " 保留编辑");
  await app.wait(250);
  expect(saves.length).toBe(0);
  repair();
  await app.press("save-retry");
  await app.waitUntil(() => saves.length > 0);
  const snapshot = saves.at(-1)!;
  const c = snapshot.sessions.find((row) => row.id === snapshot.current)!;
  expect(c.id).toBe("unread");
  expect(c.unread).toBe(undefined);
  expect(c.pinned).toBe(true);
  expect(c.draft.text).toBe("unread draft 保留编辑");
  expect(lookups).toEqual([]);
});

test("recovery: only the latest completed Claude plan is restored, including an empty replacement", async () => {
  const history = fixture("finished", "", "claude");
  const row = history.snapshot!.sessions[0];
  row.draft.harness = "claude";
  const turn = row.turns[0];
  const call = {
    id: "todo", action: "Tool", invocation: "TodoWrite", target: "TodoWrite", state: "done", cwd: "/",
    output: JSON.stringify({ todos: [{ content: "remaining step", status: "pending" }] }),
  };
  turn.items.push({ id: "k/2", nativeId: "", kind: "tools", calls: [call] });
  const first = await boot(history);
  await first.app.waitFor("progress-card");
  turn.items.push({ id: "k/3", nativeId: "", kind: "tools", calls: [{ ...call, id: "clear", output: "[]" }] });
  expect((await boot(history)).app.shows("progress-card")).toBe(false);
  turn.items.pop();
  row.turns.push({ ...turn, key: "k2", turnId: "t2", items: [] });
  expect((await boot(history)).app.shows("progress-card")).toBe(false);
});

test("handoff: edit, restore and cancel an offline handoff without changing the bound draft", async () => {
  const history = fixture("finished", "my draft", "opencode");
  const row = history.snapshot!.sessions[0];
  row.draft.settings = { ...settings, mode: "confirm" };
  row.draft.files = ["notes.md"];
  const { app, saves } = await boot(history);
  await app.press("model-picker");
  await app.press("codex-filter");
  await app.waitFor("model-other");
  await app.press("model-other");
  await app.keyboard.press("escape");
  await app.wait(250);
  expect(app.shows("OpenCode → Codex")).toBe(true);
  expect(app.shows("逐次确认")).toBe(true);
  expect(app.value("message")).toBe("my draft");
  await app.press("handoff-preview");
  await app.waitFor("handoff-context");
  expect(app.value("handoff-context")).toBe("用户\nfirst message\n\n助手\nrecorded answer");
  await app.press("excerpt-k-1");
  expect(app.value("handoff-context")?.includes("@draft.md")).toBe(true);
  await app.press("pin-k-0");
  expect(app.value("handoff-context")?.startsWith("固定要求 · 用户\nfirst message")).toBe(true);
  await app.press("excerpt-k-1");
  expect(app.value("handoff-context")?.includes("@draft.md")).toBe(false);
  await app.press("清空");
  await app.type("handoff-context", "edited");
  await app.press("handoff-save");
  await app.wait(250);
  const saved = saves.at(-1)!;
  expect(saved.sessions[0].draft.handoff?.context).toBe("edited");
  expect(saved.sessions[0].activeBindingId).toBe("b");
  expect(saved.sessions[0].turns.length).toBe(1);
  const reopened = await boot({ snapshot: saved, receipts: [] });
  await reopened.app.press("handoff-preview");
  expect(reopened.app.value("handoff-context")).toBe("edited");
  await reopened.app.keyboard.press("escape");
  await reopened.app.wait(200);
  await reopened.app.press("取消交接");
  await reopened.app.wait(250);
  expect(reopened.app.shows("逐次确认")).toBe(true);
  expect(reopened.app.shows("remove-reference-notes.md")).toBe(true);
  expect(reopened.app.value("message")).toBe("my draft");
  expect(reopened.saves.at(-1)?.sessions[0].draft.handoff).toBe(undefined);
  expect(reopened.lookups).toEqual([]);
});

test("handoff: recovery restores the source only before possible delivery", async () => {
  for (const phase of ["bound", "possible"] as const) {
    const history = fixture(phase);
    const row = history.snapshot!.sessions[0];
    row.bindings.push({ id: "a", harness: "opencode", threadId: "orig", command: "/missing/opencode", confirmedModel: "saved" });
    row.turns[0].consumed.harness = "opencode";
    row.turns[0].consumed.handoff = { target: "codex", settings, context: "edited" };
    const { app, saves, lookups } = await boot(history);
    await app.wait(250);
    const saved = saves.at(-1)!.sessions[0];
    expect(saved.activeBindingId).toBe(phase === "bound" ? "a" : "b");
    expect(saved.draft.handoff).toBe(undefined);
    expect(saved.needsReview).toBe(phase === "possible");
    expect(saved.turns[0].status).toBe(phase === "bound" ? "notSent" : "unknown");
    expect(app.value("message")).toBe("");
    expect(app.shows("id:message-0 >> text:first message")).toBe(true);
    expect(lookups).toEqual([]);
  }
});

test("recovery: unsent messages remain in the conversation without replacing an empty or later draft", async () => {
  for (const phase of ["prepared", "bound"] as const) {
    const { app, saves, lookups } = await boot(fixture(phase));
    await app.wait(250);
    expect(app.value("message")).toBe("");
    expect(app.shows("remove-reference-draft.md")).toBe(false);
    expect(app.shows("id:message-0 >> text:first message")).toBe(true);
    expect(app.shows("未发送")).toBe(true);
    await app.hover("message-0");
    expect(app.shows("复制消息")).toBe(true);
    expect(app.shows("从这里编辑")).toBe(false);
    expect(app.shows("approval-bar")).toBe(false);
    expect(lookups).toEqual([]);
    expect(saves.at(-1)?.sessions[0].turns[0].status).toBe("notSent");
    expect(saves.at(-1)?.sessions[0].bindings[0]?.threadId).toBe(phase === "bound" ? "orig" : "");
  }
  const { app } = await boot(fixture("bound", "later draft"));
  expect(app.value("message")).toBe("later draft");
  expect(app.shows("id:message-0 >> text:first message")).toBe(true);
});

test("recovery: a recorded dispatch error stays with the message even if the draft matches it", async () => {
  const history = fixture("prepared", "first message");
  const row = history.snapshot!.sessions[0];
  const turn = row.turns[0];
  turn.status = "notSent";
  turn.consumed.files = [];
  turn.items.push({ id: "k/1", nativeId: "", kind: "error", text: "模型不可用" });
  const { app } = await boot(history);
  expect(app.shows("id:message-0 >> text:first message")).toBe(true);
  expect(app.shows("未发送")).toBe(true);
  expect(app.shows("模型不可用")).toBe(true);
  expect(app.value("message")).toBe("first message");
});

test("recovery: a possible dispatch freezes sending and never replays an old approval", async () => {
  const { app, lookups, saves, repair } = await boot(fixture("possible", "later draft"), "write");
  await app.wait(250);
  expect(app.shows("acknowledge")).toBe(true);
  expect(app.shows("approval-bar")).toBe(false);
  expect(app.accessibility("send")?.disabled).toBe(true);
  await app.press("acknowledge");
  await app.wait(70);
  expect(app.shows("acknowledge")).toBe(true);
  expect(app.shows("save-retry")).toBe(true);
  repair();
  await app.press("save-retry");
  await app.wait(80);
  expect(saves.at(-1)?.sessions[0].needsReview).toBe(true);
  await app.press("acknowledge");
  await app.wait(100);
  expect(app.shows("acknowledge")).toBe(false);
  expect(saves.at(-1)?.sessions[0].needsReview).toBe(false);
  expect(app.value("message")).toBe("later draft");
  expect(lookups).toEqual([]);
});

test("recovery: returning quickly and releasing an idle composer leaves the active draft attached", async () => {
  const history = fixture("finished");
  const other = fixture("finished").snapshot!.sessions[0];
  other.id = "other";
  other.title = "second session";
  other.draft.id = "d2";
  history.snapshot!.sessions.push(other);
  const { app, edits, saves } = await boot(history);
  await app.clock!.pause();
  await app.press("session-other");
  await app.clock!.fastForward(600);
  await app.press("session-s");
  await app.type("message", "a");
  await app.clock!.fastForward(600);
  expect(app.value("message")).toBe("a");
  await app.clock!.fastForward(600);
  await app.type("message", "b");
  await app.clock!.fastForward(120);
  expect(app.count("message")).toBe(1);
  expect(app.value("message")).toBe("ab");
  expect(edits.map((edit) => [edit[0], edit[4]])).toEqual([["s", "a"], ["s", "ab"]]);
  await app.press("session-other");
  expect(app.value("message")).toBe("");
  await app.clock!.fastForward(1500);
  await app.press("session-s");
  expect(app.value("message")).toBe("ab");
  expect(saves).toEqual([]);
});

test("recovery: clean switches persist only the ID, switching with a pending edit flushes both drafts", async () => {
  const history = fixture("finished", "first");
  const row = history.snapshot!.sessions[0];
  row.draft.files = ["saved.md"];
  history.snapshot!.sessions.push({
    ...row, id: "second", bindings: [], activeBindingId: null, turns: [],
    draft: { ...row.draft, id: "d2", text: "second", files: [] },
  });
  const { app, saves, selections, edits } = await boot(history);
  await app.press("session-second");
  await app.press("session-s");
  await app.wait(250);
  expect(selections).toEqual([{ current: "second", revision: 8 }, { current: "s", revision: 9 }]);
  expect(saves).toEqual([]);
  await app.paste("message", { text: "!" });
  const edited = app.value("message");
  await app.press("session-second");
  expect(app.value("message")).toBe("second");
  expect(saves.length).toBe(1);
  expect(saves[0]).toMatchObject({ current: "second", revision: 10 });
  expect(saves[0].sessions[0].draft).toMatchObject({ text: edited, files: ["saved.md"], revision: 3 });
  await app.press("session-s");
  await app.wait(250);
  expect(app.value("message")).toBe(edited);
  expect(saves.length).toBe(1);
  expect(selections.at(-1)).toEqual({ current: "s", revision: 11 });
  await app.type("message", "a");
  await app.type("message", "b");
  await app.wait(250);
  expect(saves.length).toBe(1);
  expect(edits).toEqual([["s", "d", 12, 4, edited + "ab"]]);
  await app.press("session-second");
  await app.clear("message");
  await app.wait(250);
  expect(saves.length).toBe(1);
  expect(edits[1]).toEqual(["second", "d2", 14, 3, ""]);
});

test("recovery: text and workspace changes within one autosave interval persist together in either order", async () => {
  const { app, saves, edits } = await boot(fixture("finished"));
  await app.clock!.pause();
  await app.type("message", "a");
  await app.keyboard.press("mod+b");
  expect(saves.length).toBe(0);
  await app.clock!.runFor(250);
  await app.keyboard.press("mod+b");
  await app.type("message", "b");
  expect(saves.length).toBe(1);
  await app.clock!.runFor(250);
  expect(edits).toEqual([]);
  expect(saves.map((s) => [s.revision, s.preferences.left, s.sessions[0].draft.text]))
    .toEqual([[8, false, "a"], [9, true, "ab"]]);
});

test("recovery: a queued switch retries a failed save without skipping a revision", async () => {
  const data = fixture("finished", "latest draft").snapshot!;
  const attempts: Snapshot[] = [];
  const commit = writer(
    (revision) => ({ ...data, revision }),
    async (raw) => {
      attempts.push(JSON.parse(raw));
      if (attempts.length === 1) throw new Error("store.readOnly");
    },
    async () => { throw new Error("unsaved draft skipped"); },
    data.revision,
  );
  const failed = commit();
  const switched = commit({ current: "s" });
  await expect(failed).rejects.toThrow("store.readOnly");
  await switched;
  expect(attempts.map((s) => s.revision)).toEqual([8, 8]);
  expect(attempts[1].sessions[0].draft.text).toBe("latest draft");
});

test("recovery: a writer conflict opens the exact same-title owner and leaves the other draft unsent", async () => {
  const history = fixture("possible", "owner draft");
  const snapshot = history.snapshot!;
  const owner = snapshot.sessions[0];
  owner.turns[0].request = { ...settings, mode: "confirm" };
  owner.turns[0].consumed.settings = owner.turns[0].request;
  snapshot.current = "second";
  snapshot.sessions.unshift({
    ...owner,
    id: "second",
    activeBindingId: null,
    bindings: [],
    turns: [],
    draft: {
      id: "other", revision: 1, text: "second draft", files: ["next.md"],
      harness: "opencode", settings: { ...settings, mode: "confirm" },
    },
  });
  const { app, saves, selections, lookups } = await boot(history, "writer");
  await app.setViewport(780, 520);
  await app.press("send");
  await app.waitFor("open-writer");
  expect(app.layout("open-writer")?.clipped).toBe(false);
  expect(app.value("message")).toBe("second draft");
  await app.press("open-writer");
  await app.waitFor("acknowledge");
  expect(app.value("message")).toBe("owner draft");
  expect(selections.at(-1)?.current).toBe(owner.id);
  await app.press("acknowledge");
  await app.setViewport(1060, 720);
  await app.press("session-second");
  await app.wait(250);
  expect(app.shows("open-writer")).toBe(false);
  expect(app.accessibility("send")?.disabled).toBe(false);
  expect(app.value("message")).toBe("second draft");
  expect(app.shows("remove-reference-next.md")).toBe(true);
  expect(saves.at(-1)?.sessions[0].turns).toEqual([]);
  expect(lookups).toEqual(["project", "source opencode"]);
});

test("recovery: full access is never silently restored from a draft", async () => {
  const history = fixture("finished", "draft");
  history.snapshot!.sessions[0].draft.settings = { ...settings, mode: "fullAccess" };
  const { app, lookups } = await boot(history);
  expect(app.shows("逐次确认")).toBe(true);
  expect(app.shows("完全访问")).toBe(false);
  expect(app.value("message")).toBe("draft");
  expect(lookups).toEqual([]);
});

test("recovery: browsing and searching restored answers never launch Codex", async () => {
  const { app, lookups } = await boot(fixture("finished", "unsubmitted"));
  await app.keyboard.press("mod+k");
  await app.type("session-search", "Offline");
  await app.submit("session-search");
  await app.wait(180);
  expect(app.texts().filter((t) => t === "recorded answer").length).toBe(1);
  expect(app.value("message")).toBe("unsubmitted");
  expect(app.layout("sidebar")?.width).toBe(282);
  expect(lookups).toEqual([]);
});

function twoReplies() {
  const history = fixture("finished");
  const turns = history.snapshot!.sessions[0].turns;
  Object.assign(turns[0].items[1], { updatedAt: new Date(2024, 0, 2, 12, 15).getTime() });
  turns.push({
    ...turns[0],
    key: "k2",
    turnId: "t2",
    items: [
      { id: "k2/0", nativeId: "", kind: "user", text: "second message" },
      { id: "k2/1", nativeId: "answer2", kind: "reply", text: "second answer" },
    ],
  });
  return history;
}

function paginated() {
  const history = twoReplies();
  history.snapshot!.sessions[0].turns.shift();
  history.deferred = [{ id: "s", before: 1, key: "k2", status: "completed" }];
  return history;
}

function pagingFlow() {
  return openHistory("./PagingFlow.tsx", paginated());
}

test("paging: sending never consumes edits made while a page is in flight", async () => {
  const { app, patches } = await pagingFlow();
  await app.press("send");
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("sent=")));
  expect(app.texts().find((t) => t.startsWith("sent="))).toBe("sent=,draft=B");
  expect(patches.flatMap((p) => p.snapshot.sessions.flatMap((s) => s.turns))).toEqual([]);
});

test("paging: confirmed rewind locks cancellation until the write finishes", async () => {
  const { app, patches } = await pagingFlow();
  await app.press("rewind");
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("locked=")));
  expect(app.texts().find((t) => t.startsWith("locked="))).toBe("locked=true,done=true,released=true");
  expect(patches.filter((p) => p.snapshot.rewind?.restoreFiles).length).toBe(1);
});

test("paging: search during generation preserves live and settled message boundaries", async () => {
  const { app, patches } = await pagingFlow();
  await app.press("stream");
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("messages=")));
  expect(app.texts().find((t) => t.startsWith("messages="))).toBe("messages=first message|recorded answer|second message|second answer|third|answer");
  const writes = patches.flatMap((p) => p.snapshot.sessions.flatMap((s) => s.turns)).slice(-2);
  expect(writes.map((t) => t.status)).toEqual(["pending", "completed"]);
  for (const t of writes) expect(t.items.map((i) => i.kind)).toEqual(["user", "reply"]);
});

test("paging: send and completion save only the sender unless another session also changed", async () => {
  const history = paginated();
  const row = history.snapshot!.sessions[0];
  history.snapshot!.sessions.push({
    ...row, id: "other", title: "Other", draft: { ...row.draft, id: "d2" },
    turns: [], bindings: [], activeBindingId: null,
  });
  const { app, edits, patches } = await openHistory("./PagingFlow.tsx", history);
  await app.clock!.pause();
  await app.press("draft");
  await app.clock!.fastForward(120);
  expect(edits).toEqual([["s", "d", 8, 3, "stored"]]);
  await app.press("submit");
  await app.waitFor("saved");
  expect(patches.map((p) => p.prefixes)).toEqual([{ other: 0 }, { other: 0 }]);
  expect(patches.map((p) => p.snapshot.sessions[0].turns[0].status)).toEqual(["pending", "completed"]);
  await app.press("both");
  await app.waitFor("combined");
  expect(patches.slice(2).map((p) => p.prefixes)).toEqual([{ s: 2, other: 1 }, { s: 2, other: 1 }]);
  expect(patches.slice(2).map((p) => p.snapshot.sessions[0].title)).toEqual(["before dispatch", "during dispatch"]);
  expect(patches[3].snapshot.sessions[0].draft.text).toBe("stored");
  const last = patches[3].snapshot.sessions[1].turns[0].items.at(-1);
  expect(last?.kind === "reply" && last.text).toBe("answer");
});

test("paging: turn numbers stay absolute after loading earlier messages", async () => {
  const { app } = await boot(paginated());
  await app.press("Toggle right sidebar");
  await app.waitFor("逐轮");
  await app.press("逐轮");
  await app.waitFor("turn-diff-k2");
  expect(app.shows("第 2 轮")).toBe(true);
  await app.press("earlier-messages");
  await app.waitFor("turn-diff-k");
  expect(app.shows("第 1 轮")).toBe(true);
  expect(app.shows("第 2 轮")).toBe(true);
});

test("paging: downgrade is persisted before the first text-only draft write", async () => {
  const history = paginated();
  history.snapshot!.sessions[0].draft.settings = { ...settings, mode: "fullAccess" };
  const { app, patches, edits } = await boot(history);
  await app.type("message", "B");
  await app.wait(180);
  const saved = patches[0]?.snapshot.sessions[0]?.draft;
  expect(saved?.settings.mode).toBe("confirm");
  expect(edits).toEqual([["s", "d", 9, 4, "B"]]);
});

test("paging: autosave isolates a background edit but keeps simultaneous changes together", async () => {
  const history = fixture("finished");
  const first = history.snapshot!.sessions[0];
  history.snapshot!.sessions.push({
    ...first, id: "other", title: "Other", draft: { ...first.draft, id: "d2" }, turns: [],
  });
  history.deferred = [{ id: "other", before: 1, key: "k", status: "completed" }];
  const { app, edits, patches, pages } = await boot(history);
  await app.clock!.pause();
  await app.type("message", "A");
  await app.clock!.fastForward(120);
  expect(edits).toEqual([["s", "d", 8, 3, "A"]]);
  await app.rightClick("session-other");
  await app.press("置顶会话");
  await app.clock!.fastForward(120);
  expect(patches[0].prefixes).toEqual({ other: 1 });
  expect(patches[0].snapshot.sessions[0].pinned).toBe(true);
  await app.type("message", "B");
  await app.rightClick("session-other");
  await app.press("取消置顶");
  await app.clock!.fastForward(120);
  expect(patches[1].prefixes).toEqual({ s: 1, other: 1 });
  expect(patches[1].snapshot.sessions[0].draft.text).toBe("AB");
  expect(patches[1].snapshot.sessions[1].pinned).toBeUndefined();
  expect(patches[1].snapshot.revision).toBe(10);
  expect(pages).toEqual([]);
});

test("paging: switching before autosave preserves the outgoing draft and clears incoming unread state", async () => {
  const history = fixture("finished");
  const first = history.snapshot!.sessions[0];
  for (const id of ["second", "third"]) {
    history.snapshot!.sessions.push({
      ...first, id, title: id, unread: id === "third" || undefined, draft: { ...first.draft, id: "d-" + id },
      activeBindingId: "b-" + id, bindings: [{ ...first.bindings[0], id: "b-" + id, threadId: id }],
      turns: first.turns.map((turn) => ({ ...turn, bindingId: "b-" + id, consumed: { ...turn.consumed, id: "d-" + id } })),
    });
  }
  history.deferred = [];
  const { app, edits, selections, patches } = await boot(history);
  await app.clock!.pause();
  await app.type("message", "A");
  await app.clock!.fastForward(120);
  await app.press("session-second");
  expect(edits.length).toBe(1);
  expect(selections).toEqual([{ current: "second", revision: 9 }]);
  await app.type("message", "B");
  await app.press("session-s");
  expect(patches[0].prefixes).toEqual({ second: 1 });
  expect(patches[0].snapshot.current).toBe("s");
  expect(patches[0].snapshot.sessions[0].draft.text).toBe("B");
  expect(app.value("message")).toBe("A");
  await app.type("message", "C");
  await app.press("session-third");
  expect(patches[1].prefixes).toEqual({ s: 1, third: 1 });
  expect(patches[1].snapshot.current).toBe("third");
  expect(patches[1].snapshot.sessions[0].draft.text).toBe("AC");
  expect(patches[1].snapshot.sessions[1].unread).toBeUndefined();
});

test("paging: ten thousand idle sessions can restore, switch and save a draft", async () => {
  const history = fixture("finished");
  const snapshot = history.snapshot!;
  const first = snapshot.sessions[0];
  snapshot.sessions = Array.from({ length: 10000 }, (_, i) => ({
    ...first, id: "s" + i, title: "Chat " + i, draft: { ...first.draft, id: "d" + i },
    activeBindingId: "b" + i, bindings: [{ ...first.bindings[0], id: "b" + i, threadId: "t" + i }],
    turns: [],
  }));
  snapshot.current = "s0";
  history.deferred = [];
  const { app, edits, selections } = await boot(history);
  await app.clock!.pause();
  await app.press("session-s1");
  expect(selections).toEqual([{ current: "s1", revision: 8 }]);
  await app.type("message", "second");
  await app.clock!.fastForward(120);
  expect(edits).toEqual([["s1", "d1", 9, 3, "second"]]);
  await app.press("session-s0");
  expect(app.value("message")).toBe("");
}, 30000);

test("switching loads a background session once without saving its messages", async () => {
  const history = fixture("finished", "draft one");
  const other = fixture("finished", "draft two").snapshot!.sessions[0];
  other.id = "other";
  other.title = "second session";
  other.draft.id = "d2";
  other.turns = [];
  history.snapshot!.sessions.push(other);
  history.deferred = [{ id: other.id, before: 1, key: "k", status: "completed" }];
  const { app, selections, patches, pages } = await boot(history);
  expect(pages).toEqual([]);
  await app.press("session-other");
  await app.wait(180);
  expect(app.value("message")).toBe("draft two");
  expect(app.shows("recorded answer")).toBe(true);
  await app.press("session-s");
  await app.press("session-other");
  await app.wait(180);
  expect(pages.length).toBe(1);
  expect(selections.map((s) => s.current)).toEqual(["other", "s", "other"]);
  expect(patches).toEqual([]);
});

test("history pages preserve current draft and never rewrite settled messages", async () => {
  const { app, pages, patches, lookups } = await boot(paginated());
  expect(app.shows("recorded answer")).toBe(false);
  await app.type("message", "pending draft");
  await app.press("earlier-messages");
  await app.wait(190);
  expect(app.value("message")).toBe("pending draft");
  expect(app.shows("recorded answer")).toBe(true);
  expect(app.shows("second answer")).toBe(true);
  expect(app.shows("earlier-messages")).toBe(false);
  expect(pages.length).toBe(1);
  expect(patches.flatMap((p) => p.snapshot.sessions.flatMap((s) => s.turns))).toEqual([]);
  expect(lookups).toEqual([]);
});

test("search opens a match in an unloaded page without contacting the model", async () => {
  const { app, pages, lookups } = await boot(paginated());
  await app.keyboard.press("mod+k");
  await app.type("session-search", "recorded answer");
  await app.submit("session-search");
  await app.waitFor("find-input");
  expect(app.value("find-input")).toBe("recorded answer");
  expect(pages.length).toBe(1);
  expect(lookups).toEqual([]);
});

test("search: late history keeps title priority, sidebar order and existing draft snippets", async () => {
  const history = paginated();
  const main = history.snapshot!.sessions[0];
  main.draft.text = "probe draft";
  for (const [id, title] of [["older", "In history"], ["prefix", "Probe first"], ["last", "Last probe"]]) {
    history.snapshot!.sessions.push({
      ...main, id, title, turns: [], draft: { ...main.draft, id: "draft-" + id, text: "" },
      activeBindingId: id, bindings: [{ ...main.bindings[0], id, threadId: id }],
    });
    history.deferred!.push({ id, before: 1, status: "completed", key: "k-" + id });
  }
  const calls: string[] = [];
  const app = await open("../App.tsx", {
    platform: "macos", clock: {},
    modules: { "kavo-native": {
      "LocalStore.load": () => JSON.stringify(history),
      "CodexModels.cached": () => "",
      "LocalStore.searchHistory": (term: string) => {
        calls.push(term);
        return JSON.stringify(["last", "older", "s"].map((id) =>
          [id, 0, id === "s" ? "b" : id, false, [["user", "probe past " + id, ""]]]));
      },
    } },
  });
  await app.waitFor("message");
  await app.clock!.pause();
  await app.keyboard.press("mod+k");
  await app.paste("session-search", { text: "probe" });
  const row = (title: string) => "id:session-results >> label:" + title;
  expect(app.shows(row("In history"))).toBe(false);
  await app.clock!.fastForward(160);
  expect(calls).toEqual(["probe"]);
  const list = ["Probe first", "Offline", "In history", "Last probe"];
  const positions = list.map((title) => app.layout(row(title))!.y);
  for (let i = 1; i < positions.length; i++) expect(positions[i]).toBeGreaterThan(positions[i - 1]);
  const text = app.texts().join("");
  expect(text).toContain("probe draft");
  expect(text).toContain("probe past older");
  expect(text).toContain("probe past last");
  expect(text).not.toContain("probe past s");
  await app.clear("session-search");
  await app.paste("session-search", { text: "different" });
  await app.clock!.fastForward(160);
  expect(calls).toEqual(["probe", "different"]);
  expect(app.shows(row("In history"))).toBe(false);
  expect(app.texts().join("")).not.toContain("probe past");
});

test("search retries once per candidate batch and keeps the first visible match", async () => {
  const history = paginated();
  history.deferred![0].before = 10;
  const requests: unknown[] = [];
  const app = await open("../App.tsx", {
    platform: "macos", clock: {},
    modules: { "kavo-native": {
      "LocalStore.load": () => JSON.stringify(history),
      "CodexModels.cached": () => "",
      "LocalStore.searchHistory": (_term: string, ranges: string) => {
        requests.push(JSON.parse(ranges));
        const candidate = (i: number, text: string) => ["s", i, "b", false, [["reply", text, "r" + i]]];
        if (requests.length === 1) return JSON.stringify([candidate(0, "recording")]);
        if (requests.length === 2) return JSON.stringify([candidate(2, "recording"), candidate(4, "recoil")]);
        if (requests.length === 3) return JSON.stringify([
          candidate(5, "record"), candidate(6, "**recorded** answer one"), candidate(7, "recorded answer two"),
        ]);
        return "[]";
      },
    } },
  });
  await app.waitFor("message");
  await app.keyboard.press("mod+k");
  await app.paste("session-search", { text: "recorded answer" });
  await app.clock!.fastForward(180);
  expect(requests).toEqual([[["s", 0, 10]], [["s", 1, 10]], [["s", 5, 10]]]);
  expect(app.texts().join("")).toContain("recorded answer one");
  expect(app.texts().join("")).not.toContain("recorded answer two");
});

test("incremental retries keep other sessions and their order after a partial save", async () => {
  const data = fixture("finished").snapshot!;
  const row = data.sessions[0];
  const other = { ...row, id: "other", draft: { ...row.draft, id: "d2" } };
  data.sessions.push(other);
  const payloads: string[] = [];
  const save = incremental(data.sessions, new Set(), async (raw) => {
    payloads.push(raw);
    if (payloads.length === 1) throw new Error("unavailable");
  });
  other.title = "renamed";
  const partial = { ...data, sessions: [other] };
  await expect(save(partial, true)).rejects.toThrow("unavailable");
  await save(partial, true);
  expect(payloads[0]).toBe(payloads[1]);
  expect(JSON.parse(payloads[1]).prefixes).toEqual({ other: 1 });
  expect(JSON.parse(payloads[1]).order).toBeUndefined();
  await save(data);
  expect(JSON.parse(payloads[2]).snapshot.sessions).toEqual([]);
  expect(JSON.parse(payloads[2]).order).toBeUndefined();
  data.sessions.reverse();
  await save(data);
  expect(JSON.parse(payloads[3]).order).toEqual(["other", "s"]);
});

test("incremental retries keep the committed prefix and omit the already stored turns", async () => {
  const data = paginated().snapshot!;
  const row = data.sessions[0];
  row.before = 1;
  const payloads: string[] = [];
  const save = incremental(data.sessions, new Set(), async (raw) => {
    payloads.push(raw);
    if (payloads.length === 1) throw new Error("full");
  });
  row.title = "renamed";
  await save(data).catch(() => {});
  await save(data);
  expect(payloads[0]).toBe(payloads[1]);
  expect(JSON.parse(payloads[1]).prefixes).toEqual({ s: 2 });
  expect(JSON.parse(payloads[1]).snapshot.sessions[0].turns).toEqual([]);
  row.turns.unshift(fixture("finished").snapshot!.sessions[0].turns[0]);
  row.before = 0;
  await save(data);
  expect(JSON.parse(payloads[2]).snapshot.sessions).toEqual([]);
});

test("recovery: only the hovered reply offers actions without moving the next turn", async () => {
  const history = twoReplies();
  const { app } = await boot(history);
  const nextY = () => app.layout("message-2")!.y;
  const y = nextY();
  expect(app.shows("复制回复")).toBe(false);
  await app.hover("message-1");
  const buttons = ["复制回复", "从这条回复分叉", "回复这条回答", "2024/1/2 12:15 PM"];
  expect(buttons.every((label) => app.shows(label))).toBe(true);
  const positions = buttons.map((label) => app.layout(label)!.x);
  expect(positions).toEqual([...positions].sort((a, b) => a - b));
  await app.hover("复制回复");
  await app.press("复制回复");
  expect(app.clipboard()).toBe("recorded answer");
  expect(nextY()).toBe(y);
  await app.hover("message-3");
  await app.wait(150);
  expect(app.shows("reply-time")).toBe(false);
  await app.press("复制回复");
  expect(app.clipboard()).toBe("second answer");
  await app.hover("message-2");
  expect(app.shows("复制回复")).toBe(false);
  expect(nextY()).toBe(y);
});

test("recovery: reply to an answer replaces only the reply and keeps the draft across restart", async () => {
  const history = twoReplies();
  const session = history.snapshot!.sessions[0];
  session.draft.text = "保留原稿";
  session.draft.files = ["saved.md"];
  session.draft.quotes = [{ id: "q1", turnStart: 0, messageIndex: 0, text: "first", comment: "备注" }];
  session.turns[0].items[1] = {
    id: "k/1", nativeId: "m", kind: "reply", text: "**开头**" + "x".repeat(297) + "🚀尾部",
  };
  const { app, saves, lookups } = await boot(history);
  await app.hover("message-1");
  await app.press("回复这条回答");
  await app.wait(170);
  expect(app.value("message")).toBe("保留原稿");
  expect(app.shows("remove-reference-saved.md")).toBe(true);
  expect(app.shows("quote-chip-1")).toBe(true);
  expect(app.shows("quote-pin-2")).toBe(false);
  expect(app.shows("reply-banner")).toBe(true);
  expect(saves.at(-1)!.sessions[0].draft.quotes?.[1].text).toBe("开头" + "x".repeat(297));
  await app.hover("message-3");
  await app.press("回复这条回答");
  await app.wait(170);
  const saved = saves.at(-1)!;
  expect(saved.sessions[0].draft.quotes?.map((q) => q.text)).toEqual(["first", "second answer"]);
  expect(lookups).toEqual([]);
  const restored = await boot({ snapshot: saved, receipts: [] });
  expect(restored.app.shows("id:reply-banner >> text:second answer")).toBe(true);
  await restored.app.press("取消回复");
  expect(restored.app.shows("reply-banner")).toBe(false);
  expect(restored.app.shows("quote-chip-1")).toBe(true);
  expect(restored.app.value("message")).toBe("保留原稿");
});

test("recovery: fork at a completed response keeps only earlier conversation and no live binding", async () => {
  const history = twoReplies();
  const source = history.snapshot!.sessions[0];
  source.draft = { ...source.draft, text: "原会话草稿", settings: { ...settings, mode: "autoEdit" } };
  const { app, saves, lookups } = await boot(history);
  await app.hover("message-1");
  await app.press("从这条回复分叉");
  await app.waitFor("id:chat-title >> text:Offline（2）");
  expect(app.shows("recorded answer")).toBe(true);
  expect(app.shows("second answer")).toBe(false);
  expect(app.value("message")).toBe("");
  const data = saves.at(-1)!;
  const branch = data.sessions.find((s) => s.id === data.current)!;
  expect(branch.id === source.id).toBe(false);
  expect(branch.draft.id === source.draft.id).toBe(false);
  expect(branch.projectId).toBe(source.projectId);
  expect(branch.bindings).toEqual([]);
  expect(branch.draft.settings).toEqual(settings);
  expect(lookups).toEqual([]);
  const restored = await boot({ snapshot: data, receipts: [] });
  expect(restored.app.shows("id:chat-title >> text:Offline（2）")).toBe(true);
  expect(restored.app.shows("recorded answer")).toBe(true);
  expect(restored.app.shows("second answer")).toBe(false);
  await restored.app.press("session-s");
  expect(restored.app.shows("second answer")).toBe(true);
  expect(restored.app.value("message")).toBe("原会话草稿");
});

test("recovery: repeated and nested forks share one sequence in the sidebar and header", async () => {
  const history = twoReplies();
  history.snapshot!.sessions[0].title = "你好";
  const { app, saves } = await boot(history);
  async function forkAs(title: string) {
    await app.hover("message-1");
    await app.press("从这条回复分叉");
    await app.waitFor("id:chat-title >> text:" + title);
    expect(app.count("id:sidebar >> text:" + title)).toBe(1);
  }
  await forkAs("你好（2）");
  await app.press("session-s");
  await forkAs("你好（3）");
  await forkAs("你好（4）");
  expect(saves.at(-1)!.sessions.map((s) => s.title)).toEqual(["你好（4）", "你好（3）", "你好（2）", "你好"]);
});

test("recovery: forking a legacy copy keeps its saved title and skips occupied numbers", async () => {
  const history = inboxFixture();
  const [source, other] = history.snapshot!.sessions;
  source.title = "你好 的分叉";
  source.fork = { sessionId: "original", messages: [{ kind: "user", text: "你好" }, { kind: "reply", text: "你好！" }] };
  other.title = "你好（2）";
  const { app, saves } = await boot(history);
  await app.hover("message-1");
  await app.press("从这条回复分叉");
  await app.waitFor("id:chat-title >> text:你好（3）");
  expect(saves.at(-1)!.sessions.find((s) => s.id === source.id)?.title).toBe("你好 的分叉");
});

test("recovery: deleting the original standalone chat leaves its fork and directory available", async () => {
  const history = twoReplies();
  const { projects, sessions } = history.snapshot!;
  projects[0].id = sessions[0].projectId = "solo:original";
  const { app, saves } = await boot(history);
  await app.hover("message-1");
  await app.press("从这条回复分叉");
  await app.waitFor("id:chat-title >> text:Offline（2）");
  await app.rightClick("session-s");
  await app.press("删除会话");
  await app.press("confirm");
  await app.waitFor("session-s", { state: "gone" });
  const saved = saves.at(-1)!;
  expect(saved.projects).toEqual(projects);
  expect(saved.sessions.length).toBe(1);
  const restored = await boot({ snapshot: saved, receipts: [] });
  expect(restored.app.shows("recorded answer")).toBe(true);
  expect(restored.app.shows("second answer")).toBe(false);
});

test("recovery: fork cannot bypass an uncertain result or open an unsaved copy", async () => {
  const history = twoReplies();
  const source = history.snapshot!.sessions[0];
  source.needsReview = true;
  source.turns[1].status = "unknown";
  const { app } = await boot(history);
  await app.hover("message-1");
  expect(app.shows("从这条回复分叉")).toBe(false);
  const failed = await boot(twoReplies(), "write");
  await failed.app.hover("message-1");
  await failed.app.press("从这条回复分叉");
  await failed.app.waitFor("未保存 · 历史库只读，请检查目录权限。");
  expect(failed.app.shows("id:chat-title >> text:Offline")).toBe(true);
  expect(failed.app.shows("Offline（2）")).toBe(false);
});

test("recovery: copying an offline answer keeps the draft and references untouched", async () => {
  const history = fixture("finished", "unsubmitted");
  const session = history.snapshot!.sessions[0];
  session.draft.files = ["saved.md"];
  const answer = "第一行\n\n**第二行**";
  session.turns[0].items[1] = { id: "k/1", nativeId: "answer", kind: "reply", text: answer };
  const { app, lookups, saves } = await boot(history);
  expect(app.accessibility("model-picker")?.name).toBe("Codex · saved · High");
  expect(app.texts().some((t) => t.includes("已请求"))).toBe(false);
  const user = app.layout("message-0")!;
  const gap = app.layout("message-1")!.y - user.y - user.height;
  expect(gap >= 10 && gap <= 24).toBe(true);
  await app.hover("message-1");
  await app.press("复制回复");
  expect(app.clipboard()).toBe(answer);
  expect(app.value("message")).toBe("unsubmitted");
  expect(app.shows("remove-reference-saved.md")).toBe(true);
  expect(saves).toEqual([]);
  expect(lookups).toEqual([]);
});

test("recovery: quoting selected markdown into a skill draft adds chip and preserves skills", async () => {
  const history = fixture("finished", "$demo 未提交");
  const session = history.snapshot!.sessions[0];
  session.draft.skills = [{ name: "demo", key: "demo-key" }];
  const answer = "recorded answer with enough detail for direct markdown selection in tests";
  session.turns[0].items[1] = { id: "k/1", nativeId: "answer", kind: "reply", text: answer };
  const { app, saves } = await boot(history);
  await app.waitFor("skill-demo");
  await app.keyboard.press("tab");

  await app.drag("message-1", { x: -60, y: 0 });
  expect(app.shows("selection-quote-bar")).toBe(true);
  await app.keyboard.press("mod+c");
  const selected = (app.clipboard() ?? "").trim();
  expect(selected.length).toBeGreaterThan(0);
  expect(answer).toContain(selected);

  await app.press("selection-quote");
  expect(app.shows("selection-quote-bar")).toBe(false);
  expect(app.shows("quote-chip-1")).toBe(true);
  expect(app.shows("quote-pin-1")).toBe(true);
  expect(app.shows("quote-comment-popover")).toBe(true);
  await app.type("quote-comment-input", "核对这一段");
  await app.press("quote-comment-save");
  expect(app.shows("quote-comment-popover")).toBe(false);
  expect(app.value("message")).toBe("$demo 未提交");
  expect(app.shows("skill-demo")).toBe(true);

  await app.paste("message", { text: "X" });
  await app.wait(300);
  expect(app.value("message")).toBe("$demo 未提交X");
  expect(app.shows("message-2")).toBe(false);
  const saved = saves.at(-1)!;
  expect(saved.sessions[0].draft.text).toBe("$demo 未提交X");
  expect(saved.sessions[0].draft.skills?.map((s) => s.name)).toEqual(["demo"]);
  expect(saved.sessions[0].draft.quotes?.map((q) => q.comment)).toEqual(["核对这一段"]);
  expect(saved.sessions[0].turns.length).toBe(1);
});

test("recovery: only independent draft quotes restore chips, pins, and comments", async () => {
  const quote = {
    id: "q-restored",
    turnStart: 0,
    messageIndex: 1,
    text: "target",
    prefix: "second ",
    suffix: " value",
    comment: "保留评论",
  };
  const history = fixture("finished", "");
  history.snapshot!.sessions[0].turns[0].items[1] = {
    id: "k/1",
    nativeId: "answer",
    kind: "reply",
    text: "first target one, second target value",
  };
  history.snapshot!.sessions[0].draft.quotes = [quote];
  const { app, lookups } = await boot(history);
  expect(app.shows("quote-chip-1")).toBe(true);
  expect(app.shows("quote-pin-1")).toBe(true);
  expect(app.value("message")).toBe("");
  await app.press("quote-pin-1");
  expect(app.value("quote-comment-input")).toBe("保留评论");
  await app.keyboard.press("escape");
  expect(lookups).toEqual([]);

  const crashed = fixture("prepared", "");
  const row = crashed.snapshot!.sessions[0];
  row.turns[0].consumed.text = "";
  row.turns[0].consumed.files = [];
  row.turns[0].consumed.quotes = [quote];
  row.turns[0].items[0] = { id: "k/0", nativeId: "", kind: "user", text: "> target\n保留评论" };
  row.draft.text = "";
  row.draft.files = [];
  row.draft.quotes = undefined;
  const restored = await boot(crashed);
  await restored.app.wait(250);
  expect(restored.app.shows("quote-chip-1")).toBe(false);
  expect(restored.app.texts().some((text) => text.includes("保留评论"))).toBe(true);
  expect(restored.saves.at(-1)?.sessions[0].draft.quotes).toBeUndefined();
  expect(restored.saves.at(-1)?.sessions[0].turns[0].consumed.quotes).toEqual([quote]);
});

test("recovery: review-only drafts stay separate from in-flight excerpts after a crash", async () => {
  const review = {
    id: "r", path: "app.ts", source: "worktree" as const, side: "new" as const,
    start: 2, end: 2, version: "afba", location: "app.ts:2（未暂存 · 新 · afba）",
    code: "const n = 3", comment: "请检查常量",
  };
  for (const phase of ["prepared", "possible"] as const) {
    const history = fixture(phase);
    const row = history.snapshot!.sessions[0];
    row.turns[0].consumed.reviews = [review];
    row.draft.reviews = [{ ...review, id: "r2", comment: "新的批注" }];
    const { app, saves, lookups } = await boot(history);
    await app.wait(250);
    expect(lookups).toEqual([]);
    expect(app.shows("review-view-0")).toBe(true);
    expect(app.shows("review-edit-0")).toBe(true);
    expect(app.value("message")).toBe("");
    expect(saves.at(-1)?.sessions[0].draft.reviews).toEqual(row.draft.reviews);
    expect(saves.at(-1)?.sessions[0].turns[0].status).toBe(phase === "possible" ? "unknown" : "notSent");
  }
  const history = fixture("prepared");
  const row = history.snapshot!.sessions[0];
  row.turns[0].consumed.reviews = [review];
  const { app, saves } = await boot(history);
  await app.wait(250);
  expect(app.shows("review-edit-0")).toBe(false);
  expect(app.shows("review-view-0")).toBe(true);
  expect(saves.at(-1)?.sessions[0].draft.reviews).toBeUndefined();
  expect(saves.at(-1)?.sessions[0].turns[0].consumed.reviews).toEqual([review]);
});

test("recovery: switching models remembers the restored unsent effort over an older turn", async () => {
  const history = fixture("finished", "draft with high effort");
  const previous = history.snapshot!.sessions[0].turns[0];
  previous.request = { ...settings, effort: "low" };
  previous.consumed.settings = previous.request;
  const { app, saves, lookups } = await boot(history);
  expect(lookups).toEqual([]);
  await app.press("model-picker");
  await app.waitFor("model-other");
  expect(app.accessibility("effort-high")?.selected).toBe(true);
  await app.press("model-other");
  await app.waitUntil(() => saves.at(-1)?.sessions[0].draft.settings.model === "other");
  await app.press("model-saved");
  expect(app.accessibility("effort-high")?.selected).toBe(true);
  await app.keyboard.press("escape");
  await app.waitUntil(() => saves.at(-1)?.sessions[0].draft.settings.model === "saved");
  expect(app.value("message")).toBe("draft with high effort");
  expect(saves.at(-1)?.sessions[0].draft.settings.effort).toBe("high");
  expect(saves.at(-1)?.sessions[0].turns[0].request.effort).toBe("low");
  expect(lookups).toEqual(["project", "catalog"]);
});

test("recovery: a failed pre-dispatch write retains text and cannot create another turn", async () => {
  const { app, saves, lookups } = await boot(fixture("finished", "draft to keep"), "write");
  await app.press("send");
  await app.waitFor("save-retry");
  expect(app.value("message")).toBe("draft to keep");
  expect(saves).toEqual([]);
  expect(lookups.includes("source")).toBe(true);
  expect(app.shows("message-2")).toBe(false);
});

async function editThenSaveWorkspace({ app, edits, saves }: Awaited<ReturnType<typeof boot>>, suffix: string) {
  await app.type("message", suffix);
  await app.wait(250);
  expect(edits).toEqual([["s", "d", 8, 3, app.value("message")]]);
  expect(saves).toEqual([]);
  await app.keyboard.press("mod+b");
  await app.wait(250);
  expect(saves.at(-1)!.sessions[0].draft.text).toBe(app.value("message"));
}

test("recovery: OpenCode history stays with its own provider while offline", async () => {
  const history = fixture("finished", "pending question", "opencode");
  const row = history.snapshot!.sessions[0];
  const state = await boot(history);
  const { app, saves, lookups } = state;
  expect(app.value("message")).toBe("pending question");
  expect(app.shows("recorded answer")).toBe(true);
  await app.press("context-meter");
  await app.waitFor("context-panel");
  expect(app.shows("重新打开会话后，需等待新的用量报告")).toBe(true);
  expect(app.texts("context-panel").join("")).not.toContain("%");
  await app.keyboard.press("escape");
  await editThenSaveWorkspace(state, " more");
  expect(lookups).toEqual([]);
  const saved = saves.at(-1)!.sessions[0];
  expect(saved.activeBindingId).toBe("b");
  expect(saved.bindings).toEqual(row.bindings);
  expect(saved.draft.harness).toBe("opencode");
});

test("recovery: OpenCode hides legacy summaries without rewriting replies or launching the CLI", async () => {
  const history = fixture("finished", "draft", "opencode");
  history.openCodeSummaries = [["auto", "orig"], ["answer", "another-thread"]];
  const row = history.snapshot!.sessions[0];
  const first = row.turns[0];
  first.items.splice(1, 0, { id: "k/2", nativeId: "auto", kind: "reply", text: "internal auto" });
  row.turns.push({
    ...first,
    key: "manual",
    turnId: "manual",
    items: [
      { id: "m/0", nativeId: "", kind: "user", text: "/compact" },
      { id: "m/1", nativeId: "", kind: "reply", text: "internal manual" },
      { id: "m/2", nativeId: "", kind: "status", text: "Context compacted at 2026-01-01T10:00:00.000Z" },
    ],
  });
  const state = await boot(history);
  const { app, lookups, saves } = state;
  expect(app.shows("recorded answer")).toBe(true);
  expect(app.shows("internal auto")).toBe(false);
  expect(app.shows("internal manual")).toBe(false);
  expect(app.count("context-compacted")).toBe(1);
  await editThenSaveWorkspace(state, " more");
  expect(saves.at(-1)!.sessions[0].turns).toEqual(row.turns);
  expect(lookups).toEqual([]);
});

test("recovery: context marker survives offline without assuming a usage percentage", async () => {
  const history = fixture("finished", "保留原文");
  const row = history.snapshot!.sessions[0];
  row.turns[0].items.push({
    kind: "status", id: "k/2", nativeId: "", text: "Context compacted at 2026-01-01T10:00:00.000Z",
  });
  row.needsReview = true;
  const { app, lookups } = await boot(history);
  expect(app.shows("上下文已压缩")).toBe(true);
  await app.press("context-meter");
  await app.waitFor("context-panel");
  expect(app.shows("暂无当前模型的用量数据")).toBe(true);
  expect(app.texts("context-panel").join("").includes("%")).toBe(false);
  expect(app.shows("compact-context")).toBe(false);
  expect(app.value("message")).toBe("保留原文");
  expect(lookups).toEqual([]);
});

test("recovery: OpenCode resolves the old default for the draft without rewriting history", async () => {
  const history = fixture("finished", "draft", "opencode");
  const row = history.snapshot!.sessions[0];
  row.draft.settings = { ...settings, effort: "default" };
  row.turns[0].request = { ...settings, effort: "default" };
  const { app, saves, lookups } = await boot(history);
  await app.press("model-picker");
  await app.waitFor("effort-high");
  expect(app.accessibility("effort-high")?.selected).toBe(true);
  expect(app.shows("id:effort-high >> text:默认")).toBe(true);
  expect(app.accessibility("model-picker")?.name).toBe("OpenCode · saved · High");
  await app.keyboard.press("escape");
  await app.type("message", " updated");
  await app.wait(250);
  const saved = saves.at(-1)!.sessions[0];
  expect(saved.draft.settings.effort).toBe("high");
  expect(saved.turns[0].request.effort).toBe("default");
  expect(lookups).toEqual([]);
});

test("new session settings: use the reopened chat over another provider's last choice", async () => {
  const history = fixture("finished", "原稿");
  const snapshot = history.snapshot!;
  snapshot.preferences.lastHarness = "opencode";
  const original = snapshot.sessions[0];
  original.draft.settings = { ...settings, mode: "autoEdit" };
  const { app, saves } = await boot(history);
  await app.keyboard.press("mod+n");
  await app.waitUntil(() => app.value("message") === "");
  await app.wait(250);
  const saved = saves.at(-1)!;
  const fresh = saved.sessions.find((row) => row.id === saved.current)!;
  expect(fresh.draft.settings).toEqual(original.draft.settings);
  expect(fresh.draft.harness).toBe("codex");
  expect(fresh.bindings).toEqual([]);
  expect(fresh.turns).toEqual([]);
  expect(fresh.draft.files).toEqual([]);
  expect(fresh.draft.id === original.draft.id).toBe(false);
  expect(saved.sessions.find((row) => row.id === original.id)?.draft.text).toBe("原稿");
});

test("new session settings: pending review forces read-only even when inheriting an elevated choice", async () => {
  const history = fixture("possible", "待核对草稿");
  history.snapshot!.sessions[0].draft.settings = { ...settings, mode: "autoEdit" };
  const { app, saves } = await boot(history);
  await app.keyboard.press("mod+n");
  await app.waitFor("只读");
  await app.wait(250);
  const saved = saves.at(-1)!;
  expect(saved.sessions.find((row) => row.id === saved.current)?.draft.settings)
    .toEqual({ ...settings, mode: "readOnly" });
  expect(saved.sessions.find((row) => row.id === "s")?.needsReview).toBe(true);
});

test("recovery: new OpenCode project chats only reuse a valid choice from the same source", async () => {
  for (const variant of ["same", "other-cli", "removed", "other-project", "older-blank"]) {
    const history = fixture("finished", "original", "opencode");
    const snapshot = history.snapshot!;
    snapshot.preferences.lastHarness = "opencode";
    snapshot.preferences.opencodeCommand = variant === "other-cli" ? "/other/opencode" : "/missing/opencode";
    const row = snapshot.sessions[0];
    if (variant === "other-cli") row.draft.settings = { ...settings, mode: "autoEdit" };
    if (variant === "removed") row.draft.settings = { ...settings, model: "removed" };
    if (variant === "older-blank") {
      snapshot.sessions.push({
        ...row, id: "blank", updated: 10, title: "新建会话", bindings: [], activeBindingId: null, turns: [],
        draft: { ...row.draft, id: "blank", text: "", settings: { ...settings, model: "older" } },
      });
    }
    if (variant === "other-project") {
      snapshot.projects.push({ id: "other", name: "other", path: "/other", identity: "2:3" });
      snapshot.sessions.push({
        ...row, id: "other", projectId: "other", identity: "2:3", bindings: [], activeBindingId: null, turns: [],
        draft: { ...row.draft, id: "other", text: "separate", settings: { ...settings, model: "", effort: "" } },
      });
      snapshot.current = "other";
    }
    const { app, saves, lookups } = await boot(history);
    await app.keyboard.press("mod+n");
    await app.wait(250);
    expect(app.value("message")).toBe("");
    expect(app.accessibility("model-picker")?.name).toBe(
      variant === "same" || variant === "older-blank" ? "OpenCode · saved · High" : "OpenCode · 选择模型",
    );
    const saved = saves.at(-1)!;
    const fresh = saved.sessions.find((s) => s.id === saved.current)!;
    expect(fresh.bindings).toEqual([]);
    if (variant === "other-cli") expect(fresh.draft.settings.mode).toBe("confirm");
    if (variant === "older-blank") expect(saved.current).toBe("blank");
    expect(lookups).toEqual(variant === "other-cli" ? ["project", "source /other/opencode"] : ["project"]);
  }
});

test("recovery: OpenCode preserves the draft when validation or the pre-dispatch write fails", async () => {
  for (const fault of ["directory", "write"] as const) {
    const history = fixture("finished", "second", "opencode");
    const row = history.snapshot!.sessions[0];
    row.draft.files = ["next.md"];
    const { app, saves, lookups, repair } = await boot(history, fault);
    await app.press("send");
    await app.waitFor(fault === "directory" ? "项目目录已被替换" : "save-retry");
    expect(app.value("message")).toBe("second");
    expect(app.shows("remove-reference-next.md")).toBe(true);
    expect(app.shows("message-2")).toBe(false);
    if (fault === "write") {
      expect(saves).toEqual([]);
      repair();
      await app.press("save-retry");
    }
    await app.wait(250);
    if (fault === "directory") {
      expect(saves).toEqual([]);
    } else {
      const saved = saves.at(-1)!.sessions[0];
      expect(saved.turns).toEqual(row.turns);
      expect(saved.bindings).toEqual(row.bindings);
      expect(saved.draft).toEqual(row.draft);
    }
    expect(lookups).toEqual(fault === "directory" ? ["project"] : ["project", "source /missing/opencode"]);
  }
});

test("recovery: OpenCode keeps input in history and freezes a possible dispatch without a turn ID", async () => {
  for (const phase of ["prepared", "bound", "possible"] as const) {
    const { app, saves, lookups } = await boot(fixture(phase, "", "opencode"));
    const uncertain = phase === "possible";
    await app.wait(250);
    expect(app.value("message")).toBe("");
    expect(app.shows("id:message-0 >> text:first message")).toBe(true);
    expect(app.shows("remove-reference-draft.md")).toBe(false);
    expect(app.shows("acknowledge")).toBe(uncertain);
    expect(app.shows("approval-bar")).toBe(false);
    expect(lookups).toEqual([]);
    const row = saves.at(-1)!.sessions[0];
    expect(row.draft.harness).toBe("opencode");
    expect(row.draft.settings).toEqual(settings);
    expect(row.bindings[0].threadId).toBe(phase === "prepared" ? "" : "orig");
    expect(row.turns.map((turn) => turn.status)).toEqual([uncertain ? "unknown" : "notSent"]);
    expect(row.needsReview).toBe(uncertain);
  }
});

test("recovery: OpenCode loses an uncommitted final reply and retries only the save", async () => {
  const history = fixture("possible", "later draft", "opencode");
  const snapshot = history.snapshot!;
  const turn = snapshot.sessions[0].turns[0];
  turn.turnId = turn.key;
  turn.items.push({ id: "k/1", nativeId: "k", kind: "reply", text: "prefix" });
  const terminal: Snapshot = JSON.parse(JSON.stringify(snapshot));
  const completed = terminal.sessions[0].turns[0];
  completed.status = "completed";
  completed.items[1] = { id: "k/1", nativeId: "k", kind: "reply", text: "prefix and final" };
  let durable = snapshot;
  let writable = false;
  const commit = writer(
    (revision) => ({ ...terminal, revision }),
    async (json) => {
      if (!writable) throw new Error("store.readOnly");
      durable = JSON.parse(json);
    },
    async () => { throw new Error("unexpected switch"); },
    snapshot.revision,
  );
  await expect(commit()).rejects.toThrow("store.readOnly");
  const { app, lookups, saves } = await boot({ snapshot: durable, receipts: history.receipts });
  await app.wait(250);
  expect(app.shows("prefix and final")).toBe(false);
  expect(app.texts().filter((t) => t === "prefix")).toEqual(["prefix"]);
  expect(app.value("message")).toBe("later draft");
  expect(app.shows("acknowledge")).toBe(true);
  expect(app.accessibility("send")?.disabled).toBe(true);
  expect(saves.at(-1)!.sessions[0].turns.map((t) => t.status)).toEqual(["unknown"]);
  expect(lookups).toEqual([]);
  writable = true;
  await commit();
  expect(durable.revision).toBe(snapshot.revision + 1);
  expect(durable.sessions[0].turns.map((t) => t.status)).toEqual(["completed"]);
  expect(durable.sessions[0].turns[0].items[1]).toMatchObject({ text: "prefix and final" });
});

test("recovery: OpenCode disconnect invalidates the pending edit without replay or approval", async () => {
  const history = fixture("possible", "later draft", "opencode");
  const row = history.snapshot!.sessions[0];
  row.draft.files = ["next.md"];
  const turn = row.turns[0];
  turn.turnId = turn.key;
  turn.request = { ...settings, mode: "confirm" };
  turn.consumed.settings = turn.request;
  turn.items.push({
    id: "k/1", nativeId: "", kind: "tools", calls: [{
      id: "t1", action: "Patch", target: "flag.txt", invocation: "-orange\n+apple",
      cwd: "/missing/project", output: "", state: "running",
    }],
  });
  const { app, lookups, saves } = await boot(history);
  await app.wait(250);
  expect(app.shows("approval-bar")).toBe(false);
  expect(app.shows("decide-allow")).toBe(false);
  expect(app.accessibility("send")?.disabled).toBe(true);
  expect(app.value("message")).toBe("later draft");
  expect(app.shows("remove-reference-next.md")).toBe(true);
  await app.press("acknowledge");
  await app.wait(250);
  const saved = saves.at(-1)!.sessions[0];
  expect(saved.needsReview).toBe(false);
  expect(saved.turns.map((t) => t.status)).toEqual(["unknown"]);
  expect(saved.turns[0].items[1]).toMatchObject({ calls: [{ id: "t1", state: "unknown" }] });
  expect(saved.bindings[0]).toMatchObject({ harness: "opencode", threadId: "orig" });
  expect(saved.draft).toEqual(row.draft);
  expect(lookups).toEqual([]);
});

test("recovery: the same native ID on another harness cannot settle a pending turn", async () => {
  const record = fixture("possible");
  record.receipts[0].harness = "opencode";
  let writes = 0;
  const app = await open("../App.tsx", {
    platform: "macos",
    clock: {},
    modules: {
      "kavo-native": {
        "LocalStore.load": () => JSON.stringify(record),
        "LocalStore.save": () => { writes++; },
      },
    },
  });
  await app.wait(250);
  expect(app.texts().some((v) => v.includes("历史回执与原会话不一致"))).toBe(true);
  expect(app.shows("message")).toBe(false);
  expect(writes).toBe(0);
});

test("recovery: editing a zero-turn bound draft preserves its original thread", async () => {
  const history = fixture("finished", "prior draft");
  const row = history.snapshot!.sessions[0];
  row.turns = [];
  const state = await boot(history);
  const { saves, lookups } = state;
  await editThenSaveWorkspace(state, " updated");
  const saved = saves.at(-1)!.sessions[0];
  expect(saved.activeBindingId).toBe("b");
  expect(saved.bindings).toEqual(row.bindings);
  expect(lookups).toEqual([]);
});

test("daily lifecycle: the selected blank wins its project group until edited or left", async () => {
  const history = fixture("finished", "原有草稿");
  const row = history.snapshot!.sessions[0];
  for (const id of ["first", "second"]) {
    history.snapshot!.sessions.push({
      ...row, id, title: "新建会话", bindings: [], activeBindingId: null, turns: [],
      draft: { ...row.draft, id: "draft-" + id, text: "" },
    });
  }
  const { app } = await boot(history);
  await app.clock!.pause();
  expect(app.shows("session-second")).toBe(false);
  await app.press("筛选会话");
  await app.press("空白会话");
  await app.press("session-second");
  await app.press("clear-filter");
  expect(app.shows("session-first")).toBe(false);
  expect(app.shows("session-second")).toBe(true);
  await app.type("message", "B");
  expect(app.shows("session-first")).toBe(true);
  expect(app.shows("session-second")).toBe(true);
  await app.keyboard.press("Backspace");
  expect(app.shows("session-first")).toBe(false);
  await app.press("session-s");
  expect(app.value("message")).toBe("原有草稿");
  expect(app.shows("session-first")).toBe(true);
  expect(app.shows("session-second")).toBe(false);
});

test("daily lifecycle: reuse an old blank and manage duplicate rows without switching drafts", async () => {
  const history = fixture("finished", "当前草稿");
  const row = history.snapshot!.sessions[0];
  for (const id of ["one", "two"]) {
    history.snapshot!.sessions.push({
      ...row, id, title: "新建会话", bindings: [], activeBindingId: null, turns: [],
      draft: { ...row.draft, id: "draft-" + id, text: "" },
    });
  }
  const { app, saves, selections, lookups } = await boot(history);
  expect(app.shows("session-one")).toBe(true);
  expect(app.shows("session-two")).toBe(false);
  await app.keyboard.press("mod+n");
  await app.wait(150);
  expect(selections.at(-1)?.current).toBe("one");
  expect(saves).toEqual([]);
  await app.press("session-s");
  await app.press("筛选会话");
  await app.press("空白会话");
  expect(app.shows("session-one")).toBe(true);
  expect(app.shows("session-two")).toBe(true);
  const bounds = app.layout("session-two");
  await app.hover("session-two");
  expect(app.viewStyle("session-menu-two")?.opacity).toBe(1);
  const highlight = app.viewStyle("session-two")?.backgroundColor;
  await app.hover("session-menu-two");
  expect(app.viewStyle("session-two")?.backgroundColor).toBe(highlight);
  expect(app.layout("session-two")).toEqual(bounds);
  await app.press("session-menu-two");
  await app.press("归档会话");
  await app.press("confirm");
  await app.waitFor("session-two", { state: "gone" });
  expect(saves.at(-1)?.sessions.find((c) => c.id === "two")?.archived).toBe(true);
  expect(app.value("message")).toBe("当前草稿");
  await app.rightClick("session-one");
  await app.press("删除会话");
  await app.keyboard.press("escape");
  expect(app.shows("session-one")).toBe(true);
  expect(saves.some((s) => !!s.deleteSession)).toBe(false);
  await app.rightClick("session-one");
  await app.press("删除会话");
  await app.press("confirm");
  await app.waitFor("session-one", { state: "gone" });
  expect(saves.at(-1)?.deleteSession).toBe("one");
  expect(saves.at(-1)?.current).toBe("s");
  expect(app.value("message")).toBe("当前草稿");
  expect(lookups).toEqual(["project"]);
  await app.press("筛选会话");
  await app.press("已归档");
  await app.rightClick("session-two");
  await app.press("恢复会话");
  await app.press("confirm");
  await app.waitFor("session-s");
  expect(saves.at(-1)?.current).toBe("two");
  expect(app.value("message")).toBe("");
});

test("daily lifecycle: an empty thread with a binding is never a new chat", async () => {
  const history = fixture("finished");
  const row = history.snapshot!.sessions[0];
  row.title = "新建会话";
  row.turns = [];
  const { app, saves, lookups } = await boot(history, "directory");
  await app.keyboard.press("mod+n");
  await app.waitFor("项目目录已被替换");
  expect(lookups).toEqual(["project"]);
  expect(saves).toEqual([]);
});

test("daily lifecycle: failed restore keeps the archive filter and lets the user retry", async () => {
  const history = fixture("finished", "当前草稿");
  const snapshot = history.snapshot!;
  const row = snapshot.sessions[0];
  snapshot.sessions.push({
    ...row, id: "archived", archived: true, title: "已归档的草稿", bindings: [], activeBindingId: null, turns: [],
    draft: { ...row.draft, id: "draft-archived", text: "恢复的草稿" },
  });
  const { app, saves, repair } = await boot(history, "write");
  await app.press("筛选会话");
  await app.press("已归档");
  await app.press("session-archived");
  await app.press("confirm");
  await app.waitFor("save-retry");
  expect(app.shows("session-archived")).toBe(true);
  expect(app.shows("session-s")).toBe(false);
  expect(app.value("message")).toBe("当前草稿");
  expect(saves).toEqual([]);
  repair();
  await app.press("session-archived");
  await app.press("confirm");
  await app.waitFor("session-s");
  expect(app.shows("clear-filter")).toBe(false);
  expect(app.value("message")).toBe("恢复的草稿");
});

test("daily lifecycle: failed deletion and unresolved turns both keep the original thread", async () => {
  for (const unknown of [false, true]) {
    const { app, saves } = await boot(fixture(unknown ? "possible" : "finished", "keep me"), unknown ? undefined : "write");
    await app.press("Session menu");
    await app.press("删除会话");
    await app.press("confirm");
    await app.waitFor(unknown ? "请先结束任务并核对未知结果。" : "未保存 · 历史库只读，请检查目录权限。");
    expect(app.value("message")).toBe("keep me");
    expect(saves.some((s) => !s.sessions.length)).toBe(false);
  }
});

test("attachments: keep submitted files on the message and preserve an attachment-only replacement draft", async () => {
  const file = { name: "sample.txt", id: "one", size: 8, mime: "text/plain" as const };
  for (const phase of ["prepared", "bound", "possible"] as const) {
    const history = fixture(phase);
    const row = history.snapshot!.sessions[0];
    row.turns[0].consumed.attachments = [file];
    const { app, saves, lookups } = await boot(history);
    await app.wait(230);
    expect(app.shows("attachment-sent-0")).toBe(true);
    expect(app.shows("attachment-draft-0")).toBe(false);
    expect(saves.at(-1)?.sessions[0].draft.attachments).toBeUndefined();
    expect(saves.at(-1)?.sessions[0].turns[0].consumed.attachments).toEqual([file]);
    expect(saves.at(-1)?.sessions[0].needsReview).toBe(phase === "possible");
    expect(lookups).toEqual([]);
  }
  const history = fixture("bound");
  const session = history.snapshot!.sessions[0];
  session.turns[0].consumed.attachments = [file];
  session.draft.attachments = [{ ...file, id: "two", name: "new.txt" }];
  const { app, saves } = await boot(history);
  await app.wait(230);
  expect(app.value("message")).toBe("");
  expect(saves.at(-1)?.sessions[0].draft.attachments?.[0].name).toBe("new.txt");
});

test("attachments: handoff never adds past file names or contents to the excerpt", () => {
  const session = fixture("finished").snapshot!.sessions[0];
  session.turns[0].consumed.attachments = [
    { name: "unshared.txt", id: "one", size: 8, mime: "text/plain", data: "unshared-payload" },
  ];
  const text = contextFor({ turns: session.turns, hiddenReplies: new Set() }, "opencode");
  expect(text.includes("first message")).toBe(true);
  expect(text.includes("unshared")).toBe(false);
});

test("attachments: failed draft saves retry the bytes and successful saves release them", async () => {
  const data = fixture("finished").snapshot!;
  const file = { name: "sample.txt", id: "one", size: 3, mime: "text/plain" as const, data: "YWJj" };
  data.sessions[0].draft.attachments = [file];
  const writes: Snapshot[] = [];
  const commit = writer((revision) => ({ ...data, revision }), async (raw) => {
    writes.push(JSON.parse(raw));
    if (writes.length === 1) throw new Error("unavailable");
  }, async () => {});
  await commit().catch(() => {});
  await commit();
  await commit();
  expect(writes.map((s) => s.sessions[0].draft.attachments?.[0].data)).toEqual(["YWJj", "YWJj", undefined]);
});

test("timeline: hover reveals the sent time and copy actions without moving the answer", async () => {
  const history = fixture("finished", "保留草稿");
  const turn = history.snapshot!.sessions[0].turns[0];
  Object.assign(turn, { sentAt: new Date(2026, 11, 28, 11, 31).getTime(), durationMs: 277999 });
  const { app, lookups } = await boot(history);
  const y = app.layout("message-1")!.y;
  expect(app.shows("复制消息")).toBe(false);
  await app.hover("message-0");
  expect(app.shows("11:31 AM")).toBe(true);
  await app.press("复制消息");
  expect(app.clipboard()).toBe("first message");
  await app.press("复制提示词链接");
  expect(app.clipboard()).toBe("kavo://prompt?text=first%20message");
  expect(app.value("message")).toBe("保留草稿");
  expect(app.layout("message-1")!.y).toBe(y);
  await app.hover("message-1");
  expect(app.shows("复制消息")).toBe(false);
  expect(app.shows("工作了 4 分 37 秒")).toBe(true);
  expect(app.shows("turn-fold-0")).toBe(false);
  expect(lookups).toEqual([]);
});

test("timeline: a folded turn keeps its final answer, warnings and file changes visible", async () => {
  const history = fixture("finished");
  const turn = history.snapshot!.sessions[0].turns[0];
  Object.assign(turn, { sentAt: 1790285131896, durationMs: 277000 });
  turn.items.splice(1, 0,
    { id: "info", nativeId: "info", kind: "reply", text: "intermediate" },
    { id: "tools", nativeId: "", kind: "tools", calls: [
      { id: "one", action: "Run", state: "failed", target: "test", cwd: "", invocation: "", output: "" },
      { id: "two", action: "Patch", state: "done", target: "file.ts", cwd: "", invocation: "", output: "" },
    ] },
  );
  const { app } = await boot(history);
  expect(app.shows("recorded answer")).toBe(true);
  expect(app.shows("intermediate")).toBe(false);
  expect(app.shows("patch-file.ts")).toBe(true);
  expect(app.shows("tool-one")).toBe(false);
  expect(app.texts("turn-fold-0").join("")).toContain("工作了 4 分 37 秒");
  expect(app.texts("turn-fold-0").join("")).toContain("1 次失败");
  await app.press("turn-fold-0");
  expect(app.shows("tool-one")).toBe(true);
  expect(app.shows("intermediate")).toBe(true);
  await app.press("turn-fold-0");
  expect(app.shows("intermediate")).toBe(false);
  expect(app.shows("recorded answer")).toBe(true);
});

test("timeline: editing rewinds only on confirmation and restores original input without sending", async () => {
  const history = fixture("finished");
  const session = history.snapshot!.sessions[0];
  const first = session.turns[0];
  session.turns.push({ ...first, key: "later", turnId: "second",
    items: [{ id: "later/0", nativeId: "", kind: "user", text: "later" }] });
  const { app, saves, lookups } = await boot(history);
  await app.hover("message-0");
  await app.press("从这里编辑");
  expect(app.accessibility("rewind-files")?.disabled).toBe(true);
  await app.press("rewind-cancel");
  expect(app.shows("later")).toBe(true);
  expect(saves).toEqual([]);
  await app.hover("message-0");
  await app.press("从这里编辑");
  await app.press("rewind-keep");
  await app.waitFor("remove-reference-draft.md");
  expect(app.value("message")).toBe("first message");
  expect(app.shows("later")).toBe(false);
  expect(app.shows("recorded answer")).toBe(false);
  expect(saves[0].sessions[0].turns.length).toBe(0);
  expect(saves[0].sessions[0].bindings.some((b) => b.threadId === "orig")).toBe(false);
  expect(lookups).toEqual([]);
});

test("timeline: pasting a prompt link into an empty composer only restores visible text", async () => {
  const { app, lookups } = await boot(fixture("finished"));
  await app.paste("message", { text: "kavo://prompt?text=%E4%B8%AD%20%26%20%2B%0Aline" });
  expect(app.value("message")).toBe("中 & +\nline");
  await app.paste("message", { text: "kavo://prompt?text=extra" });
  expect(app.value("message")).toContain("kavo://prompt?text=extra");
  expect(lookups).toEqual([]);
});

test("timeline: text-only steps fold and a failed rewind leaves history and draft unchanged", async () => {
  const history = fixture("finished", "new draft");
  const turn = history.snapshot!.sessions[0].turns[0];
  Object.assign(turn, { sentAt: 1800000000000, durationMs: 45000 });
  turn.items.splice(1, 0, { id: "one", nativeId: "one", kind: "reply", text: "intermediate" });
  const { app, saves } = await boot(history, "write");
  expect(app.shows("intermediate")).toBe(false);
  await app.press("turn-fold-0");
  expect(app.shows("intermediate")).toBe(true);
  await app.hover("message-0");
  await app.press("从这里编辑");
  await app.press("rewind-keep");
  await app.press("rewind-cancel");
  expect(app.shows("recorded answer")).toBe(true);
  expect(app.value("message")).toBe("new draft");
  expect(saves).toEqual([]);
});

test("timeline: an unconfirmed outcome cannot be rewound", async () => {
  const { app } = await boot(fixture("possible"));
  await app.hover("message-0");
  expect(app.accessibility("从这里编辑")?.disabled).toBe(true);
  expect(app.shows("工作了 0 秒")).toBe(false);
});

test("timeline: opening an external prompt link needs consent and preserves the current draft", async () => {
  const history = fixture("finished", "keep this");
  history.snapshot!.sessions[0].draft.settings = { ...settings, mode: "autoEdit" };
  const { app, lookups } = await boot(history, undefined, "kavo://prompt?text=%2Ftest%20link");
  await app.waitFor("填入草稿");
  expect(app.value("message")).toBe("keep this");
  await app.press("confirm");
  await app.waitUntil(() => app.value("message") === "/test link");
  expect(app.shows("逐次确认")).toBe(true);
  expect(app.shows("recorded answer")).toBe(false);
  expect(lookups).toEqual([]);
  await app.press("Offline");
  await app.waitFor("recorded answer");
  expect(app.shows("自动编辑")).toBe(true);
  expect(app.value("message")).toBe("keep this");
});

test("timeline: rewinding an OpenCode thread keeps legacy summaries hidden", async () => {
  const history = fixture("finished", "", "opencode");
  history.openCodeSummaries = [["auto", "orig"]];
  const row = history.snapshot!.sessions[0];
  const first = row.turns[0];
  first.items.push({ id: "k/2", nativeId: "auto", kind: "reply", text: "internal auto" });
  row.turns.push({ ...first, key: "later", turnId: "later",
    items: [{ id: "l/0", nativeId: "", kind: "user", text: "later" }] });
  const { app, saves } = await boot(history);
  await app.hover("later");
  await app.press("从这里编辑");
  await app.press("rewind-keep");
  await app.waitFor("remove-reference-draft.md");
  expect(app.shows("internal auto")).toBe(false);
  const { rewind: _, ...snapshot } = saves.at(-1)!;
  const reopened = await boot({ snapshot, receipts: [] });
  expect(reopened.app.shows("recorded answer")).toBe(true);
  expect(reopened.app.shows("internal auto")).toBe(false);
});

test("daily side: activity stays bounded, includes recent progress and excludes sensitive tool details", () => {
  const items: Item[] = Array.from({ length: 16 }, (_, i) => ({
    kind: "reply", id: String(i), nativeId: "", text: "进度-" + i + " " + "🌲".repeat(1000),
  }));
  items.push({ kind: "tools", id: "calls", nativeId: "", calls: [{
    id: "call", action: "Run", target: "", invocation: "cargo test --token raw-argument",
    state: "done", output: "private-output", cwd: "/repo", truncated: false, exitCode: 0,
  }] });
  items.push({ kind: "reply", id: "last", nativeId: "", text: "最新进展 password=private-value" });
  const digest = sideActivity("任务 secret=private-key", items, "/repo");
  expect(digest.length <= 8000).toBe(true);
  expect(digest.includes("任务")).toBe(true);
  expect(digest.includes("进度-0 ")).toBe(false);
  expect(digest.includes("进度-15 ")).toBe(true);
  expect(digest.includes("cargo test")).toBe(true);
  expect(digest.includes("最新进展")).toBe(true);
  expect(digest.includes("private-")).toBe(false);
  expect(digest.includes("raw-argument")).toBe(false);
  expect(/[\uD800-\uDFFF]/u.test(digest)).toBe(false);
});

test("handoff selection: retain user corrections ahead of long replies, require opt-in for sources", () => {
  const [turn] = fixture("finished").snapshot!.sessions[0].turns;
  const turns = Array.from({ length: 10 }, (_, i) => ({
    ...turn,
    key: "turn-" + i,
    consumed: {
      ...turn.consumed, text: "任务-" + i,
      quotes: i === 4 ? [{ id: "q", turnStart: 0, messageIndex: 1, text: "选中原文", comment: "保留旧版接口，不改数据库" }] : [],
    },
    items: [{ id: "reply", nativeId: "", kind: "reply" as const, text: "长回复".repeat(1600) }],
  }));
  const fresh = { turns, hiddenReplies: new Set<Item>(), contextStarts: [2, 7] };
  const selection = handoffOptions(fresh, "opencode");
  expect(selection.every((entry) => entry.turn >= 8)).toBe(true);
  expect(contextFor(fresh, "opencode").includes("任务-9")).toBe(true);
  expect(contextFor(fresh, "opencode").includes("任务-6")).toBe(false);
  const text = contextFor({ turns, hiddenReplies: new Set() }, "opencode");
  expect(text.includes("保留旧版接口，不改数据库")).toBe(true);
  expect(text.includes("任务-0")).toBe(true);
  expect(text.includes("任务-9")).toBe(true);
  expect(text.includes("选中原文")).toBe(false);
  expect(text.includes("draft.md")).toBe(false);
  expect(text.length <= 16000).toBe(true);
});

test("queue restore: reopening keeps the queued message paused and the editor independent", async () => {
  const history = fixture("finished", "另一份草稿");
  const session = history.snapshot!.sessions[0];
  session.queued = { ...session.draft, text: "待发内容", files: ["one.ts"] };
  const { app, lookups } = await boot(history);
  await app.waitFor("queue-paused");
  expect(app.value("message")).toBe("另一份草稿");
  await app.clear("message");
  await app.press("queue-edit");
  expect(app.value("message")).toBe("待发内容");
  expect(app.shows("queue-paused")).toBe(false);
  expect(lookups).toEqual([]);
});

test("handoff selection: picker may recover clipped tails but never hidden summaries or earlier exclusions", () => {
  const [turn] = fixture("finished").snapshot!.sessions[0].turns;
  const boundary = {
    ...turn, key: "boundary",
    consumed: { ...turn.consumed, handoff: { target: "opencode" as const, context: "approved subset", settings } },
  };
  const current = {
    ...turn, key: "current",
    consumed: { ...turn.consumed, text: "x".repeat(1998) + "😀只允许手动加入", files: [] },
  };
  const log = { turns: [turn, boundary, current], hiddenReplies: new Set(current.items) };
  expect(contextFor(log, "opencode").includes("只允许手动加入")).toBe(false);
  const choices = handoffOptions(log, "opencode").map((entry) => entry.text).join("\n");
  expect(choices.includes("😀只允许手动加入")).toBe(true);
  expect(choices.includes("first message")).toBe(false);
  expect(choices.includes("recorded answer")).toBe(false);
  expect(choices.includes("@draft.md")).toBe(false);
});

for (const phase of ["bound", "possible"] as const) {
  test("message question recovery with receipt " + phase, async () => {
    const history = fixture(phase, "independent");
    const row = history.snapshot!.sessions[0];
    row.bindings[0].threadId = "orig";
    const source = fixture("finished").snapshot!.sessions[0].turns[0];
    row.turns.unshift({ ...source, key: "ask" });
    row.pendingQuestions = [{ turnKey: "ask", nativeId: "answer", threadId: "orig", bindingId: "b",
      prompts: [{ question: "Where?" }], respondingTurn: "k" }];
    const { app, lookups, saves } = await boot(history);
    await app.waitUntil(() => saves.length > 0);
    const saved = saves.at(-1)!.sessions[0];
    expect(saved.pendingQuestions?.length ?? 0).toBe(phase === "bound" ? 1 : 0);
    expect(saved.pendingQuestions?.[0]?.respondingTurn).toBe(undefined);
    expect(saved.needsReview).toBe(phase === "possible");
    expect(app.shows("codex-question")).toBe(phase === "bound");
    expect(app.value("message")).toBe("independent");
    expect(lookups).toEqual([]);
  });
}

for (const phase of ["bound", "possible"] as const) {
  test("queue restore: pending selected message with receipt " + phase, async () => {
    const history = fixture(phase, "independent");
    const session = history.snapshot!.sessions[0];
    session.queue = ["head", "tail"].map((text) => ({ key: text, draft: { ...session.draft, text } }));
    session.queuePending = { key: "middle", index: 1 };
    const { app, lookups, saves } = await boot(history);
    await app.waitFor("queue-paused");
    await app.waitUntil(() => saves.length > 0);
    const row = saves.at(-1)!.sessions[0];
    expect(row.queue?.map((entry) => entry.draft.text)).toEqual(
      phase === "bound" ? ["head", "first message", "tail"] : ["head", "tail"],
    );
    expect(row.queuePending).toBe(undefined);
    expect(row.needsReview).toBe(phase === "possible");
    expect(app.value("message")).toBe("independent");
    expect(lookups).toEqual([]);
  });
}

test("handoff selection: preserve failed and interrupted requests with confirmed corrections and safe evidence", () => {
  for (const status of ["failed", "interrupted"] as const) {
    const [turn] = fixture("finished").snapshot!.sessions[0].turns;
    turn.status = status;
    turn.consumed.text = "修复搜索 token=not-for-transfer";
    const tool = {
      id: "test", action: "Run", state: "failed", target: "bun test --token untrusted-argument",
      invocation: "bun test --token untrusted-argument", output: "private-stdout", cwd: "/private/work", exitCode: 2,
    };
    turn.items.push(
      { kind: "status", id: "s", nativeId: "", text: "已补充到本轮\n保留排序" },
      { kind: "error", id: "e", nativeId: "", text: "本轮失败 private-error" },
      { kind: "error", id: "u", nativeId: "", text: "这条补充未获确认，请核对原线程，避免重复发送。\n未确认建议" },
      { kind: "tools", id: "tools", nativeId: "", calls: [
        tool,
        { ...tool, id: "patch", action: "Patch", target: "/private/work/src/main.ts", invocation: "private-patch", state: "done" },
        { ...tool, id: "stopped", target: "curl private-host", invocation: "curl private-host", state: "stopped", exitCode: null },
        { ...tool, id: "mcp", action: "Tool", target: "private-tool" },
      ] },
    );
    const log = { turns: [turn], hiddenReplies: new Set<typeof turn.items[number]>() };
    const text = contextFor(log, "opencode");
    expect(text.includes("修复搜索")).toBe(true);
    expect(text.includes(status === "failed" ? "已失败" : "已中断")).toBe(true);
    expect(text.includes("保留排序")).toBe(true);
    expect(text.includes("bun test")).toBe(true);
    expect(text.includes("退出码 2")).toBe(true);
    expect(text.includes("文件修改")).toBe(true);
    expect(text.includes("已停止")).toBe(true);
    expect(text.includes("main.ts")).toBe(false);
    expect(text.includes("recorded answer")).toBe(false);
    const choices = handoffOptions(log, "opencode").map((e) => e.text).join("\n");
    expect(choices.includes("src/main.ts")).toBe(true);
    expect(choices.includes("recorded answer")).toBe(true);
    expect(choices.includes("未完成的回复")).toBe(true);
    for (const secret of ["private", "not-for-transfer", "untrusted-argument", "未确认建议"]) {
      expect(text.includes(secret)).toBe(false);
      expect(choices.includes(secret)).toBe(false);
    }
    expect(contextFor(log, "codex")).toBe("");
  }
});

test("handoff selection: failed transfer uses only the edited selection on retry, even across another failed turn", () => {
  const [turn] = fixture("finished").snapshot!.sessions[0].turns;
  for (const status of ["failed", "notSent"] as const) {
    const boundary = {
      ...turn, key: "boundary", status,
      consumed: { ...turn.consumed, handoff: { target: "opencode" as const, context: "edited only", settings } },
    };
    const current = {
      ...turn, key: "current", status: "interrupted" as const, items: [],
      consumed: { ...turn.consumed, text: "新任务", files: [] },
    };
    const log = { turns: [turn, boundary, current], hiddenReplies: new Set<typeof turn.items[number]>() };
    const text = contextFor(log, "opencode");
    expect(text.startsWith("edited only")).toBe(true);
    expect(text.includes("新任务")).toBe(true);
    expect(text.includes("缺少")).toBe(true);
    boundary.consumed.handoff.context = "";
    const choices = handoffOptions(log, "opencode").map((e) => e.text).join("\n");
    expect(choices.includes("新任务")).toBe(true);
    expect(choices.includes("first message")).toBe(false);
    expect(choices.includes("recorded answer")).toBe(false);
    expect(choices.includes("draft.md")).toBe(false);
  }
});

test("handoff selection: pending, unknown, unsent turns and compaction commands stay out of the picker", () => {
  const [turn] = fixture("finished").snapshot!.sessions[0].turns;
  for (const status of ["unknown", "pending", "notSent"] as const) {
    turn.status = status;
    expect(handoffOptions({ turns: [turn], hiddenReplies: new Set() }, "opencode")).toEqual([]);
  }
  turn.status = "interrupted";
  turn.items[0] = { id: "u", nativeId: "", kind: "user", text: "/compact" };
  turn.consumed.text = "";
  expect(handoffOptions({ turns: [turn], hiddenReplies: new Set() }, "opencode")).toEqual([]);
});

test("handoff: opt into paths and unfinished replies separately, exclude evidence without losing edits", async () => {
  const history = fixture("finished", "next draft", "opencode");
  const [turn] = history.snapshot!.sessions[0].turns;
  turn.status = "interrupted";
  turn.items.push({ kind: "tools", id: "k/2", nativeId: "", calls: [
    { id: "edit", action: "Patch", state: "done", target: "/missing/project/changed.ts", invocation: "raw patch", cwd: "", output: "" },
  ] });
  const { app, saves } = await boot(history);
  await app.press("model-picker");
  await app.press("codex-filter");
  await app.waitFor("model-other");
  await app.press("model-other");
  await app.keyboard.press("escape");
  await app.press("handoff-preview");
  await app.waitFor("handoff-context");
  await app.setViewport(780, 520);
  expect(app.layout("handoff-save")?.clipped).toBe(false);
  const initial = app.value("handoff-context")!;
  expect(initial.includes("文件修改")).toBe(true);
  expect(initial.includes("changed.ts")).toBe(false);
  expect(initial.includes("recorded answer")).toBe(false);
  await app.type("handoff-context", "\n\n补充说明");
  await app.press("handoff-filter-evidence");
  expect(app.shows("excerpt-k-1")).toBe(false);
  await app.press("excerpt-k-2");
  await app.press("handoff-filter-source");
  await app.press("excerpt-k-3");
  await app.press("handoff-filter-reply");
  await app.press("excerpt-k-4");
  const edited = app.value("handoff-context")!;
  expect(edited.includes("补充说明")).toBe(true);
  expect(edited.includes("文件修改")).toBe(false);
  expect(edited.includes("changed.ts")).toBe(true);
  expect(edited.includes("recorded answer")).toBe(true);
  expect(edited.includes("未完成的回复")).toBe(true);
  expect(edited.includes("raw patch")).toBe(false);
  expect(edited.includes("/missing/project")).toBe(false);
  await app.press("handoff-save");
  await app.wait(250);
  expect(saves.at(-1)?.sessions[0].draft.handoff?.context).toBe(edited);
  expect(app.value("message")).toBe("next draft");
});

test("handoff selection: review feedback and legacy inline comments never automatically include their source", () => {
  const [turn] = fixture("finished").snapshot!.sessions[0].turns;
  turn.consumed = {
    ...turn.consumed,
    text: "请检查\n\n审查 first.ts:3（未暂存 · 新）\n> legacy-code\n> second-line\n批注：确认旧逻辑",
    reviews: [{ id: "review", path: "last.ts", source: "worktree", start: 6, end: 6, side: "new",
      version: "", location: "last.ts:6（未暂存 · 新）", code: "new-code", comment: "请改新逻辑" }],
  };
  const log = { turns: [turn], hiddenReplies: new Set<typeof turn.items[number]>() };
  const text = contextFor(log, "opencode");
  expect(text.includes("请检查")).toBe(true);
  expect(text.includes("确认旧逻辑")).toBe(true);
  expect(text.includes("请改新逻辑")).toBe(true);
  const picker = handoffOptions(log, "opencode").map((e) => e.text).join("\n");
  for (const item of ["first.ts", "last.ts", "legacy-code", "second-line", "new-code"]) {
    expect(text.includes(item)).toBe(false);
    expect(picker.includes(item)).toBe(true);
  }
});

test("handoff selection: incomplete secrets, unconfirmed tools and shell arguments stay private", () => {
  const [turn] = fixture("finished").snapshot!.sessions[0].turns;
  turn.status = "failed";
  turn.items.push(
    { id: "p", kind: "reply", nativeId: "", text: "note\n-----BEGIN OPENSSH PRIVATE KEY-----\nprivate-fragment" },
    { id: "calls", kind: "tools", nativeId: "", calls: [
      { id: "c", action: "Run", invocation: "/bin/zsh -lc 'npm test --key private-flag'", target: "", cwd: "", output: "", state: "unknown" },
      { id: "d", action: "Run", invocation: "bun test || true", target: "", cwd: "", output: "", state: "done", exitCode: 0 },
      { id: "e", action: "Patch", invocation: "", target: "/private/outside\n../private-home", cwd: "/other", output: "", state: "denied" },
    ] },
  );
  const log = { turns: [turn], hiddenReplies: new Set<typeof turn.items[number]>() };
  const text = contextFor(log, "opencode");
  expect(text.includes("npm test · 结果未知 · 缺少退出码")).toBe(true);
  expect(text.includes("bun test")).toBe(false);
  expect(text.includes("文件修改 · 已拒绝")).toBe(true);
  const picker = handoffOptions(log, "opencode").map((e) => e.text).join("\n");
  expect(picker.includes("note")).toBe(true);
  expect(picker.includes("private")).toBe(false);
});

for (const phase of ["bound", "possible"] as const) {
  test("queue restore: interrupted provider switch with receipt " + phase, async () => {
    const history = fixture(phase, "independent");
    const row = history.snapshot!.sessions[0];
    const target = { harness: "codex" as const, model: settings.model, effort: settings.effort, history: true, source: "/missing/codex" };
    row.bindings.push({ id: "a", harness: "opencode", threadId: "orig", command: "/missing/opencode", confirmedModel: "saved" });
    row.turns[0].consumed.harness = "opencode";
    row.turns[0].consumed.handoff = { target: "codex", settings, context: "excerpt" };
    row.queuePending = { key: "picked", index: 0, target };
    const { app, saves, lookups } = await boot(history);
    await app.waitUntil(() => saves.length > 0);
    const saved = saves.at(-1)!.sessions[0];
    expect(saved.activeBindingId).toBe(phase === "bound" ? "a" : "b");
    expect(saved.queue?.[0]?.target).toEqual(phase === "bound" ? target : undefined);
    expect(saved.queue?.[0]?.draft.handoff).toBe(undefined);
    expect(saved.needsReview).toBe(phase === "possible");
    expect(saved.draft.text).toBe("independent");
    expect(lookups).toEqual([]);
  });
}

test("find: session snippet reveals repeated rendered hits and returns to the previous reading position", async () => {
  const history = fixture("finished", "untouched draft");
  const gap = Array.from({ length: 55 }, (_, i) => "Paragraph " + i).join("\n\n");
  Object.assign(history.snapshot!.sessions[0].turns[0].items[1], {
    text: "**Find**.me\n\n" + gap + "\n\nFind.me\n\n" + gap + "\n\nFIND.me\n\n" + gap,
  });
  const { app, lookups } = await boot(history);
  await app.wait(160);
  const y = () => app.layout("message-1")!.y;
  const before = y();
  await app.keyboard.press("mod+k");
  await app.type("session-search", "find.me");
  await app.submit("session-search");
  await app.waitFor("find-input");
  await app.wait(160);
  expect(app.value("find-input")).toBe("find.me");
  expect(app.shows("1 / 3")).toBe(true);
  expect(y()).toBeGreaterThan(before + 1000);
  const first = y();
  await app.keyboard.press("enter");
  await app.wait(160);
  expect(app.shows("2 / 3")).toBe(true);
  expect(y()).toBeLessThan(first - 600);
  await app.keyboard.press("shift+enter");
  await app.waitFor("1 / 3");
  await app.press("上一处匹配");
  await app.waitFor("3 / 3");
  await app.keyboard.press("escape");
  await app.wait(160);
  expect(app.shows("find-input")).toBe(false);
  expect(y()).toBe(before);
  expect(app.value("message")).toBe("untouched draft");
  expect(lookups).toEqual([]);
});

test("find: local search includes the user and every reply but leaves the draft alone", async () => {
  const { app } = await boot(twoReplies());
  await app.keyboard.press("mod+f");
  await app.type("find-input", "second");
  await app.waitFor("1 / 2");
  await app.submit("find-input");
  await app.waitFor("2 / 2");
  await app.type("find-input", "???");
  await app.waitFor("无匹配");
  await app.press("关闭查找");
  expect(app.value("message")).toBe("");
});

test("find: project links keep UTF-16 columns and line ranges inside the project", () => {
  expect(fileLink("App.tsx:529:12", "/p")).toEqual({ path: "App.tsx", location: { line: 529, end: 529, column: 12 } });
  expect(fileLink("file:///p/src/hello%20world.ts#L529-L532", "/p")).toEqual({
    path: "src/hello world.ts", location: { line: 529, end: 532 },
  });
  expect(fileLink("./src/file.ts:8", "/p")).toEqual({ path: "src/file.ts", location: { line: 8, end: 8 } });
  expect(fileLink("/pp/App.tsx:15", "/p")).toBe(undefined);
  expect(fileLink("src/%2e%2e/file:1", "/p")).toBe(undefined);
  expect(fileLink("https://example.org/file#L5", "/p")).toEqual({ external: true });
});

test("find: opening a code link centers the requested source line and Back preserves the draft", async () => {
  const history = fixture("finished", "draft");
  Object.assign(history.snapshot!.sessions[0].turns[0].items[1], {
    text: "[Open source](App.tsx#L529-L532)\n\n" + "long text in a long reply ".repeat(550),
  });
  const source = Array.from({ length: 600 }, (_, i) => "row" + (i + 1)).join("\n");
  const { app } = await boot(history, undefined, undefined, source);
  await app.scroll("transcript", -20000);
  await app.wait(160);
  const top = app.layout("message-1")!.y;
  await app.press("text:Open source", { position: { x: 10, y: 10 } });
  await app.waitFor("file-source");
  await app.waitFor("text:row529");
  expect(app.shows("text:row1")).toBe(false);
  await app.keyboard.press("mod+f");
  await app.paste("find-input", { text: "row123" });
  await app.waitFor("text:row123");
  await app.keyboard.press("escape");
  await app.waitFor("text:row529");
  await app.press("Back");
  await app.wait(200);
  expect(app.layout("message-1")!.y).toBe(top);
  expect(app.value("message")).toBe("draft");
});

test("find: selecting a different session mounts only the matching turn and returns to the tail", async () => {
  const history = fixture("finished", "old draft");
  const snapshot = history.snapshot!;
  const session = snapshot.sessions[0];
  const first = session.turns[0];
  session.turns = Array.from({ length: 80 }, (_, i) => ({
    ...first, key: "t" + i, turnId: "t" + i,
    items: [
      { kind: "user", id: i + "/0", nativeId: "", text: "prompt " + i },
      { kind: "reply", id: i + "/1", nativeId: "r" + i, text: i === 8 ? "target hit" : "reply " + i },
    ],
  }));
  snapshot.sessions.push({
    ...session, id: "other", title: "Other", bindings: [], activeBindingId: null, turns: [],
    draft: { ...session.draft, id: "other/draft", text: "elsewhere" },
  });
  snapshot.current = "other";
  const { app } = await boot(history);
  await app.keyboard.press("mod+k");
  await app.type("session-search", "target hit");
  await app.press("id:session-results >> Offline");
  await app.waitFor("find-input");
  await app.wait(220);
  const viewport = app.layout("transcript")!;
  const reply = app.layout("message-17")!;
  expect(reply.y).toBeGreaterThan(viewport.y - 1);
  expect(reply.y).toBeLessThan(viewport.y + viewport.height);
  await app.keyboard.press("escape");
  await app.waitFor("message-159");
  expect(app.value("message")).toBe("old draft");
  await app.press("session-other");
  expect(app.value("message")).toBe("elsewhere");
  expect(app.shows("find-input")).toBe(false);
});

test("find: first match deep inside a code block is visible even in a virtual list", async () => {
  const history = fixture("finished");
  Object.assign(history.snapshot!.sessions[0].turns[0].items[1], {
    text: "```ts\n" + "const x = 1;\n".repeat(80) + "const target = 1;\n" + "const y = 2;\n".repeat(80) + "```",
  });
  const { app } = await boot(history);
  await app.keyboard.press("mod+f");
  await app.type("find-input", "target");
  await app.waitFor("1 / 1");
  await app.wait(200);
  const reply = app.layout("message-1")!;
  expect(reply.y).toBeLessThan(-900);
  expect(reply.y).toBeGreaterThan(-2000);
});

test("find: temporarily reveal a matching intermediate answer without changing the fold", async () => {
  const history = fixture("finished");
  const turn = history.snapshot!.sessions[0].turns[0];
  turn.durationMs = 5600;
  turn.items.splice(1, 0, { id: "k/intermediate", nativeId: "middle", kind: "reply", text: "intermediate detail" });
  const { app } = await boot(history);
  expect(app.shows("intermediate detail")).toBe(false);
  await app.keyboard.press("mod+k");
  await app.type("session-search", "detail");
  await app.submit("session-search");
  await app.waitFor("intermediate detail");
  expect(app.shows("recorded answer")).toBe(true);
  await app.keyboard.press("escape");
  expect(app.shows("intermediate detail")).toBe(false);
});

function commentedDraft() {
  const history = twoReplies();
  const { draft } = history.snapshot!.sessions[0];
  draft.text = "保留草稿";
  draft.quotes = [
    { id: "a", turnStart: 0, messageIndex: 0, text: "first message", comment: "核对问题" },
    { id: "b", turnStart: 0, messageIndex: 1, text: "recorded answer", comment: "补充依据" },
    { id: "reply", turnStart: 2, messageIndex: 3, text: "second answer", comment: "", reply: true },
  ];
  return history;
}

test("quote cards: hovering reveals only that card's close button without moving the draft", async () => {
  const { app, saves } = await boot(commentedDraft());
  expect(app.texts("quote-chip-1")).toEqual(["核对问题“first message”"]);
  expect(app.viewStyle("quote-chip-1")?.backgroundColor).toBe("#191919ff");
  const card = app.layout("quote-chip-1");
  const editor = app.layout("message");
  expect(app.viewStyle("quote-close-1")?.effectiveOpacity).toBe(0);
  await app.hover("quote-chip-1");
  expect(app.viewStyle("quote-close-1")?.effectiveOpacity).toBe(1);
  expect(app.viewStyle("quote-close-2")?.effectiveOpacity).toBe(0);
  expect(app.layout("quote-chip-1")).toEqual(card);
  expect(app.layout("message")).toEqual(editor);
  await app.hover("quote-chip-2");
  expect(app.viewStyle("quote-close-1")?.effectiveOpacity).toBe(0);
  await app.hover("quote-chip-1");
  await app.press("quote-close-1");
  expect(app.shows("quote-comment-popover")).toBe(false);
  expect(app.texts("quote-chip-1")).toEqual(["补充依据“recorded answer”"]);
  expect(app.shows("quote-pin-1")).toBe(true);
  expect(app.shows("quote-pin-2")).toBe(false);
  expect(app.shows("reply-banner")).toBe(true);
  expect(app.value("message")).toBe("保留草稿");
  await app.wait(250);
  expect(saves.at(-1)?.sessions[0].draft.quotes?.map((q) => q.id)).toEqual(["b", "reply"]);
});

test("quote cards: keyboard focus reveals the close button for the focused card", async () => {
  const { app } = await boot(commentedDraft());
  for (let i = 0; i < 6 && !app.viewStyle("quote-close-2")?.effectiveOpacity; i++) {
    await app.keyboard.press("shift+tab");
  }
  expect(app.viewStyle("quote-close-1")?.effectiveOpacity).toBe(0);
  expect(app.viewStyle("quote-close-2")?.effectiveOpacity).toBe(1);
  await app.keyboard.press("enter");
  expect(app.shows("quote-chip-2")).toBe(false);
  expect(app.value("message")).toBe("保留草稿");
});

test("quote cards: the numbered list edits and removes individual quotes and leaves the reply intact", async () => {
  const { app } = await boot(commentedDraft());
  await app.press("quote-actions");
  const card = app.layout("quote-chip-2")!;
  const actions = app.layout("quote-actions")!;
  const menu = app.layout("quote-actions-menu")!;
  expect(actions.x).toBeGreaterThanOrEqual(card.x + card.width);
  expect(menu.x + menu.width).toBe(actions.x + actions.width);
  expect(menu.y + menu.height).toBeLessThan(actions.y);
  expect(app.texts("quote-detail-1").join("")).toContain("first message");
  expect(app.texts("quote-detail-2").join("")).toContain("补充依据");
  expect(app.shows("quote-detail-3")).toBe(false);
  expect(app.shows("id:quote-actions-menu >> text:全部移除")).toBe(true);
  await app.press("quote-edit-2");
  expect(app.shows("quote-actions-menu")).toBe(false);
  expect(app.value("quote-comment-input")).toBe("补充依据");
  await app.clear("quote-comment-input");
  await app.type("quote-comment-input", "已确认");
  await app.press("quote-comment-save");
  expect(app.texts("quote-chip-2")).toEqual(["已确认“recorded answer”"]);
  await app.press("quote-actions");
  await app.press("quote-remove-1");
  expect(app.texts("quote-chip-1")).toEqual(["已确认“recorded answer”"]);
  await app.press("quote-actions");
  await app.press("quote-clear-all");
  expect(app.shows("quote-chip-1")).toBe(false);
  expect(app.shows("quote-actions")).toBe(false);
  expect(app.shows("reply-banner")).toBe(true);
  expect(app.value("message")).toBe("保留草稿");
});

test("quote cards: long quotes leave the menu and clear action reachable in a small window", async () => {
  const history = commentedDraft();
  const { draft } = history.snapshot!.sessions[0];
  draft.quotes = Array.from({ length: 8 }, (_, index) => ({
    id: "q" + index, turnStart: -1, messageIndex: -1,
    text: "选中的内容".repeat(24), comment: "进一步核对这段话".repeat(8),
  }));
  const { app, saves } = await boot(history);
  await app.setViewport(780, 520);
  await app.paste("message", { text: "长草稿\n".repeat(20) });
  const draftText = app.value("message");
  await app.press("quote-actions");
  expect(app.layout("quote-actions")?.clipped).toBe(false);
  const menu = app.layout("quote-actions-menu")!;
  expect(menu.clipped).toBe(false);
  expect(menu.y + menu.height).toBeLessThan(app.layout("quote-actions")!.y);
  expect(app.layout("quote-clear-all")?.clipped).toBe(false);
  await app.scroll("quote-list", 5000);
  await app.press("quote-remove-8");
  expect(app.value("message")).toBe(draftText);
  await app.wait(250);
  expect(saves.at(-1)?.sessions[0].draft.quotes?.map((q) => q.id)).toEqual(["q0", "q1", "q2", "q3", "q4", "q5", "q6"]);
});

test("excerpt: offline drafts keep frozen code, terminal lines and ordinary quote pins across a restart", async () => {
  const data = fixture("finished", "保留我的草稿");
  const { draft } = data.snapshot!.sessions[0];
  draft.quotes = [
    { id: "a", turnStart: -1, messageIndex: -1, source: { kind: "file", path: "src/old.ts", line: 3 }, text: "  original\nreturn 1;", comment: "" },
    { id: "b", turnStart: -1, messageIndex: -1, source: { kind: "terminal", number: 2, line: 15 }, text: "error details", comment: "" },
    { id: "c", turnStart: 0, messageIndex: 0, text: "first message", comment: "" },
  ];
  const { app, saves, lookups } = await boot(data);
  expect(app.shows("quote-pin-1")).toBe(false);
  expect(app.shows("quote-pin-3")).toBe(true);
  await app.press("quote-chip-1");
  await app.waitFor("excerpt-text");
  expect(app.value("excerpt-text")).toBe("  original\nreturn 1;");
  await app.type("quote-comment-input", "保留评论");
  await app.press("quote-comment-save");
  await app.wait(250);
  expect(lookups).toEqual([]);
  const restored = await boot({ snapshot: saves.at(-1)!, receipts: [] });
  expect(restored.app.texts("quote-chip-1")).toEqual(["保留评论old.ts:3-4"]);
  expect(restored.app.texts("quote-chip-2")).toEqual(["终端 2 · 第 15 行"]);
  expect(restored.app.value("message")).toBe("保留我的草稿");
  await restored.app.press("quote-chip-1");
  await restored.app.waitFor("excerpt-text");
  expect(restored.app.value("quote-comment-input")).toBe("保留评论");
  await restored.app.keyboard.press("escape");
  await restored.app.press("quote-chip-2");
  await restored.app.waitFor("excerpt-text");
  expect(restored.app.value("excerpt-text")).toBe("error details");
  expect(restored.lookups).toEqual([]);
});

test("recovery: failed text autosave retries a full snapshot with the latest draft", async () => {
  const { app, saves, edits, repair } = await boot(fixture("finished"), "write");
  await app.type("message", "a");
  await app.wait(250);
  await app.waitFor("未保存 · 历史库只读，请检查目录权限。");
  repair();
  await app.type("message", "b");
  await app.wait(250);
  expect(edits.length).toBe(0);
  expect(saves.length).toBe(1);
  expect(saves[0].revision).toBe(8);
  expect(saves[0].sessions[0].draft.text).toBe("ab");
});

test("large sidebar recycles rows without mixing drafts or menu targets", async () => {
  const history = fixture("finished", "first draft");
  const sessions = history.snapshot!.sessions;
  const first = sessions[0];
  for (let i = 1; i <= 120; i++) {
    sessions.push({
      ...first, id: "row" + i, title: "Session " + i, turns: [], bindings: [],
      activeBindingId: null, draft: { ...first.draft, id: "draft-" + i, text: "draft " + i },
    });
  }
  const { app, selections, saves } = await boot(history);
  expect(app.layout("session-row120")).toBeFalsy();
  await app.scroll("projects", 6000);
  await app.waitFor("session-row120");
  await app.press("session-row120");
  expect(app.value("message")).toBe("draft 120");
  expect(selections.at(-1)?.current).toBe("row120");
  await app.rightClick("session-row119");
  await app.press("归档会话");
  await app.press("confirm");
  await app.waitFor("session-row119", { state: "gone" });
  expect(saves.at(-1)?.sessions.find(c => c.archived)?.id).toBe("row119");
  await app.scroll("projects", -6000);
  await app.press("session-s");
  expect(app.value("message")).toBe("first draft");
  await app.scroll("projects", 6000);
  await app.press("session-row120");
  expect(app.value("message")).toBe("draft 120");
});

test("paging: pinning a recycled sidebar row preserves its unloaded history and draft", async () => {
  const history = fixture("finished", "first draft");
  const sessions = history.snapshot!.sessions;
  const first = sessions[0];
  for (let i = 1; i <= 120; i++) {
    sessions.push({
      ...first, id: "paged" + i, title: "Paged " + i, turns: [],
      draft: { ...first.draft, id: "draft-" + i, text: "draft " + i },
    });
  }
  history.deferred = sessions.slice(1).map(({ id }) => ({ id, before: 1, key: "k", status: "completed" }));
  const { app, pages, patches, saves } = await boot(history);
  expect(app.layout("session-paged120")).toBeFalsy();
  await app.scroll("projects", 6000);
  await app.waitFor("session-paged120");
  await app.rightClick("session-paged120");
  await app.press("置顶会话");
  await app.scroll("projects", -6000);
  await app.waitFor("id:pinned-sessions >> id:session-paged120");
  expect(pages).toEqual([]);
  expect(patches.at(-1)?.prefixes.paged120).toBe(1);
  expect(patches.at(-1)?.snapshot.sessions.find(row => row.id === "paged120")?.turns).toEqual([]);
  expect(saves).toEqual([]);
  await app.press("session-paged120");
  await app.waitFor("recorded answer");
  expect(app.value("message")).toBe("draft 120");
  expect(pages.map(page => page[0])).toEqual(["paged120"]);
  await app.press("session-s");
  expect(app.value("message")).toBe("first draft");
});
