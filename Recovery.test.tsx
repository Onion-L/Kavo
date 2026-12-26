import { expect, open, test } from "nsh/test";
import type {
  Draft,
  Receipt,
  Recovery,
  Settings,
  Snapshot,
} from "./components/workspace/contracts";

const settings: Settings = { model: "saved", effort: "high", mode: "readOnly" };
function fixture(phase: Receipt["phase"] | "prepared" | "finished", next = ""): Recovery {
  const draft: Draft = { id: "d", revision: 2, text: next, files: [], settings };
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
          harness: "codex",
          command: "/missing/codex",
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
              harness: "codex",
              turnKey: "k",
              sessionId: "s",
              bindingId: "b",
              identity: "1:2",
              threadId: "orig",
              command: "/missing/codex",
            },
          ]
        : [],
  };
}

async function boot(history: Recovery, failed = false) {
  const lookups: string[] = [];
  const saves: Snapshot[] = [];
  let fail = failed;
  const app = await open("./App.tsx", {
    platform: "macos",
    width: 1060,
    height: 720,
    clock: {},
    modules: {
      "kavo-native": {
        "LocalStore.load": () => JSON.stringify(history),
        "LocalStore.save": (raw: string) => {
          if (fail) throw new Error("store.readOnly");
          saves.push(JSON.parse(raw));
        },
        "Projects.validate": () => {
          lookups.push("project");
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
      },
    },
  });
  await app.waitFor("message");
  return {
    app,
    saves,
    lookups,
    repair: () => {
      fail = false;
    },
  };
}

test("recovery: no dispatch restores the consumed draft without replacing a later draft", async () => {
  for (const phase of ["prepared", "bound"] as const) {
    const { app, saves, lookups } = await boot(fixture(phase));
    await app.wait(250);
    expect(app.value("message")).toBe("first message");
    expect(app.shows("remove-reference-draft.md")).toBe(true);
    expect(app.shows("approval-bar")).toBe(false);
    expect(lookups).toEqual([]);
    expect(saves.at(-1)?.sessions[0].turns[0].status).toBe("notSent");
    expect(saves.at(-1)?.sessions[0].bindings[0]?.threadId).toBe(phase === "bound" ? "orig" : "");
  }
  const { app } = await boot(fixture("bound", "later draft"));
  expect(app.value("message")).toBe("later draft");
  expect(app.texts().some((t) => t.includes("first message"))).toBe(true);
});

test("recovery: a possible dispatch freezes sending and never replays an old approval", async () => {
  const { app, lookups, saves, repair } = await boot(fixture("possible", "later draft"), true);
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

test("recovery: only the hovered reply offers actions without moving the next turn", async () => {
  const history = fixture("finished");
  const turns = history.snapshot!.sessions[0].turns;
  turns.push({
    ...turns[0],
    key: "k2",
    turnId: "t2",
    items: [
      { id: "k2/0", nativeId: "", kind: "user", text: "second message" },
      { id: "k2/1", nativeId: "answer2", kind: "reply", text: "second answer" },
    ],
  });
  const { app } = await boot(history);
  const nextY = () => app.layout("message-2")!.y;
  const y = nextY();
  expect(app.shows("复制回复")).toBe(false);
  expect(app.shows("引用到输入框")).toBe(false);
  await app.hover("message-1");
  await app.hover("复制回复");
  await app.press("复制回复");
  expect(app.clipboard()).toBe("recorded answer");
  expect(nextY()).toBe(y);
  await app.hover("message-3");
  await app.press("复制回复");
  expect(app.clipboard()).toBe("second answer");
  await app.hover("message-2");
  expect(app.shows("复制回复")).toBe(false);
  expect(app.shows("引用到输入框")).toBe(false);
  expect(nextY()).toBe(y);
});

test("recovery: quoting an offline answer appends to the draft and returns the caret", async () => {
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
  await app.hover("引用到输入框");
  await app.press("引用到输入框");
  await app.wait(80);
  await app.keyboard.press("x");
  await app.wait(250);
  expect(app.value("message")).toBe("unsubmitted\n「" + answer + "」\nx");
  expect(app.shows("remove-reference-saved.md")).toBe(true);
  expect(saves.at(-1)?.sessions[0].turns.length).toBe(1);
  expect(lookups).toEqual([]);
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
  await app.press("model-saved");
  expect(app.accessibility("effort-high")?.selected).toBe(true);
  await app.keyboard.press("escape");
  await app.wait(250);
  expect(app.value("message")).toBe("draft with high effort");
  expect(saves.at(-1)?.sessions[0].draft.settings.effort).toBe("high");
  expect(saves.at(-1)?.sessions[0].turns[0].request.effort).toBe("low");
  expect(lookups).toEqual(["project", "catalog"]);
});

test("recovery: a failed pre-dispatch write retains text and cannot create another turn", async () => {
  const { app, saves, lookups } = await boot(fixture("finished", "draft to keep"), true);
  await app.press("send");
  await app.waitFor("save-retry");
  expect(app.value("message")).toBe("draft to keep");
  expect(saves).toEqual([]);
  expect(lookups.includes("source")).toBe(true);
  expect(app.shows("message-2")).toBe(false);
});

test("recovery: OpenCode history stays with its own provider while offline", async () => {
  const history = fixture("finished", "pending question");
  const row = history.snapshot!.sessions[0];
  row.bindings[0].harness = "opencode";
  row.bindings[0].command = "/missing/opencode";
  row.draft.harness = "opencode";
  row.turns[0].consumed.harness = "opencode";
  const { app, saves, lookups } = await boot(history);
  expect(app.value("message")).toBe("pending question");
  expect(app.shows("recorded answer")).toBe(true);
  await app.type("message", " more");
  await app.wait(250);
  expect(lookups).toEqual([]);
  const saved = saves.at(-1)!.sessions[0];
  expect(saved.activeBindingId).toBe("b");
  expect(saved.bindings).toEqual(row.bindings);
  expect(saved.draft.harness).toBe("opencode");
});

test("recovery: the same native ID on another harness cannot settle a pending turn", async () => {
  const record = fixture("possible");
  record.receipts[0].harness = "opencode";
  let writes = 0;
  const app = await open("./App.tsx", {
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
  const { app, saves, lookups } = await boot(history);
  await app.type("message", " updated");
  await app.wait(250);
  const saved = saves.at(-1)!.sessions[0];
  expect(saved.activeBindingId).toBe("b");
  expect(saved.bindings).toEqual(row.bindings);
  expect(lookups).toEqual([]);
});
