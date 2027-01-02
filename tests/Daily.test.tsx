import { configureProviderFixtures } from "./providerFixtures";
import { expect, open, test } from "nsh/test";
import { replyDocuments } from "../components/workspace/Conversation";
import { projectTurns, toolGroups, withMessage } from "../components/workspace/turns";
import { replyTime } from "../components/workspace/daily/timeline";
import { messageReader, requiredCharacters } from "../components/workspace/daily/findText";
import { editorExcerpts, excerptLabel, terminalSource } from "../components/workspace/daily/excerpts";
import {
  annotateDocument, commentTooLong, quoteError, formatQuotes, locateQuoteRange, quoteContext, quotePreview, selectionQuote, type QuoteRef,
} from "../components/workspace/daily/quoteState";
import { defaultPalette } from "../components/workspace/appearanceTheme";
import { parsePlanText, parseTodos, todoProgress } from "../components/workspace/daily/progress";
import {
  minimapCenter, minimapHitStrip, minimapIndexAt, minimapMark, minimapMarkCount, minimapPreview,
  minimapRailHeight, minimapScale,
} from "../components/workspace/daily/Minimap";
import { conversationGutter } from "../components/workspace/daily/layout";
import {
  backgroundRecords, taskCommand, taskDuration, taskElapsed, taskState, taskStatusLabel, taskTitle,
} from "../components/workspace/daily/tasks";
import { restoreTools, type ToolState } from "../components/workspace/codex";
import { goalControls, goalStatusLabel, goalTokens, parseGoalCommand, readGoal } from "../components/workspace/daily/goal";
import type { Message } from "../components/workspace/preview";
import type { Snapshot, StoredTool } from "../components/workspace/contracts";
const project = decodeURIComponent(new URL(".", import.meta.url).pathname.slice(0, -1));

async function openCodeDraft(failFirst = false, compact = false) {
  let solo = 0;
  let cached = "";
  const paths: string[] = [];
  const queries: string[] = [];
  const writes: Snapshot[] = [];
  const initial: Snapshot = {
    revision: 1, projects: [], sessions: [], current: "",
    preferences: {
      left: true, right: false, leftWidth: 254, rightWidth: 344,
      command: "codex", opencodeCommand: "/tools with space/opencode", lastHarness: compact ? "codex" : "opencode",
      favorites: ["shared"], opencodeFavorites: [],
    },
  };
  const app = await open("../App.tsx", {
    platform: "macos", width: compact ? 780 : 1060, height: compact ? 520 : 720, clock: {},
    modules: {
      "kavo-native": {
        "LocalStore.load": () => JSON.stringify({ snapshot: initial, receipts: [] }),
        "LocalStore.save": (raw: string) => { writes.push(JSON.parse(raw)); },
        "LocalStore.saveDraft": () => {},
        "Projects.standalone": () => ({ path: "/isolated/" + ++solo, identity: "solo:3:" + solo }),
        "Projects.validate": () => {},
        "CodexModels.cached": () => { paths.push("codex"); return ""; },
        "CodexModels.list": () => { queries.push("codex"); return "[]"; },
        "OpenCodeModels.cached": (_: string, command: string) => { paths.push(command); return cached; },
        "OpenCodeModels.list": (_: string, command: string, _id: string, _binding: string, refresh: boolean) => {
          queries.push(command + (refresh ? " refresh" : ""));
          if (failFirst && queries.length === 1) throw new Error("请登录 OpenCode");
          cached = JSON.stringify([
            { id: "plain", name: "Plain", isDefault: false, defaultEffort: "", efforts: [] },
            { id: "shared", name: "Shared", isDefault: false, defaultEffort: "medium",
              efforts: ["default", "low", "medium", "high"].map((id) => ({ id, description: "" })) },
            { id: "auto", name: "Auto", isDefault: false, defaultEffort: "default",
              efforts: ["default", "low", "high"].map((id) => ({ id, description: "" })) },
          ]);
          return cached;
        },
      },
    },
  });
  await app.waitFor("message");
  await app.type("message", "未发草稿");
  await app.wait(250);
  return { app, paths, queries, saved: () => writes.at(-1)! };
}

test("daily settings: new provider applies only to new chats and keeps the draft and last selection", async () => {
  const { app, saved, queries } = await openCodeDraft();
  await app.press("permissions");
  await app.press("mode-autoEdit");
  await app.press("Settings");
  await app.press("preference-newChat");
  await app.press("Codex");
  await app.keyboard.press("escape");
  expect(app.shows("id:model-picker >> text:选择模型")).toBe(true);
  expect(app.value("message")).toBe("未发草稿");
  await app.keyboard.press("mod+alt+n");
  await app.waitUntil(() => app.accessibility("model-picker")?.name === "Codex");
  await app.wait(200);
  expect(app.shows("逐次确认")).toBe(true);
  expect(saved().sessions[1].draft.settings.mode).toBe("autoEdit");
  expect(saved().preferences.lastHarness).toBe("opencode");
  expect(queries).toEqual([]);
});

test("daily providers: narrow picker previews OpenCode without Codex and commits only an explicit choice", async () => {
  const { app, queries, saved } = await openCodeDraft(false, true);
  await app.keyboard.press("alt+m");
  await app.waitFor("codex-filter");
  await app.press("opencode-filter");
  await app.waitFor("model-shared");
  expect(app.accessibility("model-picker")?.name).toBe("Codex");
  await app.keyboard.press("escape");
  expect(app.value("message")).toBe("未发草稿");
  await app.keyboard.press("alt+m");
  await app.keyboard.press("alt+right");
  await app.waitFor("model-shared");
  await app.type("model-search", "shared");
  await app.submit("model-search");
  expect(app.accessibility("effort-medium")?.selected).toBe(true);
  expect(app.shows("id:effort-medium >> text:默认")).toBe(true);
  expect(app.layout("effort-medium")?.clipped).toBe(false);
  await app.keyboard.press("down");
  await app.submit("model-search");
  expect(app.accessibility("effort-high")?.selected).toBe(true);
  await app.keyboard.press("down");
  await app.submit("model-search");
  expect(app.accessibility("effort-low")?.selected).toBe(true);
  await app.keyboard.press("up");
  await app.submit("model-search");
  await app.keyboard.press("escape");
  await app.wait(250);
  expect(app.accessibility("model-picker")?.name).toBe("OpenCode · Shared · High");
  expect(saved().sessions[0].draft.harness).toBe("opencode");
  expect(saved().preferences.lastHarness).toBe("opencode");
  expect(saved().sessions[0].turns).toEqual([]);
  expect(queries).toEqual(["codex", "/tools with space/opencode"]);
  expect(app.value("message")).toBe("未发草稿");
});

test("daily providers: new OpenCode drafts use the last explicit provider and keep separate favorites", async () => {
  const { app, paths, queries, saved } = await openCodeDraft();
  expect(paths).toEqual(["/tools with space/opencode"]);
  expect(queries).toEqual([]);
  expect(app.shows("id:model-picker >> text:选择模型")).toBe(true);
  await app.press("model-picker");
  await app.waitFor("model-shared");
  await app.wait(250);
  expect(saved().sessions[0].draft.harness).toBe("opencode");
  expect(saved().sessions[0].draft.settings.model).toBe("");
  expect(app.shows("model-retry")).toBe(false);
  expect(app.accessibility("favorite-shared")?.selected).toBe(false);
  await app.press("favorite-shared");
  await app.press("model-shared");
  await app.waitFor("effort-medium");
  expect(app.shows("effort-default")).toBe(false);
  expect(app.accessibility("effort-medium")?.selected).toBe(true);
  expect(app.shows("id:effort-medium >> text:默认")).toBe(true);
  expect(app.accessibility("model-picker")?.name).toBe("OpenCode · Shared · Medium");
  await app.press("effort-high");
  expect(app.shows("id:effort-medium >> text:默认")).toBe(true);
  expect(app.accessibility("effort-medium")?.selected).toBe(false);
  expect(app.accessibility("effort-high")?.selected).toBe(true);
  await app.keyboard.press("escape");
  await app.wait(250);
  expect(saved().preferences.favorites).toEqual(["shared"]);
  expect(saved().preferences.opencodeFavorites).toEqual(["shared"]);
  expect(saved().sessions[0].draft.settings.effort).toBe("high");
  await app.press("model-picker");
  await app.press("model-plain");
  await app.keyboard.press("escape");
  await app.wait(250);
  expect(saved().sessions[0].draft.settings.effort).toBe("");
  expect(saved().sessions[0].bindings).toEqual([]);
  expect(app.value("message")).toBe("未发草稿");
  expect(queries).toEqual(["/tools with space/opencode"]);
});

test("daily providers: an unspecified OpenCode default does not imply a particular level", async () => {
  const { app, saved } = await openCodeDraft();
  await app.press("model-picker");
  await app.waitFor("model-auto");
  await app.press("model-auto");
  expect(app.shows("effort-default")).toBe(false);
  expect(app.shows("id:effort-low >> text:默认")).toBe(false);
  expect(app.shows("id:effort-high >> text:默认")).toBe(false);
  expect(app.accessibility("model-picker")?.name).toBe("OpenCode · Auto");
  await app.keyboard.press("escape");
  await app.wait(250);
  expect(saved().sessions[0].draft.settings.effort).toBe("default");
});

test("daily providers: a new chat shows the last explicit OpenCode model and effort", async () => {
  const { app, queries, paths, saved } = await openCodeDraft();
  await app.press("model-picker");
  await app.waitFor("model-shared");
  await app.press("model-shared");
  await app.press("effort-high");
  await app.keyboard.press("escape");
  expect(app.accessibility("model-picker")?.name).toBe("OpenCode · Shared · High");
  await app.press("permissions");
  await app.press("mode-autoEdit");
  await app.hover("project-no-project");
  await app.press("new-standalone");
  await app.wait(250);
  expect(app.value("message")).toBe("");
  expect(paths).toEqual(["/tools with space/opencode", "/tools with space/opencode"]);
  expect(app.shows("id:model-picker >> text:Shared")).toBe(true);
  expect(app.accessibility("model-picker")?.name).toBe("OpenCode · Shared · High");
  const [fresh, original] = saved().sessions;
  expect(fresh.draft.settings).toEqual({ model: "shared", effort: "high", mode: "autoEdit" });
  expect(fresh.bindings).toEqual([]);
  expect(original.draft.text).toBe("未发草稿");
  expect(queries).toEqual(["/tools with space/opencode"]);
});

test("daily providers: a rejected OpenCode lookup preserves the draft and retries only that source", async () => {
  const { app, queries, saved } = await openCodeDraft(true);
  await app.press("model-picker");
  await app.waitFor("请登录 OpenCode");
  await app.press("model-retry");
  await app.waitFor("model-shared");
  await app.keyboard.press("escape");
  await app.wait(250);
  expect(queries).toEqual(["/tools with space/opencode", "/tools with space/opencode refresh"]);
  expect(app.value("message")).toBe("未发草稿");
  expect(saved().sessions[0].turns).toEqual([]);
  expect(saved().sessions[0].draft.settings.model).toBe("");
});

async function setup() {
  const app = await open("./DailyFlow.tsx", {
    platform: "macos",
    width: 720,
    height: 640,
    storage: { "kavo.device.v1": JSON.stringify({ newChat: "codex" }) },
  });
  await app.waitFor("ready");
  await app.type("root", project);
  await app.press("clear-selection");
  await app.press("add");
  await app.waitFor("only-here/low");
  return app;
}

async function standalone(list?: (cwd: string, command: string) => string) {
  const app = await open("./DailyFlow.tsx", {
    platform: "macos",
    width: 920,
    height: 820,
    modules: list ? { "kavo-native": { "CodexModels.cached": () => "", "CodexModels.list": list } } : {},
  });
  await app.waitFor("ready");
  await app.type("root", project);
  await app.press("clear-selection");
  await app.press("standalone");
  await app.waitFor("independent");
  return app;
}

test("daily standalone: direct sends start from separate workspaces and preserve each draft", async () => {
  const app = await standalone();
  expect(app.shows("unbound")).toBe(true);
  expect(app.shows("other-folder/low")).toBe(false);
  await app.press("direct");
  await app.waitFor("messages=expect-low|final3");
  await app.waitFor("idle");
  expect(app.shows("other-folder requested low")).toBe(true);
  expect(app.shows("policy=confirm")).toBe(true);
  await app.press("save-draft");
  await app.press("B");
  await app.waitFor("unbound");
  expect(app.shows("messages=")).toBe(true);
  expect(app.shows("draft=")).toBe(true);
  expect(app.shows("next=confirm")).toBe(true);
  await app.press("direct");
  await app.waitFor("messages=expect-low|final3");
  await app.waitFor("idle");
  await app.press("check-roots");
  await app.waitFor("separate-roots");
  await app.press("A");
  expect(app.shows("draft=first draft")).toBe(true);
  await app.press("as-project");
  await app.waitFor("这是会话专用的工作目录，请从 No project 中打开原会话。");
  expect(app.shows("draft=first draft")).toBe(true);
  expect(app.shows("independent")).toBe(true);
});

test("daily standalone: the first dispatch cannot inherit later model or permission edits", async () => {
  const app = await standalone();
  await app.press("edit-default");
  await app.waitFor("messages=expect-low|final3");
  await app.waitFor("idle");
  expect(app.shows("other-folder requested low")).toBe(true);
  expect(app.shows("policy=confirm")).toBe(true);
  expect(app.shows("next=confirm")).toBe(true);
  expect(app.shows("no-effort/")).toBe(true);
});

test("daily standalone: a removed choice is never replaced with the default", async () => {
  const app = await standalone();
  await app.press("removed");
  await app.waitFor("原模型或推理强度不可用，请重新选择。");
  expect(app.shows("removed-model/high")).toBe(true);
  expect(app.shows("unbound")).toBe(true);
  expect(app.shows("draft=blocked")).toBe(true);
  expect(app.shows("messages=")).toBe(true);
});

test("daily standalone: switching CLI revalidates the chosen model and effort", async () => {
  const commands: string[] = [];
  const app = await standalone((_, command) => {
    commands.push(command);
    return JSON.stringify([
      {
        id: command === "/previous-cli" ? "only-here" : "replacement",
        name: "Test",
        isDefault: true,
        efforts: [{ id: "low" }, { id: "high" }],
        defaultEffort: "low",
      },
    ]);
  });
  await app.press("switch-cli");
  await app.waitFor("原模型或推理强度不可用，请重新选择。");
  expect(commands).toEqual(["/previous-cli", project + "/app-server.sh"]);
  expect(app.shows("only-here/high")).toBe(true);
  expect(app.shows("draft=blocked")).toBe(true);
  expect(app.shows("messages=")).toBe(true);
  expect(app.shows("unbound")).toBe(true);
});

test("daily standalone: no default keeps the first message for explicit model selection", async () => {
  let queries = 0;
  const app = await standalone(() => {
    queries++;
    return JSON.stringify([
      { id: "no-effort", name: "Test", isDefault: false, efforts: [], defaultEffort: "" },
    ]);
  });
  await app.wait(150);
  expect(queries).toBe(0);
  await app.press("direct");
  await app.waitFor("请先选择可用的 Codex 模型");
  expect(queries).toBe(1);
  expect(app.shows("messages=")).toBe(true);
  expect(app.shows("draft=expect-low")).toBe(true);
  expect(app.shows("unbound")).toBe(true);
  await app.press("default");
  expect(app.shows("no-effort/")).toBe(true);
  expect(app.shows("draft=expect-low")).toBe(true);
});

test("daily settings: a foreground notice returns to the completed chat without losing another draft", async () => {
  const app = await open("../App.tsx", { platform: "macos", width: 1120, height: 740 });
  await app.waitFor("Settings");
  await app.press("Settings");
  await app.press("preference-inApp");
  await configureProviderFixtures(app, ["codex"]);
  await app.hover("project-no-project");
  await app.press("new-standalone");
  await app.waitFor("message");
  await app.type("message", "slow-reply");
  await app.press("send");
  await app.waitFor("B-start");
  await app.keyboard.press("mod+alt+n");
  await app.waitFor("send");
  await app.type("message", "留在这里");
  await app.waitFor("session-notice");
  await app.press("session-inbox");
  await app.press("未读");
  expect(app.shows("id:inbox-list >> text:slow-reply")).toBe(true);
  await app.keyboard.press("escape");
  await app.press("session-notice");
  await app.waitFor("final3");
  expect(app.shows("session-notice")).toBe(false);
  await app.press("session-inbox");
  await app.press("未读");
  expect(app.shows("id:inbox-list >> text:slow-reply")).toBe(false);
  await app.keyboard.press("escape");
  await app.press("留在这里");
  expect(app.value("message")).toBe("留在这里");
});

async function openContextChat() {
  const app = await open("../App.tsx", { platform: "macos", width: 1120, height: 740 });
  await app.waitFor("Settings");
  await app.press("Settings");
  await configureProviderFixtures(app, ["codex"]);
  await app.hover("project-no-project");
  await app.press("new-standalone");
  await app.waitFor("message");
  expect(app.shows("context-meter")).toBe(false);
  return app;
}

async function contextChat(prompt = "context-probe") {
  const app = await openContextChat();
  await app.type("message", prompt);
  await app.press("send");
  await app.waitFor("final3");
  await app.waitFor("send");
  return app;
}

test("daily commands: usage, undo, fresh thread, restored divider and fork stay local", async () => {
  const app = await contextChat();
  await app.type("message", "/usage-limits");
  await app.keyboard.press("enter");
  await app.waitFor("套餐用量限额 · Pro");
  expect(app.value("message")).toBe("");
  await app.keyboard.press("escape");
  await app.type("message", "/clear");
  await app.press("command-clear");
  await app.waitFor("cancel-clear");
  await app.type("message", "保留草稿");
  await app.press("cancel-clear");
  expect(app.value("message")).toBe("保留草稿");
  await app.clear("message");
  await app.type("message", "/clear");
  await app.keyboard.press("enter");
  await app.waitFor("cancel-clear");
  await app.type("message", "fresh-probe");
  await app.press("send");
  await app.waitUntil(() => app.count("final3") === 2);
  await app.waitFor("send");
  expect(app.shows("cancel-clear")).toBe(false);
  await app.quitRequest();
  await app.waitUntil(() => app.quit());
  const restored = await open("../App.tsx", { platform: "macos", width: 1120, height: 740 });
  await restored.waitFor("新上下文");
  expect(restored.shows("context-probe")).toBe(true);
  await restored.type("message", "/usage-limits");
  await restored.keyboard.press("escape");
  await restored.press("send");
  await restored.waitFor("usage-limits");
  await restored.keyboard.press("escape");
  await restored.type("message", "/fork");
  await restored.keyboard.press("enter");
  await restored.waitFor("id:chat-title >> text:context-probe（2）");
  expect(restored.shows("id:message-0 >> text:fresh-probe")).toBe(true);
  expect(restored.count("final3")).toBe(1);
  expect(restored.value("message")).toBe("");
});

test("daily commands: clear on a new fork skips inherited context even after editing the first message", async () => {
  const app = await contextChat("context-probe-fork");
  await app.type("message", "/fork");
  await app.press("command-fork");
  await app.waitFor("id:chat-title >> text:context-probe-fork（2）");
  await app.type("message", "/clear");
  await app.keyboard.press("enter");
  await app.waitFor("cancel-clear");
  await app.type("message", "fresh-probe");
  await app.press("send");
  await app.waitUntil(() => app.count("final3") === 2);
  await app.waitFor("send");
  await app.hover("message-2");
  await app.press("从这里编辑");
  await app.press("rewind-keep");
  await app.waitUntil(() => app.value("message") === "fresh-probe");
  await app.press("send");
  await app.waitUntil(() => app.count("final3") === 2);
  expect(app.shows("新上下文")).toBe(true);
});

test("daily side: a native side reply stays out of the parent and reopens from its menu", async () => {
  const app = await contextChat("context-probe-side");
  await app.setViewport(1490, 860);
  await app.type("message", "/si");
  await app.keyboard.press("tab");
  expect(app.value("message")).toBe("/side ");
  await app.type("message", "side-question");
  await app.keyboard.press("enter");
  await app.waitFor("child-reply");
  await app.waitFor("send");
  expect(app.shows("side-parent-preview")).toBe(true);
  expect(app.shows("id:side-parent-preview >> text:final3")).toBe(true);
  expect(app.shows("id:message-0 >> text:side-question")).toBe(true);
  await app.type("message", "/");
  await app.waitFor("command-model");
  expect(app.shows("command-side")).toBe(false);
  await app.keyboard.press("escape");
  await app.clear("message");
  await app.type("message", "旁支草稿");
  await app.press("返回主会话");
  await app.waitFor("id:chat-title >> text:context-probe-side");
  expect(app.value("message")).toBe("");
  expect(app.shows("child-reply")).toBe(false);
  await app.type("message", "主会话草稿");
  await app.quitRequest();
  await app.waitUntil(() => app.quit());
  const restored = await open("../App.tsx", { platform: "macos", width: 860, height: 740 });
  await restored.waitFor("旁支会话");
  expect(restored.value("message")).toBe("主会话草稿");
  expect(restored.shows("旁支 · side-question")).toBe(false);
  await restored.press("旁支会话");
  await restored.press("旁支 · side-question");
  await restored.waitFor("child-reply");
  expect(restored.value("message")).toBe("旁支草稿");
  expect(restored.shows("side-parent-preview")).toBe(false);
  await restored.press("返回主会话");
  await restored.waitUntil(() => restored.value("message") === "主会话草稿");
});

test("daily side: a blank side does not send, survives restart and refuses nested commands", async () => {
  const app = await contextChat("context-probe-blank");
  await app.type("message", "/side");
  await app.keyboard.press("enter");
  await app.waitFor("开启旁支会话");
  expect(app.value("message")).toBe("");
  expect(app.shows("stop")).toBe(false);
  await app.quitRequest();
  await app.waitUntil(() => app.quit());
  const restored = await open("../App.tsx", { platform: "macos", width: 1480, height: 760 });
  await restored.waitFor("开启旁支会话");
  await restored.waitFor("id:side-parent-preview >> text:final3");
  await restored.type("message", "/side nested");
  await restored.keyboard.press("enter");
  await restored.waitFor("旁支中不能再创建旁支，请返回主会话。");
  expect(restored.value("message")).toBe("/side nested");
  await restored.press("返回主会话");
  await restored.waitFor("id:chat-title >> text:context-probe-blank");
  expect(restored.value("message")).toBe("");
});

test("daily side: the first running turn opens a read-only side with a masked activity digest", async () => {
  const app = await openContextChat();
  await app.type("message", "side-parent-first token=private-fixture");
  await app.press("send");
  await app.waitFor("B-start");
  await app.type("message", "/");
  await app.waitFor("command-side");
  expect(app.shows("command-fork")).toBe(false);
  await app.press("command-side");
  expect(app.value("message")).toBe("/side ");
  await app.type("message", "first-branch");
  await app.press("send-side");
  await app.waitFor("返回主会话");
  await app.waitFor("只读");
  await app.waitFor("side-only");
  expect(app.shows("id:message-0 >> text:first-branch")).toBe(true);
  await app.press("返回主会话");
  await app.waitFor("final3");
  expect(app.shows("side-only")).toBe(false);
  expect(app.value("message")).toBe("");
});

test("daily side: clear excludes the old native boundary before the first reply starts streaming", async () => {
  const app = await contextChat("context-probe-old");
  await app.type("message", "/clear");
  await app.keyboard.press("enter");
  await app.waitFor("cancel-clear");
  await app.type("message", "side-parent-reset");
  await app.press("send");
  await app.waitFor("新上下文");
  await app.type("message", "/side");
  await app.waitFor("command-side");
  await app.keyboard.press("enter");
  await app.waitFor("开启旁支会话");
  await app.type("message", "reset-branch");
  await app.press("send");
  await app.waitFor("side-only");
  await app.press("返回主会话");
  await app.waitUntil(() => app.count("final3") === 2);
  expect(app.shows("side-only")).toBe(false);
});

test("daily side: a busy Codex parent forks natively at the last completed turn", async () => {
  const app = await contextChat("context-probe-live");
  await app.type("message", "side-parent-next");
  await app.press("send");
  await app.waitFor("B-start");
  await app.type("message", "/side live-branch");
  await app.keyboard.press("enter");
  await app.waitFor("返回主会话");
  await app.waitFor("只读");
  await app.waitFor("side-only");
  await app.press("返回主会话");
  await app.waitFor("final4");
  expect(app.shows("side-only")).toBe(false);
  expect(app.value("message")).toBe("");
});

test("daily commands: clear during execution queues the new context without steering", async () => {
  const app = await contextChat();
  await app.type("message", "steer-check");
  await app.press("send");
  await app.waitFor("stop");
  await app.type("message", "fresh-probe");
  await app.waitFor("steer-send");
  await app.clear("message");
  await app.type("message", "/clear");
  await app.keyboard.press("enter");
  await app.waitFor("cancel-clear");
  await app.type("message", "fresh-probe");
  expect(app.shows("steer-send")).toBe(false);
  await app.keyboard.press("enter");
  await app.waitFor("id:queue-list >> text:新上下文 · fresh-probe");
  expect(app.shows("cancel-clear")).toBe(false);
  await app.type("message", "more");
  await app.press("steer-send");
  await app.waitFor("final5");
  await app.waitUntil(() => app.count("final3") === 2);
  expect(app.shows("queue-list")).toBe(false);
});

test("daily commands: selecting goal accepts arguments and runs the native command", async () => {
  const app = await contextChat();
  await app.type("message", "/go");
  await app.keyboard.press("tab");
  expect(app.value("message")).toBe("/goal ");
  await app.type("message", "ship it");
  expect(app.shows("command-picker")).toBe(false);
  await app.keyboard.press("enter");
  await app.waitFor("goal continued");
});

test("daily context: live window, hover, manual compaction and unsent draft", async () => {
  const app = await contextChat();
  await app.type("message", "保留草稿");
  await app.hover("context-meter");
  await app.waitFor("context-panel");
  expect(app.shows("上下文窗口")).toBe(true);
  expect(app.shows("62%")).toBe(true);
  expect(app.shows("已用 124,000 / 200,000 tokens · 剩余 76,000")).toBe(true);
  expect(app.shows("套餐用量限额 · Pro")).toBe(true);
  expect(app.shows("5-hour limit")).toBe(true);
  expect(app.shows("12%")).toBe(true);
  expect(app.shows("Weekly limit")).toBe(true);
  expect(app.shows("8%")).toBe(true);
  expect(app.shows("compact-context")).toBe(false);
  await app.keyboard.press("escape");
  expect(app.shows("context-panel")).toBe(false);
  await app.clear("message");
  await app.type("message", "/compact");
  await app.keyboard.press("escape");
  await app.press("send");
  await app.waitFor("context-compacted");
  await app.waitFor("send");
  expect(app.count("context-compacted")).toBe(1);
  expect(app.shows("text:/compact")).toBe(false);
  expect(app.shows("final3")).toBe(true);
  await app.press("context-meter");
  await app.waitFor("context-panel");
  expect(app.shows("6%")).toBe(true);
  expect(app.shows("上次压缩 · 刚刚")).toBe(true);
  await app.keyboard.press("escape");
  expect(app.shows("context-panel")).toBe(false);
  await app.type("message", "保留草稿");
  await app.press("send");
  await app.waitFor("final5");
});

test("new session settings: the first turn uses the inherited effort on a fresh thread", async () => {
  const app = await setup();
  await app.press("high");
  await app.press("submit");
  await app.waitFor("messages=expect-high|final3");
  await app.waitFor("idle");
  await app.press("B");
  await app.waitFor("messages=");
  await app.waitFor("only-here/high");
  await app.press("submit");
  await app.waitFor("messages=expect-high|final3");
  expect(app.shows("only-here requested high")).toBe(true);
  await app.press("A");
  await app.waitFor("messages=expect-high|final3");
});

test("daily bridge: model and effort follow each send, not the latest selection", async () => {
  const app = await setup();
  expect(app.shows("only-here,no-effort")).toBe(true);
  await app.press("invalid");
  expect(app.shows("only-here/low")).toBe(true);
  await app.press("high");
  await app.press("change-during-send");
  await app.waitFor("messages=expect-high|final3");
  expect(app.shows("only-here requested high")).toBe(true);
  expect(app.shows("policy=confirm")).toBe(true);
  expect(app.shows("no-effort/")).toBe(true);
  await app.press("again");
  await app.waitFor("messages=expect-high|final3|expect-default|final4");
  expect(app.shows("no-effort/")).toBe(true);
});

for (const provider of ["codex", "opencode"] as const) {
  test("session move: " + provider + " uses the approved thread in the destination after reopening", async () => {
    const codex = provider === "codex";
    const source = codex ? await setup() : await openCodeBridge("project");
    if (codex) await source.press("default");
    await source.press(codex ? "again" : "acp-first");
    const reply = codex ? "final3" : "text:echo:你好";
    await source.waitFor(reply);
    await source.waitFor("idle");
    await source.quitRequest();
    await source.waitUntil(() => source.quit());

    const openChat = () => open("../App.tsx", { platform: "macos", width: 1080, height: 760 });
    const app = await openChat();
    await app.waitFor(reply);
    const destination = decodeURIComponent(new URL("../docs", import.meta.url).pathname);
    await app.press("Add project");
    await app.waitFor("folder-search");
    await app.paste("folder-search", { text: destination });
    await app.press("add-folder");
    await app.waitFor("project-" + destination);
    const title = codex ? "expect-default" : "你好";
    await app.drag(title, "project-" + destination);
    await app.waitFor("confirm-move");
    if (!codex) await app.press("move-opencode");
    await app.press("confirm-move");
    await app.waitFor("move-project-search", { state: "gone" });
    await app.press(title);
    await app.waitFor(reply);
    await app.quitRequest();
    await app.waitUntil(() => app.quit());

    const moved = await openChat();
    await moved.waitFor(reply);
    await moved.type("message", "continue-moved-" + provider);
    await moved.press("send");
    await moved.waitFor(codex ? "final4" : "text:echo:continued-in-docs");
    expect(moved.shows(reply)).toBe(true);
    if (!codex) {
      await moved.waitFor("send");
      await moved.type("message", "after-move");
      await moved.press("send");
      await moved.waitFor("text:echo:after-move");
    }
  });
}

test("daily bridge: fork and reply continue at the selected answer after reopening", async () => {
  const source = await setup();
  await source.press("high");
  await source.press("submit");
  await source.waitFor("final3");
  await source.waitFor("idle");
  await source.press("submit");
  await source.waitFor("final4");
  await source.quitRequest();
  await source.waitUntil(() => source.quit());

  const openChat = () => open("../App.tsx", { platform: "macos", width: 1080, height: 760 });
  const chat = await openChat();
  await chat.waitFor("final4");
  await chat.hover("message-1");
  expect(chat.shows("reply-time")).toBe(true);
  await chat.press("从这条回复分叉");
  await chat.waitFor("id:chat-title >> text:expect-high（2）");
  expect(chat.shows("final4")).toBe(false);
  await chat.hover("message-1");
  await chat.press("回复这条回答");
  await chat.type("message", "fork-probe");
  await chat.press("send");
  await chat.waitFor("child-reply");
  await chat.waitFor("send");
  expect(chat.shows("reply-banner")).toBe(false);
  await chat.quitRequest();
  await chat.waitUntil(() => chat.quit());
  const restored = await openChat();
  await restored.waitFor("child-reply");
  expect(restored.shows("final3")).toBe(true);
  expect(restored.shows("final4")).toBe(false);
  await restored.hover("message-0");
  expect(restored.shows("从这里编辑")).toBe(false);
  await restored.hover("message-2");
  await restored.press("从这里编辑");
  await restored.press("rewind-keep");
  await restored.waitUntil(() => restored.value("message") === "fork-probe");
  expect(restored.shows("id:reply-banner >> text:final3")).toBe(true);
  expect(restored.shows("message-1")).toBe(true);
  expect(restored.shows("child-reply")).toBe(false);
});

test("daily bridge: OpenCode forks the saved native session without duplicating the prompt history", async () => {
  const source = await openCodeBridge("standalone");
  await source.press("acp-first");
  await source.waitFor("text:echo:你好");
  await source.waitFor("idle");
  await source.quitRequest();
  await source.waitUntil(() => source.quit());

  const chat = await open("../App.tsx", { platform: "macos", width: 1080, height: 760 });
  await chat.waitFor("text:echo:你好");
  await chat.hover("message-1");
  await chat.press("从这条回复分叉");
  await chat.waitFor("id:chat-title >> text:你好（2）");
  await chat.type("message", "branch-opencode");
  await chat.press("send");
  await chat.waitFor("text:echo:branch-ok");
  await chat.waitFor("send");
  await chat.type("message", "继续");
  await chat.press("send");
  await chat.waitFor("text:echo:继续");
});

test("daily reading: reply times use local calendar days and distinguish noon and midnight", () => {
  const now = new Date(2026, 0, 1, 16);
  const label = (ms: number) => replyTime(ms, now)?.label;
  expect(label(new Date(2026, 0, 1, 0, 5).getTime())).toBe("12:05 AM");
  expect(label(new Date(2026, 0, 1, 12, 15).getTime())).toBe("12:15 PM");
  expect(label(new Date(2025, 11, 31, 23, 59).getTime())).toBe("昨天 11:59 PM");
  expect(label(new Date(2025, 11, 30, 1, 2).getTime())).toBe("2025/12/30 1:02 AM");
  expect(label(NaN)).toBeUndefined();
});

test("daily bridge: an escaped reference keeps the draft and prevents sending", async () => {
  const app = await setup();
  await app.press("lost");
  await app.waitFor("请输入项目内的相对路径");
  expect(app.shows("messages=")).toBe(true);
  expect(app.shows("draft=blocked")).toBe(true);
});
test("daily bridge: unknown delivery must be checked before a second turn", async () => {
  const app = await setup();
  await app.press("disconnect");
  await app.waitFor("unknown");
  await app.press("submit");
  expect(app.shows("unknown")).toBe(true);
  expect(app.shows("draft=expect-high")).toBe(true);
  await app.press("reviewed");
  await app.waitFor("idle");
  expect(app.shows("draft=expect-high")).toBe(true);
});

test("daily bridge: editing the CLI during preflight cannot redirect an in-flight send", async () => {
  const app = await setup();
  await app.press("high");
  await app.press("change-source");
  await app.waitFor("执行端已变化，请核对后重新发送。");
  expect(app.shows("draft=expect-high")).toBe(true);
  expect(app.shows("messages=")).toBe(true);
  await app.press("inspect");
  await app.waitFor("disk=draft/expect-high");
});

test("daily bridge: a parallel read-only chat preserves the original approval", async () => {
  const app = await setup();
  await app.setViewport(1100, 900);
  await app.press("ask");
  await app.waitFor("decide-deny");
  await app.press("B");
  await app.waitFor("only-here/low");
  await app.press("slow");
  await app.waitFor("messages=slow-reply|final3");
  expect(app.shows("pending=1")).toBe(true);
  await app.press("A");
  await app.press("decide-deny");
  await app.waitFor("idle");
});

test("daily bridge: a second writer keeps the draft and never queues behind a pending approval", async () => {
  const app = await setup();
  await app.press("ask");
  await app.waitFor("decide-deny");
  await app.press("B");
  await app.waitFor("only-here/low");
  await app.press("ask");
  await app.waitFor("工作区正在被「ask-before-completing」使用，请等待完成或核对结果。");
  expect(app.shows("draft=ask-before-completing")).toBe(true);
  expect(app.shows("messages=")).toBe(true);
  expect(app.shows("pending=1")).toBe(true);
  await app.press("A");
  await app.press("decide-deny");
  await app.waitFor("idle");
  await app.press("B");
  await app.wait(250);
  expect(app.shows("pending=0")).toBe(true);
  expect(app.shows("messages=")).toBe(true);
  expect(app.shows("draft=ask-before-completing")).toBe(true);
  expect(app.shows("工作区正在被「ask-before-completing」使用，请等待完成或核对结果。")).toBe(false);
  await app.press("ask");
  await app.waitFor("decide-deny");
  await app.press("decide-deny");
  await app.waitFor("idle");
  expect(app.shows("draft=")).toBe(true);
});

test("daily bridge: a pending approval and an interrupt stay in the sending chat", async () => {
  const app = await setup();
  await app.setViewport(1100, 900);
  await app.press("ask");
  await app.waitFor("decide-deny");
  await app.press("standalone");
  await app.waitFor("independent");
  expect(app.shows("approval-bar")).toBe(false);
  expect(app.shows("pending=1")).toBe(true);
  await app.press("slow");
  await app.waitFor("原模型或推理强度不可用，请重新选择。");
  expect(app.shows("draft=slow-reply")).toBe(true);
  expect(app.shows("unbound")).toBe(true);
  await app.press("default");
  await app.press("slow");
  await app.waitFor("B-start");
  await app.press("first");
  await app.waitFor("decide-deny");
  await app.press("decide-deny");
  await app.waitFor("pending=0");
  await app.press("first");
  await app.press("long");
  await app.waitFor("running");
  await app.waitFor("waiting-for-stop");
  await app.press("stop");
  await app.press("stop");
  await app.waitFor("idle");
  expect(app.shows("Stopped")).toBe(true);
  await app.press("last");
  await app.waitFor("independent");
  await app.waitFor("messages=slow-reply|final3");
  expect(app.shows("pending=0")).toBe(true);
});

test("daily approvals: a later command reusing the same item ID never displays an earlier patch", async () => {
  const app = await setup();
  await app.press("prior");
  await app.press("ask");
  await app.waitFor("decide-deny");
  expect(app.texts().some((t) => !t.startsWith("messages=") && t.includes("old-diff-42"))).toBe(
    false,
  );
  await app.press("decide-deny");
  await app.waitFor("idle");
});

test("daily reading: text deltas reuse tool groups until a tool is added, replaced or removed", () => {
  const first = restoreTools([]);
  const second = restoreTools([]);
  const start: Message[] = [first, { kind: "reply", text: "start" }];
  const groups = toolGroups(start);
  const delta = withMessage(start, 1, { kind: "reply", text: "done" });
  const next = withMessage(delta, 2, { kind: "user", text: "again" });
  expect(toolGroups(next) === groups).toBe(true);
  const more = withMessage(next, 3, second);
  expect(toolGroups(more).length).toBe(2);
  expect(toolGroups(more)[1] === second).toBe(true);
  const changed = withMessage(more, 0, second);
  expect(toolGroups(changed)[0] === second).toBe(true);
  const fewer = withMessage(more, 0, { kind: "reply", text: "other" });
  expect(toolGroups(fewer).length).toBe(1);
  expect(toolGroups(fewer)[0] === second).toBe(true);
  expect(toolGroups(fewer.slice(0, 3))).toEqual([]);
  expect(toolGroups(start)[0] === first).toBe(true);
});

test("daily reading: deltas reuse completed turns and recover from replacements and rollbacks", () => {
  const project = projectTurns();
  const messages: Message[] = Array.from({ length: 200 }, (_, i) =>
    i % 2 ? { kind: "reply", text: "ok" } : { kind: "user", text: String(i) },
  );
  const first = project(messages);
  const delta = withMessage(messages, 199, { kind: "reply", text: "partial" });
  const result = project(delta);
  expect(result[98] === first[98]).toBe(true);
  expect(result[99].answer).toBe("partial");
  const full = withMessage(delta, 199, { kind: "reply", text: "final" });
  const extra = withMessage(full, 200, { kind: "reply", text: " " });
  const edited = project(extra);
  expect(edited[99].answer).toBe("final");
  expect(edited[99].body[1].index).toBe(200);
  const earlier = withMessage(extra, 3, { kind: "reply", text: "earlier" });
  expect(project(earlier)[1].answer).toBe("earlier");
  const replaced = earlier.slice();
  replaced[1] = { kind: "user", text: "changed boundary" };
  expect(project(replaced)[0].answer).toBe("");
  expect(project(replaced.slice(0, 1)).length).toBe(1);
  expect(project([]).length).toBe(0);
});

function reader(reducedMotion = false) {
  return open("./Reader.tsx", {
    platform: "macos",
    reducedMotion,
    width: 800,
    height: 600,
    clock: {},
    modules: {
      "kavo-native": {
        "LocalStore.load": () => JSON.stringify({ snapshot: null, receipts: [] }),
        "LocalStore.save": () => {},
        "Projects.validate": () => {},
        "Projects.inspect": () => ({ path: "/example", identity: "3:7" }),
        "CodexModels.list": () => JSON.stringify([]),
      },
    },
  });
}

test("daily reading: busy turns show dots below tools without repeating the provider", async () => {
  for (const reduced of [false, true]) {
    const app = await reader(reduced);
    await app.press("tools");
    await app.waitFor("patch-src/test.ts");
    for (const provider of ["opencode", "codex"]) {
      await app.press(provider);
      expect(app.texts().some((text) => text.includes("正在处理"))).toBe(false);
      expect(app.accessibility("reply-progress")?.name).toBe("执行中");
      const dots = app.layout("reply-progress")!;
      expect(dots.width).toBeGreaterThan(0);
      expect(dots.y).toBeGreaterThan(app.layout("patch-src/test.ts")!.y);
      await app.wait(500);
      expect(app.layout("reply-progress")).toEqual(dots);
      await app.press("stop");
      expect(app.shows("正在停止…")).toBe(true);
      expect(app.shows("reply-progress")).toBe(false);
      await app.press("done");
      expect(app.shows("正在停止…")).toBe(false);
    }
  }
});

test("daily reading: tool title stays steady between calls and reports only confirmed actions at the end", async () => {
  const app = await reader();
  await app.press("scan");
  const title = "探索项目中…";
  await app.waitFor(title);
  expect(app.shows("tool-read")).toBe(false);
  const initial = app.layout(title)!;
  const color = app.spanStyle("text:" + title).color;
  await app.press("read");
  await app.wait(800);
  expect(app.layout(title)).toEqual(initial);
  expect(app.shows("已读取 1 个文件")).toBe(false);
  await app.press("find");
  expect(app.layout(title)).toEqual(initial);
  await app.press(title);
  expect(app.shows("id:tool-read >> text:成功")).toBe(true);
  expect(app.shows("id:tool-find >> text:执行中…")).toBe(true);
  expect(app.spanStyle("id:tool-find >> text:执行中…").color).toBe(color);
  await app.press("fail");
  expect(app.shows("探索项目中… · 有操作失败")).toBe(true);
  expect(app.shows("id:tool-find >> text:成功")).toBe(true);
  expect(app.shows("id:tool-missing >> text:失败")).toBe(true);
  await app.press("done");
  expect(app.shows("已读取 1 个文件 · 搜索 1 次 · 1 次失败")).toBe(true);
  expect(app.spanStyle("text:已读取 1 个文件").color).toBe(color);
  expect(app.spanStyle("text:1 次失败").color === color).toBe(false);
  expect(app.shows("tool-read")).toBe(true);
  expect(app.shows(title)).toBe(false);
});

test("daily reading: a failure does not open a collapsed turn or reset earlier results", async () => {
  const app = await reader(true);
  await app.press("tools");
  const previous = "已执行 2 条命令 · 修改 1 个文件";
  await app.waitFor(previous);
  await app.press("scan");
  await app.waitFor("探索项目中…");
  expect(app.shows(previous)).toBe(true);
  await app.press("batch");
  expect(app.shows("探索项目中…")).toBe(true);
  expect(app.shows("tool-file-24")).toBe(false);
  await app.press("fail");
  expect(app.shows("tool-missing")).toBe(false);
  await app.press("done");
  expect(app.shows("已读取 25 个文件 · 1 次失败")).toBe(true);
  expect(app.shows("tool-missing")).toBe(false);
});

test("daily reading: interleaved replies share one tool summary without a model header", async () => {
  const app = await reader();
  await app.press("tools");
  await app.waitFor("patch-src/test.ts");
  expect(app.texts().some((t) => t === "Codex" || t.includes("已请求"))).toBe(false);
  expect(app.shows("检查中")).toBe(true);
  expect(app.shows("已完成")).toBe(true);
  expect(app.shows("tool-before")).toBe(false);
  expect(app.shows("tool-after")).toBe(false);
  await app.press("已执行 2 条命令 · 修改 1 个文件");
  expect(app.shows("tool-before")).toBe(true);
  expect(app.shows("tool-after")).toBe(true);
  await app.press("patch-src/test.ts");
  expect(app.shows("text:change:src/test.ts")).toBe(true);
  const y = app.layout("patch-src/test.ts")!.y;
  await app.hover("已完成");
  await app.wait(50);
  await app.hover("message-0");
  expect(app.shows("复制回复")).toBe(false);
  await app.wait(30);
  await app.hover("已完成");
  await app.press("复制回复");
  expect(app.layout("patch-src/test.ts")!.y).toBe(y);
  expect(app.clipboard()).toBe("已完成");
  await app.press("已执行 2 条命令 · 修改 1 个文件");
  await app.press("uncertain");
  expect(app.texts().some((t) => t.includes("写入结果未知，请核对文件"))).toBe(true);
  expect(app.shows("tool-unconfirmed")).toBe(false);
  expect(app.shows("patch-unchecked.ts")).toBe(false);
  expect(app.shows("patch-../outside.ts")).toBe(false);
  expect(app.shows("patch-src/test.ts")).toBe(true);
});

test("daily reading: copying code and switching away preserve scroll during output", async () => {
  const app = await reader();
  await app.press("load");
  await app.waitFor("transcript");
  await app.wait(70);
  await app.press("复制代码");
  expect(app.clipboard()?.trim()).toBe("const x = 42;");
  await app.press("send-next");
  await app.scroll("transcript", -600);
  const y = app.layout("message-0")!.y;
  expect(app.shows("仍在原处")).toBe(false);
  await app.wait(1700);
  expect(app.shows("仍在原处")).toBe(true);
  expect(app.layout("message-0")!.y).toBe(y);
  await app.press("more");
  await app.wait(80);
  expect(app.layout("message-0")!.y).toBe(y);
  await app.press("toggle");
  await app.press("toggle");
  await app.wait(80);
  expect(app.layout("message-0")!.y).toBe(y);
  expect(app.shows("回到底部")).toBe(true);
});

test("daily reading: reversing a return to bottom stops following new output", async () => {
  const app = await reader();
  await app.press("load");
  await app.waitFor("transcript");
  await app.scroll("transcript", -900);
  await app.press("回到底部");
  await app.wait(60);
  await app.scroll("transcript", -500);
  const y = app.layout("message-0")!.y;
  await app.press("more");
  await app.wait(400);
  expect(app.shows("回到底部")).toBe(true);
  expect(app.layout("message-0")!.y).toBe(y);
});

async function readingWindow({ privateMode = false, reducedMotion = true, platform = "macos", configure }: {
  configure?: (snapshot: Snapshot) => void;
  privateMode?: boolean;
  reducedMotion?: boolean;
  platform?: "macos" | "linux";
} = {}) {
  const settings = { model: "m", mode: "readOnly" as const, effort: "" };
  const draft = { id: "d", text: "", files: [], revision: 1, settings };
  const snapshot: Snapshot = {
    revision: 1, current: "long",
    preferences: {
      left: true, right: false, leftWidth: 254, rightWidth: 344, command: "codex", favorites: [],
    },
    projects: [{ id: "p", path: "/example", name: "Example", identity: "3:7" }],
    sessions: ["long", "short", "other"].map((id) => ({
      id, projectId: "p", title: id, updated: 1, identity: "3:7", draft,
      activeBindingId: id, needsReview: false,
      bindings: [{ id, harness: "codex", command: "codex", threadId: id, confirmedModel: "m" }],
      turns: Array.from({ length: id === "long" ? 100 : 1 }, (_, i) => ({
        key: id + i, bindingId: id, turnId: id + i, request: settings, confirmedModel: "m",
        consumed: draft, status: "completed",
        items: [
          { id: i + "/0", nativeId: "", kind: "user", text: privateMode ? "demo@example.org" : "question " + i },
          { id: i + "/1", nativeId: "r", kind: "reply", text: privateMode ? "result@example.org" : id === "other" ? "another reply" : ("answer " + i + "\n\n").repeat(i % 4 + 1) },
        ],
      })),
    })),
  };
  snapshot.sessions[0].turns[99].items.push({
    id: "99/2", nativeId: "", kind: "tools",
    calls: [{
      id: "last", action: "Run", target: "pwd", invocation: "pwd", cwd: "/example",
      output: "/example", state: "done",
    }],
  });
  configure?.(snapshot);
  return open("../App.tsx", {
    width: 1250, height: 760, platform, clock: {}, reducedMotion,
    storage: { "kavo.device.v1": JSON.stringify({ streamerMode: privateMode }) },
    modules: {
      "kavo-native": {
        "LocalStore.load": () => JSON.stringify({ snapshot, receipts: [] }),
        "LocalStore.save": () => {},
        "LocalStore.select": () => {},
        "Projects.prompts": () => [],
        "CodexModels.cached": () => "",
      },
    },
  });
}

test("daily commands: the slash menu covers the transcript with an opaque background", async () => {
  const app = await readingWindow();
  await app.waitFor("message-199");
  await app.type("message", "/");
  await app.waitFor("command-model");
  const menu = app.layout("command-picker")!;
  const reply = app.layout("message-199")!;
  expect(menu.y).toBeLessThan(reply.y + reply.height);
  expect(menu.y + menu.height).toBeGreaterThan(reply.y);
  expect(app.viewStyle("command-picker")?.effectiveOpacity).toBe(1);
  expect(app.viewStyle("command-picker")?.backgroundColor?.slice(-2)).toBe("ff");
});

test("daily input: returning to the last untouched editor reuses it without sharing drafts", async () => {
  const app = await readingWindow({
    configure({ sessions }) {
      for (const session of sessions) session.turns = session.turns.slice(0, 1);
    },
  });
  async function switchTo(id: string) {
    const before = app.workCounts().mountItems;
    await app.press("session-" + id);
    await app.wait(100);
    expect(app.count("message")).toBe(1);
    expect(app.count("model-picker")).toBe(1);
    return app.workCounts().mountItems - before;
  }
  await switchTo("other");
  await switchTo("long");
  const cold = await switchTo("short");
  await switchTo("long");
  const warm = await switchTo("short");
  expect(warm).toBeLessThan(cold);
  await app.keyboard.press("alt+p");
  await app.waitFor("permissions-menu");
  expect(app.count("permissions-menu")).toBe(1);
  await app.keyboard.press("escape");
  await switchTo("other");
  await switchTo("long");
  expect(await switchTo("short")).toBeGreaterThan(warm);
  await app.type("message", "x");
  await switchTo("long");
  expect(app.value("message")).toBe("");
  await app.type("message", "x");
  const restored = await switchTo("short");
  expect(restored - warm).toBeLessThan(cold - restored);
  await switchTo("long");
  expect(await switchTo("short")).toBeLessThan(restored);
  expect(app.value("message")).toBe("x");
  await app.clear("message");
  await switchTo("long");
  expect(app.value("message")).toBe("x");
});

test("daily input: restoring a replaced draft reuses its measured height without retaining a selection", async () => {
  const app = await readingWindow();
  const draft = "工作区检查、项目说明和工具输出文字。".repeat(900);
  async function select(id: string) {
    await app.press("session-" + id);
    await app.wait(120);
  }
  await app.type("message", "a");
  await select("short");
  await app.type("message", "b");
  await select("long");
  await app.clear("message");
  await app.paste("message", { text: draft });
  await app.keyboard.press("x");
  await select("short");
  expect(app.value("message")).toBe("b");
  await app.clear("message");
  await app.paste("message", { text: draft });
  const before = app.workCounts().textMeasures;
  await select("long");
  expect(app.workCounts().textMeasures).toBe(before);
  expect(app.layout("message")?.height).toBe(190);
  expect(app.value("message")).toBe(draft + "x");
  await app.keyboard.press("mod+a");
  await select("short");
  expect(app.value("message")).toBe(draft);
  await select("long");
  await app.keyboard.press("y");
  expect(app.value("message")).toBe(draft + "xy");
});

test("daily input: explicit lines skip measuring a saved draft until the window can fit it", async () => {
  async function restore(text: string) {
    const app = await readingWindow({
      configure({ sessions }) {
        sessions[1].draft = { ...sessions[1].draft, text };
      },
    });
    const before = app.workCounts().textMeasures;
    await app.press("session-short");
    await app.wait(120);
    expect(app.value("message")).toBe(text);
    expect(app.layout("message")?.height).toBe(190);
    return { app, measures: app.workCounts().textMeasures - before };
  }
  const wrapped = await restore("需要自动换行".repeat(300));
  const { app, measures } = await restore("a" + "\n自定义".repeat(9));
  expect(measures).toBeLessThan(wrapped.measures);
  await app.setViewport(1250, 1200);
  expect(app.layout("message")?.height).toBe(240);
  await app.setViewport(1250, 760);
  expect(app.layout("message")?.height).toBe(190);
  await app.keyboard.press("mod+a");
  await app.keyboard.press("k");
  expect(app.value("message")).toBe("k");
  expect(app.layout("message")?.height).toBe(42);
});

test("daily input: correcting the end of a long paragraph avoids full measurements", async () => {
  const app = await readingWindow();
  const draft = "检查工作区和工具输出。".repeat(1500);
  await app.paste("message", { text: draft });
  const before = app.workCounts().textMeasures;
  await app.keyboard.press("backspace");
  await app.keyboard.press("x");
  expect(app.value("message")).toBe(draft.slice(0, -1) + "x");
  expect(app.layout("message")?.height).toBe(190);
  expect(app.workCounts().textMeasures).toBe(before);
  await app.clear("message");
  const empty = app.workCounts().textMeasures;
  await app.paste("message", { text: "x" + "\u200b".repeat(16000) });
  expect(app.workCounts().textMeasures).toBeGreaterThan(empty);
});

test("daily input: resizing within measured overflow keeps long paragraph edits capped", async () => {
  const app = await readingWindow();
  const draft = "工作区检查、项目说明和工具输出文字。".repeat(900);
  await app.paste("message", { text: draft });
  expect(app.layout("message")?.height).toBe(190);
  for (const height of [720, 680, 760, 960]) {
    await app.setViewport(1250, height);
    expect(app.layout("message")?.height).toBe(height / 4);
    const before = app.workCounts().textMeasures;
    await app.keyboard.press("backspace");
    await app.keyboard.press("x");
    expect(app.workCounts().textMeasures).toBe(before);
  }
  expect(app.value("message")).toBe(draft.slice(0, -1) + "x");
  await app.keyboard.press("mod+a");
  await app.keyboard.press("k");
  expect(app.layout("message")?.height).toBe(42);
});

test("daily input: raising the height limit past a wrapped draft restores its natural height", async () => {
  const app = await readingWindow();
  const text = "测".repeat(960);
  await app.paste("message", { text });
  expect(app.layout("message")?.height).toBe(190);
  await app.setViewport(1250, 1600);
  const height = app.layout("message")!.height;
  expect(height).toBeGreaterThan(190);
  expect(height).toBeLessThan(400);
  expect(app.value("message")).toBe(text);
});

test("daily input: switching font families invalidates the measured overflow prefix", async () => {
  const app = await readingWindow();
  const draft = "i".repeat(16000);
  await app.paste("message", { text: draft });
  await app.keyboard.press("mod+,");
  await app.waitFor("settings-dialog");
  await app.press("settings-Appearance");
  await app.press("preference-uiFont");
  await app.waitFor("preference-uiFont-system");
  await app.press("preference-uiFont-system");
  await app.keyboard.press("escape");
  await app.waitFor("message");
  await app.type("message", "a");
  const before = app.workCounts().textMeasures;
  await app.keyboard.press("backspace");
  await app.keyboard.press("backspace");
  await app.keyboard.press("x");
  expect(app.value("message")).toBe(draft.slice(0, -1) + "x");
  expect(app.workCounts().textMeasures).toBeGreaterThan(before);
});

test("daily input: appending to an overflowing draft skips full measurements until it needs to reflow", async () => {
  const app = await readingWindow();
  const height = () => app.layout("message")?.height;
  const draft = "工作区检查、项目说明和工具输出文字。".repeat(900);
  await app.paste("message", { text: draft });
  expect(height()).toBe(190);
  const before = app.workCounts().textMeasures;
  for (let i = 0; i < 9; i++) await app.type("message", "q");
  expect(app.workCounts().textMeasures - before).toBe(0);
  await app.press("session-short");
  await app.wait(100);
  expect(height()).toBe(42);
  await app.keyboard.press("s");
  await app.press("session-long");
  await app.wait(100);
  expect(height()).toBe(190);
  const restored = app.workCounts().textMeasures;
  await app.keyboard.press("r");
  expect(app.value("message")).toBe(draft + "q".repeat(9) + "r");
  expect(app.workCounts().textMeasures - restored).toBe(0);
  await app.setViewport(820, 604);
  expect(height()).toBe(151);
  await app.keyboard.press("mod+a");
  await app.keyboard.press("k");
  expect(height()).toBe(42);
  await app.clear("message");
  await app.setViewport(980, 760);
  await app.paste("message", { text: "测".repeat(610) });
  expect(height()).toBe(190);
  await app.setViewport(1520, 760);
  expect(height()).toBeLessThan(190);
  await app.clear("message");
  expect(height()).toBe(42);
});

test("daily reading: returning to a draft keeps only its own transcript, actions and keyboard focus", async () => {
  const app = await readingWindow();
  await app.type("message", "x");
  await app.press("session-other");
  await app.type("message", "y");
  await app.hover("message-1");
  await app.press("复制回复");
  expect(app.shows("已请求复制")).toBe(true);
  await app.press("session-long");
  await app.wait(100);
  expect(app.count("transcript")).toBe(1);
  expect(app.shows("another reply")).toBe(false);
  expect(app.layout("message-199")?.clipped).toBe(false);
  const before = app.workCounts().mountItems;
  await app.press("session-other");
  await app.wait(100);
  const warm = app.workCounts().mountItems - before;
  expect(app.shows("已请求复制")).toBe(false);
  expect(app.shows("message-199")).toBe(false);
  expect(app.count("transcript")).toBe(1);
  await app.keyboard.press("z");
  expect(app.value("message")).toBe("yz");
  await app.press("session-short");
  await app.wait(100);
  expect(app.shows("another reply")).toBe(false);
  await app.press("session-long");
  await app.wait(100);
  const cold = app.workCounts().mountItems;
  await app.press("session-other");
  await app.wait(100);
  expect(warm).toBeLessThan(app.workCounts().mountItems - cold);
  expect(app.value("message")).toBe("yz");
  await app.press("session-long");
  await app.wait(100);
  expect(app.value("message")).toBe("x");
});

test("daily search: reject impossible Markdown hits before parsing, including common prefixes", () => {
  const read = messageReader();
  const reply: Message = { kind: "reply", text: "**See** `src/main.rs`" };
  expect(read(reply, false, false, requiredCharacters("session"))).toBe("");
  expect(read(reply, false, false, requiredCharacters("see SRC"))).toBe("See src/main.rs");
});

test("daily search: rendered words, entities and numbered footnotes survive filtering", () => {
  const read = (text: string, query: string) =>
    messageReader()({ kind: "reply", text }, false, false, requiredCharacters(query));
  expect(read("**Ka**vo", "kavo")).toBe("Kavo");
  expect(read("A&#66;", "ab")).toBe("AB");
  expect(read("Note[^ref]\n\n[^ref]: Body", "[1]")).toContain("[1]");
});

test("daily search: Chinese characters, case folding and escaped entities stay searchable", () => {
  const read = (text: string, query: string) =>
    messageReader()({ kind: "reply", text }, false, false, requiredCharacters(query));
  expect(read("**山**谷", "山谷")).toBe("山谷");
  expect(read("山谷", "山顶")).toBe("");
  expect(read("&#x5C71;谷", "山谷")).toBe("山谷");
  expect(read("**K**avo", "Kavo")).toBe("Kavo");
});

test("daily search: opening a long list measures only nearby results and arrows wrap to distant rows", async () => {
  const app = await readingWindow({
    configure({ sessions }) {
      for (let i = 0; i < 100; i++) {
        const id = "extra-" + i;
        sessions.push({ ...sessions[2], id, title: id, activeBindingId: null, bindings: [], turns: [] });
      }
    },
  });
  await app.wait(100);
  const before = app.workCounts().textMeasures;
  await app.keyboard.press("mod+k");
  await app.waitFor("session-search");
  await app.wait(100);
  expect(app.workCounts().textMeasures - before).toBeLessThan(100);
  await app.keyboard.press("up");
  await app.wait(100);
  expect(app.layout("id:session-results >> label:extra-99")?.clipped).toBe(false);
  await app.keyboard.press("down");
  await app.wait(100);
  expect(app.layout("id:session-results >> label:long")?.clipped).toBe(false);
  await app.type("session-search", "extra-88");
  await app.submit("session-search");
  expect(app.shows("id:chat-title >> text:extra-88")).toBe(true);
});

test("daily input: the macOS prompt hint tracks the draft, composition and session", async () => {
  const app = await readingWindow();
  const hint = () => app.shows("composer-hint");
  const box = app.layout("message")!;
  expect(hint()).toBe(true);
  expect(app.spanStyle("text:" + app.texts("composer-hint")[0]).fontFamily).toBe("Geist, system-ui");
  expect(app.layout("composer-hint")?.x).toBe(box.x);
  expect(app.layout("composer-hint")?.width).toBe(box.width);
  await app.type("message", "a");
  expect(app.value("message")).toBe("a");
  expect(hint()).toBe(false);
  await app.press("session-short");
  expect(hint()).toBe(true);
  await app.compose("message", "zhong");
  expect(hint()).toBe(false);
  await app.compose("message", "");
  await app.clear("message");
  expect(hint()).toBe(true);
  await app.press("session-long");
  expect(app.value("message")).toBe("a");
  expect(hint()).toBe(false);
  await app.clear("message");
  expect(hint()).toBe(true);
});

test("daily reading: messages and composer share edges across window sizes", async () => {
  const app = await readingWindow();
  await app.press("session-short");
  for (const [width, height] of [[1250, 760], [954, 680], [953, 679], [780, 520]]) {
    await app.setViewport(width, height);
    const user = app.layout("message-0")!;
    const reply = app.layout("message-1")!;
    const editor = app.layout("composer")!;
    expect(reply.x).toBe(editor.x);
    expect(reply.width).toBe(editor.width);
    expect(user.x + user.width).toBe(editor.x + editor.width);
  }
});

test("daily reading: minimap geometry follows the turn count, the room and the pointer", () => {
  expect(minimapRailHeight(15, 949)).toBe(112);
  expect(minimapRailHeight(2, 949)).toBe(8);
  expect(minimapRailHeight(100, 760)).toBe(524);
  expect(minimapRailHeight(1000, 760)).toBe(524);
  expect(minimapRailHeight(5, 200)).toBe(32);
  expect(minimapRailHeight(40, 200)).toBe(64);
  expect(minimapCenter(0, 15, 112)).toBe(0);
  expect(minimapCenter(6, 15, 112)).toBe(48);
  expect(minimapCenter(14, 15, 112)).toBe(112);
  expect(minimapCenter(3, 1, 0)).toBe(0);
  expect(minimapMarkCount(15, 112)).toBe(15);
  expect(minimapMarkCount(300, 524)).toBe(105);
  expect(minimapMarkCount(1, 524)).toBe(1);
  expect(minimapMarkCount(10, 0)).toBe(10);
  expect([0, 150, 299].map((i) => minimapMark(i, 300, 105))).toEqual([0, 52, 104]);
  expect(minimapMark(7, 15, 15)).toBe(7);
  expect([0, 48, 51, 52, 56, 112].map((y) => minimapIndexAt(y, 112, 15))).toEqual([0, 6, 6, 7, 7, 14]);
  expect(minimapIndexAt(3, 10, 1)).toBe(0);
  expect(minimapIndexAt(3, 0, 15)).toBeNull();
  expect(minimapHitStrip(280)).toEqual({ left: 12, width: 40 });
  expect(minimapHitStrip(60)).toEqual({ left: 12, width: 40 });
  expect(minimapHitStrip(46)).toEqual({ left: 11, width: 35 });
  expect(minimapHitStrip(31)).toEqual({ left: 7, width: 24 });
  expect(minimapHitStrip(16)).toEqual({ left: 4, width: 12 });
  expect(minimapHitStrip(3)).toEqual({ left: 0, width: 3 });
  expect(minimapHitStrip(0)).toEqual({ left: 0, width: 0 });
  expect(minimapHitStrip(Number.NaN)).toEqual({ left: 0, width: 0 });
  expect([null, 0, 1, 2, 3, 4, 9].map((d) => 8 * minimapScale(d))).toEqual([8, 24, 18, 13, 10, 8, 8]);
  expect(8 * minimapScale(0, 20)).toBe(20);
  expect(minimapScale(0, 4)).toBe(1);
  expect(conversationGutter(1196)).toBe(230);
  expect(conversationGutter(784)).toBe(31);
  expect(conversationGutter(1600, 900, "wide")).toBe(320);
  expect(conversationGutter(1600, 900, "full")).toBe(31);
  expect(conversationGutter(1600, 600, "full")).toBe(16);
  expect(conversationGutter(600, 600)).toBe(16);
});

test("daily reading: minimap preview flattens the request and the turn's last reply", () => {
  const turns = projectTurns()([
    { kind: "user", text: "commit" },
    { kind: "reply", text: "先看差异" },
    { kind: "reply", text: "已提交到 main：cdce230 feat(store):\npersist draft quotes  with `context` anchors" },
  ]);
  expect(minimapPreview(turns[0])).toEqual({
    title: "commit",
    body: "已提交到 main：cdce230 feat(store): persist draft quotes with context anchors",
  });
  const skills = [{ name: "review", key: "r" }];
  const [queued] = projectTurns()([
    { kind: "user", text: "$review  请检查\n第二行", skills },
    { kind: "status", text: "已停止" },
  ]);
  expect(minimapPreview(queued)).toEqual({ title: "$review 请检查 第二行" });
  const [restored] = projectTurns()([{ kind: "reply", text: "**仅有回复**" }]);
  expect(minimapPreview(restored)).toEqual({ title: "User message", body: "仅有回复" });
});

test("daily reading: minimap respects streamer mode for both sides of the turn", async () => {
  const app = await readingWindow({ privateMode: true });
  await app.hover("timeline-minimap");
  await app.waitFor("minimap-card-title");
  expect(app.texts("minimap-card-title")).toEqual(["[邮箱已隐藏]"]);
  expect(app.texts("minimap-card-body")).toEqual(["[邮箱已隐藏]"]);
});

test("daily reading: minimap keeps its baseline while nearby marks expand and retract", async () => {
  const app = await readingWindow({ reducedMotion: false });
  const baseline = app.layout("minimap-marks")!;
  await app.hover("timeline-minimap");
  await app.wait(180);
  expect(app.layout("minimap-marks")).toEqual(baseline);
  expect(app.count("minimap-strip-50")).toBe(1);
  await app.hover("composer");
  expect(app.count("minimap-card")).toBe(0);
  expect(app.count("minimap-strip-50")).toBe(1);
  await app.wait(50);
  await app.hover("timeline-minimap");
  await app.wait(180);
  expect(app.count("minimap-strip-50")).toBe(1);
  await app.hover("composer");
  await app.wait(180);
  expect(app.count("minimap-strip-50")).toBe(0);
  expect(app.layout("minimap-marks")).toEqual(baseline);
});

test("daily reading: minimap stays visible on pointer leave, resize and session return", async () => {
  const app = await readingWindow({ reducedMotion: false });
  expect(app.count("minimap-marks")).toBe(1);
  await app.hover("timeline-minimap");
  await app.waitFor("minimap-card-title");
  await app.hover("composer");
  await app.wait(200);
  expect(app.count("minimap-card-title")).toBe(0);
  expect(app.count("minimap-strip-50")).toBe(0);
  expect(app.count("minimap-marks")).toBe(1);
  await app.setViewport(780, 620);
  const marks = app.layout("minimap-marks")!;
  expect(marks.x + marks.width <= app.layout("composer")!.x).toBe(true);
  await app.setViewport(1250, 760);
  await app.waitFor("session-short");
  await app.press("session-short");
  expect(app.count("minimap-marks")).toBe(0);
  await app.press("session-long");
  expect(app.count("minimap-marks")).toBe(1);
});

test("daily reading: keyboard focus opens the minimap preview without hovering", async () => {
  const app = await readingWindow({ platform: "linux" });
  for (let i = 0; i < 30 && !app.viewStyle("timeline-minimap")?.boxShadow?.length; i++) await app.keyboard.press("tab");
  await app.keyboard.press("home");
  expect(app.texts("minimap-card-title")).toEqual(["question 0"]);
  expect(app.count("minimap-strip-0")).toBe(1);
  await app.keyboard.press("tab");
  expect(app.count("minimap-strip-0")).toBe(0);
  expect(app.count("minimap-marks")).toBe(1);
  expect(app.count("minimap-card-title")).toBe(0);
});

test("daily reading: minimap groups visible turns when the window shrinks", async () => {
  const app = await readingWindow();
  await app.hover("timeline-minimap");
  await app.setViewport(1250, 520);
  await app.hover("timeline-minimap");
  const strip = app.layout("timeline-minimap")!;
  const marks = minimapMarkCount(100, strip.height);
  expect(marks < 100).toBe(true);
  expect(app.viewStyle("minimap-marks")!.boxShadow!.length).toBe(marks - 1);
  expect(app.viewStyle("minimap-inview-" + (marks - 1))!.opacity).toBeCloseTo(0.55, 4);
  expect(app.count("minimap-strip-99")).toBe(0);
  expect(app.texts("minimap-card-title")).toEqual(["question 50"]);
  await app.press("timeline-minimap");
  await app.wait(300);
  expect(app.viewStyle("minimap-inview-" + minimapMark(50, 100, marks))!.opacity).toBeCloseTo(0.55, 4);
});

test("daily reading: clicking the first minimap mark keeps the entire first bubble below the header", async () => {
  const app = await readingWindow({ reducedMotion: false });
  await app.setViewport(1250, 900);
  await app.press("timeline-minimap", { position: { x: 4, y: 1 } });
  await app.wait(500);
  const first = app.layout("message-0")!;
  expect(first.y - app.layout("transcript")!.y).toBeCloseTo(22, 0);
  expect(first.clipped).toBe(false);
});

test("daily reading: hovering the minimap previews the turn under the pointer and a click jumps to it", async () => {
  const app = await readingWindow();
  const strip = app.layout("timeline-minimap")!;
  expect([strip.width, strip.height]).toEqual([40, 524]);
  expect(strip.x - app.layout("transcript")!.x).toBe(12);
  expect(app.layout("minimap-marks")!.width).toBe(8);
  expect(app.layout("minimap-strip-99")!.width).toBe(8);
  expect(app.viewStyle("minimap-rail")!.opacity).toBe(1);
  expect(app.count("minimap-card")).toBe(0);
  expect(app.count("minimap-strip-0")).toBe(0);
  expect(app.count("minimap-strip-99")).toBe(1);
  expect(app.count("minimap-marks")).toBe(1);
  await app.hover("timeline-minimap");
  await app.wait(200);
  const ticks = app.viewStyle("minimap-marks")!.boxShadow!;
  expect(ticks.length).toBe(99);
  expect(ticks[0].y).toBeCloseTo(524 / 99, 3);
  expect(ticks[98].y).toBe(524);
  expect(ticks[98].color).toBe(defaultPalette("dark").hoverSolid + "ff");
  expect(app.count("minimap-strip-0")).toBe(0);
  expect(app.count("minimap-strip-30")).toBe(0);
  expect(app.count("minimap-strip-99")).toBe(1);
  expect(app.viewStyle("minimap-inview-99")!.opacity).toBeCloseTo(0.55, 4);
  expect(app.viewStyle("minimap-inview-50")!.opacity).toBe(0);
  expect(app.viewStyle("minimap-rail")!.opacity).toBe(1);
  expect(app.texts("minimap-card-title")).toEqual(["question 50"]);
  expect(app.texts("minimap-card-body")).toEqual(["answer 50 answer 50 answer 50"]);
  expect(app.viewStyle("minimap-strip-50")!.backgroundColor).toBe(defaultPalette("dark").subtle + "ff");
  expect(app.viewStyle("minimap-strip-49")!.backgroundColor).toBe(defaultPalette("dark").hoverSolid + "ff");
  expect(app.viewStyle("minimap-card")!.borderWidths).toEqual([1, 1, 1, 1]);
  expect(app.viewStyle("minimap-card")!.cornerRadii).toEqual([12, 12, 12, 12]);
  const card = app.layout("minimap-card")!;
  expect([card.width, card.height]).toEqual([320, 70]);
  expect(card.x).toBe(strip.x + 32);
  expect(card.y + card.height / 2).toBeCloseTo(strip.y + (50 / 99) * 524, 0);
  await app.press("timeline-minimap");
  await app.wait(300);
  const landed = app.layout("message-100")!.y - app.layout("transcript")!.y;
  expect(landed).toBeCloseTo(24, 0);
  expect(app.viewStyle("minimap-inview-50")!.opacity).toBeCloseTo(0.55, 4);
  expect(app.count("minimap-inview-99")).toBe(0);
  expect(app.shows("回到底部")).toBe(true);
  await app.hover("composer");
  await app.wait(200);
  expect(app.viewStyle("minimap-rail")!.opacity).toBe(1);
  expect(app.count("minimap-card-title")).toBe(0);
  await app.press("回到底部");
  await app.wait(200);
  expect(app.viewStyle("minimap-inview-99")!.opacity).toBeCloseTo(0.55, 4);
  expect(app.count("minimap-inview-50")).toBe(0);
  await app.hover("timeline-minimap");
  expect(app.viewStyle("minimap-inview-99")!.opacity).toBeCloseTo(0.55, 4);
  expect(app.viewStyle("minimap-inview-50")!.opacity).toBe(0);
  expect(app.texts("minimap-card-title")).toEqual(["question 50"]);
});

test("daily tasks: tool output respects the UTF-16 boundary and keeps the truncation flag", () => {
  const base = { id: "shell", action: "Run", target: "echo", invocation: "", cwd: "/", state: "running" };
  const mark = "🌱";
  const prefix = "x".repeat(65534);
  for (const [suffix, kept] of [
    ["", ""], [mark, mark], [mark + "y", mark], ["a" + mark, "a"], ["ab" + mark, "ab"],
    ["a" + mark[0], "a"], [mark[0] + "\n", mark[0] + "\n"], ["a" + mark[1], "a" + mark[1]],
  ]) {
    const output = prefix + suffix;
    const record = restoreTools([{ ...base, output }]).calls()[0];
    expect(record.value().output === prefix + kept).toBe(true);
    expect(!!record.value().truncated).toBe(output.length > 65536);
  }
  const record = restoreTools([{ ...base, output: "" }]).calls()[0];
  expect(record.value().output).toBe("");
  record.update({ ...record.value(), output: "short", truncated: true });
  expect(record.value().truncated).toBe(true);
});

test("daily tasks: restoring unopened tool history defers view state and keeps updates isolated", () => {
  let reads = 0;
  const stored: StoredTool = {
    id: "first", action: "Read", target: "source", invocation: "", cwd: "/", state: "done",
    get output() {
      reads++;
      return "a".repeat(65535) + "🌱";
    },
  };
  const restored = restoreTools([stored]);
  expect(restored.kind).toBe("tools");
  expect(reads).toBe(0);
  expect(restored.text).toBe("source");
  const record = restored.calls()[0];
  expect(record.value().output.length).toBe(65535);
  expect(record.value().truncated).toBe(true);
  record.expanded.set(true);
  restored.expanded.set(true);
  record.update({ ...record.value(), invocation: "read again" });
  expect(restored.calls()[0]).toBe(record);
  expect(restored.expanded()).toBe(true);
  expect(restored.calls()[0].expanded()).toBe(true);
  expect(restored.text).toBe("read again");
  expect(stored.invocation).toBe("");
  expect(reads).toBe(1);
});

test("daily tasks: state, title, duration and elapsed time follow the CLI's task record", () => {
  const tool = (state: string, extra: Partial<ToolState> = {}): ToolState => ({
    action: "Run", target: "npm run dev", invocation: "npm run dev", cwd: "/example", output: "", state, ...extra,
  });
  expect([tool("running"), tool("done"), tool("failed"), tool("stopped"), tool("denied"), tool("")].map(taskState))
    .toEqual(["running", "done", "failed", "stopped", "unknown", "unknown"]);
  expect(taskTitle(tool("done", { background: { description: "  Start dev server " } }))).toBe("Start dev server");
  expect(taskTitle(tool("done"))).toBe("npm run dev");
  expect(taskTitle({ ...tool("done"), invocation: "" })).toBe("npm run dev");
  expect(taskCommand({ ...tool("done"), invocation: "" })).toBe("npm run dev");
  expect(taskCommand(tool("done"))).toBe("npm run dev");
  const now = 1_000_000;
  const running = tool("running", { background: { startedAt: now - 12_000 } });
  expect(taskElapsed(running, now)).toBe(12_000);
  expect(taskElapsed(tool("done", { background: { startedAt: now - 200_000, completedAt: now - 77_000 } }), now + 10_000))
    .toBe(123_000);
  expect(taskElapsed(tool("stopped", { background: { startedAt: now - 5_000 } }), now)).toBe(5_000);
  expect(taskElapsed(tool("failed", { background: { startedAt: now + 3_000, completedAt: now } }), now)).toBe(0);
  expect(taskElapsed(tool("running", { background: { taskId: "b1" } }), now)).toBeUndefined();
  expect(taskElapsed(tool("done", { background: { startedAt: Number.NaN } }), now)).toBeUndefined();
  expect(taskElapsed(tool("done"), now)).toBeUndefined();
  expect([0, 12_999, 59_999, 60_000, 77_000, 3_599_999, 3_600_000, 7_383_000, -5].map((ms) => taskDuration(ms, false)))
    .toEqual(["0s", "12s", "59s", "1m 00s", "1m 17s", "59m 59s", "1h 00m", "2h 03m", "0s"]);
  expect([0, 12_999, 59_999, 60_000, 77_000, 3_600_000, 7_383_000].map((ms) => taskDuration(ms, true)))
    .toEqual(["0 秒", "12 秒", "59 秒", "1 分钟 0 秒", "1 分钟 17 秒", "1 小时 0 分", "2 小时 3 分"]);
  expect((["running", "done", "failed", "stopped", "unknown"] as const).map((state) => taskStatusLabel(state, true)))
    .toEqual(["运行中", "已完成", "已失败", "已停止", "状态未知"]);
  expect(taskStatusLabel("running", false)).toBe("Running");
  const stored: StoredTool[] = [
    { id: "a", action: "Run", target: "pwd", invocation: "pwd", cwd: "/example", output: "/example", state: "done" },
    { id: "b", action: "Run", target: "npm run dev", invocation: "npm run dev", cwd: "/example", output: "", state: "running",
      background: { taskId: "b", description: "Start dev server", startedAt: now } },
  ];
  const [group, other] = [restoreTools(stored), restoreTools(stored.slice(1))];
  const messages: Message[] = [{ kind: "user", text: "go" }, group, { kind: "reply", text: "ok" }, other];
  expect(backgroundRecords(messages).map((record) => record.id)).toEqual(["b", "b"]);
  expect(backgroundRecords([{ kind: "user", text: "no tools" }])).toEqual([]);
});

const taskNow = Date.parse("2026-12-28T10:00:00Z");
async function taskWindow(privateMode = false) {
  const settings = { model: "m", mode: "readOnly" as const, effort: "" };
  const draft = { id: "d", text: "", files: [], revision: 1, settings };
  const run = (
    id: string, command: string, state: string,
    background?: { taskId?: string; description?: string; startedAt?: number; completedAt?: number; outputFile?: string },
    output = "Command running in background with ID: " + id + ".\nOutput is being written to: /tmp/" + id + ".output.",
  ): StoredTool => ({ id, action: "Run", target: command, invocation: command, cwd: "/example", output, state, background });
  const snapshot: Snapshot = {
    revision: 1, current: "tasks",
    preferences: {
      left: true, right: false, leftWidth: 254, rightWidth: 344, command: "codex", favorites: [],
    },
    projects: [{ id: "p", path: "/example", name: "Example", identity: "3:7" }],
    sessions: [{
      id: "tasks", projectId: "p", title: "tasks", updated: 1, identity: "3:7", draft,
      activeBindingId: "tasks", needsReview: false,
      bindings: [{ id: "tasks", harness: "codex", command: "codex", threadId: "tasks", confirmedModel: "m" }],
      turns: [{
        key: "tasks0", bindingId: "tasks", turnId: "tasks0", request: settings, confirmedModel: "m",
        consumed: draft, status: "completed",
        items: [
          { id: "0/0", nativeId: "", kind: "user", text: "在后台启动开发服务器" },
          { id: "0/1", nativeId: "", kind: "tools", calls: [
            run("plain", "pwd", "done", undefined, "/example"),
            run("server", privateMode ? "echo demo@example.org" : "npm run dev", "running", {
              taskId: "b1", description: privateMode ? "Start demo@example.org" : "Start dev server", startedAt: taskNow - 77_000,
            }, privateMode ? "Output demo@example.org" : undefined),
            run("build", "npm run build", "done", {
              taskId: "b2", description: "Build the bundle", startedAt: taskNow - 200_000, completedAt: taskNow - 77_000,
              outputFile: "/tmp/b2.output",
            }),
            run("watch", "npm run watch", "failed", { taskId: "b3", startedAt: taskNow - 5_000, completedAt: taskNow - 3_000 }),
          ] },
          { id: "0/2", nativeId: "", kind: "reply", text: "服务器已在后台启动。" },
        ],
      }],
    }],
  };
  const validations: unknown[][] = [];
  const app = await open("../App.tsx", {
    width: 1250, height: 760, platform: "macos", clock: { time: taskNow }, reducedMotion: true,
    storage: { "kavo.device.v1": JSON.stringify({ streamerMode: privateMode }) },
    modules: {
      "kavo-native": {
        "LocalStore.load": () => JSON.stringify({ snapshot, receipts: [] }),
        "LocalStore.save": () => {},
        "LocalStore.select": () => {},
        "Projects.validate": (...args: unknown[]) => { validations.push(args); },
        "CodexModels.cached": () => "",
        "CodexModels.list": () => "[]",
      },
    },
  });
  return { app, validations };
}

test("daily tasks: streamer mode masks the task row, tab, command and output", async () => {
  const { app } = await taskWindow(true);
  await app.waitFor("background-tasks");
  expect(app.texts("task-title-server")).toEqual(["Start [邮箱已隐藏]"]);
  expect(app.texts("task-line-server")).toEqual(["$ echo [邮箱已隐藏]"]);
  await app.press("task-server");
  await app.waitFor("task-panel");
  expect(app.texts("task-tab-server")).toEqual(["Start [邮箱已隐藏]"]);
  expect(app.texts("task-command")).toEqual(["$ echo [邮箱已隐藏]"]);
  expect(app.texts("task-output")).toEqual(["Output [邮箱已隐藏]"]);
});

test("daily tasks: the card lists background commands apart from the tool summary and the chips count the live ones", async () => {
  const { app } = await taskWindow();
  await app.waitFor("background-tasks");
  expect(app.texts("task-header")).toEqual(["后台 Bash1运行中"]);
  expect(app.texts("task-header-count")).toEqual(["1"]);
  expect(app.texts("task-header-state")).toEqual(["运行中"]);
  expect(app.texts("task-title-server")).toEqual(["Start dev server"]);
  expect(app.texts("task-line-server")).toEqual(["$ npm run dev"]);
  expect(app.texts("task-time-server")[0]).toMatch(/^1 分钟 1\d 秒$/);
  expect(app.texts("task-time-build")).toEqual(["2 分钟 3 秒"]);
  expect(app.texts("task-time-watch")).toEqual(["2 秒"]);
  expect(app.texts("task-title-watch")).toEqual(["npm run watch"]);
  expect(app.count("task-stop-server")).toBe(1);
  expect(app.count("task-stop-build")).toBe(0);
  expect(app.count("task-stop-watch")).toBe(0);
  expect(app.count("task-plain")).toBe(0);
  expect(app.shows("已执行 1 条命令")).toBe(true);
  expect(app.texts("chip-background")).toEqual(["后台 Bash1"]);
  expect(app.count("progress-bash")).toBe(0);
  expect(app.count("chip-progress")).toBe(0);
  await app.clock!.fastForward(5_000);
  await app.wait(20);
  expect(app.texts("task-time-server")[0]).toMatch(/^1 分钟 2\d 秒$/);
  expect(app.texts("task-time-build")).toEqual(["2 分钟 3 秒"]);
  expect(app.viewStyle("background-tasks")!.cornerRadii).toEqual([12, 12, 12, 12]);
  const card = app.layout("background-tasks")!;
  const composer = app.layout("composer")!;
  expect([card.x, card.width]).toEqual([composer.x + 4, composer.width - 8]);
  const chips = app.layout("task-chips")!;
  expect([chips.x - composer.x, Math.round(composer.y - (chips.y + chips.height))]).toEqual([16, 5]);
  expect(app.count("reply-action-fade")).toBe(0);
});

test("daily tasks: goal, task and inspector surfaces follow appearance changes", async () => {
  const app = await open("./TaskAppearance.tsx", { platform: "macos", width: 740, height: 720 });
  await app.waitFor("goal-card");
  const surfaces = () => ["goal-card", "background-tasks", "chip-goal", "task-output"]
    .map((id) => app.viewStyle(id)?.backgroundColor);
  await app.setColorScheme("light");
  expect(surfaces()).toEqual(["#f6f6f7ff", "#f6f6f7ff", "#f1f1f3ff", "#f1f1f3ff"]);
  await app.setColorScheme("dark");
  expect(surfaces()).toEqual(["#141414ff", "#141414ff", "#262626ff", "#262626ff"]);
});

test("daily tasks: stop preserves the unfinished message", async () => {
  const { app } = await taskWindow();
  await app.waitFor("background-tasks");
  await app.type("message", "尚未发送的笔记");
  await app.press("task-stop-server");
  await app.waitFor("重试");
  expect(app.value("message")).toBe("尚未发送的笔记");
});

test("daily tasks: a row opens its task in the inspector, and stopping asks the agent in a new turn", async () => {
  const { app, validations } = await taskWindow();
  await app.waitFor("background-tasks");
  expect(app.count("inspector")).toBe(0);
  await app.press("task-server");
  await app.waitFor("task-panel");
  expect(app.texts("task-tab-server")).toEqual(["Start dev server"]);
  expect(app.texts("task-command")).toEqual(["$ npm run dev"]);
  expect(app.texts("task-output")).toEqual([
    "Command running in background with ID: server.\nOutput is being written to: /tmp/server.output.",
  ]);
  expect(app.texts("task-status")).toEqual(["运行中"]);
  expect(app.viewStyle("task-tab-server")!.backgroundColor).toBe(defaultPalette("dark").lineStrongSolid + "ff");
  await app.press("task-build");
  await app.waitFor("task-tab-build");
  expect(app.texts("task-tab-build")).toEqual(["Build the bundle"]);
  expect(app.texts("task-command")).toEqual(["$ npm run build"]);
  expect(app.viewStyle("task-tab-build")!.backgroundColor).toBe(defaultPalette("dark").lineStrongSolid + "ff");
  expect(app.viewStyle("task-tab-server")!.backgroundColor).toBe(defaultPalette("dark").inlineBg + "ff");
  expect(app.texts("task-status")).toEqual(["已完成"]);
  await app.press("task-open-server");
  await app.wait(20);
  expect(app.texts("task-command")).toEqual(["$ npm run dev"]);
  expect(app.texts("task-status")).toEqual(["运行中"]);
  await app.press("task-stop-server");
  await app.waitFor("重试");
  expect(validations).toEqual([["/example", "3:7", []], ["/example", "3:7", []]]);
  expect(app.value("message")).toBe("请停止后台任务「Start dev server」，命令：npm run dev");
  expect(app.texts("task-status")).toEqual(["运行中"]);
  await app.press("task-open-build");
  await app.wait(20);
  await app.press("label:关闭任务 >> nth=0");
  await app.wait(100);
  expect(app.count("task-tab-server")).toBe(0);
  expect(app.count("task-tab-build")).toBe(1);
  expect(app.texts("task-command")).toEqual(["$ npm run build"]);
  await app.press("label:关闭任务 >> nth=0");
  await app.wait(100);
  expect(app.count("task-panel")).toBe(0);
  expect(app.count("task-tab-build")).toBe(0);
  expect(app.count("inspector-content")).toBe(1);
  expect(app.shows("变更")).toBe(true);
  expect(app.value("message")).toBe("请停止后台任务「Start dev server」，命令：npm run dev");
});

test("daily reading: search shows matched history and opens the original conversation", async () => {
  const app = await readingWindow();
  await app.keyboard.press("mod+k");
  await app.type("session-search", "REPLY");
  expect(app.shows("id:session-results >> text:正文 · another reply")).toBe(true);
  expect(app.shows("id:session-results >> text:/example")).toBe(true);
  await app.submit("session-search");
  expect(app.shows("id:chat-title >> text:other")).toBe(true);
  expect(app.value("message")).toBe("");
});

test("daily reading: switching at the end resets actions and updates rows with matching indices", async () => {
  const app = await readingWindow();
  await app.press("session-short");
  await app.hover("message-1");
  await app.press("复制回复");
  expect(app.clipboard()).toBe("answer 0\n\n");
  expect(app.shows("已请求复制")).toBe(true);
  await app.press("session-other");
  expect(app.shows("another reply")).toBe(true);
  await app.hover("message-1");
  expect(app.shows("已请求复制")).toBe(false);
  await app.press("session-long");
  await app.wait(100);
  expect(app.layout("message-199")?.clipped).toBe(false);
  expect(app.shows("another reply")).toBe(false);
  expect(app.value("message")).toBe("");
});

test("daily reading: recycled rows reuse only matching completed Markdown and bound the retained history", () => {
  const read = replyDocuments();
  const text = "**reply** with $x$";
  const first = read(text, true, false);
  read("neighbor", true, false);
  expect(read(text, true, false) === first).toBe(true);
  expect(read(text, false, false) === first).toBe(false);
  const partial = read(text, true, true);
  expect(read(text, true, true) === partial).toBe(false);
  expect(read(text, true, false) === partial).toBe(false);
  const recent = read(text, true, false);
  for (let i = 0; i < 100; i++) read("reply " + i, true, false);
  expect(read(text, true, false) === recent).toBe(false);
  const large = "long".repeat(5000);
  expect(read(large, true, false) === read(large, true, false)).toBe(false);
});

test("daily reading: offset message indices reuse rich replies when switching sessions", async () => {
  const app = await readingWindow({
    configure({ sessions }) {
      const turns = sessions[0].turns.slice(0, 16);
      for (const session of sessions) {
        session.turns = turns.map((turn, i) => ({
          ...turn, bindingId: session.id, key: session.id + i, turnId: session.id + i,
          items: [turn.items[0], {
            id: i + "/1", nativeId: "r", kind: "reply", text: "**Result** `" + session.id + "-" + i + "`",
          }],
        }));
      }
      sessions[2].turns[0].items.push({ id: "0/2", nativeId: "", kind: "status", text: "Stopped" });
    },
  });
  async function switchFrom(id: string) {
    await app.press("session-" + id);
    const before = app.workCounts().layouts;
    await app.press("session-short");
    return app.workCounts().layouts - before;
  }
  await app.press("session-short");
  const aligned = await switchFrom("long");
  const shifted = await switchFrom("other");
  expect(shifted).toBeLessThanOrEqual(aligned);
  expect(app.layout("message-31")?.clipped).toBe(false);
  await app.hover("message-31");
  await app.press("复制回复");
  expect(app.clipboard()).toBe("**Result** `short-15`");
});

test("daily reading: the reply preview returns to its source after scrolling away", async () => {
  const app = await readingWindow();
  await app.hover("timeline-minimap");
  await app.press("timeline-minimap");
  await app.wait(300);
  await app.hover("message-101");
  await app.press("回复这条回答");
  await app.press("回到底部");
  expect(app.shows("message-199")).toBe(true);
  expect(app.shows("message-101")).toBe(false);
  await app.press("跳到原回复");
  await app.wait(300);
  expect(app.layout("message-101")?.clipped).toBe(false);
  expect(app.shows("取消回复")).toBe(true);
});

test("daily reading: a recycled long history reopens at the same row and offset", async () => {
  const app = await readingWindow();
  expect(app.shows("message-199")).toBe(true);
  expect(app.layout("message-0")).toBe(null);
  await app.press("已执行 1 条命令");
  await app.press("tool-last");
  expect(app.shows("tool-block")).toBe(true);
  await app.scroll("transcript", -4200);
  await app.wait(100);
  const visible = Array.from({ length: 100 }, (_, i) => "message-" + (i * 2))
    .find((id) => app.layout(id)?.clipped === false)!;
  const y = app.layout(visible)!.y;
  await app.press("session-short");
  expect(app.shows("id:chat-title >> text:short")).toBe(true);
  expect(app.shows("message-0")).toBe(true);
  await app.press("session-long");
  await app.wait(100);
  expect(app.shows("id:chat-title >> text:long")).toBe(true);
  expect(app.layout(visible)?.y).toBe(y);
  await app.press("回到底部");
  expect(app.shows("message-199")).toBe(true);
  expect(app.shows("回到底部")).toBe(false);
  expect(app.shows("tool-block")).toBe(true);
  expect(app.layout("reply-action-fade")).toBe(null);
  await app.hover("message-199");
  await app.press("复制回复");
  expect(app.clipboard()).toBe(("answer 99\n\n").repeat(4));
  await app.hover("message-198");
  expect(app.shows("复制回复")).toBe(false);
  expect(app.layout("reply-action-fade") !== null).toBe(true);
  await app.wait(150);
  expect(app.layout("reply-action-fade")).toBe(null);
});

test("daily quote: selection events filter, preview, locate, and format outgoing quotes", () => {
  const bounds = { origin: { x: 120, y: 80 }, size: { width: 160, height: 22 } };
  expect(selectionQuote({ text: "  第一行\nsecond line  ", dragging: false, pageBounds: bounds }, 36))
    .toEqual({ text: "第一行\nsecond line", bounds, scrollY: 36, start: undefined, anchor: undefined, focus: undefined });
  expect(selectionQuote({ text: "选中的文字", dragging: true, pageBounds: bounds }, 0)).toBeUndefined();
  expect(selectionQuote({ text: "", dragging: false, pageBounds: bounds }, 0)).toBeUndefined();
  expect(selectionQuote({ text: "  \n\t ", dragging: false, pageBounds: bounds }, 0)).toBeUndefined();
  expect(selectionQuote({ text: "选中文字", dragging: false }, 0)).toBeUndefined();
  expect(selectionQuote({
    text: "选中文字", dragging: false,
    pageBounds: { origin: { x: 0, y: 0 }, size: { width: 0, height: 0 } },
  }, 0)).toBeUndefined();
  expect(selectionQuote({
    text: "零宽但非零高", dragging: false,
    pageBounds: { origin: { x: 0, y: 0 }, size: { width: 0, height: 20 } },
  }, 4)).toEqual({
    text: "零宽但非零高",
    bounds: { origin: { x: 0, y: 0 }, size: { width: 0, height: 20 } },
    scrollY: 4,
    start: undefined,
    anchor: undefined,
    focus: undefined,
  });

  expect(quotePreview("  第一行\n   第二行  ")).toBe("第一行 第二行");
  const sample: QuoteRef[] = [
    { id: "1", turnStart: 0, messageIndex: 1, text: "统一归档至", comment: "" },
    { id: "2", turnStart: 0, messageIndex: 1, text: "第一行\n第二行", comment: "请解释这里" },
  ];
  expect(formatQuotes([])).toBe("");
  expect(formatQuotes(sample)).toBe("> 统一归档至\n\n> 第一行\n> 第二行\n请解释这里");

  const repeated = "alpha target beta | gamma target delta | epsilon target zeta";
  const middle = repeated.indexOf("target", 10);
  const ctx = quoteContext(repeated, { start: middle, end: middle + 6 }, 8);
  expect(ctx).toEqual({ prefix: "| gamma ", suffix: " delta |" });
  expect(locateQuoteRange(repeated, { text: "target", ...ctx })).toEqual({
    start: middle,
    end: middle + 6,
  });
  expect(locateQuoteRange("reordered: " + repeated, { text: "target", ...ctx })).toEqual({
    start: middle + 11,
    end: middle + 17,
  });
});

test("excerpt: reversed UTF-16 ranges preserve whitespace, distinct spans and original line endings", () => {
  const file = { kind: "file" as const, path: "src/demo.ts", line: 1 };
  const parts = editorExcerpts(file, "skip\r\n🚀  甲\r\n乙\r\nsecret\r  尾!", [
    { anchor: { line: 3, column: 0 }, head: { line: 1, column: 2 } },
    { anchor: { line: 3, column: 3 }, head: { line: 3, column: 3 } },
    { anchor: { line: 4, column: 0 }, head: { line: 4, column: 3 } },
  ]);
  expect(parts).toEqual([
    { source: { ...file, line: 2 }, text: "  甲\r\n乙\r\n" },
    { source: { ...file, line: 5 }, text: "  尾" },
  ]);
  expect(excerptLabel(parts[0].source, parts[0].text)).toBe("src/demo.ts:2-3");
  const terminal = terminalSource(2, "12", "10");
  expect(excerptLabel(terminal, "err\n  log\nend")).toBe("终端 2 · 第 11-13 行");
  expect(excerptLabel(terminalSource(2), "err\n  log\n")).toBe("终端 2 · 2 行");
  const base = { turnStart: -1, messageIndex: -1, comment: "" };
  expect(formatQuotes([
    { ...base, id: "a", ...parts[1] },
    { ...base, id: "b", source: terminal, text: "err\n  log", comment: "核对" },
    { ...base, id: "c", text: "普通引用" },
  ])).toBe("文件 src/demo.ts:5\n>   尾\n\n终端 2 · 第 11-12 行\n> err\n>   log\n核对\n\n> 普通引用");
});

test("daily quotes: enforce store limits in UTF-8 before updating a draft", () => {
  expect(quoteError(63, "😀".repeat(16000))).toBe("");
  expect(!!quoteError(64, "x")).toBe(true);
  expect(!!quoteError(0, "😀".repeat(16000) + "x")).toBe(true);
  expect(commentTooLong("😀".repeat(4000))).toBe(false);
  expect(commentTooLong("😀".repeat(4000) + "x")).toBe(true);
  expect(commentTooLong("😀".repeat(4000) + " ")).toBe(true);
});

test("daily quotes: a repeated excerpt pins only the selected paragraph", () => {
  const text = "first here\n\nsecond here";
  const quote = { id: "q", text: "here", comment: "", turnStart: 0, messageIndex: 1, prefix: "second " };
  const range = locateQuoteRange(text, quote)!;
  const { doc } = annotateDocument({
    blocks: text.split("\n\n").map((part) => ({ type: "paragraph", content: [{ type: "text", text: part }] })),
  }, [{ quote, range, number: 1 }], text);
  expect(JSON.stringify(doc.blocks[0]).includes("quotePin")).toBe(false);
  expect(JSON.stringify(doc.blocks[1]).includes("quotePin")).toBe(true);
});

async function quoteWindow() {
  const settings = { model: "m", mode: "readOnly" as const, effort: "" };
  const draft = { id: "d", text: "", files: [], revision: 1, settings };
  const snapshot: Snapshot = {
    revision: 1, current: "first",
    preferences: {
      left: true, right: false, leftWidth: 254, rightWidth: 344, command: "codex", favorites: [],
    },
    projects: [{ id: "p", path: "/example", name: "Example", identity: "3:7" }],
    sessions: ["first", "second"].map((id) => ({
      id, projectId: "p", title: id, updated: id === "first" ? 2 : 1, identity: "3:7", draft,
      activeBindingId: id, needsReview: false,
      bindings: [{ id, harness: "codex", command: "codex", threadId: id, confirmedModel: "m" }],
      turns: Array.from({ length: id === "first" ? 12 : 1 }, (_, i) => ({
        key: id + i, bindingId: id, turnId: id + i, request: settings, confirmedModel: "m",
        consumed: draft, status: "completed",
        items: [
          { id: i + "/0", nativeId: "", kind: "user", text: "问题编号" + i + "的提问内容" },
          {
            id: i + "/1", nativeId: "r", kind: "reply",
            text: id === "first" ? "reply-marker-" + i + "-" + "引用正文".repeat(9) : "另一会话的回复内容",
          },
        ],
      })),
    })),
  };
  const saves: Snapshot[] = [];
  const app = await open("../App.tsx", {
    width: 1250, height: 760, platform: "macos", clock: {}, reducedMotion: true, clipboard: "初始剪贴板",
    modules: {
      "kavo-native": {
        "LocalStore.load": () => JSON.stringify({ snapshot, receipts: [] }),
        "LocalStore.save": (raw: string) => { saves.push(JSON.parse(raw)); },
        "LocalStore.saveDraft": () => {},
        "LocalStore.select": () => {},
        "CodexModels.cached": () => "",
      },
    },
  });
  await app.waitFor("transcript");
  return { app, saves };
}

async function selectVisibleUser(app: Awaited<ReturnType<typeof open>>) {
  for (let i = 0; i < 12; i++) {
    const id = "message-" + (i * 2);
    const box = app.layout(id);
    if (!box || box.hidden || box.clipped || box.height <= 0) continue;
    await app.drag(id, { x: 36, y: 0 });
    if (app.shows("selection-quote-bar")) return { id, box };
  }
  throw new Error("expected a visible user bubble selection to show the quote bar");
}

test("daily quote: 添加到对话 adds composer chip, inline pin, optional comment popover, and preserves draft", async () => {
  const { app, saves } = await quoteWindow();
  await app.type("message", "已有草稿");
  await app.keyboard.press("tab");
  const row = await selectVisibleUser(app);
  const bar = app.layout("selection-quote-bar")!;
  expect(bar.y).toBeLessThan(row.box.y);
  expect(app.texts("selection-quote-bar")).toEqual(["添加到对话"]);
  expect(app.shows("在侧边聊天中提问")).toBe(false);
  expect(app.shows("id:selection-quote >> text:添加到对话")).toBe(true);

  await app.keyboard.press("mod+c");
  const selected = (app.clipboard() ?? "").trim();
  expect(selected.length).toBeGreaterThan(0);

  await app.press("selection-quote");
  expect(app.shows("selection-quote-bar")).toBe(false);
  expect(app.value("message")).toBe("已有草稿");
  expect(app.shows("quote-chip-1")).toBe(true);
  expect(app.shows("quote-actions")).toBe(true);
  expect(app.shows("quote-pin-1")).toBe(true);
  expect(app.shows("quote-comment-popover")).toBe(true);

  await app.type("quote-comment-input", "补充说明");
  await app.press("quote-comment-save");
  expect(app.shows("quote-comment-popover")).toBe(false);
  expect(app.value("message")).toBe("已有草稿");
  expect(app.shows("quote-chip-1")).toBe(true);
  expect(app.shows("quote-pin-1")).toBe(true);
  await app.wait(250);
  const savedQuotes = saves.at(-1)?.sessions[0].draft.quotes;
  expect(savedQuotes?.length).toBe(1);
  expect(savedQuotes?.[0]).toMatchObject({
    text: selected,
    comment: "补充说明",
  });
  expect(savedQuotes?.[0].prefix || savedQuotes?.[0].suffix).toBeTruthy();
  expect(app.count("message-24")).toBe(0);

  await app.press("quote-pin-1");
  expect(app.shows("quote-comment-popover")).toBe(true);
  expect(app.value("quote-comment-input")).toBe("补充说明");
  await app.keyboard.press("escape");
  expect(app.shows("quote-comment-popover")).toBe(false);
  expect(app.shows("quote-chip-1")).toBe(true);

  await app.press("quote-actions");
  await app.press("quote-remove-1");
  expect(app.shows("quote-chip-1")).toBe(false);
  expect(app.shows("quote-pin-1")).toBe(false);
  expect(app.value("message")).toBe("已有草稿");
  await app.wait(250);
  expect(saves.at(-1)?.sessions[0].draft.quotes).toBeUndefined();
});

test("daily quote: assistant markdown and cross-turn selections add numbered chips and pins", async () => {
  const { app, saves } = await quoteWindow();
  await app.keyboard.press("tab");

  let direct: { id: string; box: NonNullable<ReturnType<typeof app.layout>> } | undefined;
  for (let i = 0; i < 12; i++) {
    const id = "message-" + (i * 2 + 1);
    const box = app.layout(id);
    if (!box || box.hidden || box.clipped || box.height <= 0 || box.height > 32) continue;
    await app.drag(id, { x: -50, y: 0 });
    if (app.shows("selection-quote-bar")) {
      direct = { id, box };
      break;
    }
  }
  expect(direct).toBeDefined();
  await app.keyboard.press("mod+c");
  const selectedMd = app.clipboard()!;
  expect(selectedMd).toContain("引用正文");
  await app.press("selection-quote");
  expect(app.shows("quote-chip-1")).toBe(true);
  expect(app.shows("quote-pin-1")).toBe(true);
  expect(app.value("message")).toBe("");
  await app.keyboard.press("escape");
  expect(app.shows("quote-comment-popover")).toBe(false);

  await app.wait(250);
  const pinned = saves.at(-1)?.sessions[0].draft.quotes?.[0];
  expect("message-" + pinned?.messageIndex).toBe(direct!.id);
  await app.press("session-second");
  expect(app.shows("quote-pin-1")).toBe(false);
  expect(app.shows("另一会话的回复内容")).toBe(true);
  await app.press("session-first");
  expect(app.shows("quote-pin-1")).toBe(true);

  const pairs = [];
  for (let i = 0; i < 11; i++) {
    const a = app.layout("message-" + (i * 2));
    const b = app.layout("message-" + ((i + 1) * 2));
    if (a && b && !a.clipped && !b.clipped && a.y < b.y) pairs.push({ i, a, b });
  }
  expect(pairs.length).toBeGreaterThan(0);
  const { i, a, b } = pairs[0];
  await app.drag("message-" + (i * 2), {
    x: 10,
    y: b.y + b.height / 2 - (a.y + a.height / 2),
  });
  expect(app.shows("selection-quote-bar")).toBe(true);
  await app.press("selection-quote");
  expect(app.shows("quote-chip-1")).toBe(true);
  expect(app.shows("quote-chip-2")).toBe(true);
  expect(app.shows("quote-pin-1")).toBe(true);
  expect(app.shows("quote-pin-2")).toBe(true);
  expect(app.value("message")).toBe("");
  await app.keyboard.press("escape");
  await app.press("quote-actions");
  await app.press("quote-clear-all");
  expect(app.shows("quote-chip-1")).toBe(false);
  expect(app.shows("quote-pin-1")).toBe(false);
});

test("daily quote: bar dismisses on Escape, scroll, and outside press without blocking clicks", async () => {
  const { app } = await quoteWindow();
  await app.keyboard.press("tab");

  await selectVisibleUser(app);
  await app.keyboard.press("mod+c");
  const copiedSelection = app.clipboard();
  expect(copiedSelection && copiedSelection !== "初始剪贴板" && copiedSelection.trim().length > 0).toBeTruthy();

  await selectVisibleUser(app);
  await app.keyboard.press("escape");
  expect(app.shows("selection-quote-bar")).toBe(false);
  await app.keyboard.press("mod+c");
  expect(app.clipboard()).toBe(copiedSelection);

  await selectVisibleUser(app);
  expect(app.shows("selection-quote-bar")).toBe(true);
  await app.scroll("transcript", -200);
  expect(app.shows("selection-quote-bar")).toBe(false);
  await app.wait(150);
  expect(app.shows("selection-quote-bar")).toBe(false);
  await app.keyboard.press("mod+c");
  expect(app.clipboard() && app.clipboard()!.trim().length).toBeTruthy();
  expect(app.shows("selection-quote-bar")).toBe(false);

  const row = await selectVisibleUser(app);
  const turnIndex = Number(row.id.slice(8)) / 2;
  const replyId = "message-" + (turnIndex * 2 + 1);
  await app.hover(replyId);
  await app.press("复制回复");
  expect(app.shows("selection-quote-bar")).toBe(false);
  expect(app.clipboard()).toBe("reply-marker-" + turnIndex + "-" + "引用正文".repeat(9));
});

test("daily quote: bar dismisses on chat switch and modal and stays dismissed", async () => {
  const { app } = await quoteWindow();
  await selectVisibleUser(app);
  await app.press("session-second");
  expect(app.shows("selection-quote-bar")).toBe(false);
  expect(app.value("message")).toBe("");
  await app.press("session-first");
  expect(app.shows("selection-quote-bar")).toBe(false);

  await selectVisibleUser(app);
  await app.keyboard.press("mod+k");
  await app.waitFor("session-search");
  expect(app.shows("selection-quote-bar")).toBe(false);
  await app.keyboard.press("escape");
  await app.wait(80);
  expect(app.shows("session-search")).toBe(false);
  expect(app.shows("selection-quote-bar")).toBe(false);
});

test("daily attachments: decoding does not restore removed attachments", async () => {
  const app = await setup();
  await app.setViewport(1200, 1000);
  await app.press("remove-during-import");
  await app.waitFor("files=new.txt");
});

test("daily references: late validation cannot modify the new draft", async () => {
  const app = await setup();
  await app.press("late-reference");
  await app.waitFor("draft=false/0/new draft");
});

test("daily bridge: the final item commits with the terminal status", async () => {
  const app = await setup();
  await app.press("hold");
  await app.waitFor("final3");
  await app.wait(200);
  await app.press("inspect");
  await app.waitFor("disk=pending/partial");
  await app.waitFor("idle");
  await app.press("inspect");
  await app.waitFor("disk=completed/final3");
});

test("daily bridge: switching the CLI while saving cancels first dispatch", async () => {
  const app = await setup();
  await app.press("high");
  await app.press("during-commit");
  await app.waitFor("执行端已变化，请核对后重新发送。");
  await app.waitFor("idle");
  expect(app.shows("draft=")).toBe(true);
  expect(app.shows("messages=expect-high")).toBe(true);
  await app.press("inspect");
  await app.waitFor("disk=notSent/expect-high");
});

test("daily bridge: a first message can end the generated title with an emoji", async () => {
  const app = await setup();
  await app.press("unicode");
  await app.waitFor("final3");
  await app.waitFor("idle");
  await app.press("read-title");
  await app.waitFor("title=" + "文".repeat(47) + "😀");
  expect(app.shows("messages=" + "文".repeat(47) + "😀后续正文|final3")).toBe(true);
});

test("daily bridge: truncating a long tool result keeps complete Unicode characters", async () => {
  const app = await setup();
  await app.press("long-output");
  await app.waitFor("output=65535/true");
});

async function openCodeBridge(kind: "standalone" | "project") {
  const app = await open("./DailyFlow.tsx", { platform: "macos", width: 1000, height: 900 });
  await app.waitFor("ready");
  await app.type("root", project);
  await app.press("acp-" + kind);
  await app.waitFor("local/basic/");
  return app;
}

test("daily goal: commands, reports and controls", () => {
  expect(parseGoalCommand("/goal")).toEqual({ type: "show" });
  expect(parseGoalCommand(" /goal edit ")).toEqual({ type: "show" });
  expect(parseGoalCommand("/goal clear")).toEqual({ type: "clear" });
  expect(parseGoalCommand("/goal PAUSE")).toEqual({ type: "pause" });
  expect(parseGoalCommand("/goal resume")).toEqual({ type: "resume" });
  expect(parseGoalCommand("/goal all tests pass\n")).toEqual({ type: "set", objective: "all tests pass" });
  expect(parseGoalCommand("/goalship it")).toBeUndefined();
  expect(parseGoalCommand("please /goal x")).toBeUndefined();
  expect(readGoal("")).toBeUndefined();
  expect(readGoal("not json")).toBeUndefined();
  const report = { objective: " ship it ", status: "active", tokensUsed: 1200, tokenBudget: null, timeUsedSeconds: 77 };
  expect(readGoal(JSON.stringify(report))).toEqual({ objective: "ship it", status: "active", tokensUsed: 1200, tokenBudget: undefined, timeUsedSeconds: 77 });
  expect(readGoal(JSON.stringify({ ...report, status: "done" }))).toBeUndefined();
  expect(readGoal(JSON.stringify({ ...report, tokensUsed: -1 }))).toBeUndefined();
  expect([0, 999, 1000, 1500, 999_999, 1_500_000].map(goalTokens)).toEqual(["0", "999", "1k", "2k", "1m", "1.5m"]);
  expect((["active", "paused", "blocked", "usageLimited", "budgetLimited", "complete"] as const).map((status) => goalStatusLabel(status, true)))
    .toEqual(["进行中", "已暂停", "受阻", "用量受限", "已达预算", "已完成"]);
  expect(goalStatusLabel("active", false)).toBe("In progress");
  const goal = { objective: "x", tokensUsed: 0, timeUsedSeconds: 0 };
  expect(goalControls({ ...goal, status: "active" }, false)).toEqual({ pause: true, resume: false });
  expect(goalControls({ ...goal, status: "paused" }, false)).toEqual({ pause: false, resume: true });
  expect(goalControls({ ...goal, status: "blocked" }, true)).toEqual({ pause: false, resume: false });
  expect(goalControls({ ...goal, status: "complete" }, false)).toEqual({ pause: false, resume: false });
});

test("daily goal: a control leaves draft text and file references on disk and out of the request", async () => {
  const app = await setup();
  await app.press("goal-draft");
  await app.waitFor("保留原文|app-server.sh|0|/goal");
  expect(app.shows("draft=保留原文")).toBe(true);
  expect(app.shows("没有设置目标。")).toBe(true);
});

test("daily goal: a /goal turn follows Codex's next goal turn, and the controls change the goal", async () => {
  const app = await setup();
  await app.press("goal");
  await app.waitFor("goal continued");
  await app.waitFor("idle");
  await app.waitFor("goal=complete/ship it");
  await app.press("goal-show");
  await app.waitFor("目标（已完成）：ship it");
  await app.press("goal-pause");
  await app.waitFor("idle");
  await app.waitFor("goal=paused/ship it");
  await app.press("goal-clear");
  await app.waitFor("goal=none");
  await app.press("goal-clear");
  await app.waitFor("没有设置目标。");
});

test("daily handoff: two native threads with the same ID share only the approved turn excerpts", async () => {
  const app = await openCodeBridge("standalone");
  await app.setViewport(1700, 1120);
  await app.press("acp-first");
  await app.waitFor("messages=你好|echo:你好");
  await app.waitFor("idle");
  await app.press("same-peer");
  await app.waitFor("target=codex");
  await app.press("cancel-switch");
  await app.waitFor("target=-");
  await app.press("same-peer");
  await app.waitFor("target=codex");
  await app.press("to-codex");
  await app.waitFor("messages=你好|echo:你好|handoff-codex|final3");
  await app.waitFor("idle");
  await app.press("to-acp");
  await app.waitFor("target=opencode");
  await app.press("back-acp");
  await app.waitFor("messages=你好|echo:你好|handoff-codex|final3|handoff-opencode|echo:received");
  await app.waitFor("idle");
  await app.press("check-switch");
  await app.waitFor("opencode/2/opencode-completed/codex-completed/opencode-completed");
  await app.press("same-peer");
  await app.waitFor("target=codex");
  await app.quitRequest();
  await app.waitUntil(() => app.quit());
  const restored = await open("./DailyFlow.tsx", { platform: "macos", width: 1700, height: 1120 });
  await restored.waitFor("ready");
  await restored.press("open-existing");
  await restored.waitFor("target=codex");
  await restored.press("resume-codex");
  await restored.waitFor("messages=你好|echo:你好|handoff-codex|final3|handoff-opencode|echo:received|handoff-return|final4");
  await restored.waitFor("idle");
  await restored.press("check-switch");
  await restored.waitFor("codex/2/opencode-completed/codex-completed/opencode-completed/codex-completed");
});

test("daily handoff: a project can start OpenCode from Codex with only the edited excerpt", async () => {
  const app = await setup();
  await app.setViewport(1280, 1050);
  await app.press("high");
  await app.press("change-during-send");
  await app.waitFor("messages=expect-high|final3");
  await app.waitFor("idle");
  await app.press("project-switch");
  await app.waitFor("messages=expect-high|final3|new-opencode|echo:new-acp");
  expect(app.shows("prior-quota")).toBe(false);
  await app.waitFor("idle");
  expect(app.shows("policy=confirm")).toBe(true);
});

test("sidebar: running shows a progress ring until stopped, including with reduced motion", async () => {
  for (const reducedMotion of [false, true]) {
    const app = await open("../App.tsx", { platform: "macos", width: 1120, height: 800, reducedMotion });
    await startCommandChat(app);
    const title = reducedMotion ? "wait-for-stop static" : "wait-for-stop spin";
    await app.type("message", title);
    await app.press("send");
    await app.waitFor("waiting-for-stop");
    const session = "id:sidebar >> label:" + title;
    const ring = session + " >> id:task-spinner";
    expect(app.texts(session)).toEqual([title]);
    expect(app.accessibility(session)?.description).toBe("执行中");
    expect(app.viewStyle(ring)?.effectiveOpacity).toBe(1);
    await app.hover(session);
    expect(app.viewStyle(ring)?.effectiveOpacity).toBe(0);
    await app.hover("message");
    expect(app.viewStyle(ring)?.effectiveOpacity).toBe(1);
    await app.press("stop");
    await app.waitFor("send");
    expect(app.shows(ring)).toBe(false);
  }
});

test("sidebar reminders: a new failure in the same session shows again after reading the first", async () => {
  const app = await open("../App.tsx", { platform: "macos", width: 1120, height: 800 });
  await app.waitUntil(() => app.enabled("Settings"));
  await startCommandChat(app);
  const session = "id:sidebar >> label:fail-turn";
  for (const text of ["fail-turn", "fail-turn again"]) {
    await app.type("message", text);
    await app.press("send");
    await app.waitUntil(() => app.accessibility(session)?.description === "失败");
    expect(app.texts(session)).toEqual(["fail-turn"]);
    await app.press(session);
    expect(app.shows(session)).toBe(true);
    expect(app.accessibility(session)?.description).toBeFalsy();
    expect(app.shows("failed normally")).toBe(true);
  }
});

test("daily handoff: interrupted and failed work reaches the next CLI without raw command details", async () => {
  const app = await open("../App.tsx", { platform: "macos", width: 1120, height: 800 });
  await startCommandChat(app);
  await app.type("message", "wait-for-stop");
  await app.press("send");
  await app.waitFor("waiting-for-stop");
  await app.press("stop");
  await app.waitFor("send");
  await app.type("message", "handoff-source-task");
  await app.press("send");
  await app.waitFor("failed normally");
  await app.waitFor("send");
  await app.press("Settings");
  await configureProviderFixtures(app, ["opencode"]);
  await app.keyboard.press("alt+m");
  await app.waitFor("opencode-filter");
  await app.press("opencode-filter");
  await app.waitFor("model-local/basic");
  await app.press("model-local/basic");
  await app.keyboard.press("escape");
  await app.press("handoff-preview");
  await app.waitFor("handoff-context");
  expect(app.value("handoff-context")?.includes("cargo test")).toBe(true);
  await app.press("handoff-save");
  await app.type("message", "handoff-after-failure");
  await app.press("send");
  await app.waitFor("text:echo:handoff-verified");
  await app.waitFor("send");
});

test("daily handoff: rejected target restores the source and leaves the message in the conversation", async () => {
  const app = await openCodeBridge("standalone");
  await app.setViewport(1700, 1120);
  await app.press("acp-first");
  await app.waitFor("messages=你好|echo:你好");
  await app.waitFor("idle");
  await app.press("same-peer");
  await app.waitFor("target=codex");
  await app.press("reject-switch");
  await app.waitFor("messages=你好|echo:你好|reject-turn|turn/start: rejected turn");
  await app.waitFor("idle");
  expect(app.shows("draft=")).toBe(true);
  await app.press("check-switch");
  await app.waitFor("opencode/2/opencode-completed/codex-failed");
  await app.press("acp-next");
  await app.waitFor("text:echo:第二轮");
});

test("daily OpenCode: a warm peer resumes the original session and a permission change replaces it", async () => {
  const app = await openCodeBridge("standalone");
  await app.press("acp-probe");
  await app.waitFor("text:echo:process-1-new");
  await app.waitFor("idle");
  await app.press("acp-probe");
  await app.waitFor("text:echo:process-2-resume");
  await app.waitFor("idle");
  await app.press("full");
  await app.waitFor("text:echo:full-access");
  await app.waitFor("idle");
  await app.press("acp-next");
  await app.waitFor("text:echo:第二轮");
  await app.waitFor("idle");
  await app.press("acp-probe");
  await app.waitFor("messages=process-probe|echo:process-1-new|process-probe|echo:process-2-resume|full-access|echo:full-access|第二轮|echo:第二轮|process-probe|echo:process-2-resume");
});

for (const refuseClose of [false, true]) {
  test("daily OpenCode: switching threads reuses the process and isolates late events, refuseClose=" + refuseClose, async () => {
    const app = await openCodeBridge("standalone");
    await app.press("acp-alternate");
    await app.waitFor("text:echo:alternate-session");
    await app.waitFor("idle");
    await app.press("acp-standalone");
    await app.waitFor("text:echo:alternate-session", { state: "gone" });
    await app.waitFor("local/basic/");
    await app.press("acp-probe");
    await app.waitFor("text:echo:process-1-new");
    await app.waitFor("idle");
    if (refuseClose) {
      await app.press("acp-refuse-close");
      await app.waitFor("text:echo:refuse-close");
      await app.waitFor("idle");
    }
    await app.press("last");
    await app.waitFor("text:echo:alternate-session");
    await app.press("acp-probe");
    const process = refuseClose ? 1 : 2;
    await app.waitFor("messages=alternate-session|echo:alternate-session|process-probe|echo:process-" + process + "-resume");
    await app.waitFor("idle");
  });
}

for (const total of [2, 5]) {
  test("daily OpenCode: only the latest idle peer stays warm and the other resumes its thread, sessions=" + total, async () => {
    const app = await openCodeBridge("standalone");
    for (let i = 0; i < total; i++) {
      if (i) {
        await app.press("acp-standalone");
        await app.waitFor("text:echo:process-1-new", { state: "gone" });
        await app.waitFor("local/basic/");
      }
      await app.press("acp-probe");
      await app.waitFor("text:echo:process-1-new");
      await app.waitFor("idle");
    }
    await app.press("acp-probe");
    await app.waitFor("text:echo:process-2-resume");
    await app.waitFor("idle");
    await app.press("last");
    await app.waitFor("text:echo:process-2-resume", { state: "gone" });
    await app.press("acp-probe");
    await app.waitFor("messages=process-probe|echo:process-1-new|process-probe|echo:process-1-resume");
    await app.waitFor("idle");
  });
}

test("daily OpenCode: two confirm turns keep the original binding and apply a new effort", async () => {
  const app = await openCodeBridge("standalone");
  await app.press("acp-first");
  await app.waitFor("messages=你好|echo:你好");
  await app.waitFor("idle");
  expect(app.shows("policy=confirm")).toBe(true);
  await app.press("acp-next");
  await app.waitFor("messages=你好|echo:你好|第二轮|echo:第二轮");
  await app.waitFor("idle");
  expect(app.shows("local/smart requested high")).toBe(true);
  await app.press("acp-inspect");
  await app.waitFor("acp=opencode|a|completed|completed");
  await app.press("B");
  await app.waitFor("unbound");
  await app.waitFor("local/smart/high");
  await app.press("again");
  await app.waitFor("messages=expect-default|echo:expect-default");
  await app.waitFor("idle");
  expect(app.shows("local/smart requested high")).toBe(true);
});

test("daily OpenCode: compact resumes the same session without consuming text or references", async () => {
  const app = await openCodeBridge("project");
  await app.press("acp-first");
  await app.waitFor("messages=你好|echo:你好");
  await app.waitFor("idle");
  await app.press("acp-compact");
  await app.waitFor("compact|completed|user,status|||保留原文|acp.py");
  expect(app.shows("draft=保留原文")).toBe(true);
  expect(app.shows("refs=acp.py")).toBe(true);
  await app.press("acp-next");
  await app.waitFor("idle");
  expect(app.shows("unknown")).toBe(false);
});

test("daily OpenCode: compact automatically keeps real replies and only marks this thread's summary", async () => {
  const app = await openCodeBridge("standalone");
  await app.press("acp-auto-compact");
  await app.waitFor("completed|user|status|visible|## Objective and summary");
  await app.waitFor("idle");
  await app.press("acp-inspect");
  await app.waitFor("acp=opencode|a|completed");
});

test("daily OpenCode: binding mismatches block discovery before the replacement CLI starts", async () => {
  const app = await openCodeBridge("standalone");
  await app.press("acp-first");
  await app.waitFor("messages=你好|echo:你好");
  await app.waitFor("idle");
  await app.press("acp-replaced");
  await app.waitFor("replaced=原 OpenCode 程序或配置目录已变更，请恢复原环境或新建对话。");
});

test("daily OpenCode: the last delta reaches disk only with its terminal result", async () => {
  const app = await openCodeBridge("standalone");
  await app.press("hold");
  await app.waitFor("messages=hold-terminal|echo:hold-terminal");
  await app.press("inspect");
  await app.waitFor("disk=pending/echo:");
  await app.waitFor("idle");
  await app.press("inspect");
  await app.waitFor("disk=completed/echo:hold-terminal");
  await app.press("acp-inspect");
  await app.waitFor("acp=opencode|a|completed");
});

test("daily OpenCode: cancelling during the initial commit keeps the unsent message in the conversation", async () => {
  const app = await openCodeBridge("standalone");
  await app.press("acp-cancel-before-dispatch");
  await app.waitFor("idle");
  expect(app.shows("draft=")).toBe(true);
  expect(app.shows("messages=保留原文")).toBe(true);
  await app.press("acp-inspect");
  await app.waitFor("disk=notSent/");
});

test("daily OpenCode: rejected configuration keeps the prompt and error in the conversation", async () => {
  const app = await openCodeBridge("standalone");
  await app.press("acp-stale");
  await app.waitFor("idle");
  expect(app.shows("draft=")).toBe(true);
  expect(app.shows("messages=保留原文|OpenCode 模型或推理强度已变更，请刷新列表并重新选择。")).toBe(true);
  expect(app.shows("local/stale/")).toBe(true);
  await app.press("acp-inspect");
  await app.waitFor("disk=notSent/");
});

test("daily OpenCode: a conflicting server model ID must block the prompt", async () => {
  const app = await openCodeBridge("standalone");
  await app.press("config-conflict");
  await app.waitFor("messages=保留原文|OpenCode 模型或推理强度已变更，请刷新列表并重新选择。");
  await app.press("acp-inspect");
  await app.waitFor("disk=notSent/");
});

for (const [harness, prompt, guidance] of [
  ["claude", "empty-balance", "Claude Code 账户余额不足，请核对当前账户的计费和可用额度。"],
  ["opencode", "unavailable-model", "当前 OpenCode 模型不可用，请切换模型或稍后再试。"],
] as const) {
  test("daily providers: actionable rejection for " + harness, async () => {
    const app = await open("../App.tsx", {
      platform: "macos", width: 1120, height: 740,
      storage: { "kavo.device.v1": JSON.stringify({ newChat: harness }) },
    });
    await app.waitFor("Settings");
    await app.press("Settings");
    await configureProviderFixtures(app, [harness]);
    await app.hover("project-no-project");
    await app.press("new-standalone");
    await app.waitFor("message");
    await app.press("model-picker");
    await app.waitFor("model-local/basic");
    await app.press("model-local/basic");
    await app.keyboard.press("escape");
    await app.type("message", prompt);
    await app.press("send");
    await app.waitFor("send");
    expect(app.shows(guidance)).toBe(true);
    expect(app.texts().join("")).not.toContain("private-provider-body");
    expect(app.texts().join("")).not.toContain("登录不可用");
  });
}

test("daily OpenCode: a provider login refusal keeps text and references only in the conversation", async () => {
  const app = await openCodeBridge("project");
  await app.press("login-error");
  await app.waitFor("messages=@acp.py\nlogin-expired|OpenCode 登录不可用，请在原 CLI 完成认证后重试。");
  await app.waitFor("idle");
  expect(app.shows("draft=")).toBe(true);
  expect(app.shows("refs=")).toBe(true);
  await app.press("acp-inspect");
  await app.waitUntil(() => app.texts().some((s) => /^acp=opencode\|[^|]+\|failed$/.test(s)));
});

test("daily OpenCode: ambiguous responses freeze both dispatch and login retries", async () => {
  for (const action of ["null-error", "both-results"]) {
    const app = await openCodeBridge("standalone");
    await app.press(action);
    await app.waitFor("unknown");
    await app.press("acp-inspect");
    await app.waitFor("acp=opencode|a|unknown");
    expect(app.shows("draft=" + action)).toBe(false);
  }
});

test("daily OpenCode: reject escaped references before creating a binding", async () => {
  const app = await openCodeBridge("project");
  await app.press("lost");
  await app.waitFor("请输入项目内的相对路径");
  await app.press("acp-inspect");
  await app.waitFor("acp-unbound");
  expect(app.shows("draft=blocked")).toBe(true);
  expect(app.shows("messages=")).toBe(true);
});

test("daily OpenCode: project references and multiline text commit with the streamed reply", async () => {
  const app = await openCodeBridge("project");
  await app.press("acp-reference");
  await app.waitFor("messages=@acp.py\n读取\n文件|echo:@acp.py\n读取\n文件");
  await app.waitFor("idle");
  await app.press("inspect");
  await app.waitFor("disk=completed/echo:@acp.py\n读取\n文件");
});

test("daily OpenCode approval: create, approve a command, grant full access then return to read only", async () => {
  const app = await openCodeBridge("standalone");
  await app.setViewport(1440, 1060);
  await app.press("create");
  await app.waitFor("decide-allow");
  expect(app.shows("新建文件")).toBe(true);
  expect(app.shows("id:approval-patch >> text:+apple\n")).toBe(true);
  await app.press("decide-allow");
  await app.waitFor("text:echo:once");
  await app.waitFor("idle");
  await app.press("acp-read-flag");
  await app.waitFor('flag="apple\\n"');
  await app.press("auto");
  await app.waitFor("decide-allow");
  expect(app.shows("policy=autoEdit")).toBe(true);
  await app.press("acp-read-flag");
  await app.waitFor('flag="pear\\n"');
  expect(app.shows("id:approval-bar >> text:bun test")).toBe(true);
  expect(app.shows("approval-patch")).toBe(false);
  await app.press("decide-allow");
  await app.waitFor("text:echo:auto-command");
  await app.waitFor("idle");
  await app.press("full");
  await app.waitFor("text:echo:full-access");
  await app.waitFor("idle");
  expect(app.shows("policy=fullAccess")).toBe(true);
  await app.press("acp-next");
  await app.waitFor("text:echo:第二轮");
  await app.waitFor("idle");
  expect(app.shows("policy=confirm")).toBe(true);
});

test("daily OpenCode approval: reused wire IDs need a new decision and only allow once edits the file", async () => {
  const app = await openCodeBridge("standalone");
  await app.setViewport(1000, 1060);
  await app.press("acp-edit");
  await app.waitFor("decide-deny");
  expect(app.shows("decide-allow")).toBe(true);
  expect(app.shows("choices=allow,deny")).toBe(true);
  expect(app.shows("decide-always")).toBe(false);
  expect(app.shows("decide-session")).toBe(false);
  expect(app.shows("approval-directory")).toBe(true);
  expect(app.layout("approval-target")!.y).toBeLessThan(app.layout("approval-patch")!.y);
  expect(app.texts().some((s) => s.endsWith("flag.txt"))).toBe(true);
  expect(app.shows("id:approval-patch >> text:-orange\n+apple\n")).toBe(true);
  await app.press("acp-remember");
  await app.press("B");
  await app.waitFor("unbound");
  expect(app.shows("approval-bar")).toBe(false);
  expect(app.shows("pending=1")).toBe(true);
  await app.press("A");
  await app.waitFor("decide-deny");
  await app.press("decide-deny");
  await app.waitFor("text:echo:reject");
  await app.waitFor("idle");
  await app.press("acp-read-flag");
  await app.waitFor('flag="orange\\n"');

  await app.press("acp-edit");
  await app.waitFor("decide-allow");
  await app.press("acp-late-allow");
  await app.press("acp-read-flag");
  await app.waitFor('flag="orange\\n"');
  expect(app.accessibility("decide-allow")?.disabled).toBe(false);
  await app.press("decide-allow");
  await app.waitFor("text:echo:once");
  await app.waitFor("idle");
  expect(app.shows("approval-bar")).toBe(false);
  await app.press("acp-read-flag");
  await app.waitFor('flag="apple\\n"');
  await app.press("acp-inspect");
  await app.waitFor("acp=opencode|a|completed|completed");
});

test("daily OpenCode approval: an edit for a different tool is rejected without a prompt", async () => {
  const app = await openCodeBridge("standalone");
  await app.press("acp-forged");
  await app.waitFor("text:echo:cancelled");
  await app.waitFor("idle");
  expect(app.shows("pending=0")).toBe(true);
  expect(app.shows("approval-bar")).toBe(false);
  await app.press("acp-read-flag");
  await app.waitFor('flag="orange\\n"');
});

test("daily OpenCode: losing the approval connection invalidates the old action and freezes sending", async () => {
  const app = await openCodeBridge("standalone");
  await app.setViewport(1100, 1060);
  await app.press("cut");
  await app.waitFor("decide-allow");
  await app.press("acp-remember");
  await app.waitFor("unknown");
  expect(app.shows("approval-bar")).toBe(false);
  await app.press("acp-late-allow");
  await app.press("acp-first");
  await app.press("acp-read-flag");
  await app.waitFor('flag="orange\\n"');
  await app.press("acp-inspect");
  await app.waitFor("acp=opencode|a|unknown");
  expect(app.shows("unknown")).toBe(true);
});

test("daily OpenCode: equal model, thread, tool and approval IDs stay with their own peer", async () => {
  const app = await openCodeBridge("standalone");
  await app.setViewport(1180, 1150);
  await app.press("quit-edit");
  await app.waitFor("decide-allow");
  await app.press("acp-remember");
  await app.press("B");
  await app.waitFor("unbound");
  await app.press("same-peer");
  await app.waitFor("local/basic/");
  await app.press("ask");
  await app.waitFor("pending=2");
  await app.press("late-other");
  expect(app.shows("decide-deny")).toBe(true);
  await app.press("A");
  await app.press("stop");
  await app.waitFor("approval-tail");
  await app.fake("kavo/tests", "finishAcpCancel");
  await app.waitFor("Stopped");
  await app.press("acp-read-flag");
  await app.waitFor('flag="orange\\n"');
  await app.press("B");
  expect(app.shows("pending=1")).toBe(true);
  await app.press("decide-deny");
  await app.waitFor("idle");
  await app.waitFor("text:final3");
  await app.press("disconnect");
  await app.waitFor("unknown");
  await app.press("A");
  expect(app.shows("unknown")).toBe(false);
  await app.press("acp-next");
  await app.waitFor("text:echo:第二轮");
  await app.press("acp-inspect");
  await app.waitFor("acp=opencode|a|interrupted|completed");
});

test("quit: OpenCode stops only the selected approval and saves both interrupted turns before exit", async () => {
  const launch = () => open("./DailyFlow.tsx", { platform: "macos", width: 1000, height: 1060 });
  const app = await launch();
  await app.waitFor("ready");
  await app.setViewport(1000, 1060);
  await app.type("root", project);
  await app.press("acp-standalone");
  await app.waitFor("local/basic/");
  await app.press("quit-edit");
  await app.waitFor("decide-allow");
  await app.press("acp-remember");
  await app.press("B");
  await app.waitFor("unbound");
  await app.press("quit-stream");
  await app.waitFor("text:echo:quit-stream");
  expect(app.shows("pending=1")).toBe(true);
  expect(app.shows("approval-bar")).toBe(false);
  await app.press("A");
  await app.waitFor("decide-allow");
  await app.press("stop");
  await app.press("stop");
  await app.press("acp-late-allow");
  await app.waitFor("approval-tail");
  expect(app.shows("stopping")).toBe(true);
  expect(app.shows("pending=0")).toBe(true);
  expect(app.shows("approval-bar")).toBe(false);
  await app.fake("kavo/tests", "finishAcpCancel");
  await app.waitFor("Stopped");
  await app.waitFor("idle");
  await app.press("acp-read-flag");
  await app.waitFor('flag="orange\\n"');
  await app.press("B");
  expect(app.shows("running")).toBe(true);
  expect(app.shows("text:echo:quit-stream")).toBe(true);
  await app.window("main").pressClose();
  expect(app.windowIds()).toEqual([]);
  await app.quitRequest();
  await app.waitFor("停止并退出");
  await app.press("quit-confirm");
  await app.quitRequest();
  await app.waitFor("text:echo:quit-stream-tail");
  expect(app.quit()).toBe(false);
  await app.fake("kavo/tests", "finishAcpCancel");
  await app.waitUntil(() => app.quit());
  const restored = await launch();
  await restored.waitFor("ready");
  await restored.press("acp-check-quit");
  await restored.waitFor("saved=a/interrupted/echo:quit-stream-tail|a/interrupted/approval-tail");
});

test("daily Claude: three bound providers keep edited excerpts private and resume after restart", async () => {
  const app = await openCodeBridge("standalone");
  await app.setViewport(1900, 1120);
  await app.press("acp-first");
  await app.waitFor("messages=你好|echo:你好");
  await app.waitFor("idle");
  await app.press("same-peer");
  await app.waitFor("target=codex");
  await app.press("to-claude");
  await app.waitFor("messages=你好|echo:你好|claude-ask|Claude first high");
  await app.waitFor("idle");
  expect(app.shows("policy=confirm")).toBe(true);
  await app.press("same-peer");
  await app.waitFor("target=codex");
  await app.press("to-codex");
  const switched = "messages=你好|echo:你好|claude-ask|Claude first high|handoff-codex|final3";
  await app.waitFor(switched);
  await app.waitFor("idle");
  await app.press("to-claude");
  const resumed = switched + "|claude-ask|Claude resumed high";
  await app.waitFor(resumed);
  await app.waitFor("idle");
  await app.quitRequest();
  await app.waitUntil(() => app.quit());
  const restored = await open("./DailyFlow.tsx", { platform: "macos", width: 1900, height: 1120 });
  await restored.waitFor("ready");
  await restored.press("open-existing");
  await restored.waitFor("local/basic/high");
  await restored.press("continue-claude");
  await restored.waitFor(resumed + "|follow-up|Claude resumed high");
  await restored.waitFor("idle");
});

async function claudeTaskWindow() {
  const app = await open("../App.tsx", {
    platform: "macos", width: 1120, height: 740,
    storage: { "kavo.device.v1": JSON.stringify({ newChat: "codex" }) },
  });
  await app.waitFor("Settings");
  await app.press("Settings");
  await configureProviderFixtures(app, ["codex", "claude"]);
  await app.hover("project-no-project");
  await app.press("new-standalone");
  await app.waitUntil(() => app.accessibility("Add project")?.disabled === false);
  await app.waitFor("message");
  await app.keyboard.press("alt+m");
  await app.waitFor("claude-filter");
  await app.press("claude-filter");
  await app.waitFor("model-local/basic");
  await app.press("model-local/basic");
  await app.keyboard.press("escape");
  await app.waitFor("claude-filter", { state: "gone" });
  await app.keyboard.press("alt+p");
  await app.waitFor("mode-confirm");
  await app.press("mode-confirm");
  return app;
}

for (const variant of ["early-end", "late-end", "updated-end", "unconfirmed-end"]) {
  test("daily Claude: background state after " + variant, async () => {
    const app = await claudeTaskWindow();
    await app.type("message", variant);
    await app.press("send");
    await app.waitFor("decide-allow");
    await app.press("decide-allow");
    await app.waitFor("Claude first");
    await app.waitFor("background-tasks");
    await app.waitFor("send");
    expect(app.shows("chip-background")).toBe(false);
    await app.press("Only a fixture");
    await app.waitFor("task-panel");
    expect(app.texts("task-status")).toEqual([variant === "unconfirmed-end" ? "状态未知" : "已完成"]);
    if (variant !== "unconfirmed-end") expect(app.texts("task-output")).toEqual(["all done"]);
  });
}

test("daily Claude: pending edits and commands keep their own one-time decisions", async () => {
  const app = await claudeTaskWindow();
  await app.type("message", "approval-check");
  await app.press("send");
  await app.waitFor("decide-deny");
  await app.waitFor("Claude Code · 2 项待确认");
  expect(app.shows("approval-patch")).toBe(true);
  expect(app.texts().join("")).toContain("+example");
  await app.press("decide-deny");
  await app.waitFor("id:approval-bar >> text:printf ok");
  expect(app.shows("approval-patch")).toBe(false);
  await app.press("decide-allow");
  await app.waitFor("Claude first");
  await app.waitFor("send");
  expect(app.shows("approval-bar")).toBe(false);
});

test("daily Claude: narrow model picker, favorites, supported permissions and unsupported compression", async () => {
  let save: Snapshot | undefined;
  const app = await open("../App.tsx", {
    platform: "macos", width: 780, height: 520, clock: {},
    modules: {
      "kavo-native": {
        "LocalStore.load": () => JSON.stringify({ snapshot: null, receipts: [] }),
        "LocalStore.save": (raw: string) => { save = JSON.parse(raw); },
        "Projects.standalone": () => ({ path: "/example", identity: "solo:1:2" }),
        "Projects.validate": () => {},
        "CodexModels.cached": () => "",
        "CodexModels.list": () => "[]",
        "ClaudeModels.list": () => JSON.stringify([
          { id: "sonnet", name: "Sonnet", isDefault: true, efforts: [], defaultEffort: "" },
        ]),
      },
    },
  });
  await app.waitFor("message");
  await app.type("message", "/compact");
  await app.keyboard.press("alt+m");
  await app.waitFor("claude-filter");
  await app.keyboard.press("alt+c");
  await app.waitFor("model-sonnet");
  expect(app.accessibility("model-picker")?.name).toBe("Claude Code · Sonnet");
  await app.press("favorite-sonnet");
  await app.keyboard.press("escape");
  await app.wait(200);
  expect(save?.preferences.claudeFavorites).toEqual(["sonnet"]);
  expect(save?.sessions[0].draft.harness).toBe("claude");
  expect(app.accessibility("model-picker")?.name).toBe("Claude Code · Sonnet");
  await app.press("permissions");
  await app.waitFor("mode-confirm");
  expect(app.shows("mode-readOnly")).toBe(false);
  expect(app.shows("mode-autoEdit")).toBe(false);
  expect(app.shows("mode-fullAccess")).toBe(false);
  await app.press("mode-confirm");
  await app.submit("message");
  await app.waitFor("Claude Code 仅支持逐次确认，无法手动压缩上下文。");
  expect(app.value("message")).toBe("/compact");
  expect(save?.sessions[0].turns).toEqual([]);
  await app.clear("message");
  await app.type("message", "/");
  await app.waitFor("command-model");
  for (const name of ["goal", "compact", "usage-limits", "permissions"]) {
    expect(app.shows("command-" + name)).toBe(false);
  }
});

async function startCommandChat(app: Awaited<ReturnType<typeof open>>, providers = false) {
  await app.waitUntil(() => app.accessibility("Settings")?.disabled === false);
  await app.press("Settings");
  await configureProviderFixtures(app, providers ? ["codex", "claude", "opencode"] : ["codex"]);
  await app.hover("project-no-project");
  await app.press("new-standalone");
  await app.waitUntil(() => app.accessibility("Add project")?.disabled === false);
  await app.waitFor("message");
  await app.keyboard.press("alt+m");
  await app.waitFor("codex-filter");
  await app.press("codex-filter");
  await app.waitFor("model-other-folder");
  await app.press("model-other-folder");
  await app.keyboard.press("escape");
  await app.press("permissions");
  await app.waitFor("mode-confirm");
  await app.press("mode-confirm");
}

test("daily commands: Escape closes suggestions before it can stop an active turn", async () => {
  const app = await open("../App.tsx", { platform: "macos", width: 1120, height: 740 });
  await startCommandChat(app);
  await app.type("message", "wait-for-stop");
  await app.press("send");
  await app.waitFor("waiting-for-stop");
  await app.type("message", "/plan");
  await app.waitFor("command-picker");
  await app.keyboard.press("escape");
  await app.waitFor("command-picker", { state: "gone" });
  expect(app.value("message")).toBe("/plan");
  expect(app.accessibility("stop")?.disabled).toBe(false);
  await app.press("stop");
  await app.waitFor("send");
  expect(app.value("message")).toBe("/plan");
  await app.quitRequest();
  await app.waitUntil(() => app.quit());
});

test("daily commands: only a short skill mention is saved, reopened and sent", async () => {
  const launch = () => open("../App.tsx", {
    platform: "macos", width: 1120, height: 740,
    modules: { "kavo-native": {
      "Projects.prompts": () => [
        { key: "./.agents/skills/check/SKILL.md", name: "check", description: "检查改动", skill: true },
      ],
      "Projects.expand": () => { throw new Error("技能不应展开为正文"); },
    } },
  });
  const app = await launch();
  await startCommandChat(app);
  await app.type("message", "$che");
  await app.waitFor("command-check");
  await app.keyboard.press("enter");
  await app.waitFor("skill-check");
  await app.paste("message", { text: "skill-wire" });
  expect(app.value("message")).toBe("$check skill-wire");
  await app.quitRequest();
  await app.waitUntil(() => app.quit());
  const again = await launch();
  await again.waitFor("skill-check");
  expect(again.value("message")).toBe("$check skill-wire");
  await again.keyboard.press("enter");
  await again.waitFor("final3");
  await again.waitFor("send");
  expect(again.value("message")).toBe("");
  expect(again.shows("skill-check")).toBe(false);
  await again.quitRequest();
  await again.waitUntil(() => again.quit());
});

for (const harness of ["opencode", "claude"] as const) {
  test("daily commands: " + harness + " sends a selected skill privately and reopens the short message", async () => {
    const launch = () => open("../App.tsx", { platform: "macos", width: 1120, height: 740 });
    const app = await launch();
    await app.waitFor("Settings");
    await app.press("Settings");
    await configureProviderFixtures(app, [harness]);
    await app.press("Add project");
    await app.waitFor("skills-" + harness);
    await app.press("skills-" + harness);
    await app.press("add-folder");
    await app.waitUntil(() => app.accessibility("Add project")?.disabled === false);
    await app.waitFor("message");
    await app.keyboard.press("alt+m");
    await app.waitFor(harness + "-filter");
    await app.press(harness + "-filter");
    await app.waitFor("model-local/basic");
    await app.press("model-local/basic");
    await app.keyboard.press("escape");
    await app.type("message", "/inline-check verify");
    await app.waitFor("command-inline-check");
    await app.press("command-inline-check");
    await app.waitFor("skill-inline-check");
    expect(app.value("message")).toBe("$inline-check verify");
    await app.press("send");
    const reply = harness === "opencode" ? "text:echo:skill-loaded" : "Claude first";
    await app.waitFor(reply);
    await app.waitFor("send");
    expect(app.shows("id:message-0 >> text:$inline-check verify")).toBe(true);
    expect(app.texts().join("")).not.toContain("fixture-body-only");
    await app.quitRequest();
    await app.waitUntil(() => app.quit());
    const again = await launch();
    await again.waitFor(reply);
    expect(again.shows("id:message-0 >> text:$inline-check verify")).toBe(true);
    expect(again.texts().join("")).not.toContain("fixture-body-only");
    await again.type("message", "literal $inline-check");
    await again.waitFor("command-inline-check");
    await again.keyboard.press("escape");
    expect(again.shows("skill-inline-check")).toBe(false);
    await again.press("send");
    await again.waitFor(harness === "opencode" ? "text:echo:literal $inline-check" : "Claude resumed");
    await again.waitFor("send");
    await again.quitRequest();
    await again.waitUntil(() => again.quit());
  });
}

test("daily progress: plan snapshots parse into todo rows", () => {
  expect(parseTodos({ plan: [{ step: "one", status: "inProgress" }, { content: "two", status: "completed" }] })).toEqual([
    { title: "one", status: "in_progress" },
    { title: "two", status: "done" },
  ]);
  expect(parsePlanText('{"todos":[{"title":"a","status":"pending"}]}')).toEqual([{ title: "a", status: "pending" }]);
  expect(todoProgress([{ title: "a", status: "done" }, { title: "b", status: "pending" }])).toEqual({ done: 1, total: 2 });
});

test("daily progress: dock shows completed todos and a running background command", async () => {
  const app = await open("./DailyFlow.tsx", { platform: "macos", width: 920, height: 820 });
  await app.waitFor("ready");
  await app.type("root", project);
  await app.press("add");
  await app.waitFor("progress-demo");
  expect(app.shows("progress-dock")).toBe(false);
  await app.press("progress-demo");
  await app.waitFor("progress-card");
  expect(app.shows("当前进度")).toBe(true);
  expect(app.shows("6/6")).toBe(true);
  expect(app.shows("Baseline tests + research Kavo data sources")).toBe(true);
  expect(app.shows("progress-bash")).toBe(true);
  expect(app.shows("后台 Bash")).toBe(true);
  await app.press("progress-text");
  expect(app.shows("progress-bash")).toBe(true);
  await app.press("progress-finish");
  expect(app.shows("progress-bash")).toBe(false);
  await app.press("progress-pill");
  expect(app.shows("progress-card")).toBe(false);
  expect(app.shows("progress-pill")).toBe(true);
});

test("daily timeline: rewind the second message, resend on a fresh thread and reopen", async () => {
  const app = await claudeTaskWindow();
  for (const [text, reply] of [["first prompt", "Claude first"], ["removed prompt", "Claude resumed"]]) {
    await app.type("message", text);
    await app.press("send");
    await app.waitFor(reply);
    await app.waitFor("send");
  }
  const timing = () => app.texts().filter((text) => /^(工作了|Worked for) /.test(text));
  expect(timing().length).toBe(2);
  const firstTime = timing()[0];
  await app.hover("removed prompt");
  await app.press("从这里编辑");
  await app.press("rewind-keep");
  await app.waitUntil(() => app.value("message") === "removed prompt");
  expect(app.shows("Claude first")).toBe(true);
  expect(app.shows("Claude resumed")).toBe(false);
  expect(timing()).toEqual([firstTime]);
  await app.clear("message");
  await app.type("message", "edited prompt");
  await app.press("send");
  await app.waitUntil(() => app.texts().filter((text) => text === "Claude first").length === 2);
  await app.waitFor("send");
  const final = timing();
  expect(final.length).toBe(2);
  await app.quitRequest();
  await app.waitUntil(() => app.quit());
  const restored = await open("../App.tsx", { platform: "macos", width: 1120, height: 740 });
  await restored.waitFor("edited prompt");
  expect(restored.shows("removed prompt")).toBe(false);
  expect(restored.texts().filter((text) => /^(工作了|Worked for) /.test(text))).toEqual(final);
});

test("daily send preserves code indentation and final newlines but rejects blank text", async () => {
  const app = await open("../App.tsx", { platform: "macos", width: 1120, height: 850 });
  await startCommandChat(app);
  await app.paste("message", { text: "   \n " });
  expect(app.accessibility("send")?.disabled).toBe(true);
  await app.clear("message");
  const code = "    fooBar()\n    fooBaz()\n";
  await app.paste("message", { text: code });
  expect(app.value("message")).toBe(code);
  await app.press("send");
  await app.waitFor("final3");
  expect(app.texts()).toContain(code);
  expect(app.texts("chat-title")).toEqual(["fooBar() fooBaz()"]);
  await app.waitFor("send");
  await app.paste("message", { text: "  /compact  " });
  await app.press("send");
  await app.waitFor("context-compacted");
});

test("queue live: consume once after completion and leave a newer draft in the editor", async () => {
  const app = await open("../App.tsx", { platform: "macos", width: 1120, height: 850 });
  await startCommandChat(app);
  await app.type("message", "ask-before-completing");
  await app.press("send");
  await app.waitFor("decide-allow");
  const queued = "    expect-low\n    next()\n";
  await app.paste("message", { text: queued });
  await app.waitFor("queue-send");
  await app.press("queue-send");
  await app.waitFor("queue-active");
  expect(app.value("message")).toBe("");
  await app.type("message", "这是新草稿");
  expect(app.shows("queue-send")).toBe(true);
  await app.press("decide-allow");
  await app.waitFor("final4");
  await app.waitFor("send");
  expect(app.shows("queue-active")).toBe(false);
  expect(app.shows("queue-paused")).toBe(false);
  expect(app.texts()).toContain(queued);
  expect(app.value("message")).toBe("这是新草稿");
});

test("queue live: edit, remove and pause on stop without submitting a queued message", async () => {
  const app = await open("../App.tsx", { platform: "macos", width: 1120, height: 850 });
  await startCommandChat(app);
  await app.type("message", "wait-for-stop");
  await app.press("send");
  await app.waitFor("waiting-for-stop");
  await app.type("message", "旧版");
  await app.keyboard.press("mod+enter");
  await app.waitFor("queue-active");
  await app.press("queue-edit");
  expect(app.value("message")).toBe("旧版");
  await app.press("queue-send");
  await app.press("queue-remove");
  expect(app.shows("queue-active")).toBe(false);
  await app.type("message", "不能自动发送");
  await app.press("queue-send");
  await app.press("stop");
  await app.waitFor("queue-paused");
  await app.waitFor("send");
  await app.press("queue-edit");
  expect(app.value("message")).toBe("不能自动发送");
  expect(app.shows("final4")).toBe(false);
});

for (const confirmed of [true, false]) {
  test("queue live: immediate addition " + (confirmed ? "is acknowledged" : "without delivery pauses the queue"), async () => {
    const app = await open("../App.tsx", { platform: "macos", width: 1120, height: 850 });
    await startCommandChat(app);
    await app.type("message", confirmed ? "steer-check-indented" : "steer-check-unconfirmed");
    await app.press("send");
    await app.waitFor("stop");
    if (!confirmed) {
      await app.type("message", "later");
      await app.waitFor("queue-send");
      await app.press("queue-send");
    }
    await app.paste("message", { text: confirmed ? "    more\n" : "more" });
    await app.waitFor("steer-send");
    await app.press("steer-send");
    await app.waitFor("final4");
    await app.waitFor("send");
    expect(app.value("message")).toBe("");
    if (!confirmed) await app.waitFor("queue-paused");
    expect(app.shows("final5")).toBe(false);
    expect(app.texts().join("").includes(confirmed ? "已补充到本轮" : "这条补充未获确认")).toBe(true);
  });
}

for (const scenario of ["drop", "fail", "permissions"]) {
  test("queue live: pause on " + scenario + " even when the draft is ready", async () => {
    const app = await open("../App.tsx", { platform: "macos", width: 1120, height: 850 });
    await startCommandChat(app);
    await app.type("message", "ask-before-completing queue-" + scenario);
    await app.press("send");
    await app.waitFor("decide-allow");
    await app.type("message", "保留我");
    await app.press("queue-send");
    await app.waitFor("queue-active");
    if (scenario === "permissions") {
      await app.press("permissions");
      await app.press("mode-autoEdit");
      await app.press("allow-permission");
      await app.waitFor("queue-paused");
    }
    await app.press("decide-allow");
    await app.waitFor("queue-paused");
    await app.waitFor("stop", { state: "gone" });
    await app.press("queue-edit");
    expect(app.value("message")).toBe("保留我");
    expect(app.shows("final4")).toBe(false);
  });
}

async function queueWindow(prompt = "ask-before-completing") {
  const app = await open("../App.tsx", { platform: "macos", width: 1120, height: 900 });
  await startCommandChat(app);
  await app.type("message", prompt);
  await app.press("send");
  await app.waitFor(prompt === "ask-before-completing" ? "decide-allow" : "stop");
  return app;
}

test("queue keys: Enter steers the running turn and Cmd+Enter waits for the next one", async () => {
  const app = await queueWindow("steer-check");
  await app.type("message", "next task");
  await app.waitFor("steer-send");
  await app.keyboard.press("mod+enter");
  await app.waitFor("queue-active");
  expect(app.value("message")).toBe("");
  expect(app.shows("id:queue-list >> text:next task")).toBe(true);
  await app.type("message", "more");
  await app.keyboard.press("enter");
  await app.waitFor("final5");
  await app.waitFor("send");
  expect(app.texts().join("")).toContain("已补充到本轮");
  expect(app.shows("queue-list")).toBe(false);
  expect(app.texts().filter((text) => text === "next task")).toEqual(["next task"]);
});

test("queue keys: Cmd+Enter holds the first draft until resumed without consuming the editor", async () => {
  const app = await open("../App.tsx", { platform: "macos", width: 1120, height: 850 });
  await startCommandChat(app);
  await app.type("message", "hold this");
  await app.keyboard.press("mod+enter");
  await app.waitFor("queue-paused");
  expect(app.shows("stop")).toBe(false);
  expect(app.value("message")).toBe("");
  await app.type("message", "next draft");
  await app.press("queue-resume");
  await app.waitFor("final3");
  await app.waitFor("send");
  expect(app.value("message")).toBe("next draft");
  expect(app.shows("queue-list")).toBe(false);
});

test("queue keys: a first queued message can start on its chosen provider", async () => {
  const app = await open("../App.tsx", { platform: "macos", width: 1120, height: 900 });
  await startCommandChat(app, true);
  await app.type("message", "queue-without-context");
  await app.keyboard.press("mod+enter");
  await app.press("queue-model");
  await app.waitFor("claude-filter");
  await app.press("claude-filter");
  await app.waitFor("model-local/basic");
  await app.press("model-local/basic");
  await app.press("effort-high");
  await app.keyboard.press("escape");
  await app.press("Settings");
  await app.press("settings-Providers");
  await app.press("provider-enabled-claude");
  await app.press("Close settings");
  await app.press("model-picker");
  expect(app.shows("claude-filter")).toBe(false);
  await app.keyboard.press("escape");
  await app.press("queue-model");
  expect(app.accessibility("claude-filter")?.selected).toBe(true);
  await app.keyboard.press("escape");
  await app.type("message", "another draft");
  await app.press("queue-resume");
  await app.waitFor("Claude first high");
  await app.waitFor("send");
  expect(app.shows("queue-list")).toBe(false);
  expect(app.value("message")).toBe("another draft");
});

test("queue keys: Enter sends past a paused queue and Cmd+Enter appends without resuming", async () => {
  const app = await queueWindow();
  await addQueued(app, "first");
  await app.press("queue-pause");
  await app.press("decide-allow");
  await app.waitFor("send");
  await app.type("message", "second");
  await app.keyboard.press("mod+enter");
  expect(app.shows("id:queue-list >> text:second")).toBe(true);
  await app.type("message", "immediate");
  await app.keyboard.press("enter");
  await app.waitFor("final4");
  await app.waitFor("send");
  expect(app.shows("queue-paused")).toBe(true);
  expect(app.shows("id:queue-list >> text:first")).toBe(true);
  expect(app.shows("id:queue-list >> text:second")).toBe(true);
  expect(app.shows("final5")).toBe(false);
});

test("queue list: drain three distinct turns in order without consuming the next draft", async () => {
  const app = await queueWindow();
  for (const text of ["first queued", "second queued", "third queued"]) {
    await app.type("message", text);
    expect(app.shows("queue-send")).toBe(true);
    await app.keyboard.press("enter");
    expect(app.value("message")).toBe("");
  }
  await app.type("message", "留在输入框");
  await app.press("decide-allow");
  await app.waitFor("final6");
  await app.waitFor("send");
  const texts = app.texts();
  for (const [i, text] of ["first queued", "second queued", "third queued"].entries()) {
    expect(texts.filter((t) => t === text).length).toBe(1);
    expect(texts.indexOf(text) < texts.indexOf("final" + (i + 4))).toBe(true);
    expect(texts.indexOf(text) > texts.indexOf("final" + (i + 3))).toBe(true);
  }
  expect(app.value("message")).toBe("留在输入框");
  expect(app.shows("queue-active")).toBe(false);
});

async function addQueued(app: Awaited<ReturnType<typeof queueWindow>>, ...messages: string[]) {
  for (const text of messages) {
    await app.type("message", text);
    await app.waitFor("queue-send");
    await app.press("queue-send");
  }
}

test("queue list: stays inside the composer tray with collapsed controls reachable", async () => {
  const app = await queueWindow();
  await addQueued(app, "第一条队列消息", "第二条消息", "第三条消息", "第四条消息");
  const card = app.layout("composer")!;
  const queue = app.layout("queue-list")!;
  expect(queue.x).toBeGreaterThan(card.x);
  expect(queue.x + queue.width).toBeLessThan(card.x + card.width);
  expect(queue.y).toBeGreaterThan(card.y);
  expect(queue.y + queue.height).toBeLessThan(card.y + card.height);
  expect(app.shows("queue-edit-2")).toBe(false);
  expect(app.layout("queue-toggle")?.clipped).toBe(false);
  expect(app.texts()).toContain("第一条队列消息");
  await app.type("message", "当前草稿");
  const stop = app.layout("stop")!;
  const sendNext = app.layout("queue-send")!;
  expect(Math.abs(sendNext.y - stop.y)).toBeLessThan(4);
  expect(sendNext.x + sendNext.width).toBeLessThan(stop.x);
});

test("queue list: steer and next-turn actions fit the narrow toolbar without overlap", async () => {
  const app = await queueWindow("steer-check");
  await addQueued(app, "still queued");
  await app.type("message", "draft steer");
  await app.waitFor("steer-send");
  await app.setViewport(540, 700);
  await app.waitUntil(() => (app.layout("composer")?.width ?? 999) < 560);
  for (const id of ["model-picker", "steer-send", "queue-send", "stop"]) {
    expect(app.layout(id)?.clipped).toBe(false);
  }
  const right = (id: string) => {
    const box = app.layout(id)!;
    return box.x + box.width;
  };
  expect(right("model-picker")).toBeLessThanOrEqual(app.layout("steer-send")!.x);
  expect(right("steer-send")).toBeLessThanOrEqual(app.layout("queue-send")!.x);
  expect(right("queue-send")).toBeLessThanOrEqual(app.layout("stop")!.x);
});

test("queue list: collapse, reorder, cancel and save edits without losing an unrelated draft", async () => {
  const app = await queueWindow();
  await addQueued(app, "alpha", "beta", "gamma", "to discard");
  expect(app.shows("queue-edit-2")).toBe(false);
  await app.press("queue-toggle");
  await app.press("queue-remove-3");
  await app.press("queue-up-2");
  await app.press("queue-down");
  await app.type("message", "do not send");
  await app.press("queue-edit-1");
  expect(app.value("message")).toBe("alpha");
  await app.type("message", " discarded");
  await app.press("queue-cancel");
  expect(app.value("message")).toBe("do not send");
  await app.press("queue-edit-1");
  expect(app.value("message")).toBe("alpha");
  await app.clear("message");
  await app.type("message", "edited alpha");
  await app.keyboard.press("enter");
  expect(app.value("message")).toBe("do not send");
  await app.press("decide-allow");
  await app.waitFor("final6");
  await app.waitFor("send");
  expect(app.texts().filter((s) => ["gamma", "alpha", "edited alpha", "beta", "to discard"].includes(s)))
    .toEqual(["gamma", "edited alpha", "beta"]);
  expect(app.value("message")).toBe("do not send");
});

test("queue list: pause, append while idle, send one out of order and explicitly resume the rest", async () => {
  const app = await queueWindow();
  await addQueued(app, "A first", "B chosen");
  await app.press("queue-pause");
  await app.press("decide-allow");
  await app.waitFor("send");
  await app.waitFor("queue-paused");
  await addQueued(app, "C last");
  await app.type("message", "stay");
  await app.press("queue-now-1");
  await app.waitFor("final4");
  await app.waitFor("send");
  expect(app.shows("queue-paused")).toBe(true);
  expect(app.shows("final5")).toBe(false);
  await app.press("queue-resume");
  await app.waitFor("final6");
  await app.waitFor("send");
  expect(app.texts().filter((s) => ["A first", "B chosen", "C last"].includes(s)))
    .toEqual(["B chosen", "A first", "C last"]);
  expect(app.value("message")).toBe("stay");
});

test("queue list: a failure in the middle holds the tail, resuming never repeats a failed turn", async () => {
  const app = await queueWindow();
  await addQueued(app, "one success", "ask-before-completing middle queue-fail", "remaining message");
  await app.press("queue-pause");
  await app.press("queue-resume");
  await app.waitFor("queue-active");
  await app.press("decide-allow");
  await app.waitFor("final4");
  await app.waitFor("decide-allow");
  await app.press("decide-allow");
  await app.waitFor("send");
  await app.waitFor("queue-paused");
  expect(app.shows("queue-edit-1")).toBe(false);
  await app.press("queue-resume");
  await app.waitFor("queue-paused", { state: "gone" });
  await app.waitFor("send");
  expect(app.shows("queue-paused")).toBe(false);
  expect(app.texts().filter((s) => s === "ask-before-completing middle queue-fail" || s === "remaining message"))
    .toEqual(["ask-before-completing middle queue-fail", "remaining message"]);
});

for (const result of ["confirmed", "reject", "unconfirmed"]) {
  test("queue list: steer a selected item, " + result, async () => {
    const app = await queueWindow("steer-check-" + result);
    await addQueued(app, "still queued", "more");
    await app.type("message", "working draft");
    await app.waitFor("queue-now-1");
    await app.press("queue-now-1");
    await app.waitFor("final4");
    if (result === "confirmed") await app.waitFor("final5");
    await app.waitFor("send");
    expect(app.value("message")).toBe("working draft");
    expect(app.shows("queue-paused")).toBe(result !== "confirmed");
    expect(app.shows("queue-edit-1")).toBe(result === "reject");
    if (result === "reject") {
      await app.press("queue-edit-1");
      expect(app.value("message")).toBe("more");
    }
    if (result === "unconfirmed") expect(app.texts().join("").includes("这条补充未获确认")).toBe(true);
  });
}

test("queue list: Claude waits for both original approvals before sending the next two messages", async () => {
  const app = await claudeTaskWindow();
  await app.type("message", "approval-check");
  await app.press("send");
  await app.waitFor("Claude Code · 2 项待确认");
  await addQueued(app, "first Claude follow-up", "second Claude follow-up");
  expect(app.shows("queue-now")).toBe(false);
  await app.press("decide-deny");
  await app.waitFor("id:approval-bar >> text:printf ok");
  expect(app.shows("queue-active")).toBe(true);
  await app.press("decide-allow");
  await app.waitUntil(() => app.texts().filter((s) => s === "Claude resumed").length === 2);
  await app.waitFor("send");
  expect(app.shows("queue-active")).toBe(false);
});

test("queue list: keyboard shortcuts edit the latest and send the first without submitting the editor", async () => {
  const app = await queueWindow("steer-check");
  if (!app.shows("right-panel")) await app.keyboard.press("mod+alt+b");
  await app.waitFor("right-panel");
  await addQueued(app, "more", "last item");
  await app.type("message", "independent");
  await app.keyboard.press("alt+up");
  expect(app.value("message")).toBe("last item");
  await app.keyboard.press("escape");
  expect(app.value("message")).toBe("independent");
  expect(app.shows("right-panel")).toBe(true);
  await app.keyboard.press("mod+shift+enter");
  await app.waitFor("final5");
  await app.waitFor("send");
  expect(app.value("message")).toBe("independent");
  expect(app.shows("queue-active")).toBe(false);
  expect(app.texts().join("")).toContain("已补充到本轮");
  await app.keyboard.press("escape");
  await app.waitFor("right-panel", { state: "gone" });
});

test("queue list: a small window keeps approval and queue actions reachable", async () => {
  const app = await queueWindow();
  await app.setViewport(780, 520);
  await addQueued(app, "queue compact A", "queue compact B", "queue compact C");
  await app.type("message", "still typing");
  await app.keyboard.press("ctrl+enter");
  expect(app.value("message")).toBe("still typing");
  await app.press("queue-toggle");
  for (const id of ["message", "stop", "decide-allow", "queue-edit", "queue-send", "queue-pause"]) {
    expect(app.layout(id)?.clipped).toBe(false);
  }
  await app.press("queue-pause");
  await app.press("decide-allow");
  await app.waitFor("send");
  await app.waitFor("queue-paused");
  expect(app.shows("final4")).toBe(false);
});

for (const prior of [false, true]) {
  test("queue live: rejected direct steer pauses and keeps the new draft, prior=" + prior, async () => {
    const app = await queueWindow("steer-check-reject");
    if (prior) await addQueued(app, "next queued task");
    await app.type("message", "more");
    await app.waitFor("steer-send");
    await app.press("steer-send");
    await app.type("message", "independent");
    await app.waitFor("final4");
    await app.waitFor("send");
    expect(app.shows("queue-paused")).toBe(true);
    expect(app.shows("final5")).toBe(false);
    expect(app.value("message")).toBe("independent");
    await app.press(prior ? "queue-edit-1" : "queue-edit");
    expect(app.value("message")).toBe("more");
    await app.keyboard.press("escape");
    expect(app.value("message")).toBe("independent");
    if (prior) {
      await app.press("queue-edit");
      expect(app.value("message")).toBe("next queued task");
    }
  });
}

async function routedQueue() {
  const app = await open("../App.tsx", { platform: "macos", width: 1120, height: 900 });
  await startCommandChat(app, true);
  await app.type("message", "ask-before-completing");
  await app.press("send");
  await app.waitFor("decide-allow");
  return app;
}

for (const history of [true, false]) {
  test("queue routing: Codex then Claude receives only authorized history=" + history, async () => {
    const app = await routedQueue();
    await addQueued(app, "before provider switch", history ? "queue-with-context" : "queue-without-context", "return to Codex");
    await app.type("message", "independent");
    expect(app.shows("queue-model-1")).toBe(true);
    await app.press("queue-model-1");
    await app.waitFor("model-catalog");
    const queueChip = app.layout("queue-model-1")!;
    const queueMenu = app.layout("model-catalog")!;
    expect(queueMenu.y + queueMenu.height).toBe(queueChip.y - 6);
    expect(queueMenu.x + queueMenu.width).toBe(queueChip.x + queueChip.width);
    await app.waitFor("claude-filter");
    await app.press("claude-filter");
    await app.waitFor("model-local/basic");
    await app.press("model-local/basic");
    await app.press("effort-high");
    if (!history) await app.press("queue-history");
    await app.keyboard.press("escape");
    await app.press("model-picker");
    await app.waitFor("model-catalog");
    const liveChip = app.layout("model-picker")!;
    const liveMenu = app.layout("model-catalog")!;
    expect(liveMenu.y + liveMenu.height).toBe(liveChip.y - 6);
    expect(liveMenu.x + liveMenu.width).toBe(liveChip.x + liveChip.width);
    await app.keyboard.press("escape");
    expect(app.accessibility("model-picker")?.name?.includes("other-folder")).toBe(true);
    expect(app.accessibility("queue-model-1")?.name?.includes("local/basic")).toBe(true);
    await app.press("decide-allow");
    await app.waitFor("final4");
    await app.waitFor("Claude first high");
    await app.waitUntil(() => app.texts().filter((s) => s === "final4").length === 2);
    await app.waitFor("send");
    expect(app.value("message")).toBe("independent");
    expect(app.shows("queue-list")).toBe(false);
    expect(app.texts().filter((s) => ["final4", "Claude first high"].includes(s)))
      .toEqual(["final4", "Claude first high", "final4"]);
  });
}

test("queue routing: changing one queued model leaves the live model and editor alone", async () => {
  const app = await routedQueue();
  await addQueued(app, "queue-model-override", "expect-low");
  await app.press("queue-model");
  await app.press("model-no-effort");
  await app.keyboard.press("escape");
  await app.press("queue-edit");
  await app.type("message", " edited");
  await app.press("queue-send");
  expect(app.accessibility("queue-model")?.name?.includes("no-effort")).toBe(true);
  await app.press("decide-allow");
  await app.waitFor("expect-low");
  await app.waitFor("send");
  expect(app.shows("queue-list")).toBe(false);
  expect(app.accessibility("model-picker")?.name?.includes("other-folder")).toBe(true);
});

test("queue routing: hand off to OpenCode with the chosen variant", async () => {
  const app = await routedQueue();
  await addQueued(app, "queue-opencode");
  await app.press("queue-model");
  await app.waitFor("opencode-filter");
  await app.press("opencode-filter");
  await app.waitFor("model-local/smart");
  await app.press("model-local/smart");
  await app.press("effort-high");
  await app.keyboard.press("escape");
  await app.type("message", "independent");
  await app.press("decide-allow");
  await app.waitFor("text:echo:queued-acp");
  await app.waitFor("send");
  expect(app.value("message")).toBe("independent");
  expect(app.shows("queue-list")).toBe(false);
});

test("queue routing: resume the source after removing a rejected handoff", async () => {
  const app = await routedQueue();
  await addQueued(app, "login-expired", "source still works");
  await app.press("queue-model");
  await app.waitFor("opencode-filter");
  await app.press("opencode-filter");
  await app.waitFor("model-local/basic");
  await app.press("model-local/basic");
  await app.keyboard.press("escape");
  await app.press("decide-allow");
  await app.waitFor("queue-paused");
  await app.waitFor("send");
  expect(app.shows("queue-edit-1")).toBe(true);
  expect(app.accessibility("model-picker")?.name?.includes("other-folder")).toBe(true);
  await app.press("queue-remove");
  await app.press("queue-resume");
  await app.waitFor("queue-list", { state: "gone" });
  await app.waitFor("final4");
  await app.waitFor("send");
});

test("queue routing: immediate addition follows a queued turn's effort, independent of the editor", async () => {
  const app = await queueWindow();
  await addQueued(app, "steer-check-expect-high");
  await app.press("queue-model");
  await app.press("effort-high");
  await app.keyboard.press("escape");
  await app.press("decide-allow");
  await app.waitFor("final3");
  await app.waitFor("queue-list", { state: "gone" });
  await app.type("message", "more");
  await app.waitFor("steer-send");
  await app.press("steer-send");
  await app.waitFor("send");
  expect(app.texts().join("").includes("已补充到本轮")).toBe(true);
  expect(app.value("message")).toBe("");
});

test("queue routing: async questions survive later queued turns without blocking them", async () => {
  const app = await queueWindow();
  await addQueued(app, "question-async-probe", "next after question");
  await app.type("message", "independent");
  await app.press("decide-allow");
  await app.waitFor("final5");
  await app.waitFor("question-choice-1");
  expect(app.shows("queue-list")).toBe(false);
  await app.press("question-choice-1");
  await app.press("question-submit");
  await app.waitFor("final6");
  await app.waitFor("send");
  expect(app.texts().filter((s) => s === "回答「Which branch?」\ndev").length).toBe(1);
  expect(app.value("message")).toBe("independent");
  expect(app.shows("codex-question")).toBe(false);
});

test("find: exiting a user-message match restores the original partially read turn", async () => {
  const app = await readingWindow();
  await app.waitFor("message-199");
  await app.scroll("transcript", -870);
  await app.wait(150);
  const id = "message-193";
  const top = app.layout(id)!.y;
  await app.keyboard.press("mod+f");
  await app.paste("find-input", { text: "question 40" });
  await app.waitFor("1 / 1");
  await app.waitFor("message-80");
  await app.wait(150);
  const viewport = app.layout("transcript")!;
  expect(app.layout("message-80")!.y).toBeGreaterThan(viewport.y - 1);
  expect(app.layout("message-80")!.y).toBeLessThan(viewport.y + viewport.height);
  await app.keyboard.press("escape");
  await app.wait(160);
  expect(Math.abs(app.layout(id)!.y - top)).toBeLessThan(2);
});

test("find: private searches use only the redacted text in both scopes", async () => {
  const app = await readingWindow({ privateMode: true });
  await app.keyboard.press("mod+k");
  await app.type("session-search", "example.org");
  await app.waitFor("没有匹配的会话");
  await app.keyboard.press("escape");
  await app.keyboard.press("mod+f");
  await app.type("find-input", "example.org");
  await app.waitFor("无匹配");
  await app.clear("find-input");
  await app.type("find-input", "邮箱已隐藏");
  await app.waitFor("1 / 200");
});
