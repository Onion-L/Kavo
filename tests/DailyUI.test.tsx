import { expect, open, test } from "nsh/test";
import { harnesses } from "../components/workspace/contracts";
import { isValidProjectLogo, parseStoredProjectLogos, sanitizePreferences } from "../components/workspace/daily/preferences";
import { projectInitial } from "../components/workspace/daily/ProjectIcon";
import { mention } from "../components/workspace/daily/mention";
import { effortLabel } from "../components/workspace/daily/modelLabels";
import { matchVariantIndex, variantDimensions } from "../components/workspace/daily/modelVariants";

function workspace(
  missing = true,
  models?: (path: string, refresh: boolean) => string,
  failFirst = false,
  saved = "",
  { entry = "../App.tsx", reducedMotion = false, storage = {} as Record<string, string>, native = {} as Record<string, (...args: any[]) => any> } = {},
) {
  let solo = 0;
  const calls: string[] = [];
  const commands: string[] = [];
  const references: string[][] = [];
  const files = new Map<string, string>();
  const folders = new Map<string, () => { name: string; directory: boolean }[]>([
    ["", () => [
      { name: "docs", directory: true },
      { name: "read me.md", directory: false },
      { name: "api.ts", directory: false },
      { name: "app.ts", directory: false },
    ]],
    ["docs", () => [{ name: "说明.md", directory: false }]],
  ]);
  let missingFile = false;
  let readOnly = false;
  const app = open(entry, {
    platform: "macos",
    width: 1512,
    height: 949,
    reducedMotion,
    storage,
    clock: {},
    modules: {
      "kavo-native": {
        "LocalStore.load": () => JSON.stringify({ snapshot: null, receipts: [] }),
        "LocalStore.save": () => { if (readOnly) throw new Error("store.readOnly"); },
        "LocalStore.select": () => {},
        "Projects.standalone": () => {
          solo++;
          if (failFirst && solo === 1) throw new Error("目录不可写");
          return { path: "/isolated/" + solo, identity: "solo:3:" + solo };
        },
        "Projects.folders": (path: string) => {
          calls.push("folders " + path);
          if (path === "/missing") return { path, entries: [], errorKind: "notFound" };
          return path === "~" ? { path: "~/", entries: ["work"] } : { path, entries: [] };
        },
        "Projects.inspect": (path: string) => {
          calls.push("inspect " + path);
          if (path === "/lost") throw new Error("目录已移动");
          return { path, identity: "3:81" };
        },
        "Projects.validate": (path: string, _identity: string, files: string[]) => {
          calls.push("validate " + path);
          if (files.length) {
            references.push(files);
            if (missingFile) throw new Error("找不到引用：" + files[0]);
          }
        },
        "Projects.prompts": () => [
          { key: "./.agents/skills/check/SKILL.md", name: "check", description: "核对变更", skill: true },
          { key: "~/.agents/skills/notes/SKILL.md", name: "notes", description: "笔记", skill: true },
          { key: "~/.codex/prompts/demo.md", name: "demo", description: "示例", skill: false },
        ],
        "Projects.expand": (_path: string, _id: string, _harness: string, key: string) =>
          key.endsWith("demo.md") ? "请说明 $ARGUMENTS 的用法" : "先检查文件",
        "Projects.references": (path: string) => {
          calls.push("references " + path);
          return ["docs/说明.md", "src/Composer.tsx", "tests/Composer.tsx"];
        },
        "Projects.entries": (path: string, _identity: string, dir: string) => {
          calls.push("entries " + path + "/" + dir);
          return folders.get(dir)?.() ?? [];
        },
        "Projects.read": (path: string, _identity: string, file: string) => {
          calls.push("read " + path + "/" + file);
          if (file === "removed.txt") throw new Error("文件已删除");
          return files.get(file) ?? "文档内容 · " + path;
        },
        "Projects.patch": (path: string, _identity: string, file: string, staged: boolean, full: boolean) => {
          calls.push("patch " + path + "/" + file + " " + staged + " " + full);
          const hunk = file === "removed.txt" ? "@@ -1 +0,0 @@\n-old" : "@@ -1 +1 @@\n-old\n+new";
          return "diff --git a/file b/file\n--- a/file\n+++ b/file\n" + hunk + "\n";
        },
        "Projects.changes": (path: string) => {
          calls.push("changes " + path);
          return {
            branch: "feature/new",
            files: ["MM docs/说明.md", "?? 新目录/foo.txt", " D removed.txt", " M tests/说明.md"],
          };
        },
        "CodexModels.cached": () => saved,
        "CodexModels.list": (path: string, command: string, _id: string, _pinned: boolean, refresh: boolean) => {
          calls.push("models " + path);
          commands.push(command);
          if (models) {
            const result = models(path, refresh);
            if (saved && refresh && result !== "[]") saved = result;
            return result;
          }
          if (missing) throw new Error("Codex CLI 未安装");
          return JSON.stringify([
            { id: "test", name: "Test", isDefault: true, efforts: [], defaultEffort: "" },
          ]);
        },
        ...native,
      },
    },
  });
  return {
    app,
    calls,
    commands,
    references,
    folders,
    files,
    setReadOnly: (value: boolean) => { readOnly = value; },
    removeFile: () => {
      missingFile = true;
    },
  };
}

test("daily: empty startup and keyboard navigation stay local", async () => {
  const setup = workspace();
  const app = await setup.app;
  expect(app.windowIds()).toEqual(["main"]);
  expect(app.shows("从本地项目开始")).toBe(false);
  expect(app.shows("我们来做些什么？")).toBe(true);
  expect(app.shows("id:add-project >> text:No project")).toBe(true);
  expect(app.accessibility("add-project")?.name).toBe("选择项目");
  const composer = app.layout("composer")!;
  const conversation = app.layout("conversation")!;
  const project = app.layout("add-project")!;
  expect(composer.width).toBe(736);
  expect(app.viewStyle("composer")?.backgroundColor).toBe("#242424ff");
  expect(app.viewStyle("send")?.backgroundColor).toBe("#808080ff");
  expect(project.y + project.height).toBeLessThan(composer.y);
  expect(composer.x + composer.width / 2).toBe(Math.round(conversation.x + conversation.width / 2));
  expect(app.accessibility("model-picker")?.name).toBe("Codex");
  expect(app.layout("sidebar")?.width).toBe(254);
  expect(app.layout("workspace")?.x).toBe(254);
  expect(app.layout("workspace")?.y).toBe(7);
  const expectTitleBarAligned = () => {
    for (const id of ["Toggle left sidebar", "chat-title", "Session menu", "Toggle right sidebar"]) {
      const item = app.layout(id)!;
      expect(item.y + item.height / 2).toBe(30);
    }
  };
  expectTitleBarAligned();
  expect(app.shows("project-holt")).toBe(false);
  expect(app.shows("搭建 NSH 主窗口")).toBe(false);
  expect(app.shows("message")).toBe(true);
  expect(app.shows("Scheduled")).toBe(false);
  await app.keyboard.press("a");
  expect(app.value("message")).toBe("a");
  expect(app.viewStyle("send")?.backgroundColor).toBe("#eeeeeeff");
  await app.keyboard.press("mod+b");
  await app.setViewport(800, 600);
  expect(app.layout("workspace")?.x).toBe(7);
  expect(app.layout("add-project")?.clipped).toBe(false);
  expectTitleBarAligned();
  await app.keyboard.press("1");
  expect(app.value("message")).toBe("a1");
  expect(app.accessibility("send")?.disabled).toBe(false);
  expect(setup.calls).toEqual([]);
  await app.press("add-project");
  await app.waitFor("work");
  await app.keyboard.press("escape");
  expect(app.shows("folder-search")).toBe(false);
  expect(app.value("message")).toBe("a1");
  expect(setup.calls).toEqual(["folders ~"]);
});

test("daily: the mascot rests on the new composer without shifting it or taking focus", async () => {
  for (const reducedMotion of [false, true]) {
    const app = await workspace(false, undefined, false, "", { reducedMotion }).app;
    expect(app.shows("composer-mascot")).toBe(true);
    await add(app, "/work");
    await app.setViewport(780, 520);
    const box = app.layout("composer")!;
    const mascot = app.layout("composer-mascot")!;
    expect(mascot.clipped).toBe(false);
    expect(Math.abs(mascot.y + mascot.height - box.y)).toBeLessThan(2);
    expect(mascot.x + mascot.width).toBeLessThan(box.x + box.width);
    const link = app.layout("start-without-project")!;
    expect(mascot.x).toBeGreaterThan(link.x + link.width);
    await app.wait(2500);
    expect(app.layout("composer")).toEqual(box);
    await app.keyboard.press("a");
    expect(app.value("message")).toBe("a");
    expect(app.layout("composer-mascot")).toEqual(mascot);
    expect(app.layout("composer")).toEqual(box);
  }
});

test("daily motion: the idle mascot takes three different 9.6-second breaks and stops when grabbed or typing", async () => {
  const app = await workspace(false, undefined, false, "", { native: { "LocalStore.saveDraft": () => {} } }).app;
  const clock = app.clock!;
  await clock.pause();
  const box = app.layout("composer");
  const actions = () => ["sip", "laptop", "skip"].filter((name) => app.shows("mascot-" + name));
  const seen = new Set<string>();
  for (let i = 0; i < 3; i++) {
    await clock.runFor(i ? 19000 : 7200);
    expect(actions()).toEqual([]);
    await clock.runFor(1800);
    expect(actions().length).toBe(1);
    const action = actions()[0];
    seen.add(action);
    const prop = app.layout("mascot-" + action)!;
    const rabbit = app.layout("composer-mascot")!;
    expect(prop.y + prop.height).toBe(rabbit.y + rabbit.height);
    expect(app.layout("composer")).toEqual(box);
    await clock.runFor(3800);
    expect(actions()).toEqual([action]);
    await clock.runFor(4600);
    expect(actions()).toEqual([action]);
    if (i < 2) {
      await clock.runFor(400);
      expect(actions()).toEqual([]);
    }
  }
  expect(seen.size).toBe(3);
  await app.dragAndHold("composer-mascot", { x: -80, y: -120 }, { hold: 0 });
  expect(actions()).toEqual([]);
  await app.drop();
  await clock.runFor(11000);
  expect(actions().length).toBe(1);
  await app.keyboard.press("a");
  expect(app.value("message")).toBe("a");
  expect(actions()).toEqual([]);
  await clock.runFor(9000);
  expect(actions()).toEqual([]);
  await clock.resume();
});

test("daily motion: reduced motion keeps the idle mascot still", async () => {
  const app = await workspace(false, undefined, false, "", { reducedMotion: true }).app;
  await app.wait(9000);
  expect(app.shows("composer-mascot")).toBe(true);
  for (const name of ["sip", "laptop", "skip"]) expect(app.shows("mascot-" + name)).toBe(false);
});

test("daily settings: the new chat mascot can be hidden, stays hidden on restart and can be shown again", async () => {
  const app = await workspace(false, undefined, false, "", { native: { "LocalStore.saveDraft": () => {} } }).app;
  await app.type("message", "保留草稿");
  expect(app.shows("composer-mascot")).toBe(true);
  await app.press("Settings");
  expect(app.accessibility("preference-showMascot")?.checked).toBe("true");
  await app.press("preference-showMascot");
  await app.keyboard.press("escape");
  expect(app.shows("composer-mascot")).toBe(false);
  expect(app.value("message")).toBe("保留草稿");

  const again = await workspace(false, undefined, false, "", { storage: app.storage() }).app;
  await again.waitFor("message");
  expect(again.shows("composer-mascot")).toBe(false);
  await again.press("Settings");
  await again.type("settings-search", "吉祥物");
  expect(again.accessibility("preference-showMascot")?.checked).toBe("false");
  await again.press("preference-showMascot");
  await again.keyboard.press("escape");
  await again.keyboard.press("escape");
  expect(again.shows("composer-mascot")).toBe(true);
});

test("daily motion: mascot returns from near and far drops in the same time and leaves the draft alone", async () => {
  const app = await workspace(false, undefined, false, "", { native: { "LocalStore.saveDraft": () => {} } }).app;
  await app.type("message", "保留草稿");
  const home = app.layout("composer-mascot")!;
  const clock = app.clock!;
  await clock.pause();
  for (const [x, y, effect] of [[0, 48, "mascot-rocket"], [-180, 240, "mascot-rocket"], [-500, -190, "mascot-parachute"]] as const) {
    await app.drag("composer-mascot", { x, y });
    await clock.runFor(720);
    expect(app.shows("mascot-long-ear")).toBe(true);
    expect(app.shows("mascot-short-ear")).toBe(true);
    expect(app.shows("mascot-smile")).toBe(effect === "mascot-parachute");
    await clock.runFor(1080);
    expect(app.shows(effect)).toBe(true);
    await clock.runFor(650);
    expect(app.shows(effect)).toBe(false);
    expect(app.shows("mascot-long-ear")).toBe(false);
    expect(app.shows("mascot-short-ear")).toBe(false);
    expect(app.layout("composer-mascot")).toEqual(home);
  }
  await clock.resume();
  await app.keyboard.press("a");
  expect(app.value("message")).toBe("保留草稿a");
});

test("daily motion: grabbing the mascot again interrupts its return and reduced motion skips the flight", async () => {
  for (const reducedMotion of [false, true]) {
    const app = await workspace(false, undefined, false, "", { reducedMotion }).app;
    const clock = app.clock!;
    await clock.pause();
    await app.drag("composer-mascot", { x: -80, y: -140 });
    await clock.runFor(440);
    expect(app.shows("mascot-long-ear")).toBe(!reducedMotion);
    expect(app.shows("mascot-short-ear")).toBe(!reducedMotion);
    await clock.runFor(600);
    expect(app.shows("mascot-parachute")).toBe(!reducedMotion);
    expect(app.shows("mascot-smile")).toBe(!reducedMotion);
    if (!reducedMotion) {
      expect(app.layout("mascot-parachute")!.width).toBeGreaterThan(app.layout("composer-mascot")!.width * 1.5);
    }
    await app.dragAndHold("composer-mascot", { x: 0, y: 225 }, { hold: 0 });
    expect(app.shows("mascot-long-ear")).toBe(false);
    expect(app.shows("mascot-short-ear")).toBe(false);
    expect(app.shows("mascot-parachute")).toBe(false);
    expect(app.shows("mascot-smile")).toBe(false);
    await app.drop();
    await clock.runFor(280);
    expect(app.shows("mascot-rocket")).toBe(!reducedMotion);
    expect(app.shows("mascot-long-ear")).toBe(!reducedMotion);
    await clock.runFor(2170);
    expect(app.shows("mascot-rocket")).toBe(false);
    await clock.resume();
  }
});

test("daily: folder search keeps the add target and button in place in a small window", async () => {
  const setup = workspace();
  const app = await setup.app;
  await app.setViewport(780, 520);
  await app.press("add-project");
  await app.waitFor("work");
  expect(app.accessibility("add-folder")?.disabled).toBe(true);
  const button = app.layout("add-folder")!;
  expect(button.clipped).toBe(false);
  await app.type("folder-search", "wo");
  expect(app.shows("id:folder-target >> text:~/work")).toBe(true);
  expect(app.accessibility("add-folder")?.disabled).toBe(false);
  await app.submit("folder-search");
  await app.waitFor("此处没有文件夹");
  expect(app.layout("add-folder")).toEqual(button);
  const path = "/example/" + "nested-folder/".repeat(10) + "项目";
  await app.paste("folder-search", { text: path });
  expect(app.texts().includes(path)).toBe(true);
  expect(app.layout("folder-target")!.clipped).toBe(false);
  expect(app.layout("add-folder")).toEqual(button);
  await app.press("Close");
  expect(app.shows("folder-search")).toBe(false);
  expect(setup.calls).toEqual(["folders ~", "folders ~/work"]);
});

test("daily: invalid directories stay editable without creating a project or querying models", async () => {
  const setup = workspace();
  const app = await setup.app;
  await app.press("add-project");
  await app.waitFor("work");
  await app.type("folder-search", "/missing");
  await app.press("add-folder");
  await app.waitFor("找不到此文件夹，请检查路径。");
  expect(app.value("folder-search")).toBe("/missing");
  await app.clear("folder-search");
  await app.type("folder-search", "/lost");
  await app.press("add-folder");
  await app.waitFor("目录已移动");
  await app.keyboard.press("escape");
  expect(app.shows("greeting")).toBe(true);
  expect(setup.calls).toEqual(["folders ~", "folders /missing", "folders /lost", "inspect /lost"]);
});

test("daily: adding a folder loads only its Codex models and reports a missing CLI", async () => {
  const setup = workspace();
  const app = await setup.app;
  const path = "/sample/项目 A";
  await app.press("add-project");
  await app.waitFor("work");
  await app.paste("folder-search", { text: path });
  await app.press("add-folder");
  await app.waitFor("Codex CLI 未安装");
  expect(app.shows("composer-mascot")).toBe(false);
  expect(app.shows("folder-search")).toBe(false);
  expect(app.shows("id:sidebar >> text:项目 A")).toBe(true);
  expect(app.texts("choose-project")).toEqual(["项目 A"]);
  expect(app.shows("或不使用项目开始")).toBe(true);
  expect(app.shows(path)).toBe(true);
  expect(app.shows("greeting")).toBe(false);
  expect(app.shows("排查模型列表返回 404 的问题")).toBe(false);
  expect(app.shows("transcript")).toBe(false);
  expect(setup.calls).toEqual([
    "folders ~",
    "folders " + path,
    "inspect " + path,
    "validate " + path,
    "models " + path,
  ]);
});

type App = Awaited<ReturnType<typeof open>>;
async function add(app: App, path: string) {
  await app.press("Add project");
  await app.waitFor("work");
  await app.paste("folder-search", { text: path });
  await app.press("add-folder");
  await app.waitFor("project-" + path);
  await app.waitFor("message");
}
async function rename(app: App, title: string) {
  await app.press("Session menu");
  await app.press("重命名会话");
  await app.clear("dialog-input");
  await app.type("dialog-input", title);
  await app.submit("dialog-input");
  await app.waitFor(title);
}

test("daily: toolbar filters apply to both kinds of chat without limiting search", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  const search = app.layout("Search sessions")!;
  const filter = app.layout("筛选会话")!;
  const compose = app.layout("New session")!;
  expect(search.y + search.height / 2).toBe(filter.y + filter.height / 2);
  expect(filter.y).toBe(compose.y);
  expect(filter.x).toBeGreaterThan(search.x);
  expect(compose.x).toBeGreaterThan(filter.x);
  await app.type("message", "独立草稿");
  await add(app, "/project");
  await app.type("message", "项目草稿");
  await app.press("New session");
  await app.press("new-project-/project");
  await rename(app, "无草稿的会话");
  const before = setup.calls.length;
  await app.press("筛选会话");
  await app.press("草稿");
  expect(app.shows("独立草稿")).toBe(true);
  expect(app.shows("项目草稿")).toBe(true);
  expect(app.shows("草稿 · 2")).toBe(true);
  await app.press("筛选会话");
  await app.press("执行中");
  expect(app.shows("执行中 · 0")).toBe(true);
  expect(app.shows("project-no-project")).toBe(false);
  expect(app.shows("project-/project")).toBe(false);
  expect(app.shows("独立草稿")).toBe(false);
  await app.press("Search sessions");
  await app.type("session-search", "独立草稿");
  await app.submit("session-search");
  expect(app.value("message")).toBe("独立草稿");
  expect(app.shows("clear-filter")).toBe(false);
  await app.press("筛选会话");
  await app.press("失败");
  expect(app.shows("clear-filter")).toBe(true);
  expect(app.shows("project-/project")).toBe(false);
  await app.press("clear-filter");
  expect(app.shows("project-/project")).toBe(true);
  expect(app.value("message")).toBe("独立草稿");
  expect(setup.calls.length).toBe(before);
});

test("daily: toolbar actions only expose supported panels and preserve the draft", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await app.drag("resize-right", { x: -60 });
  expect(app.layout("sidebar")?.width).toBe(216);
  expect(app.layout("Settings")?.clipped).toBe(false);
  for (const name of ["切换项目", "执行中的会话", "会话统计", "保存本地记录", "工作区概览"])
    expect(app.shows(name)).toBe(false);
  await app.type("message", "保留草稿");
  await app.press("Settings");
  await app.press("settings-Providers");
  await app.press("provider-expand-codex");
  expect(app.shows("codex-command")).toBe(true);
  await app.press("settings-Shortcuts");
  expect(app.shows("codex-command")).toBe(false);
  expect(app.shows("切换右侧栏")).toBe(true);
  await app.press("settings-Providers");
  expect(app.shows("codex-command")).toBe(true);
  await app.press("Close settings");
  expect(app.value("message")).toBe("保留草稿");
  await app.setViewport(780, 520);
  await app.press("Toggle right sidebar");
  await app.waitFor("inspector-content");
  expect(app.accessibility("Toggle right sidebar")?.selected).toBe(true);
  await app.hover("chat-title");
  expect(app.viewStyle("Toggle right sidebar")?.backgroundColor).toBeFalsy();
  expect(app.layout("Session menu")!.x).toBeLessThan(app.layout("Toggle right sidebar")!.x - 40);
  await app.press("Toggle right sidebar");
  expect(app.shows("right-panel")).toBe(false);
  expect(app.value("message")).toBe("保留草稿");
  expect(setup.commands).toEqual([]);
});

test("daily: project row reveals its shortcut without moving or toggling the project", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await add(app, "/project");
  await app.type("message", "保留原稿");
  await add(app, "/other");
  const row = "project-/project";
  const header = "project-row-/project";
  const shortcut = "在 /project 中新建会话";
  const before = app.layout(row)!;
  const idle = app.viewStyle(header)?.backgroundColor;
  expect(app.viewStyle(shortcut)?.opacity).toBe(0);
  await app.hover(row);
  const highlight = app.viewStyle(header)?.backgroundColor;
  expect(highlight === idle).toBe(false);
  expect(app.viewStyle(shortcut)?.opacity).toBe(1);
  expect(app.layout(row)).toEqual(before);
  expect(app.layout(row)?.width).toBe(app.layout(header)?.width);
  await app.hover(shortcut);
  expect(app.viewStyle(header)?.backgroundColor).toBe(highlight);
  expect(app.viewStyle(shortcut)?.opacity).toBe(1);
  await app.press(shortcut);
  await app.waitFor("id:choose-project >> text:project");
  expect(app.value("message")).toBe("");
  expect(app.shows("保留原稿")).toBe(true);
  await app.hover("message");
  expect(app.viewStyle(shortcut)?.opacity).toBe(0);
  await app.press(row);
  expect(app.shows("保留原稿")).toBe(false);
  await app.hover(row);
  await app.press(shortcut);
  expect(app.shows("保留原稿")).toBe(true);
  expect(app.value("message")).toBe("");
});

test("daily: project row exposes both actions when tabbing to the project name", async () => {
  const app = await workspace(false).app;
  await add(app, "/work");
  await app.hover("message");
  const background = () => app.viewStyle("project-row-/work")?.backgroundColor;
  const idle = background();
  for (let i = 0; i < 24 && background() === idle; i++) await app.keyboard.press("tab");
  expect(background() === idle).toBe(false);
  expect(app.viewStyle("project-menu-/work")?.opacity).toBe(1);
  expect(app.viewStyle("在 /work 中新建会话")?.opacity).toBe(1);
  await app.keyboard.press("enter");
  expect(app.shows("id:projects >> text:新建会话")).toBe(false);
});

test("daily: project row previews all unarchived chats on the right after a pause", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await add(app, "/work");
  await app.type("message", "项目草稿");
  await app.keyboard.press("mod+n");
  await app.waitFor("新建会话");
  await app.press("筛选会话");
  await app.press("草稿");
  const row = "project-/work";
  const card = "project-info-/work";
  const before = setup.calls.slice();
  const bounds = app.layout(row)!;
  await app.hover(row);
  await app.wait(200);
  expect(app.shows(card)).toBe(false);
  await app.hover("message");
  await app.wait(600);
  expect(app.shows(card)).toBe(false);
  await app.hover(row);
  await app.waitFor(card);
  await app.wait(500);
  expect(app.layout(card)!.x).toBeGreaterThanOrEqual(bounds.x + bounds.width);
  expect(app.layout(row)).toEqual(bounds);
  expect(app.shows("id:" + card + " >> text:2 个会话")).toBe(true);
  expect(app.shows("id:" + card + " >> text:/work")).toBe(true);
  await app.hover(card);
  await app.wait(350);
  expect(app.shows(card)).toBe(true);
  await app.hover("message");
  await app.waitFor(card, { state: "gone" });
  await app.hover(row);
  await app.waitFor(card);
  await app.press("项目导航设置");
  expect(app.shows("preference-projectPaths")).toBe(true);
  expect(app.shows(card)).toBe(false);
  await app.keyboard.press("escape");
  expect(app.shows(card)).toBe(false);
  expect(app.shows("项目草稿")).toBe(true);
  expect(setup.calls).toEqual(before);
});

test("daily: project row preview keeps input focus and closes with Escape or the sidebar", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await add(app, "/work");
  await app.type("message", "保留");
  await app.hover("project-/work");
  await app.waitFor("project-info-/work");
  await app.keyboard.press("a");
  expect(app.value("message")).toBe("保留a");
  await app.keyboard.press("escape");
  expect(app.shows("project-info-/work")).toBe(false);
  await app.hover("message");
  await app.hover("project-/work");
  await app.waitFor("project-info-/work");
  await app.keyboard.press("mod+b");
  expect(app.shows("project-info-/work")).toBe(false);
  await app.keyboard.press("mod+b");
  expect(app.shows("project-info-/work")).toBe(false);
  expect(app.value("message")).toBe("保留a");
});

test("daily: project row menu replaces the preview and targets the hovered folder", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await add(app, "/first/work");
  await add(app, "/other/work");
  await app.type("message", "保留原稿");
  const row = "project-/first/work";
  const menu = "project-menu-/first/work";
  const card = "project-info-/first/work";
  const before = setup.calls.slice();
  expect(app.viewStyle(menu)?.opacity).toBe(0);
  await app.hover(row);
  await app.waitFor(card);
  expect(app.viewStyle(menu)?.opacity).toBe(1);
  await app.press(menu);
  await app.wait(600);
  expect(app.shows(card)).toBe(false);
  await app.hover("project-/other/work");
  await app.wait(650);
  expect(app.shows("project-info-/other/work")).toBe(false);
  await app.hover("复制项目路径");
  expect(app.viewStyle(menu)?.opacity).toBe(1);
  await app.press("复制项目路径");
  expect(app.clipboard()).toBe("/first/work");
  expect(app.shows("复制项目路径")).toBe(false);
  await app.hover(row);
  await app.press(menu);
  await app.keyboard.press("escape");
  expect(app.shows("移除项目 /first/work")).toBe(false);
  expect(app.value("message")).toBe("保留原稿");
  expect(setup.calls).toEqual(before);
});

test("daily: new session can start without a project in a narrow window", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await app.setViewport(780, 520);
  await app.type("message", "独立草稿");
  await app.press("New session");
  expect(app.layout("new-no-project")?.clipped).toBe(false);
  expect(app.layout("browse-project")?.clipped).toBe(false);
  await app.submit("project-search");
  expect(app.shows("project-search")).toBe(false);
  expect(app.value("message")).toBe("");
  expect(setup.calls).toEqual([]);
});

test("daily: new session reuses a project's blank from the row, picker and keyboard", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await add(app, "/work");
  const before = setup.calls.slice();
  const blanks = () => app.count("id:sidebar >> text:新建会话");
  await app.hover("project-/work");
  for (let i = 0; i < 5; i++) await app.press("在 /work 中新建会话");
  await app.keyboard.press("mod+n");
  await app.press("New session");
  await app.press("new-project-/work");
  expect(blanks()).toBe(1);
  expect(setup.calls).toEqual(before);
  await app.type("message", "待发送的草稿");
  await app.keyboard.press("mod+n");
  expect(app.value("message")).toBe("");
  await app.press("待发送的草稿");
  expect(app.value("message")).toBe("待发送的草稿");
  await app.keyboard.press("mod+n");
  expect(app.value("message")).toBe("");
  await app.press("筛选会话");
  await app.press("空白会话");
  expect(blanks()).toBe(1);
  await app.press("clear-filter");
  await app.press("待发送的草稿");
  expect(app.value("message")).toBe("待发送的草稿");
});

test("daily: new session only reuses a blank for the requested provider", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await add(app, "/work");
  const provider = () => app.accessibility("model-picker")?.name?.split(" · ")[0];
  async function changeDefault(name: string) {
    await app.press("Settings");
    await app.press("preference-newChat");
    await app.press(name);
    await app.keyboard.press("escape");
  }
  await changeDefault("OpenCode");
  expect(provider()).toBe("Codex");
  await app.keyboard.press("mod+n");
  expect(provider()).toBe("OpenCode");
  await app.type("message", "OpenCode 草稿");
  await app.keyboard.press("mod+n");
  expect(provider()).toBe("OpenCode");
  await changeDefault("Codex");
  await app.keyboard.press("mod+n");
  expect(provider()).toBe("Codex");
  await app.press("筛选会话");
  await app.press("空白会话");
  expect(app.count("id:sidebar >> text:新建会话")).toBe(2);
  expect(setup.commands).toEqual(["codex"]);
});

test("daily: new session picks a new project chat or no project without touching old drafts", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await add(app, "/first/work");
  await app.type("message", "甲原稿");
  await add(app, "/other/work");
  await app.type("message", "乙原稿");
  const before = setup.calls.length;
  await app.press("New session");
  expect(app.shows("new-no-project")).toBe(true);
  await app.keyboard.press("escape");
  expect(app.value("message")).toBe("乙原稿");
  expect(setup.calls.length).toBe(before);
  await app.press("New session");
  await app.type("project-search", "first");
  await app.submit("project-search");
  expect(app.texts("choose-project")).toEqual(["work"]);
  expect(app.shows("composer-project")).toBe(false);
  expect(app.value("message")).toBe("");
  await app.keyboard.press("mod+b");
  await app.press("New session");
  await app.press("new-no-project");
  await app.waitFor("greeting");
  expect(app.value("message")).toBe("");
  await app.keyboard.press("mod+b");
  await app.press("甲原稿");
  expect(app.value("message")).toBe("甲原稿");
  await app.press("乙原稿");
  expect(app.value("message")).toBe("乙原稿");
});

test("daily: duplicate folder names, search and rename preserve each local draft", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  const a = "/first/My Project";
  const b = "/second/My Project";
  await add(app, a);
  await app.type("message", "甲的草稿");
  await rename(app, "测试笔记");
  await add(app, b);
  expect(app.shows(a)).toBe(true);
  expect(app.shows(b)).toBe(true);
  await app.type("message", "乙的草稿");
  await rename(app, "进展");
  await app.press("project-" + a);
  expect(app.shows("测试笔记")).toBe(false);
  const before = setup.calls.length;
  await app.keyboard.press("mod+k");
  await app.type("session-search", "/FIRST");
  await app.submit("session-search");
  expect(app.shows("session-search")).toBe(false);
  expect(app.value("message")).toBe("甲的草稿");
  await app.press("Search sessions");
  await app.type("session-search", "没有此会话");
  await app.submit("session-search");
  expect(app.shows("没有匹配的会话")).toBe(true);
  await app.clear("session-search");
  await app.type("session-search", "my project");
  await app.keyboard.press("down");
  await app.submit("session-search");
  expect(app.value("message")).toBe("甲的草稿");
  await app.keyboard.press("mod+k");
  await app.type("session-search", "进展");
  await app.submit("session-search");
  expect(app.value("message")).toBe("乙的草稿");
  expect(setup.calls.length).toBe(before);
  await app.press("project-" + a);
  await add(app, a);
  expect(app.shows("测试笔记")).toBe(true);
  expect(app.value("message")).toBe("甲的草稿");
  expect(setup.commands).toEqual(["codex", "codex"]);
  await app.keyboard.press("mod+n");
  expect(app.value("message")).toBe("");
  await app.type("message", "同目录新稿");
  await app.press("测试笔记");
  expect(app.value("message")).toBe("甲的草稿");
  await app.press("同目录新稿");
  expect(app.value("message")).toBe("同目录新稿");
});

test("daily: switching projects and finding untitled drafts never rebinds or starts a CLI", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await add(app, "/first/work");
  await app.type("message", "甲的草稿");
  await add(app, "/other/work");
  await app.type("message", "乙的草稿");
  expect(app.shows("甲的草稿")).toBe(true);
  expect(app.shows("id:sidebar >> text:草稿")).toBe(false);
  const before = setup.calls.length;
  await app.press("choose-project");
  await app.type("project-search", "first");
  await app.submit("project-search");
  expect(app.value("message")).toBe("甲的草稿");
  expect(app.texts("choose-project")).toEqual(["work"]);
  expect(app.shows("composer-project")).toBe(false);
  await app.press("choose-project");
  await app.press("jump-project-/other/work");
  expect(app.value("message")).toBe("乙的草稿");
  await app.keyboard.press("mod+k");
  await app.type("session-search", "甲的");
  await app.submit("session-search");
  expect(app.value("message")).toBe("甲的草稿");
  expect(setup.calls.length).toBe(before);
  await app.press("New session");
  await app.submit("project-search");
  expect(app.value("message")).toBe("");
  expect(app.texts("choose-project")).toEqual(["work"]);
  await app.press("乙的草稿");
  expect(app.value("message")).toBe("乙的草稿");
});

test("daily settings: search across pages, keep device preferences on restart and reset just one page", async () => {
  const setup = workspace();
  const app = await setup.app;
  await app.type("message", "保留草稿");
  await app.keyboard.press("mod+,");
  expect(app.shows("preference-timestamps")).toBe(false);
  expect(app.shows("preference-runningFirst")).toBe(true);
  expect(app.shows("codex-command")).toBe(false);
  await app.press("preference-runningFirst");
  await app.type("settings-search", "字号");
  expect(app.shows("preference-runningFirst")).toBe(false);
  expect(app.shows("reset-settings")).toBe(false);
  await app.clear("preference-textSize");
  await app.type("preference-textSize", "17");
  await app.submit("preference-textSize");
  await app.keyboard.press("escape");
  expect(app.value("settings-search")).toBe("");
  await app.press("settings-Appearance");
  await app.press("preference-fullWidth");
  await app.keyboard.press("escape");
  const full = app.layout("composer")!;
  expect(full.x + full.width).toBe(app.layout("workspace-card")!.x - 32);
  await app.press("workspace-card-toggle");
  expect(app.layout("composer")?.width).toBeGreaterThan(900);
  expect(app.value("message")).toBe("保留草稿");
  expect(setup.commands).toEqual([]);
  const again = await workspace(true, undefined, false, "", { storage: app.storage() }).app;
  await again.waitFor("message");
  expect(again.layout("composer")?.width).toBe(full.width);
  await again.press("workspace-card-toggle");
  expect(again.layout("composer")?.width).toBeGreaterThan(900);
  await again.press("Settings");
  await again.press("settings-Appearance");
  expect(again.value("preference-textSize")).toBe("17");
  await again.press("reset-settings");
  expect(again.value("preference-textSize")).toBe("15");
  await again.press("settings-General");
  expect(again.accessibility("preference-runningFirst")?.checked).toBe("true");
  await again.keyboard.press("escape");
  expect(again.layout("composer")?.width).toBe(736);
});

test("daily settings: ignore unknown or invalid preferences without blocking valid ones", async () => {
  const storage = {
    "kavo.device.v1": JSON.stringify({ wideChat: true, textSize: "giant", commandEnter: "false", unknown: 3 }),
  };
  const app = await workspace(true, undefined, false, "", { storage }).app;
  await app.waitFor("message");
  await app.setViewport(1680, 949);
  expect(app.layout("composer")?.width).toBe(960);
  await app.press("Settings");
  await app.press("settings-Appearance");
  expect(app.value("preference-textSize")).toBe("15");
  await app.press("settings-Chat");
  expect(app.accessibility("preference-commandEnter")?.checked).toBe("false");
});

test("daily settings: project preferences reorder the sidebar and open changes for projects only", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await add(app, "/alpha");
  await add(app, "/beta");
  const y = (path: string) => app.layout("project-" + path)!.y;
  expect(y("/beta")).toBeLessThan(y("/alpha"));
  await app.press("Settings");
  await app.press("preference-projectOrder");
  await app.press("项目名称");
  await app.press("settings-Projects");
  await app.press("preference-changesFirst");
  await app.press("preference-showBranch");
  await app.keyboard.press("escape");
  expect(y("/alpha")).toBeLessThan(y("/beta"));
  await app.press("Toggle right sidebar");
  await app.waitFor("change-docs/说明.md");
  expect(app.count("text:feature/new")).toBe(1);
  await app.keyboard.press("mod+alt+n");
  await app.waitFor("file-api.ts");
  expect(setup.calls.filter((item) => item.startsWith("changes "))).toEqual(["changes /beta"]);
});

test("daily settings: Esc dismisses the open menu and CLI paths can contain slash", async () => {
  const app = await workspace().app;
  await app.press("Settings");
  await app.press("preference-projectOrder");
  await app.keyboard.press("escape");
  expect(app.shows("settings-search")).toBe(true);
  await app.press("settings-Providers");
  await app.press("provider-expand-codex");
  await app.clear("codex-command");
  await app.keyboard.press("/");
  await app.keyboard.press("x");
  expect(app.value("codex-command")).toBe("/x");
  await app.press("settings-Chat");
  await app.press("settings-Providers");
  expect(app.value("codex-command")).toBe("/x");
  await app.keyboard.press("escape");
});

test("daily settings: send shortcut follows chat preference and keeps Enter available for newlines", async () => {
  const setup = workspace();
  const app = await setup.app;
  await app.press("Settings");
  await app.press("settings-Chat");
  await app.press("preference-commandEnter");
  await app.keyboard.press("escape");
  await app.type("message", "稍后发送");
  await app.keyboard.press("mod+shift+enter");
  await app.waitFor("queue-paused");
  expect(app.value("message")).toBe("");
  expect(setup.commands).toEqual([]);
  await app.press("queue-remove");
  await app.type("message", "第一行");
  await app.keyboard.press("enter");
  await app.keyboard.press("x");
  expect(app.value("message")).toBe("第一行\nx");
  expect(setup.commands).toEqual([]);
  await app.keyboard.press("mod+enter");
  await app.waitFor("Codex CLI 未安装");
  expect(setup.commands).toEqual(["codex"]);
});

test("daily: setting a CLI is explicit and never launches it on apply or cancel", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await app.press("Settings");
  await app.press("settings-Providers");
  await app.press("provider-expand-codex");
  await app.clear("codex-command");
  await app.type("codex-command", "/path with space/codex");
  expect(app.accessibility("provider-refresh")?.disabled).toBe(true);
  await app.press("Cancel");
  await app.keyboard.press("mod+,");
  await app.press("settings-Providers");
  await app.press("provider-expand-codex");
  expect(app.value("codex-command")).toBe("codex");
  await app.clear("codex-command");
  await app.type("codex-command", "/path with space/codex");
  await app.press("confirm");
  expect(setup.calls).toEqual([]);
  await add(app, "/project");
  expect(setup.commands).toEqual(["/path with space/codex"]);
  await app.type("message", "draft");
  await app.keyboard.press("mod+,");
  await app.keyboard.press("escape");
  await app.keyboard.press("x");
  expect(app.value("message")).toBe("draftx");
});

test("daily providers: local path checks, single expansion and search never run a CLI", async () => {
  const paths: string[] = [];
  let installed = false;
  const setup = workspace(false, undefined, false, "", {
    native: {
      "CodexModels.source": (command: string) => {
        paths.push(command);
        return "/my tools/codex";
      },
      "OpenCodeModels.source": (command: string) => {
        paths.push(command);
        if (!installed) throw new Error("missing");
        return "/tools/opencode";
      },
      "ClaudeModels.source": (command: string) => { paths.push(command); return "/tools/claude"; },
      "AgentModels.source": (_: string, command: string) => { paths.push(command); return "/tools/" + command; },
    },
  });
  const app = await setup.app;
  await app.press("Settings");
  expect(paths).toEqual([]);
  await app.press("settings-Providers");
  await app.waitFor("/my tools/codex");
  expect(paths).toEqual(["codex", "opencode", "claude", "glm-acp-agent", "kimi", "agy", "kavo-grok", "pi"]);
  expect(app.shows("未找到 opencode")).toBe(true);
  expect(app.shows("codex-command")).toBe(false);
  expect(app.layout("provider-expand-pi")?.clipped).toBe(false);
  installed = true;
  await app.press("refresh-providers");
  await app.waitFor("/tools/opencode");
  expect(paths.length).toBe(16);
  await app.press("provider-expand-codex");
  await app.clear("codex-command");
  await app.type("codex-command", "/path with space/codex");
  await app.press("provider-expand-opencode");
  expect(app.shows("codex-command")).toBe(false);
  expect(app.shows("opencode-command")).toBe(true);
  await app.type("settings-search", "codex");
  expect(app.shows("provider-expand-opencode")).toBe(false);
  await app.press("provider-expand-codex");
  expect(app.value("codex-command")).toBe("/path with space/codex");
  await app.press("Cancel");
  expect(paths.includes("/path with space/codex")).toBe(false);
  expect(setup.commands).toEqual([]);
});

test("daily providers: disabling filters defaults and shortcuts without redirecting an existing draft", async () => {
  const setup = workspace(false, catalog, false, catalog(), {
    storage: { "kavo.device.v1": JSON.stringify({ newChat: "codex" }) },
  });
  const app = await setup.app;
  await app.waitFor("Pro");
  await app.type("message", "原稿");
  await app.press("Settings");
  await app.press("settings-Providers");
  await app.press("provider-enabled-codex");
  await app.press("provider-enabled-claude");
  await app.press("settings-General");
  await app.press("preference-newChat");
  expect(app.shows("Codex")).toBe(false);
  await app.keyboard.press("escape");
  await app.keyboard.press("escape");
  expect(app.value("message")).toBe("原稿");
  expect(app.accessibility("model-picker")?.name).toBe("Codex · Pro · Low");
  await app.press("model-picker");
  expect(app.shows("codex-filter")).toBe(true);
  expect(app.shows("claude-filter")).toBe(false);
  await app.keyboard.press("alt+c");
  expect(app.accessibility("codex-filter")?.selected).toBe(true);
  await app.keyboard.press("escape");
  await app.keyboard.press("mod+alt+n");
  await app.waitUntil(() => app.accessibility("model-picker")?.name === "OpenCode · 选择模型");
  await app.press("model-picker");
  expect(app.shows("codex-filter")).toBe(false);
  await app.keyboard.press("alt+left");
  expect(app.accessibility("opencode-filter")?.selected).toBe(true);
  expect(setup.commands).toEqual([]);
  const again = await workspace(false, undefined, false, "", { storage: app.storage() }).app;
  await again.waitFor("message");
  expect(again.accessibility("model-picker")?.name).toBe("OpenCode · 选择模型");
  await again.press("Settings");
  await again.press("settings-Providers");
  expect(again.accessibility("provider-enabled-codex")?.checked).toBe("false");
  await again.press("provider-enabled-codex");
  expect(again.accessibility("provider-enabled-codex")?.checked).toBe("true");
});

test("daily providers: keep one enabled provider and recover malformed preferences", async () => {
  expect(sanitizePreferences({ disabledProviders: harnesses }).disabledProviders).toEqual([]);
  const disabledProviders = [...harnesses.slice(1), "pi", null, "unknown"];
  const saved = { disabledProviders, newChat: "claude" };
  const prefs = sanitizePreferences(saved);
  expect(prefs.disabledProviders).toEqual(harnesses.slice(1));
  expect(prefs.newChat).toBe("last");
  const app = await workspace(false, undefined, false, "", {
    storage: { "kavo.device.v1": JSON.stringify(saved) },
  }).app;
  await app.press("Settings");
  await app.press("settings-Providers");
  expect(app.accessibility("provider-enabled-codex")?.disabled).toBe(true);
  await app.press("provider-enabled-claude");
  expect(app.accessibility("provider-enabled-codex")?.disabled).toBe(false);
  await app.press("provider-enabled-codex");
  expect(app.accessibility("provider-enabled-claude")?.disabled).toBe(true);
  await app.press("Close settings");
  await app.keyboard.press("mod+alt+n");
  await app.waitUntil(() => app.accessibility("model-picker")?.name === "Claude Code");
});

test("daily providers: first run guides one explicit refresh and preserves drafts across login recovery", async () => {
  let attempt = 0;
  const setup = workspace(false, (_path, refresh) => {
    expect(refresh).toBe(true);
    if (!attempt++) throw new Error("model/list: authentication required");
    if (attempt === 2) return JSON.stringify({ cli: "/my tools/codex", version: null, options: [] });
    return JSON.stringify({ cli: "/my tools/codex", version: "0.181.0", options: [pro] });
  });
  const app = await setup.app;
  await app.waitFor("message");
  await app.type("message", "保留输入");
  expect(app.shows("setup-provider")).toBe(true);
  await app.press("setup-provider");
  expect(app.shows("provider-refresh")).toBe(true);
  expect(app.shows("未检测 · 已验证 0.180.0 · 登录未核实")).toBe(true);
  expect(setup.commands).toEqual([]);
  await app.press("provider-refresh");
  await app.waitFor("认证失败。请在终端运行 codex login，完成登录后重新检测。");
  await app.keyboard.press("escape");
  expect(app.value("message")).toBe("保留输入");
  expect(app.shows("认证失败。请在终端运行 codex login，完成登录后重新检测。")).toBe(true);
  expect(app.shows("setup-provider")).toBe(false);
  await app.press("provider-settings");
  await app.press("provider-refresh");
  await app.waitFor("未识别版本 · 已验证 0.180.0 · 登录未核实");
  expect(app.shows("Codex 暂无可用模型")).toBe(true);
  expect(app.accessibility("codex-catalog")?.disabled).toBe(true);
  await app.press("provider-refresh");
  await app.waitFor("检测到 0.181.0，已验证 0.180.0 · 登录未核实");
  expect(app.shows("本次检测 · /my tools/codex")).toBe(true);
  await app.press("codex-details");
  expect(app.shows("支持只读、逐次确认、自动编辑和完全访问。")).toBe(true);
  await app.keyboard.press("escape");
  expect(app.shows("setup-provider")).toBe(false);
  expect(app.value("message")).toBe("保留输入");
  expect(app.accessibility("model-picker")?.name).toBe("Codex · Pro · Low");
  await app.press("Settings");
  await app.press("settings-Providers");
  await app.press("provider-expand-codex");
  expect(app.shows("本次检测 · /my tools/codex")).toBe(true);
  await app.clear("codex-command");
  await app.type("codex-command", "/new/codex");
  expect(app.shows("本次检测 · /my tools/codex")).toBe(false);
  await app.press("confirm");
  await app.waitFor("setup-provider");
  await app.press("setup-provider");
  expect(app.shows("本次检测 · /my tools/codex")).toBe(false);
  expect(setup.commands).toEqual(["codex", "codex", "codex"]);
});

test("daily providers: cached models are not a live version or login check", async () => {
  const setup = workspace(false, catalog, false, catalog());
  const app = await setup.app;
  await app.waitFor("Pro");
  expect(app.shows("setup-provider")).toBe(false);
  await app.press("Settings");
  await app.press("settings-Providers");
  await app.press("provider-expand-codex");
  expect(app.shows("缓存列表 · 已验证 0.180.0 · 登录未核实")).toBe(true);
  await app.press("provider-expand-claude");
  await app.press("claude-details");
  expect(app.shows("仅支持只读和逐次确认。")).toBe(true);
  expect(setup.commands).toEqual([]);
});

test("daily providers: choose OpenCode directly from setup without probing the default CLI", async () => {
  const queries: string[] = [];
  const app = await open("../App.tsx", {
    platform: "macos", width: 1080, height: 790, clock: {},
    modules: {
      "kavo-native": {
        "LocalStore.load": () => JSON.stringify({ snapshot: null, receipts: [] }),
        "LocalStore.save": () => {},
        "Projects.standalone": () => ({ path: "/example", identity: "solo:1:2" }),
        "Projects.validate": () => {},
        "CodexModels.cached": () => "",
        "CodexModels.list": () => { queries.push("codex"); return "[]"; },
        "OpenCodeModels.list": () => {
          queries.push("opencode");
          return JSON.stringify({ cli: "/tools/opencode", version: "1.19.6", options: [basic] });
        },
      },
    },
  });
  await app.waitFor("message");
  await app.type("message", "保留草稿");
  await app.press("setup-provider");
  await app.press("provider-expand-opencode");
  await app.press("opencode-refresh");
  await app.waitFor("检测到已验证版本 1.19.6 · 登录未核实");
  await app.press("opencode-catalog");
  await app.press("provider-expand-codex");
  await app.clear("codex-command");
  await app.type("codex-command", "/tools/codex");
  await app.press("provider-expand-opencode");
  expect(app.shows("settings-favorite-opencode-basic")).toBe(true);
  expect(app.shows("settings-select-opencode-basic")).toBe(false);
  await app.press("provider-expand-codex");
  await app.clear("codex-command");
  await app.type("codex-command", "codex");
  await app.press("provider-expand-opencode");
  await app.press("settings-select-opencode-basic");
  expect(app.shows("settings-dialog")).toBe(false);
  expect(app.value("message")).toBe("保留草稿");
  expect(app.accessibility("model-picker")?.name).toBe("OpenCode · Basic");
  expect(queries).toEqual(["opencode"]);
});

test("daily providers: an explicitly refreshed CLI reports its version and only its bound replies", async () => {
  const folder = decodeURIComponent(new URL(".", import.meta.url).pathname.slice(0, -1));
  const app = await open("../App.tsx", { platform: "macos", width: 1120, height: 790 });
  await app.waitFor("Settings");
  await app.press("Settings");
  await app.press("settings-Providers");
  await app.press("provider-expand-codex");
  await app.clear("codex-command");
  await app.paste("codex-command", { text: folder + "/app-server.sh" });
  await app.press("confirm");
  await app.press("new-standalone");
  await app.waitFor("message");
  await app.press("Settings");
  await app.press("settings-Providers");
  await app.press("provider-expand-codex");
  await app.press("provider-refresh");
  await app.waitFor("检测到已验证版本 0.180.0 · 登录未核实");
  await app.keyboard.press("escape");
  await app.type("message", "expect-low");
  await app.press("send");
  await app.waitFor("final3");
  await app.waitFor("send");
  await app.press("Settings");
  await app.press("settings-Providers");
  await app.press("provider-expand-opencode");
  await app.press("opencode-details");
  expect(app.shows("此会话上次收到回复 · other-folder")).toBe(false);
  await app.press("provider-expand-codex");
  await app.press("codex-details");
  expect(app.shows("此会话上次收到回复 · other-folder")).toBe(true);
});

test("daily providers: expanded controls stay in view at minimum window size", async () => {
  const app = await workspace().app;
  await app.setViewport(780, 520);
  await app.keyboard.press("mod+,");
  await app.press("settings-Providers");
  for (const provider of ["opencode", "grok", "pi"]) {
    await app.press("provider-expand-" + provider);
    await app.wait(60);
    const panel = app.layout("settings-content")!;
    const button = app.layout(provider + "-details")!;
    expect(button.y + button.height <= panel.y + panel.height).toBe(true);
    expect(app.layout(provider + "-command")!.y >= panel.y).toBe(true);
    expect(app.shows("confirm")).toBe(false);
    if (provider === "grok") {
      await app.press("Grok CLI");
      await app.wait(350);
      expect(app.value("grok-command")).toBe("grok");
      const footer = app.layout("settings-content")!;
      const details = app.layout("grok-details")!;
      expect(details.y + details.height <= footer.y + footer.height).toBe(true);
      await app.press("Grok Build SDK");
      expect(app.value("grok-command")).toBe("kavo-grok");
    }
  }
});

test("daily providers: settings keep CLI paths and refresh failures separate in a narrow window", async () => {
  const calls: string[] = [];
  let attempt = 0;
  const app = await open("../App.tsx", {
    platform: "macos",
    width: 780,
    height: 520,
    clock: {},
    modules: {
      "kavo-native": {
        "LocalStore.load": () => JSON.stringify({ snapshot: null, receipts: [] }),
        "LocalStore.save": () => {},
        "LocalStore.select": () => {},
        "Projects.standalone": () => ({ path: "/example", identity: "solo:1:2" }),
        "Projects.validate": () => {},
        "CodexModels.cached": () => "",
        "CodexModels.list": (_: string, command: string) => {
          calls.push(command);
          return catalog();
        },
        "OpenCodeModels.list": (_: string, command: string, _id: string, _binding: string, refresh: boolean) => {
          calls.push(command + (refresh ? " refresh" : ""));
          if (!attempt++) throw new Error("找不到 OpenCode，请在设置的提供商中指定 CLI 绝对路径。");
          if (attempt === 2) throw new Error("OpenCode 登录不可用，请在原 CLI 完成认证后重试。");
          return JSON.stringify([basic]);
        },
      },
    },
  });
  await app.waitFor("message");
  await app.type("message", "保留原稿");
  await app.keyboard.press("mod+,");
  await app.press("settings-Providers");
  await app.press("provider-expand-opencode");
  await app.waitFor("opencode-command");
  expect(app.shows("provider-logo-codex")).toBe(true);
  expect(app.shows("provider-logo-opencode")).toBe(true);
  expect(app.value("opencode-command")).toBe("opencode");
  expect(app.layout("opencode-refresh")?.clipped).toBe(false);
  expect(app.shows("confirm")).toBe(false);
  const search = app.layout("settings-search")!;
  expect(search.y).toBeGreaterThan(38);
  const close = app.layout("Close settings")!;
  expect(Math.abs(search.y + search.height / 2 - close.y - close.height / 2)).toBeLessThan(2);
  expect(calls).toEqual([]);
  await app.press("opencode-refresh");
  await app.waitFor("找不到 OpenCode，请在设置的提供商中指定 CLI 绝对路径。");
  await app.clear("opencode-command");
  await app.paste("opencode-command", { text: "/my tools/opencode" });
  expect(app.layout("confirm")?.clipped).toBe(false);
  const applyY = app.layout("confirm")!.y;
  expect(app.accessibility("opencode-refresh")?.disabled).toBe(true);
  await app.press("provider-expand-codex");
  expect(app.accessibility("provider-refresh")?.disabled).toBe(false);
  await app.press("confirm");
  expect(calls).toEqual(["opencode refresh"]);
  await app.keyboard.press("mod+,");
  await app.press("settings-Providers");
  await app.press("provider-expand-opencode");
  expect(app.value("opencode-command")).toBe("/my tools/opencode");
  await app.press("provider-expand-codex");
  expect(app.value("codex-command")).toBe("codex");
  await app.press("provider-expand-opencode");
  await app.press("opencode-refresh");
  await app.waitFor("OpenCode 登录不可用，请在原 CLI 完成认证后重试。");
  expect(app.shows("重新检测")).toBe(true);
  await app.press("provider-expand-codex");
  await app.press("provider-refresh");
  await app.waitFor("已更新 · 2 个模型");
  await app.press("provider-expand-opencode");
  expect(app.shows("OpenCode 登录不可用，请在原 CLI 完成认证后重试。")).toBe(true);
  expect(app.layout("opencode-command")?.clipped).toBe(false);
  await app.press("opencode-refresh");
  await app.waitFor("已更新 · 1 个模型");
  await app.press("provider-expand-codex");
  expect(app.shows("已更新 · 2 个模型")).toBe(true);
  await app.press("provider-expand-opencode");
  await app.clear("opencode-command");
  await app.type("opencode-command", "cancelled");
  expect(app.layout("confirm")?.clipped).toBe(false);
  expect(app.layout("confirm")!.y).toBe(applyY);
  await app.press("Cancel");
  await app.keyboard.press("mod+,");
  await app.press("settings-Providers");
  await app.press("provider-expand-opencode");
  expect(app.value("opencode-command")).toBe("/my tools/opencode");
  await app.keyboard.press("escape");
  expect(app.value("message")).toBe("保留原稿");
  expect(app.accessibility("model-picker")?.name).toBe("Codex · Pro · Low");
  expect(calls).toEqual(["opencode refresh", "/my tools/opencode refresh", "codex", "/my tools/opencode refresh"]);
});

test("daily: both dividers and the narrow drawer preserve the focused draft", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await add(app, "/project");
  await app.type("message", "text");
  await app.hover("resize-right");
  expect(app.viewStyle("resize-right")!.backgroundColor).toBeFalsy();
  await app.drag("resize-right", { x: 36 });
  expect(app.layout("sidebar")?.width).toBe(290);
  await app.press("Toggle right sidebar");
  await app.press("Session menu");
  await app.keyboard.press("escape");
  expect(app.shows("重命名会话")).toBe(false);
  await app.hover("resize-left");
  expect(app.viewStyle("resize-left")!.backgroundColor).toBeFalsy();
  await app.drag("resize-left", { x: -62 });
  expect(app.layout("right-panel")?.width).toBe(406);
  await app.setViewport(800, 600);
  expect(app.shows("sidebar")).toBe(false);
  expect(app.layout("conversation")?.width).toBeGreaterThanOrEqual(474);
  expect(app.layout("message")?.clipped).toBe(false);
  await app.keyboard.press("mod+b");
  expect(app.shows("sidebar")).toBe(true);
  expect(app.shows("right-panel")).toBe(false);
  expect(app.layout("conversation")?.width).toBeGreaterThanOrEqual(474);
  await app.keyboard.press("escape");
  expect(app.shows("sidebar")).toBe(false);
  expect(app.shows("right-panel")).toBe(false);
  await app.keyboard.press("mod+alt+b");
  expect(app.shows("right-panel")).toBe(true);
  await app.setViewport(1512, 949);
  expect(app.layout("sidebar")?.width).toBe(290);
  expect(app.layout("right-panel")?.width).toBe(406);
  await app.keyboard.press("mod+alt+b");
  await app.keyboard.press("mod+b");
  expect(app.shows("sidebar")).toBe(false);
  expect(app.shows("right-panel")).toBe(false);
  await app.keyboard.press("x");
  expect(app.value("message")).toBe("textx");
  expect(setup.commands.length).toBe(1);
});

test("daily: narrow file preview highlights source and can render Markdown without reading again", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  const path = "docs/说明.md";
  const markdown = "# Changelog\n\n- 使用 `bun run check` 验证。\n[说明](guide.md)\n" + "长行".repeat(50);
  setup.files.set(path, markdown);
  setup.files.set("api.ts", 'const title = "Kavo";');
  await add(app, "/work");
  await app.setViewport(800, 600);
  await app.press("Toggle right sidebar");
  await app.press("file-docs");
  await app.press("file-" + path);
  await app.waitFor("file-preview");
  expect(app.layout("file-preview")?.clipped).toBe(false);
  const color = (token: string) => app.spanStyle("id:file-source >> text:" + token).color;
  await app.waitUntil(() => color("# Changelog") !== color("使用"));
  expect(color("bun run check") === color("使用")).toBe(false);
  expect(color("guide.md") === color("使用")).toBe(false);
  expect(app.value("file-source")).toBe(markdown);
  await app.press("预览 Markdown");
  await app.waitFor("text:Changelog");
  expect(app.layout("file-markdown")!.width).toBeLessThan(app.layout("file-preview")!.width);
  expect(app.shows("file-source")).toBe(false);
  expect(app.shows("text:# Changelog")).toBe(false);
  await app.press("查看 Markdown 源码");
  expect(app.value("file-source")).toBe(markdown);
  expect(setup.calls.filter((s) => s.startsWith("read "))).toEqual(["read /work/" + path]);
  await app.press("Back");
  await app.press("file-api.ts");
  await app.waitFor("file-preview");
  expect(app.shows("预览 Markdown")).toBe(false);
  expect(app.shows("查看 Markdown 源码")).toBe(false);
  await app.waitUntil(() => color("const") !== color('"Kavo"'));
  await expect(app.type("file-source", "x")).rejects.toThrow("not editable");
  expect(app.value("file-source")).toBe(setup.files.get("api.ts"));
});

test("daily: refreshing the same file keeps its content until a result arrives", async () => {
  const app = await workspace(false, undefined, false, "", { entry: "./InspectorMotion.tsx" }).app;
  await app.waitFor("file-api.ts");
  await app.press("file-api.ts");
  await app.wait(150);
  expect(app.shows("api.ts-1")).toBe(true);
  const y = app.layout("file-preview")!.y;
  await app.press("Refresh");
  expect(app.shows("刷新中")).toBe(true);
  expect(app.layout("file-preview")?.y).toBe(y);
  expect(app.shows("api.ts-1")).toBe(true);
  await app.wait(150);
  expect(app.shows("api.ts-2")).toBe(true);
  await app.press("Refresh");
  await app.press("Back");
  await app.press("file-app.ts");
  expect(app.shows("api.ts-2")).toBe(false);
  await app.wait(600);
  expect(app.shows("app.ts-4")).toBe(true);
  expect(app.shows("api.ts-3")).toBe(false);
  await app.press("Refresh");
  await app.wait(150);
  expect(app.shows("文件已删除")).toBe(true);
  expect(app.shows("app.ts-4")).toBe(false);
});

test("daily: file rows fill the panel and folders expand in place", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await add(app, "/work");
  await app.press("Toggle right sidebar");
  await app.waitFor("file-docs");
  const lists = () => setup.calls.filter((s) => s.startsWith("entries "));
  expect(lists()).toEqual(["entries /work/"]);
  for (const width of [1512, 800]) {
    await app.setViewport(width, width === 800 ? 600 : 949);
    const panel = app.layout("inspector-content")!;
    const row = app.layout("file-docs")!;
    expect(row.width).toBeGreaterThanOrEqual(panel.width - 24);
    expect(app.layout("text:docs")!.x).toBe(app.layout("text:api.ts")!.x);
  }
  const docs = app.layout("file-docs")!;
  await app.press("file-docs", { position: { x: docs.width - 5, y: docs.height / 2 } });
  await app.waitFor("file-docs/说明.md");
  expect(app.accessibility("role:treeitem[docs]")?.expanded).toBe(true);
  expect(lists()).toEqual(["entries /work/", "entries /work/docs"]);
  expect(app.shows("Back")).toBe(false);
  expect(app.layout("text:说明.md")!.x).toBeGreaterThan(app.layout("text:docs")!.x);
  expect(app.layout("file-docs/说明.md")!.y).toBeLessThan(app.layout("file-read me.md")!.y);
  await app.press("file-docs/说明.md");
  await app.waitFor("文档内容 · /work");
  await app.press("Back");
  await app.waitFor("file-docs/说明.md");
  await app.press("file-docs");
  expect(app.shows("file-docs/说明.md")).toBe(false);
  expect(app.accessibility("role:treeitem[docs]")?.expanded).toBe(false);
  expect(app.shows("file-api.ts")).toBe(true);
});

test("daily: keyboard file preview returns to the selected row in a long folder", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  const last = "文件列表中名称很长需要看清最后一段的中文文件名-使用说明.md";
  setup.folders.set("docs", () => [
    ...Array.from({ length: 60 }, (_, i) => ({ name: i + ".md", directory: false })),
    { name: last, directory: false },
  ]);
  await add(app, "/work");
  await app.setViewport(800, 600);
  await app.press("Toggle right sidebar");
  await app.press("file-docs");
  await app.keyboard.press("end");
  for (let i = 0; i < 3; i++) await app.keyboard.press("up");
  const id = "file-docs/" + last;
  expect(app.layout(id)?.clipped).toBe(false);
  expect(setup.calls.some((s) => s.startsWith("read "))).toBe(false);
  await app.keyboard.press("enter");
  await app.waitFor("file-preview");
  expect(setup.calls.filter((s) => s.startsWith("read "))).toEqual(["read /work/docs/" + last]);
  await app.press("Back");
  await app.waitUntil(() => app.layout(id)?.clipped === false);
  expect(app.accessibility("role:treeitem[" + last + "]")?.selected).toBe(true);
});

test("daily: refreshing expanded folders removes stale children without hiding siblings", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  setup.folders.set("", () => ["docs", "tests"].map((name) => ({ name, directory: true })));
  setup.folders.set("tests", () => [{ name: "说明.md", directory: false }]);
  await add(app, "/work");
  await app.press("Toggle right sidebar");
  await app.press("file-docs");
  await app.press("file-tests");
  expect(app.count("text:说明.md")).toBe(2);
  setup.folders.set("docs", () => { throw new Error("无法读取目录"); });
  await app.press("Refresh");
  await app.waitFor("无法读取目录");
  expect(app.shows("file-docs/说明.md")).toBe(false);
  expect(app.shows("file-tests/说明.md")).toBe(true);
  setup.folders.set("docs", () => []);
  await app.press("Refresh");
  await app.waitFor("空文件夹");
  expect(app.shows("无法读取目录")).toBe(false);
  setup.folders.set("", () => [{ name: "tests", directory: true }]);
  setup.calls.length = 0;
  await app.press("Refresh");
  expect(app.shows("file-docs")).toBe(false);
  expect(setup.calls).toEqual(["entries /work/", "entries /work/tests"]);
  await app.press("file-tests/说明.md");
  expect(setup.calls.at(-1)).toBe("read /work/tests/说明.md");
});

test("daily: the inspector reads the selected project only and distinguishes deleted files", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await add(app, "/work");
  await rename(app, "文档");
  await add(app, "/other");
  await app.press("Toggle right sidebar");
  for (const id of ["Files", "Changes", "Refresh", "Close panel"]) {
    const item = app.layout(id)!;
    expect(item.y + item.height / 2).toBe(30);
  }
  const tab = app.layout("Files")!;
  expect(tab.y - app.layout("right-panel")!.y - 1).toBe(8);
  expect(app.layout("inspector-content")!.y - 1 - tab.y - tab.height).toBe(8);
  expect(app.layout("file-docs")!.y).toBe(app.layout("Search sessions")!.y);
  await app.press("file-docs");
  await app.press("file-docs/说明.md");
  expect(app.shows("文档内容 · /other")).toBe(true);
  await app.press("Close panel");
  await app.press("Toggle right sidebar");
  expect(app.shows("文档内容 · /other")).toBe(true);
  await app.press("文档");
  expect(app.shows("文档内容 · /other")).toBe(false);
  await app.press("Changes");
  expect(app.shows("feature/new")).toBe(true);
  expect(app.shows("id:change-docs/说明.md >> text:说明.md")).toBe(true);
  expect(app.shows("id:change-tests/说明.md >> text:说明.md")).toBe(true);
  expect(app.shows("id:change-新目录/foo.txt >> text:foo.txt")).toBe(true);
  await app.press("change-docs/说明.md");
  await app.waitFor("git-diff");
  expect(app.layout("git-diff")!.height).toBeGreaterThan(100);
  await app.press("并排对比");
  await app.press("完整上下文");
  await app.press("下一个文件");
  await app.waitFor("未跟踪");
  await app.press("Back");
  await app.press("change-removed.txt");
  await app.waitFor("git-diff");
  expect(app.shows("file-preview")).toBe(false);
  await app.press("Back");
  await app.press("staged-docs/说明.md");
  await app.waitFor("git-diff");
  await app.press("放大差异");
  await app.waitFor("退出大图");
  await app.press("完整上下文");
  await app.waitFor("git-diff");
  expect(app.shows("退出大图")).toBe(true);
  await app.press("退出大图");
  expect(setup.calls.filter((s) => s.startsWith("read "))).toEqual(["read /other/docs/说明.md"]);
  expect(setup.calls.filter((s) => s.startsWith("patch "))).toEqual([
    "patch /work/docs/说明.md false false",
    "patch /work/docs/说明.md false true",
    "patch /work/新目录/foo.txt false false",
    "patch /work/removed.txt false false",
    "patch /work/docs/说明.md true false",
    "patch /work/docs/说明.md true true",
  ]);
});

test("daily: search arrows reveal only rows outside the viewport", async () => {
  const app = await workspace(false).app;
  await add(app, "/project");
  for (let i = 0; i < 10; i++) {
    if (i) await app.keyboard.press("mod+n");
    await rename(app, "row-" + i);
  }
  await app.keyboard.press("mod+k");
  const y = app.layout("id:session-results >> label:row-9")!.y;
  for (let i = 0; i < 4; i++) await app.keyboard.press("down");
  expect(app.layout("id:session-results >> label:row-9")!.y).toBe(y);
  for (let i = 0; i < 5; i++) await app.keyboard.press("down");
  expect(app.layout("id:session-results >> label:row-0")?.clipped).toBe(false);
  await app.keyboard.press("down");
  expect(app.layout("id:session-results >> label:row-9")?.clipped).toBe(false);
  await app.type("session-search", "row-2");
  await app.keyboard.press("enter");
  await app.type("message", "restored");
  expect(app.value("message")).toBe("restored");
});

test("daily: search shows draft and reference context without changing the draft or opening files", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await add(app, "/work");
  await rename(app, "核对引用");
  await app.type("message", "请核对 @composer");
  await app.waitFor("reference-src/Composer.tsx");
  await app.keyboard.press("enter");
  await app.waitFor("remove-reference-src/Composer.tsx");
  await app.type("message", "中文输入法");
  const calls = setup.calls.length;
  await app.keyboard.press("mod+k");
  await app.type("session-search", "输入");
  expect(app.shows("id:session-results >> text:草稿 · 请核对 中文输入法")).toBe(true);
  await app.clear("session-search");
  await app.type("session-search", "composer");
  expect(app.shows("id:session-results >> text:引用 · src/Composer.tsx")).toBe(true);
  await app.clear("session-search");
  await app.type("session-search", "核对引用");
  expect(app.shows("id:session-results >> text:引用 · src/Composer.tsx")).toBe(false);
  await app.keyboard.press("escape");
  expect(app.value("message")).toBe("请核对 中文输入法");
  expect(setup.calls.length).toBe(calls);
});

test("daily: scrolling a long sidebar survives toggling and adjusting both columns", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await app.setViewport(1060, 600);
  await add(app, "/project");
  await rename(app, "起点");
  for (let i = 0; i < 20; i++) {
    await app.keyboard.press("mod+n");
    await app.type("message", "草稿 " + i);
  }
  expect(app.layout("起点")?.clipped).toBe(true);
  await app.scroll("projects", 1200);
  const y = app.layout("起点")!.y;
  expect(app.layout("起点")?.clipped).toBe(false);
  await app.press("Toggle left sidebar");
  await app.press("Toggle left sidebar");
  expect(app.layout("起点")?.y).toBe(y);
  await app.press("Toggle right sidebar");
  await app.drag("resize-right", { x: 24 });
  expect(app.layout("起点")?.y).toBe(y);
  await app.press("起点");
  await app.type("message", "稳定");
  await app.setViewport(800, 600);
  await app.setViewport(1512, 600);
  expect(app.layout("起点")?.y).toBe(y);
  expect(app.value("message")).toBe("稳定");
});

const basic = { id: "basic", name: "Basic", isDefault: false, efforts: [], defaultEffort: "" };
const pro = {
  id: "pro",
  name: "Pro",
  isDefault: true,
  efforts: [
    { id: "low", description: "Quick" },
    { id: "high", description: "Thorough" },
  ],
  defaultEffort: "low",
};
const catalog = () => JSON.stringify([pro, basic]);

test("new session settings: use the active draft on creation and on reuse without changing other chats", async () => {
  const alternate = { ...pro, id: "alternate", name: "Alternate", isDefault: false };
  const app = await workspace(false, () => JSON.stringify([pro, alternate])).app;
  await add(app, "/work");
  await app.type("message", "原来草稿");
  await app.keyboard.press("mod+n");
  await app.waitUntil(() => app.value("message") === "");
  await app.press("原来草稿");
  await app.press("model-picker");
  await app.press("model-alternate");
  await app.press("effort-high");
  await app.keyboard.press("escape");
  await app.press("permissions");
  await app.press("mode-autoEdit");
  await app.press("allow-permission");
  await app.hover("project-/work");
  await app.press("在 /work 中新建会话");
  expect(app.value("message")).toBe("");
  expect(app.accessibility("model-picker")?.name).toBe("Codex · Alternate · High");
  expect(app.shows("自动编辑")).toBe(true);
  await app.type("message", "另一份草稿");
  await app.press("permissions");
  await app.press("mode-fullAccess");
  await app.press("allow-permission");
  await app.keyboard.press("mod+n");
  await app.waitUntil(() => app.value("message") === "");
  expect(app.accessibility("model-picker")?.name).toBe("Codex · Alternate · High");
  expect(app.shows("完全访问")).toBe(true);
  await app.press("model-picker");
  await app.press("model-pro");
  await app.keyboard.press("escape");
  await app.press("permissions");
  await app.press("mode-confirm");
  await app.press("原来草稿");
  expect(app.value("message")).toBe("原来草稿");
  expect(app.shows("自动编辑")).toBe(true);
  await app.keyboard.press("mod+n");
  expect(app.accessibility("model-picker")?.name).toBe("Codex · Alternate · High");
  expect(app.shows("自动编辑")).toBe(true);
  await app.press("另一份草稿");
  expect(app.value("message")).toBe("另一份草稿");
  expect(app.shows("完全访问")).toBe(true);
});

test("new session settings: carry model and permissions to a standalone draft without a cached catalog", async () => {
  const app = await workspace(false, () => JSON.stringify([pro, { ...basic, name: "Local Basic" }])).app;
  await add(app, "/work");
  await app.press("model-picker");
  await app.press("model-basic");
  await app.keyboard.press("escape");
  await app.press("permissions");
  await app.press("mode-fullAccess");
  await app.press("allow-permission");
  await app.keyboard.press("mod+alt+n");
  await app.waitFor("greeting");
  expect(app.accessibility("model-picker")?.name).toBe("Codex · Local Basic");
  expect(app.shows("完全访问")).toBe(true);
  await app.press("model-picker");
  await app.waitFor("model-basic");
  expect(app.accessibility("model-picker")?.name).toBe("Codex · Local Basic");
});

test("new session settings: a reused blank checks the refreshed catalog before rejecting a choice", async () => {
  const extra = { ...basic, id: "extra", name: "Extra" };
  const app = await workspace(false, () => JSON.stringify([pro, extra]), false, catalog()).app;
  await add(app, "/work");
  await app.type("message", "保留这个草稿");
  await app.keyboard.press("mod+n");
  await app.waitUntil(() => app.value("message") === "");
  await app.press("保留这个草稿");
  await app.press("model-picker");
  await app.press("Refresh Codex models");
  await app.waitFor("model-extra");
  await app.press("model-extra");
  await app.keyboard.press("escape");
  await app.keyboard.press("mod+n");
  await app.waitUntil(() => app.value("message") === "");
  expect(app.shows("原模型或推理强度不可用，请重新选择。")).toBe(false);
  expect(app.accessibility("model-picker")?.name).toBe("Codex · Extra");
  await app.press("model-picker");
  await app.waitFor("model-extra");
  expect(app.shows("model-basic")).toBe(false);
});

test("daily: editor menus anchor to their toolbar buttons with tall drafts and small panes", async () => {
  const efforts = ["low", "high", "xhigh", "extra"].map((id) => ({ id, description: id }));
  const app = await workspace(false, () => JSON.stringify([{ ...pro, efforts }, basic])).app;
  await add(app, "/work");
  await app.press("Toggle right sidebar");
  await app.paste("message", { text: "保留草稿\n".repeat(30) });
  for (const [width, height] of [[954, 680], [780, 520]]) {
    await app.setViewport(width, height);
    await app.keyboard.press("alt+m");
    await app.wait(100);
    const trigger = app.layout("model-picker")!;
    const menu = app.layout("model-catalog")!;
    expect(menu.clipped).toBe(false);
    expect(menu.y).toBeGreaterThanOrEqual(48);
    expect(menu.y + menu.height).toBe(trigger.y - 6);
    expect(Math.max(menu.x, trigger.x)).toBeLessThan(Math.min(menu.x + menu.width, trigger.x + trigger.width));
    expect(Math.abs(menu.x + menu.width - (trigger.x + trigger.width)) <= 1 || Math.abs(menu.x - 10) <= 1).toBe(true);
    if (width === 954) {
      expect(app.layout("model-pro")!.y).toBe(app.layout("effort-low")!.y);
      expect(app.layout("model-basic")!.y).toBe(app.layout("effort-high")!.y);
      await app.keyboard.press("right");
      await app.keyboard.press("up");
      await app.keyboard.press("enter");
      await app.wait(100);
    }
    expect(app.accessibility("effort-extra")?.selected).toBe(true);
    expect(app.layout("effort-extra")!.clipped).toBe(false);
    await app.keyboard.press("escape");
    await app.press("attachment");
    await app.wait(200);
    const files = app.layout("file-suggestions")!;
    const attachment = app.layout("attachment")!;
    expect(files.clipped).toBe(false);
    expect(files.x).toBe(attachment.x);
    expect(files.y).toBeGreaterThanOrEqual(48);
    expect(files.y + files.height).toBe(attachment.y - 6);
    await app.keyboard.press("down");
    await app.keyboard.press("down");
    await app.setViewport(780, 520);
    await app.wait(100);
    expect(app.layout("reference-api.ts")?.clipped).toBe(false);
    await app.keyboard.press("escape");
  }
  expect(app.value("message")).toBe("保留草稿\n".repeat(30));
});

test("daily models: use saved options until an explicit provider refresh, including in new chats", async () => {
  const requests: boolean[] = [];
  const setup = workspace(false, (_, refresh) => {
    requests.push(refresh);
    return JSON.stringify([pro]);
  }, false, catalog());
  const app = await setup.app;
  await app.waitFor("Pro");
  await app.press("model-picker");
  expect(app.shows("model-basic")).toBe(true);
  await app.press("effort-high");
  await app.keyboard.press("escape");
  await app.type("message", "保留草稿");
  await app.press("Settings");
  await app.press("settings-Providers");
  await app.press("provider-expand-codex");
  expect(app.shows("提供商")).toBe(true);
  expect(app.shows("2 个模型")).toBe(true);
  await app.press("codex-catalog");
  await app.press("settings-favorite-codex-pro");
  expect(app.accessibility("settings-favorite-codex-pro")?.selected).toBe(true);
  expect(setup.commands).toEqual([]);
  await app.press("provider-refresh");
  await app.waitFor("已更新 · 1 个模型");
  await app.press("Close settings");
  expect(app.value("message")).toBe("保留草稿");
  expect(app.accessibility("model-picker")?.name).toBe("Codex · Pro · High");
  await app.keyboard.press("mod+alt+n");
  await app.waitFor("Pro");
  await app.keyboard.press("alt+m");
  expect(app.shows("model-pro")).toBe(true);
  expect(app.shows("model-basic")).toBe(false);
  expect(app.accessibility("effort-high")?.selected).toBe(true);
  await app.keyboard.press("escape");
  await add(app, "/project");
  await app.waitFor("Pro");
  await app.keyboard.press("mod+n");
  await app.waitFor("Pro");
  expect(requests).toEqual([true]);
  expect(setup.commands).toEqual(["codex"]);
});

test("daily standalone: failure permits retry or an explicit project, never a fallback folder", async () => {
  const setup = workspace(false, undefined, true);
  const app = await setup.app;
  await app.waitFor("workspace-failed");
  expect(app.shows("目录不可写")).toBe(true);
  expect(app.shows("message")).toBe(false);
  await app.press("add-project");
  await app.waitFor("work");
  await app.keyboard.press("escape");
  await app.press("retry-workspace");
  await app.waitFor("message");
  expect(app.shows("workspace-failed")).toBe(false);
  expect(setup.calls).toEqual(["folders ~"]);
});

test("daily input: long draft titles collapse spaces and keep the last whole Unicode character", async () => {
  const app = await workspace(false, catalog).app;
  const prefix = "测".repeat(33);
  const draft = "  A\n  " + prefix + "🚀" + "正文".repeat(2000);
  await app.paste("message", { text: draft });
  expect(app.shows("id:chat-title >> text:A " + prefix + "🚀")).toBe(true);
  expect(app.value("message")).toBe(draft);
});

test("daily standalone: each shortcut opens an empty chat, the picker and inspector use its own root", async () => {
  const setup = workspace(false, catalog);
  const app = await setup.app;
  await app.type("message", "第一稿");
  await app.keyboard.press("alt+m");
  await app.waitFor("effort-high");
  await app.press("effort-high");
  await app.keyboard.press("escape");
  expect(app.accessibility("model-picker")?.name).toBe("Codex · Pro · High");
  await app.keyboard.press("mod+n");
  expect(app.value("message")).toBe("");
  expect(app.accessibility("model-picker")?.name).toBe("Codex · Pro · High");
  await app.keyboard.press("mod+alt+b");
  await app.waitFor("inspector-content");
  expect(app.shows("变更")).toBe(false);
  await app.keyboard.press("mod+alt+b");
  await app.press("new-standalone");
  await app.keyboard.press("mod+k");
  await app.type("session-search", "新建会话");
  await app.submit("session-search");
  expect(app.shows("没有匹配的会话")).toBe(true);
  await app.clear("session-search");
  await app.type("session-search", "第一稿");
  await app.submit("session-search");
  expect(app.value("message")).toBe("第一稿");
  expect(app.accessibility("model-picker")?.name).toBe("Codex · Pro · High");
  expect(setup.calls).toEqual(["validate /isolated/1", "models /isolated/1", "entries /isolated/2/"]);
});

test("daily standalone: No project folds separately and reveals drafts on search and creation", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  const group = "project-no-project";
  expect(app.shows("id:projects >> text:No project")).toBe(true);
  await app.type("message", "临时草稿");
  await add(app, "/work");
  await app.type("message", "项目草稿");
  await app.hover(group);
  expect(app.viewStyle("new-standalone")?.opacity).toBe(1);
  expect(app.layout("new-standalone")!.x).toBe(app.layout("在 /work 中新建会话")!.x);
  await app.press(group);
  expect(app.shows("临时草稿")).toBe(false);
  expect(app.shows("id:projects >> text:项目草稿")).toBe(true);
  await app.keyboard.press("mod+k");
  await app.type("session-search", "No project");
  expect(app.shows("id:session-results >> text:临时草稿")).toBe(true);
  expect(app.shows("id:session-results >> text:No project")).toBe(true);
  await app.submit("session-search");
  expect(app.value("message")).toBe("临时草稿");
  expect(app.shows("id:projects >> text:临时草稿")).toBe(true);
  await app.press(group);
  await app.press("new-standalone");
  expect(app.value("message")).toBe("");
  expect(app.shows("id:projects >> text:临时草稿")).toBe(true);
});

test("daily standalone: a project is optional and changing context preserves both drafts", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await app.type("message", "独立草稿");
  await app.press("add-project");
  await app.waitFor("work");
  await app.paste("folder-search", { text: "/project" });
  await app.press("add-folder");
  await app.waitFor("choose-project");
  expect(app.value("message")).toBe("");
  await app.type("message", "项目草稿");
  await app.keyboard.press("mod+alt+n");
  expect(app.shows("greeting")).toBe(true);
  expect(app.value("message")).toBe("");
  await app.press("composer-project");
  await app.press("jump-project-/project");
  expect(app.value("message")).toBe("项目草稿");
  await app.keyboard.press("mod+b");
  await app.press("Session menu");
  await app.press("在 No project 新建会话");
  expect(app.shows("greeting")).toBe(true);
  expect(app.value("message")).toBe("");
  await app.keyboard.press("mod+b");
  await app.press("独立草稿");
  expect(app.value("message")).toBe("独立草稿");
  expect(setup.commands).toEqual(["codex"]);
});

test("daily: only the project name in the greeting opens the picker and underlines on hover", async () => {
  const app = await workspace(false).app;
  await add(app, "/work/Kavo");
  const name = "id:choose-project >> text:Kavo";
  const before = app.layout("choose-project");
  await app.hover("choose-project");
  expect(app.viewStyle("choose-project")?.backgroundColor).toBeFalsy();
  expect(app.texts("choose-project")).toEqual(["Kavo"]);
  expect(app.spanStyle(name).underline).toBe(true);
  expect(app.layout("choose-project")).toEqual(before);
  const path = "text:/^\\/work\\/Kavo$/";
  await app.waitFor(path);
  expect(app.spanStyle(path).underline).toBe(false);
  for (const text of ["要在", "中构建什么？"]) {
    await app.hover(text);
    expect(app.spanStyle(name).underline).toBe(false);
    await expect(app.press(text)).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
  }
  await app.press("choose-project");
  expect(app.shows("project-search")).toBe(true);
});

test("daily standalone: the start without project link underlines on hover without a background", async () => {
  const app = await workspace(false).app;
  await add(app, "/work/Kavo");
  const link = "start-without-project";
  const label = "id:start-without-project >> text:或不使用项目开始";
  const before = app.layout(link);
  await app.hover(link);
  expect(app.viewStyle(link)?.backgroundColor).toBeFalsy();
  expect(app.spanStyle(label).underline).toBe(true);
  expect(app.layout(link)).toEqual(before);
  await app.hover("message");
  expect(app.spanStyle(label).underline).toBe(false);
});

test("daily standalone: long project headings fit beside the inspector and can start a separate draft", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  const path = "/work/" + "长项目名称".repeat(10);
  await add(app, path);
  await app.setViewport(780, 520);
  await app.press("Toggle right sidebar");
  await app.type("message", "项目里的草稿");
  const title = app.layout("choose-project")!;
  const editor = app.layout("composer")!;
  const prefix = app.layout("要在")!;
  const suffix = app.layout("中构建什么？")!;
  const link = app.layout("start-without-project")!;
  expect(app.layout("composer-mascot")!.x).toBeGreaterThan(link.x + link.width);
  expect(title.clipped).toBe(false);
  expect(title.width).toBeGreaterThan(0);
  expect(prefix.x).toBeGreaterThanOrEqual(editor.x);
  expect(suffix.x + suffix.width).toBeLessThanOrEqual(editor.x + editor.width);
  expect(app.layout("start-without-project")?.clipped).toBe(false);
  expect(app.layout("send")?.clipped).toBe(false);
  await app.press("start-without-project");
  expect(app.shows("id:composer-project >> text:No project")).toBe(true);
  expect(app.value("message")).toBe("");
  await app.press("composer-project");
  await app.press("jump-project-" + path);
  expect(app.value("message")).toBe("项目里的草稿");
  expect(setup.commands).toEqual(["codex"]);
});

test("daily models: switching providers applies the checked model and effort to the draft", async () => {
  const app = await workspace(false, catalog, false, "", {
    native: {
      "AgentModels.list": () => JSON.stringify([
        { ...basic, isDefault: true },
        { ...pro, id: "flash", name: "Flash", isDefault: false },
      ]),
    },
  }).app;
  await add(app, "/work");
  await app.waitFor("Pro");
  await app.type("message", "保留草稿");
  const selected = () => app.accessibility("model-picker")?.name;
  await app.press("model-picker");
  await app.press("kimi-filter");
  await app.waitFor("model-basic");
  expect(selected()).toBe("Kimi Code · Basic");
  await app.press("model-flash");
  await app.press("effort-high");
  await app.press("codex-filter");
  expect(selected()).toBe("Codex · Pro · Low");
  expect(app.shows("id:model-picker >> id:provider-logo-codex")).toBe(true);
  expect(app.accessibility("effort-low")?.selected).toBe(true);
  await app.press("kimi-filter");
  expect(selected()).toBe("Kimi Code · Flash · High");
  expect(app.shows("id:model-picker >> id:provider-logo-kimi")).toBe(true);
  expect(app.accessibility("model-flash")?.selected).toBe(true);
  expect(app.accessibility("effort-high")?.selected).toBe(true);
  await app.keyboard.press("alt+left");
  await app.keyboard.press("escape");
  expect(selected()).toBe("Codex · Pro · Low");
  expect(app.value("message")).toBe("保留草稿");
});

test("daily models: browsing and favorites only move the preview, choices commit immediately", async () => {
  const setup = workspace(false, catalog);
  const app = await setup.app;
  await add(app, "/work");
  await app.type("message", "还没发送");
  const selected = () => app.accessibility("model-picker")?.name;
  await app.press("model-picker");
  expect(app.viewStyle("model-picker")?.backgroundColor).toBe("#ffffff11");
  expect(app.shows("model-apply")).toBe(false);
  expect(app.shows("model-cancel")).toBe(false);
  expect(app.shows("effort-high")).toBe(true);
  await app.hover("model-basic");
  await app.press("favorite-basic");
  await app.press("favorite-filter");
  expect(app.shows("model-pro")).toBe(false);
  expect(app.shows("model-basic")).toBe(true);
  expect(app.shows("id:model-basic >> id:provider-logo-codex")).toBe(true);
  expect(app.shows("此模型不支持调节推理强度")).toBe(true);
  expect(app.shows("effort-high")).toBe(false);
  await app.type("model-search", "none");
  expect(app.shows("没有匹配的模型")).toBe(true);
  expect(app.shows("此模型不支持调节推理强度")).toBe(false);
  await app.submit("model-search");
  await app.clear("model-search");
  await app.type("model-search", "pro");
  expect(app.shows("effort-high")).toBe(true);
  await app.press("codex-filter");
  expect(app.value("model-search")).toBe("");
  await app.keyboard.press("down");
  expect(app.shows("effort-high")).toBe(false);
  expect(selected()).toBe("Codex · Pro · Low");
  await app.keyboard.press("escape");
  expect(app.viewStyle("model-picker")?.backgroundColor).toBeFalsy();
  await app.keyboard.press("1");
  expect(app.value("message")).toBe("还没发送1");
  await app.press("model-picker");
  await app.press("effort-high");
  expect(selected()).toBe("Codex · Pro · High");
  await app.press("favorite-filter");
  await app.press("model-basic");
  expect(selected()).toBe("Codex · Basic");
  expect(app.shows("effort-high")).toBe(false);
  await app.keyboard.press("escape");
  expect(selected()).toBe("Codex · Basic");
  await app.press("model-picker");
  await app.press("model-pro");
  expect(app.accessibility("effort-high")?.selected).toBe(true);
  await app.keyboard.press("escape");
  expect(selected()).toBe("Codex · Pro · High");
  expect(setup.commands.length).toBe(1);
});

test("model effort labels format Grok Build variants without exposing encoded params", () => {
  expect(effortLabel("context=256k&reasoning_effort=low&fast=false")).toBe("Low");
  expect(effortLabel("context=256k&reasoning_effort=medium&fast=true")).toBe("Medium · Fast");
  expect(effortLabel("Context=256k&reasoningEffort=xhigh&fast=true")).toBe("Extra High · Fast");
  expect(effortLabel("effort=high&fast=false")).toBe("High");
  expect(effortLabel("thinking=true&context=300k&effort=low&fast=false")).toBe("Low · Thinking");
  expect(effortLabel("fast=true")).toBe("Fast");
  expect(effortLabel("fast=false")).toBe("Standard");
  expect(effortLabel("thinking=true")).toBe("Thinking");
  expect(effortLabel("thinking=false")).toBe("Standard");
  expect(effortLabel("xhigh")).toBe("Extra High");
  expect(effortLabel("default")).toBe("");
  expect(effortLabel("low")).toBe("Low");
  const variants = ["500k", "256k"].flatMap((context) =>
    ["xhigh", "medium", "low", "high"].map((level) => `context=${context}&reasoning_effort=${level}&fast=true`));
  const dims = variantDimensions(variants.map((id) => ({ id })))!;
  expect(dims.map((d) => [d.kind, d.label])).toEqual([
    ["context", "Context"], ["effort", "Effort"], ["toggle", "Fast"],
  ]);
  expect(dims[0].values).toEqual(["256k", "500k"]);
  expect(dims[1].values).toEqual(["low", "medium", "high", "xhigh"]);
  const full = ["256k", "500k"].flatMap((context) =>
    ["low", "medium", "high", "xhigh"].flatMap((level) =>
      ["false", "true"].map((fast) => ({ id: `context=${context}&reasoning_effort=${level}&fast=${fast}` }))));
  const from = "context=256k&reasoning_effort=high&fast=true";
  const to500 = matchVariantIndex(full, from, { context: "500k" });
  expect(full[to500].id).toBe("context=500k&reasoning_effort=high&fast=true");
  const sparse = full.filter((e) => e.id !== "context=500k&reasoning_effort=high&fast=true");
  const fallback = matchVariantIndex(sparse, from, { context: "500k" });
  expect(sparse[fallback].id.startsWith("context=500k&")).toBe(true);
  expect(variantDimensions([{ id: "low" }, { id: "high" }])).toBeUndefined();
});

test("daily models: Grok Build picker edits context, effort and fast independently and commits exact variant", async () => {
  const levels = ["low", "medium", "high", "xhigh"];
  const grokEfforts = ["256k", "500k"].flatMap((context) =>
    levels.flatMap((level) => [false, true].map((fast) => ({
      id: `context=${context}&reasoning_effort=${level}&fast=${fast}`,
      description: `Grok 4.7 ${level === "xhigh" ? "Extra High" : level[0].toUpperCase() + level.slice(1)}${fast ? " Fast" : ""}`,
    }))));
  const defaultEffort = "context=500k&reasoning_effort=high&fast=true";
  const options = [
    { id: "grok-4.7", name: "Grok 4.7", isDefault: true, efforts: grokEfforts, defaultEffort },
    {
      id: "composer-2.5",
      name: "Composer 2.5",
      isDefault: false,
      efforts: [
        { id: "fast=true", description: "Composer 2.5" },
        { id: "fast=false", description: "Composer 2.5" },
      ],
      defaultEffort: "fast=true",
    },
  ];
  const app = await workspace(false, undefined, false, "", {
    native: {
      "AgentModels.source": () => "kavo-grok",
      "AgentModels.cached": () => JSON.stringify(options),
      "AgentModels.list": () => JSON.stringify(options),
    },
  }).app;
  await add(app, "/work");
  await app.press("model-picker");
  await app.press("grok-filter");
  await app.waitFor("param-context-500k");
  expect(app.shows("id:model-catalog >> text:Context")).toBe(true);
  expect(app.shows("id:model-catalog >> text:Effort")).toBe(true);
  expect(app.shows("effort-context=256k&reasoning_effort=low&fast=false")).toBe(false);
  expect(app.accessibility("param-context-500k")?.selected).toBe(true);
  expect(app.texts("model-catalog").join("\n")).not.toContain("reasoning_effort");

  await app.press("param-context-256k");
  expect(app.accessibility("param-context-256k")?.selected).toBe(true);
  expect(app.accessibility("param-context-500k")?.selected).toBe(false);
  expect(app.accessibility("param-effort-high")?.selected).toBe(true);
  expect(app.accessibility("param-toggle-fast")?.checked).toBe("true");
  expect(app.accessibility("model-picker")?.name).toBe("Grok Build · Grok 4.7 · High · Fast");

  await app.press("param-effort-xhigh");
  expect(app.accessibility("param-context-256k")?.selected).toBe(true);
  expect(app.accessibility("param-toggle-fast")?.checked).toBe("true");
  expect(app.accessibility("model-picker")?.name).toBe("Grok Build · Grok 4.7 · Extra High · Fast");

  await app.press("param-toggle-fast");
  expect(app.accessibility("param-toggle-fast")?.checked).toBe("false");
  expect(app.accessibility("param-context-256k")?.selected).toBe(true);
  expect(app.accessibility("model-picker")?.name).toBe("Grok Build · Grok 4.7 · Extra High");

  await app.keyboard.press("right");
  await app.keyboard.press("up");
  await app.keyboard.press("enter");
  expect(app.accessibility("param-effort-high")?.selected).toBe(true);
  expect(app.accessibility("param-context-256k")?.selected).toBe(true);
  expect(app.accessibility("model-picker")?.name).toBe("Grok Build · Grok 4.7 · High");

  expect(app.shows("param-toggle-fast")).toBe(true);
  expect(app.layout("model-catalog")?.clipped).toBe(false);
  await app.setViewport(960, 540);
  expect(app.layout("model-catalog")?.clipped).toBe(false);
  await app.press("param-context-500k");
  expect(app.accessibility("param-context-500k")?.selected).toBe(true);
  expect(app.accessibility("model-picker")?.name).toBe("Grok Build · Grok 4.7 · High");
  const panelHeight = app.layout("model-catalog")!.height;
  await app.press("model-composer-2.5");
  expect(app.layout("model-catalog")!.height).toBe(panelHeight);
  expect(app.layout("model-catalog")?.clipped).toBe(false);
  expect(app.accessibility("param-toggle-fast")?.checked).toBe("true");
  expect(app.shows("param-context-256k")).toBe(false);
  await app.press("param-toggle-fast");
  expect(app.accessibility("param-toggle-fast")?.checked).toBe("false");
  expect(app.accessibility("model-picker")?.name).toBe("Grok Build · Composer 2.5 · Standard");
  await app.keyboard.press("escape");
});

test("daily permissions: Grok CLI permission menu separates current state from selectable options", async () => {
  const options = [{ id: "grok-4.7", name: "Grok 4.7", isDefault: true, efforts: [], defaultEffort: "" }];
  const app = await workspace(false, undefined, false, "", {
    native: {
      "AgentModels.source": () => "kavo-grok",
      "AgentModels.cached": () => JSON.stringify(options),
      "AgentModels.list": () => JSON.stringify(options),
    },
  }).app;
  await app.hover("project-no-project");
  await app.press("new-standalone");
  await app.waitFor("message");
  await app.press("model-picker");
  await app.press("grok-filter");
  await app.waitFor("model-grok-4.7");
  await app.press("model-grok-4.7");
  await app.keyboard.press("escape");
  expect(app.texts("permissions").join("")).toContain("权限未确认");
  expect(app.texts("permissions").join("")).not.toContain("待确认权限");
  await app.press("permissions");
  await app.waitFor("mode-confirm");
  expect(app.accessibility("mode-confirm")?.name).toBe("权限未确认");
  expect(app.shows("id:permissions-menu >> text:权限")).toBe(true);
  expect(app.shows("待确认权限")).toBe(false);
  expect(app.shows("确认本机 CLI 权限前暂停发送")).toBe(true);
  expect(app.shows("按本机配置直接执行命令和修改文件")).toBe(true);
  await app.press("mode-fullAccess");
  await app.waitFor("permission-dialog");
  await app.press("allow-permission");
  expect(app.texts("permissions").join("")).toContain("CLI 权限");
  expect(app.texts("permissions").join("")).not.toContain("权限未确认");
  await app.press("permissions");
  await app.waitFor("mode-fullAccess");
  expect(app.accessibility("mode-fullAccess")?.selected).toBe(true);
  await app.press("mode-confirm");
  expect(app.texts("permissions").join("")).toContain("权限未确认");
  await app.type("message", "hi");
  await app.press("send");
  await app.waitFor("请先在权限菜单中确认使用 Grok Build 的本机 CLI 权限。");
});

test("daily permissions: menu anchors above its button and centered confirmation defaults to cancel without sending", async () => {
  const setup = workspace(false, catalog);
  const app = await setup.app;
  await add(app, "/work");
  await app.setViewport(800, 600);
  await app.type("message", "草稿");
  const before = setup.calls.length;
  await app.press("permissions");
  expect(app.shows("mode-readOnly")).toBe(false);
  const trigger = app.layout("permissions")!;
  const menu = app.layout("permissions-menu")!;
  expect(menu.x).toBe(trigger.x);
  expect(menu.y + menu.height).toBe(trigger.y - 6);
  expect(menu.clipped).toBe(false);
  for (const id of ["confirm", "autoEdit", "fullAccess"]) {
    const row = app.layout("mode-" + id)!;
    expect(app.accessibility("mode-" + id)?.selected).toBe(id === "confirm");
    expect(row.clipped).toBe(false);
    expect(row.height).toBeGreaterThanOrEqual(48);
    expect(row.y + row.height).toBeLessThan(trigger.y);
  }
  expect(app.shows("修改文件和执行非可信命令前询问")).toBe(true);
  expect(app.shows("可修改项目外文件、执行命令，无需确认")).toBe(true);
  expect(app.shows("仅限当前会话，从下一轮开始生效")).toBe(false);
  await app.press("conversation");
  expect(app.shows("mode-confirm")).toBe(false);
  expect(app.accessibility("permissions")?.expanded).toBe(false);
  await app.press("permissions");
  await app.press("mode-autoEdit");
  expect(app.shows("permission-dialog")).toBe(true);
  expect(app.shows("mode-confirm")).toBe(false);
  await app.press("cancel-permission");
  expect(app.shows("逐次确认")).toBe(true);
  await app.press("permissions");
  await app.press("mode-autoEdit");
  await app.press("allow-permission");
  expect(app.shows("自动编辑")).toBe(true);
  await app.press("permissions");
  await app.keyboard.press("down");
  await app.keyboard.press("enter");
  expect(app.shows("允许完全访问？")).toBe(true);
  expect(app.accessibility("permissions")?.expanded).toBe(false);
  const dialog = app.layout("permission-dialog")!;
  expect(Math.abs(dialog.x + dialog.width / 2 - 400)).toBeLessThan(2);
  expect(Math.abs(dialog.y + dialog.height / 2 - 300)).toBeLessThan(2);
  expect(app.layout("cancel-permission")!.y).toBe(app.layout("allow-permission")!.y);
  await app.keyboard.press("enter");
  expect(app.shows("permission-dialog")).toBe(false);
  expect(app.shows("自动编辑")).toBe(true);
  await app.press("permissions");
  await app.press("mode-fullAccess");
  await app.press("permission-backdrop", { position: { x: 24, y: 24 } });
  expect(app.shows("permission-dialog")).toBe(false);
  expect(app.shows("自动编辑")).toBe(true);
  await app.press("permissions");
  await app.press("mode-fullAccess");
  await app.keyboard.press("escape");
  expect(app.shows("permission-dialog")).toBe(false);
  expect(app.shows("自动编辑")).toBe(true);
  await app.press("permissions");
  await app.press("mode-fullAccess");
  expect(app.layout("allow-permission")?.clipped).toBe(false);
  await app.press("allow-permission");
  expect(app.shows("完全访问")).toBe(true);
  expect(app.value("message")).toBe("草稿");
  expect(setup.calls.length).toBe(before);
  await app.press("permissions");
  await app.press("mode-confirm");
  expect(app.shows("逐次确认")).toBe(true);
});

test("daily models: keyboard selection and Escape in a compact split never send", async () => {
  const setup = workspace(false, catalog);
  const app = await setup.app;
  await add(app, "/work");
  await app.setViewport(800, 600);
  await app.press("Toggle right sidebar");
  await app.type("message", "草稿");
  const before = setup.calls.length;
  await app.keyboard.press("alt+m");
  await app.waitFor("model-catalog");
  const popup = app.layout("model-catalog")!;
  const trigger = app.layout("model-picker")!;
  expect(popup.clipped).toBe(false);
  expect(popup.y + popup.height).toBe(trigger.y - 6);
  expect(Math.max(popup.x, trigger.x)).toBeLessThan(Math.min(popup.x + popup.width, trigger.x + trigger.width));
  await app.type("model-search", "pro");
  await app.submit("model-search");
  expect(app.shows("effort-high")).toBe(true);
  await app.keyboard.press("down");
  expect(app.accessibility("effort-low")?.selected).toBe(true);
  await app.keyboard.press("enter");
  expect(app.accessibility("effort-high")?.selected).toBe(true);
  expect(app.shows("id:effort-low >> text:默认")).toBe(true);
  expect(app.shows("id:effort-high >> text:默认")).toBe(false);
  await app.keyboard.press("left");
  await app.clear("model-search");
  await app.keyboard.press("down");
  expect(app.shows("effort-high")).toBe(false);
  await app.keyboard.press("alt+2");
  expect(app.accessibility("model-basic")?.selected).toBe(true);
  await app.keyboard.press("up");
  expect(app.accessibility("effort-high")?.selected).toBe(false);
  await app.keyboard.press("right");
  expect(app.accessibility("effort-high")?.selected).toBe(true);
  await app.keyboard.press("escape");
  expect(app.shows("right-panel")).toBe(true);
  expect(app.shows("Pro")).toBe(true);
  expect(app.shows("High")).toBe(true);
  await app.press("permissions");
  await app.keyboard.press("down");
  await app.keyboard.press("enter");
  expect(app.shows("逐次确认")).toBe(true);
  expect(app.value("message")).toBe("草稿");
  expect(setup.calls.length).toBe(before);
});

test("daily models: editing the query and selecting effort for an uncommitted model", async () => {
  const other = { ...pro, id: "raw-id", name: "gpt-5.4-mini", isDefault: false,
    efforts: [{ id: "xhigh", description: "" }], defaultEffort: "xhigh" };
  const setup = workspace(false, () => JSON.stringify([pro, basic, other]));
  const app = await setup.app;
  await add(app, "/work");
  const selected = () => app.accessibility("model-picker")?.name;
  await app.press("model-picker");
  await app.type("model-search", "basic");
  await app.keyboard.press("mod+a");
  await app.keyboard.press("right");
  expect(selected()).toBe("Codex · Pro · Low");
  await app.clear("model-search");
  await app.type("model-search", "basic");
  await app.keyboard.press("right");
  expect(selected()).toBe("Codex · Basic");
  await app.clear("model-search");
  await app.type("model-search", "raw id");
  expect(app.shows("GPT-5.4 mini")).toBe(true);
  expect(app.shows("Extra High")).toBe(true);
  expect(app.accessibility("effort-xhigh")?.selected).toBe(false);
  await app.press("effort-xhigh");
  expect(selected()).toBe("Codex · GPT-5.4 mini · Extra High");
  await app.clear("model-search");
  await app.type("model-search", "pro");
  await app.keyboard.press("mod+a");
  await app.keyboard.press("enter");
  expect(selected()).toBe("Codex · Pro · Low");
  await app.type("message", "回到输入框");
  expect(app.shows("model-search")).toBe(false);
  expect(app.value("message")).toBe("回到输入框");
  expect(setup.commands.length).toBe(1);
});

test("daily motion: pointer and keyboard popups preserve focus with either motion preference", async () => {
  for (const reduce of [false, true]) {
    const app = await workspace(false, catalog, false, "", { reducedMotion: reduce }).app;
    await add(app, "/work");
    await app.setViewport(800, 600);
    const submit = app.layout("send")!;
    expect(app.accessibility("send")?.disabled).toBe(true);
    await app.type("message", "draft");
    expect(app.accessibility("send")?.disabled).toBe(false);
    await app.drag("send", { x: -100 }, { hold: 160 });
    expect(app.value("message")).toBe("draft");
    expect(app.layout("send")?.width).toBe(submit.width);
    await app.press("model-picker");
    expect(app.viewStyle("model-catalog")?.opacity).toBe(1);
    await app.type("model-search", "pro");
    await app.press("effort-high");
    await app.keyboard.press("escape");
    await app.keyboard.press("alt+m");
    await app.keyboard.press("down");
    await app.keyboard.press("escape");
    await app.press("permissions");
    await app.press("mode-confirm");
    await app.press("attachment");
    await app.waitFor("reference-docs");
    expect(app.viewStyle("file-suggestions")?.opacity).toBe(1);
    await app.keyboard.press("escape");
    await app.keyboard.press("z");
    expect(app.value("message")).toBe("draftz");
    expect(app.layout("send")?.y).toBe(submit.y);
    expect(app.shows("transcript")).toBe(false);
  }
});

test("daily models: a long compact catalog scrolls the ninth choice into view", async () => {
  const items = Array.from({ length: 11 }, (_, i) => ({ ...basic, id: "m" + i, name: "Model " + i }));
  const setup = workspace(false, () => JSON.stringify([pro, ...items]));
  const app = await setup.app;
  await add(app, "/work");
  await app.setViewport(800, 600);
  await app.paste("message", { text: "长草稿\n".repeat(40) });
  await app.press("model-picker");
  await app.waitFor("model-catalog");
  await app.keyboard.press("alt+9");
  expect(app.accessibility("model-picker")?.name).toBe("Codex · Model 7");
  expect(app.layout("model-m7")?.clipped).toBe(false);
  const popup = app.layout("model-catalog")!;
  const trigger = app.layout("model-picker")!;
  expect(popup.y + popup.height).toBe(trigger.y - 6);
  expect(popup.x + popup.width).toBe(trigger.x + trigger.width);
  await app.setViewport(780, 520);
  await app.wait(100);
  expect(app.layout("model-m7")?.clipped).toBe(false);
  expect(app.layout("model-catalog")!.y + app.layout("model-catalog")!.height).toBe(app.layout("model-picker")!.y - 6);
  await app.keyboard.press("escape");
  expect(app.value("message")).toBe("长草稿\n".repeat(40));
});

test("daily models: refreshing the catalog does not silently replace a removed effort", async () => {
  let i = 0;
  const setup = workspace(false, () =>
    i++ === 0 ? catalog() : JSON.stringify([{ ...pro, efforts: [pro.efforts[0]] }, basic]),
  );
  const app = await setup.app;
  await add(app, "/work");
  await app.type("message", "原文");
  await app.press("model-picker");
  await app.press("effort-high");
  await app.press("Refresh Codex models");
  await app.waitFor("原模型或推理强度不可用，请重新选择。");
  expect(app.shows("effort-high")).toBe(false);
  expect(app.accessibility("model-picker")?.name).toBe("Codex · Pro · High");
  await app.keyboard.press("escape");
  expect(app.accessibility("send")?.disabled).toBe(true);
  await app.press("model-picker");
  await app.press("model-basic");
  await app.press("model-pro");
  await app.keyboard.press("escape");
  expect(app.accessibility("model-picker")?.name).toBe("Codex · Pro · Low");
  expect(app.accessibility("send")?.disabled).toBe(false);
});

test("daily models: failed and empty catalogs retry without stale choices or losing a draft", async () => {
  let i = 0;
  const setup = workspace(false, () => {
    if (i++ === 0) throw new Error("请登录 Codex");
    if (i === 2) return "[]";
    return catalog();
  });
  const app = await setup.app;
  await add(app, "/work");
  await app.type("message", "未完成的草稿");
  await app.submit("message");
  expect(app.shows("请登录 Codex")).toBe(true);
  expect(app.accessibility("send")?.disabled).toBe(true);
  await app.press("provider-settings");
  await app.waitFor("provider-refresh");
  expect(setup.commands.length).toBe(1);
  await app.press("Close settings");
  expect(app.value("message")).toBe("未完成的草稿");
  await app.press("model-retry");
  expect(app.shows("Codex 暂无可用模型")).toBe(true);
  await app.press("model-picker");
  await app.press("model-retry");
  await app.waitFor("model-pro");
  await app.keyboard.press("escape");
  expect(app.accessibility("send")?.disabled).toBe(false);
  expect(app.value("message")).toBe("未完成的草稿");
  expect(app.shows("transcript")).toBe(false);
  expect(setup.commands.length).toBe(3);
});

const root = decodeURIComponent(new URL("..", import.meta.url).pathname);
async function localProject() {
  const app = await open("../App.tsx", {
    platform: "macos",
    width: 1512,
    height: 949,
    modules: {
      "kavo-native": {
        "LocalStore.load": () => JSON.stringify({ snapshot: null, receipts: [] }),
        "LocalStore.save": () => {},
        "LocalStore.select": () => {},
        "Projects.standalone": () => ({ path: "/isolated", identity: "solo:3:1" }),
        "CodexModels.cached": () => "",
        "OpenCodeModels.list": catalog,
      },
    },
  });
  await app.waitFor("Settings");
  await app.press("Settings");
  await app.press("settings-Providers");
  await app.press("provider-expand-codex");
  await app.clear("codex-command");
  await app.paste("codex-command", { text: root + "tests/app-server.sh" });
  await app.press("confirm");
  return app;
}
async function openLocal(app: App, name: string) {
  await app.press("Add project");
  await app.waitFor("folder-search");
  await app.paste("folder-search", { text: root + name });
  await app.press("add-folder");
  await app.waitFor("project-" + root + name);
}

test("daily: existing home folder opens by click, search and pasted path", async () => {
  const app = await localProject();
  await app.press("add-project");
  await app.waitFor("aa");
  await app.press("aa");
  await app.waitFor("此处没有文件夹");
  expect(app.shows("id:folder-target >> text:~/aa")).toBe(true);
  await app.press("Up");
  await app.waitFor("aa");
  await app.type("folder-search", "aa");
  await app.submit("folder-search");
  await app.waitFor("此处没有文件夹");
  expect(app.value("folder-search")).toBe("");
  await app.paste("folder-search", { text: "~//aa" });
  expect(app.shows("id:folder-target >> text:~/aa")).toBe(true);
  await app.press("add-folder");
  await app.waitFor("id:choose-project >> text:aa");
});

test("daily models: returning to a loading provider applies its model when ready", async () => {
  let finish!: (models: string) => void;
  const pending = new Promise<string>((resolve) => { finish = resolve; });
  const app = await workspace(false, catalog, false, "", {
    native: { "AgentModels.list": () => pending },
  }).app;
  await add(app, "/work");
  await app.waitFor("Pro");
  await app.press("model-picker");
  await app.press("effort-high");
  await app.press("kimi-filter");
  await app.waitFor("正在加载模型…");
  await app.press("codex-filter");
  await app.press("kimi-filter");
  expect(app.accessibility("model-picker")?.name).toBe("Codex · Pro · High");
  finish(catalog());
  await app.waitFor("model-pro");
  expect(app.accessibility("model-picker")?.name).toBe("Kimi Code · Pro · Low");
});

test("daily models: delayed Codex refresh cannot disable an OpenCode choice", async () => {
  const app = await localProject();
  await openLocal(app, "tests");
  await app.waitFor("only-here");
  await app.type("message", "不丢草稿");
  expect(app.shows("id:model-picker >> id:provider-logo-codex")).toBe(true);
  await app.press("model-picker");
  expect(app.shows("id:codex-filter >> id:provider-logo-codex")).toBe(true);
  expect(app.shows("id:opencode-filter >> id:provider-logo-opencode")).toBe(true);
  await app.press("Refresh Codex models");
  await app.press("opencode-filter");
  await app.waitFor("model-pro");
  await app.type("model-search", "pro");
  expect(app.shows("id:model-pro >> id:provider-logo-opencode")).toBe(true);
  await app.press("model-pro");
  await app.press("effort-high");
  await app.keyboard.press("escape");
  expect(app.accessibility("send")?.disabled).toBe(false);
  await app.wait(300);
  expect(app.accessibility("model-picker")?.name).toBe("OpenCode · Pro · High");
  expect(app.shows("id:model-picker >> id:provider-logo-opencode")).toBe(true);
  expect(app.value("message")).toBe("不丢草稿");
});

test("daily models: a delayed first catalog cannot follow the active chat", async () => {
  const app = await localProject();
  await openLocal(app, "tests");
  await app.type("message", "甲");
  await openLocal(app, "ext");
  await app.type("message", "乙");
  await app.press("model-picker");
  await app.waitFor("model-other-folder");
  expect(app.shows("model-only-here")).toBe(false);
  await app.press("model-other-folder");
  await app.keyboard.press("escape");
  await app.wait(300);
  expect(app.accessibility("model-picker")?.name).toBe("Codex · other-folder · Low");
  expect(app.value("message")).toBe("乙");
  await app.keyboard.press("mod+k");
  await app.type("session-search", "/tests");
  await app.submit("session-search");
  await app.waitFor("only-here");
  expect(app.value("message")).toBe("甲");
});

test("daily input: long text scrolls internally and composing or confirming does not dispatch", async () => {
  const setup = workspace(false, catalog);
  const app = await setup.app;
  await add(app, "/work");
  await app.setViewport(800, 600);
  expect(app.accessibility("send")?.disabled).toBe(true);
  expect(app.layout("composer")?.height).toBe(112);
  await app.type("message", "123");
  await app.keyboard.press("4");
  await app.keyboard.press("shift+enter");
  expect(app.value("message")).toBe("1234\n");
  await app.paste("message", { text: "长段落\n".repeat(200) });
  expect(app.layout("message")?.height).toBe(150);
  expect(app.layout("send")?.clipped).toBe(false);
  const before = setup.calls.length;
  await app.compose("message", "zhong");
  await app.submit("message");
  await app.compose("message", "");
  await app.submit("message");
  expect(setup.calls.length).toBe(before);
  expect(app.shows("transcript")).toBe(false);
});

test("daily models: failed refresh blocks stale choices and retry restores the applied effort", async () => {
  let requests = 0;
  const setup = workspace(false, () => {
    if (++requests === 2) throw new Error("请登录 Codex");
    return catalog();
  });
  const app = await setup.app;
  await add(app, "/work");
  await app.type("message", "原始草稿");
  await app.press("model-picker");
  await app.press("effort-high");
  await app.keyboard.press("left");
  await app.keyboard.press("down");
  await app.press("Refresh Codex models");
  await app.waitFor("请登录 Codex");
  expect(app.shows("model-pro")).toBe(false);
  expect(app.shows("model-basic")).toBe(false);
  expect(app.shows("effort-high")).toBe(false);
  await app.keyboard.press("alt+2");
  await app.keyboard.press("enter");
  expect(app.shows("请登录 Codex")).toBe(true);
  await app.keyboard.press("escape");
  expect(app.accessibility("send")?.disabled).toBe(true);
  await app.submit("message");
  expect(setup.commands.length).toBe(2);
  await app.press("model-retry");
  await app.waitFor("Pro");
  expect(app.shows("High")).toBe(true);
  expect(app.value("message")).toBe("原始草稿");
  expect(app.accessibility("send")?.disabled).toBe(false);
  expect(app.shows("transcript")).toBe(false);
  expect(setup.commands.length).toBe(3);
});

test("daily references: @ is keyboard navigable, preserves text on Escape and ignores mail", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await add(app, "/work");
  const text = "hello.work+chat@example.com 中文";
  await app.type("message", text);
  expect(app.shows("file-suggestions")).toBe(false);
  expect(setup.calls.some((s) => s.startsWith("entries "))).toBe(false);
  await app.type("message", "@do");
  await app.waitFor("reference-docs");
  await app.keyboard.press("enter");
  await app.waitFor("reference-docs/说明.md");
  await app.keyboard.press("escape");
  expect(app.shows("file-suggestions")).toBe(false);
  expect(app.value("message")).toBe(text + "@do");
  await app.keyboard.press("backspace");
  await app.waitFor("reference-docs");
  await app.keyboard.press("tab");
  await app.waitFor("reference-docs/说明.md");
  await app.keyboard.press("enter");
  await app.waitFor("remove-reference-docs/说明.md");
  expect(app.value("message")).toBe(text);
  expect(app.shows("transcript")).toBe(false);
  expect(setup.references).toEqual([["docs/说明.md"]]);
  await app.press("remove-reference-docs/说明.md");
  expect(app.shows("remove-reference-docs/说明.md")).toBe(false);
  await app.keyboard.press("1");
  expect(app.value("message")).toBe(text + "1");
});

test("daily references: search nested names once per visit and attach the chosen relative path", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await add(app, "/work");
  await app.type("message", "比较 @");
  await app.waitFor("reference-docs");
  expect(app.shows("reference-src/Composer.tsx")).toBe(false);
  await app.type("message", "com");
  await app.waitFor("reference-src/Composer.tsx");
  await app.type("message", "poser");
  await app.waitFor("reference-tests/Composer.tsx");
  expect(app.accessibility("reference-tests/Composer.tsx")?.name).toBe("tests/Composer.tsx");
  const parent = app.layout("id:reference-tests/Composer.tsx >> text:tests")!;
  expect(parent.y).toBeGreaterThan(app.layout("id:reference-tests/Composer.tsx >> text:Composer.tsx")!.y);
  await app.keyboard.press("down");
  await app.keyboard.press("enter");
  await app.waitFor("remove-reference-tests/Composer.tsx");
  expect(app.value("message")).toBe("比较 ");
  expect(setup.references).toEqual([["tests/Composer.tsx"]]);
  expect(setup.calls.filter((s) => s.startsWith("references "))).toEqual(["references /work"]);
  expect(app.shows("transcript")).toBe(false);
});

test("daily references: attachment search shares validation with @ and does not duplicate paths", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await add(app, "/work");
  await app.setViewport(800, 600);
  await app.type("message", "原文");
  await app.press("attachment");
  await app.type("reference-search", "read me");
  await app.submit("reference-search");
  await app.waitFor("remove-reference-read me.md");
  expect(app.value("message")).toBe("原文");
  await app.type("message", " @");
  await app.waitFor("file-suggestions");
  await app.keyboard.press("down");
  await app.keyboard.press("tab");
  expect(app.shows("file-suggestions")).toBe(false);
  expect(app.value("message")).toBe("原文 ");
  expect(setup.references).toEqual([["read me.md"], ["read me.md"]]);
  setup.removeFile();
  await app.press("send");
  await app.waitFor("找不到引用：read me.md");
  expect(setup.references).toEqual([["read me.md"], ["read me.md"], ["read me.md"]]);
  expect(app.value("message")).toBe("原文 ");
  expect(app.shows("transcript")).toBe(false);
  await app.press("remove-reference-read me.md");
  expect(app.shows("remove-reference-read me.md")).toBe(false);
});

test("daily references: no match and selection failure cannot dispatch or erase the draft", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await add(app, "/work");
  await app.type("message", "核对 @missing");
  await app.submit("message");
  expect(app.shows("没有匹配的文件")).toBe(true);
  expect(app.shows("transcript")).toBe(false);
  await app.keyboard.press("escape");
  await app.clear("message");
  setup.removeFile();
  await app.type("message", "核对 @docs/");
  await app.press("reference-docs/说明.md");
  expect(app.shows("找不到引用：docs/说明.md")).toBe(true);
  expect(app.value("message")).toBe("核对 @docs/");
  expect(app.shows("remove-reference-docs/说明.md")).toBe(false);
});

test("daily references: repeated letters narrow candidates and the entire token is replaced", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await add(app, "/work");
  await app.type("message", "核对 @ap");
  expect(app.shows("reference-api.ts")).toBe(true);
  await app.keyboard.press("p");
  expect(app.shows("reference-api.ts")).toBe(false);
  expect(app.shows("reference-app.ts")).toBe(true);
  await app.keyboard.press("enter");
  expect(app.value("message")).toBe("核对 ");
  expect(setup.references).toEqual([["app.ts"]]);
});

test("daily references: a middle insertion keeps the suffix even beside a repeated character", () => {
  const text = "核对 @app 后文";
  const found = mention("核对 @ap 后文", text)!;
  expect(found.query).toBe("app");
  expect(text.slice(0, found.start) + text.slice(found.end)).toBe("核对  后文");
  const next = mention("核对 @app.js", "核对 @appp.js", { start: 6, end: 6 })!;
  expect(next.query).toBe("app");
  expect("核对 @appp.js".slice(next.end)).toBe("p.js");
});

test("daily references: a doubled at sign stays literal", () => {
  expect(mention("", "@@app")).toBe(undefined);
  expect(mention("请看@", "请看@@")).toBe(undefined);
});

test("daily lifecycle: archive, restore, confirm deletion and re-add a removed project", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await app.type("message", "独立原稿");
  await app.press("Session menu");
  expect(app.shows("移除当前项目")).toBe(false);
  await app.keyboard.press("escape");
  await add(app, "/work");
  await app.type("message", "项目原稿");
  await app.press("Session menu");
  await app.press("归档会话");
  await app.press("confirm");
  await app.waitFor("项目原稿", { state: "gone" });
  expect(app.value("message")).toBe("独立原稿");
  await app.press("筛选会话");
  await app.press("已归档");
  await app.press("项目原稿");
  await app.press("confirm");
  await app.waitFor("项目原稿");
  expect(app.value("message")).toBe("项目原稿");
  await app.press("Session menu");
  await app.press("移除当前项目");
  await app.keyboard.press("escape");
  expect(app.value("message")).toBe("项目原稿");
  await app.hover("project-/work");
  await app.press("project-menu-/work");
  await app.press("移除项目 /work");
  await app.press("confirm");
  await app.waitFor("project-/work", { state: "gone" });
  expect(app.value("message")).toBe("独立原稿");
  await add(app, "/work");
  expect(app.value("message")).toBe("项目原稿");
  await app.press("Session menu");
  await app.press("删除会话");
  await app.keyboard.press("escape");
  expect(app.value("message")).toBe("项目原稿");
  await app.press("Session menu");
  await app.press("删除会话");
  await app.press("confirm");
  await app.waitFor("项目原稿", { state: "gone" });
  expect(app.value("message")).toBe("独立原稿");
  expect(app.shows("project-/work")).toBe(true);
  expect(setup.commands.length).toBe(1);
});

test("daily commands: the skill menu stays opaque with light window glass", async () => {
  const storage = { "kavo.device.v1": JSON.stringify({ appearanceMode: "light", glassEnabled: true, glassOpacity: 60 }) };
  const app = await workspace(false, undefined, false, "", { storage }).app;
  await app.type("message", "$che");
  await app.waitFor("command-check");
  expect(app.viewStyle("command-picker")?.backgroundColor).toBe("#ffffffff");
  expect(app.viewStyle("command-picker")?.effectiveOpacity).toBe(1);
});

test("daily commands: choose a skill or slash template without dispatching or replacing surrounding text", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await app.type("message", "请帮忙 $che");
  await app.waitFor("command-check");
  expect(app.shows("command-demo")).toBe(false);
  await app.keyboard.press("enter");
  await app.waitFor("command-picker", { state: "gone" });
  expect(app.value("message")).toBe("请帮忙 $check ");
  expect(app.shows("skill-check")).toBe(true);
  await app.keyboard.press("x");
  expect(app.value("message")).toBe("请帮忙 $check x");
  await app.clear("message");
  await app.type("message", "/demo src");
  await app.waitFor("command-demo");
  await app.press("command-demo");
  expect(app.value("message")).toBe("请说明 src 的用法");
  await app.clear("message");
  await app.type("message", "/");
  await app.waitFor("command-model");
  for (const name of ["review", "plan", "test", "fork", "side", "clear", "compact"]) {
    expect(app.shows("command-" + name)).toBe(false);
  }
  expect(app.shows("command-goal")).toBe(true);
  expect(app.shows("command-usage-limits")).toBe(true);
  expect(app.layout("command-model")!.y < app.layout("command-permissions")!.y).toBe(true);
  expect(app.layout("command-usage-limits")!.y < app.layout("command-model")!.y).toBe(true);
  expect(app.layout("command-picker")?.width).toBe(app.layout("composer")?.width);
  expect(app.layout("command-model")?.height).toBe(34);
  expect(app.shows("指令与技能")).toBe(false);
  await app.keyboard.press("escape");
  expect(app.value("message")).toBe("/");
  expect(app.shows("command-picker")).toBe(false);
  await app.type("message", "tmp/file");
  expect(app.shows("command-picker")).toBe(false);
  expect(setup.commands.length).toBe(0);
});

test("daily lifecycle: failed project restoration leaves the folder picker open and the project hidden", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await add(app, "/work");
  await app.type("message", "原项目草稿");
  await app.hover("project-/work");
  await app.press("project-menu-/work");
  await app.press("移除项目 /work");
  await app.press("confirm");
  await app.waitFor("project-/work", { state: "gone" });
  await app.wait(250);
  setup.setReadOnly(true);
  await app.press("Add project");
  await app.waitFor("work");
  await app.paste("folder-search", { text: "/work" });
  await app.press("add-folder");
  await app.waitFor("未保存 · 历史库只读，请检查目录权限。");
  expect(app.shows("project-/work")).toBe(false);
  expect(app.shows("folder-search")).toBe(true);
  setup.setReadOnly(false);
  await app.press("add-folder");
  await app.waitFor("project-/work");
  await app.waitFor("folder-search", { state: "gone" });
  expect(app.value("message")).toBe("原项目草稿");
});

test("daily commands: slash skills retain arguments, accept another skill and survive a chat switch", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await app.setViewport(1000, 700);
  await app.type("message", "/check 帮我审查");
  await app.press("command-check");
  await app.waitFor("skill-check");
  expect(app.value("message")).toBe("$check 帮我审查");
  await app.keyboard.press("space");
  await app.keyboard.press("shift+4");
  await app.waitFor("command-notes");
  await app.press("command-notes");
  await app.waitFor("skill-notes");
  expect(app.shows("skill-check")).toBe(true);
  expect(app.value("message")).toBe("$check 帮我审查 $notes ");
  await app.keyboard.press("x");
  await app.keyboard.press("mod+alt+n");
  await app.waitFor("skill-notes", { state: "gone" });
  await app.press("$check 帮我审查 $notes x");
  await app.waitFor("skill-check");
  await app.waitFor("skill-notes");
  expect(app.value("message")).toBe("$check 帮我审查 $notes x");
  expect(setup.commands.length).toBe(0);
});

test("daily commands: Backspace removes a skill as a unit without opening the menu", async () => {
  const app = await workspace(false).app;
  await app.type("message", "前缀 ");
  await app.keyboard.press("shift+4");
  await app.waitFor("command-check");
  await app.keyboard.press("tab");
  await app.waitFor("skill-check");
  expect(app.value("message")).toBe("前缀 $check ");
  await app.keyboard.press("x");
  expect(app.value("message")).toBe("前缀 $check x");
  await app.keyboard.press("backspace");
  await app.keyboard.press("backspace");
  expect(app.shows("command-picker")).toBe(false);
  await app.keyboard.press("backspace");
  expect(app.shows("skill-check")).toBe(false);
  expect(app.value("message")).toBe("前缀 ");
  await app.keyboard.press("z");
  expect(app.value("message")).toBe("前缀 z");
});

test("daily controls: tabs, selects and popup triggers expose semantics and keyboard transitions", async () => {
  const app = await workspace(false).app;
  await add(app, "/work");
  expect(app.accessibility("permissions")?.expanded).toBe(false);
  await app.press("permissions");
  await app.waitFor("mode-confirm");
  expect(app.accessibility("permissions")?.expanded).toBe(true);
  expect(app.layout("mode-confirm")!.y).toBeGreaterThan(200);
  await app.keyboard.press("escape");
  expect(app.accessibility("permissions")?.expanded).toBe(false);

  expect(app.accessibility("model-picker")?.expanded).toBe(false);
  await app.press("model-picker");
  await app.waitFor("model-catalog");
  expect(app.accessibility("model-picker")?.expanded).toBe(true);
  expect(app.accessibility("favorite-filter")?.role).toBe("tab");
  expect(app.accessibility("codex-filter")?.role).toBe("tab");
  expect(app.accessibility("codex-filter")?.selected).toBe(true);
  await app.keyboard.press("escape");
  expect(app.accessibility("model-picker")?.expanded).toBe(false);

  await app.press("Toggle right sidebar");
  await app.waitFor("inspector-content");
  expect(app.accessibility("Files")?.role).toBe("tab");
  expect(app.accessibility("Changes")?.role).toBe("tab");
  expect(app.accessibility("Files")?.selected).toBe(true);
  await app.press("Changes");
  await app.press("Files");
  await app.waitFor("file-api.ts");
  expect(app.accessibility("Files")?.selected).toBe(true);
  expect(app.accessibility("Changes")?.selected).toBe(false);
  await app.press("file-api.ts");
  await app.waitFor("file-preview");
  await app.press("Files");
  await app.waitFor("file-api.ts");
  expect(app.shows("file-preview")).toBe(false);

  await app.press("Settings");
  expect(app.accessibility("settings-General")?.role).toBe("tab");
  expect(app.accessibility("settings-Appearance")?.role).toBe("tab");
  expect(app.accessibility("settings-General")?.selected).toBe(true);
  expect(app.accessibility("项目排序")?.role).toBe("combobox");
  expect(app.accessibility("项目排序")?.value).toBe("添加顺序");
  await app.press("preference-projectOrder");
  await app.waitFor("项目名称");
  await app.keyboard.press("escape");
  expect(app.shows("settings-dialog")).toBe(true);
  await app.press("preference-projectOrder");
  await app.press("最近活跃");
  expect(app.accessibility("项目排序")?.value).toBe("最近活跃");
  await app.type("settings-search", "字号");
  expect(app.accessibility("settings-General")?.selected).toBe(false);
  expect(app.shows("preference-textSize")).toBe(true);
  expect(app.value("preference-textSize")).toBe("15");
  await app.keyboard.press("escape");
  await app.keyboard.press("escape");
});

test("daily motion: model catalog honors reduced motion and click entrance", async () => {
  for (const reduced of [false, true]) {
    const app = await workspace(false, undefined, false, "", { reducedMotion: reduced }).app;
    await add(app, "/work");
    const clock = app.clock!;
    await clock.pause();
    await app.press("model-picker");
    await app.waitFor("model-catalog");
    await clock.runFor(200);
    await clock.resume();
    expect(app.shows("model-catalog")).toBe(true);
    expect(app.viewStyle("model-catalog")?.opacity).toBe(1);
    await app.keyboard.press("escape");
    expect(app.shows("model-catalog")).toBe(false);
  }
});

test("find: read-only source and Markdown use their own text without a second read", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  const path = "read me.md";
  setup.files.set(path, "# Result\n\n[Result](result.md)\n\n" + "filler\n\n".repeat(60) + "Another **Result**");
  await add(app, "/work");
  await app.press("Toggle right sidebar");
  await app.press("file-" + path);
  await app.waitFor("file-source");
  await app.keyboard.press("mod+f");
  await app.type("find-input", "Result");
  await app.waitFor("1 / 4");
  await app.press("上一处匹配");
  await app.waitFor("4 / 4");
  await app.press("预览 Markdown");
  await app.waitFor("file-markdown");
  await app.waitFor("3 / 3");
  await app.press("下一处匹配");
  await app.waitFor("1 / 3");
  await app.keyboard.press("escape");
  expect(app.shows("find-input")).toBe(false);
  expect(app.shows("file-markdown")).toBe(true);
  expect(setup.calls.filter((s) => s.startsWith("read "))).toEqual(["read /work/" + path]);
});

test("excerpt: select code, keep only part, refresh and remove independently", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  setup.files.set("api.ts", "exclude\n  alpha\n  beta\nprivate");
  await add(app, "/work");
  await app.type("message", "保留草稿");
  await app.press("Toggle right sidebar");
  await app.press("file-api.ts");
  await app.waitFor("file-source");
  await app.drag("id:file-source >> text:alpha", { x: -22, y: 40 });
  await app.keyboard.press("mod+up");
  await app.keyboard.press("down");
  await app.keyboard.press("shift+down");
  await app.keyboard.press("shift+down");
  await app.waitFor("file-quote");
  await app.press("file-quote");
  await app.waitFor("quote-chip-1");
  expect(app.shows("file-quote")).toBe(false);
  expect(app.texts("quote-chip-1")).toEqual(["api.ts:2-3"]);
  expect(app.value("message")).toBe("保留草稿");
  await app.wait(50);
  await app.drag("id:file-source >> text:beta", { x: -12, y: 0 });
  await app.keyboard.press("mod+a");
  await app.press("file-quote");
  await app.waitFor("quote-chip-2");
  setup.files.set("api.ts", "changed");
  await app.press("Refresh");
  await app.waitUntil(() => app.value("file-source") === "changed");
  await app.press("quote-chip-1");
  await app.waitFor("excerpt-text");
  expect(app.value("excerpt-text")).toBe("  alpha\n  beta\n");
  await app.drag("id:excerpt-text >> text:beta", { x: -12, y: 0 });
  await app.keyboard.press("mod+up");
  await app.keyboard.press("down");
  await app.keyboard.press("shift+down");
  await app.press("excerpt-trim");
  expect(app.value("excerpt-text")).toBe("  beta\n");
  await app.type("quote-comment-input", "看看这里");
  await app.press("quote-comment-save");
  expect(app.texts("quote-chip-1")).toEqual(["看看这里api.ts:3"]);
  await app.press("quote-chip-2");
  await app.waitFor("excerpt-remove");
  await app.press("excerpt-remove");
  expect(app.shows("quote-chip-2")).toBe(false);
  await app.press("quote-chip-1");
  await app.waitFor("excerpt-text");
  expect(app.value("excerpt-text")).toBe("  beta\n");
  expect(app.value("quote-comment-input")).toBe("看看这里");
  await app.keyboard.press("escape");
  expect(app.value("message")).toBe("保留草稿");
});

test("excerpt: rendered Markdown captures visible text only and changing views drops pending selections", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  setup.files.set("read me.md", "# Title\n\n[check this selected text](private.html)");
  await add(app, "/work");
  await app.press("Toggle right sidebar");
  await app.press("file-read me.md");
  await app.waitFor("file-source");
  await app.drag("id:file-source >> text:# Title", { x: 16, y: 0 });
  expect(app.shows("file-quote")).toBe(true);
  await app.press("预览 Markdown");
  expect(app.shows("file-quote")).toBe(false);
  await app.drag("id:file-markdown >> text:check this selected text >> nth=1", { x: -145, y: 0 });
  await app.waitFor("file-quote");
  await app.keyboard.press("mod+c");
  const selected = app.clipboard();
  expect(!!selected?.trim()).toBe(true);
  await app.press("file-quote");
  await app.waitFor("quote-chip-1");
  expect(app.texts("quote-chip-1")).toEqual(["read me.md · 预览"]);
  await app.press("quote-chip-1");
  await app.waitFor("excerpt-text");
  expect(app.value("excerpt-text")).toBe(selected);
  expect(app.value("excerpt-text")?.includes("private.html")).toBe(false);
});

test("project logo: validates stored data and extracts default initial", () => {
  const validPng = "data:image/png;base64,iVBORw0KGgo=";
  const validJpeg = "data:image/jpeg;base64,/9j/4AAQ";
  const validSvg = "data:image/svg+xml;base64,PHN2Zz4=";
  expect(isValidProjectLogo(validPng)).toBe(true);
  expect(isValidProjectLogo(validJpeg)).toBe(true);
  expect(isValidProjectLogo(validSvg)).toBe(true);
  expect(isValidProjectLogo("data:text/html;base64,PHNjcmlwdD4=")).toBe(false);
  expect(isValidProjectLogo("https://example.org/logo.png")).toBe(false);
  expect(isValidProjectLogo("data:image/png;base64,abc")).toBe(false);
  expect(isValidProjectLogo("")).toBe(false);
  expect(isValidProjectLogo(123)).toBe(false);
  expect(isValidProjectLogo("data:image/png;base64," + "A".repeat(100_000))).toBe(false);
  const parsed = parseStoredProjectLogos(JSON.stringify({
    good: validPng,
    svg: validSvg,
    bad: "data:text/html;base64,PHNjcmlwdD4=",
    "": validPng,
  }));
  expect(parsed.good).toBe(validPng);
  expect(parsed.svg).toBe(validSvg);
  expect("bad" in parsed).toBe(false);
  expect("" in parsed).toBe(false);
  expect(Object.getPrototypeOf(parsed)).toBe(null);
  expect(Object.keys(parseStoredProjectLogos("not-json"))).toEqual([]);
  expect(Object.keys(parseStoredProjectLogos("[]"))).toEqual([]);
  expect(projectInitial("kavo")).toBe("K");
  expect(projectInitial("  alpha")).toBe("A");
  expect(projectInitial("中文项目")).toBe("中");
  expect(projectInitial("")).toBe("?");
  expect(projectInitial("   ")).toBe("?");
});

test("project logo: searchable repo picker, settings selector, external picker and reset", async () => {
  const validPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const setup = workspace(false, undefined, false, "", {
    native: {
      "LocalStore.prepareProjectLogo": (bytes: Uint8Array) => {
        if (bytes[0] === 0) throw new Error("无法读取图标，请使用有效的 PNG、JPEG、WebP、SVG 或 ICNS。");
        return validPng;
      },
      "Projects.imageFiles": (path: string, _id: string, query: string) => {
        if (path === "/other") return { files: ["brand/logo.png"], truncated: false };
        if (query.trim().toLowerCase() === "late") {
          return { files: ["deep/late-icon.icns"], truncated: false };
        }
        return {
          files: ["assets/app-icon.png", "assets/broken.png", "docs/banner.webp"],
          truncated: true,
        };
      },
      "Projects.imagePreview": (_path: string, _id: string, file: string) => {
        if (file.endsWith("broken.png")) throw new Error("无法读取图标，请使用有效的 PNG、JPEG、WebP、SVG 或 ICNS。");
        return validPng;
      },
    },
  });
  const app = await setup.app;
  await add(app, "/work");
  await add(app, "/other");
  expect(app.texts("project-row-/work")).toEqual(["Wwork"]);
  await app.hover("message");
  await app.hover("project-/work");
  await app.waitFor("project-info-/work");
  expect(app.texts("project-info-/work")[0].startsWith("Wwork")).toBe(true);
  await app.press("project-menu-/work");
  expect(app.shows("设置项目图标")).toBe(true);
  expect(app.shows("恢复默认图标")).toBe(false);
  await app.press("设置项目图标");
  await app.waitFor("project-logo-picker");
  await app.waitFor("logo-file-assets/app-icon.png");
  await app.waitFor("logo-thumb-assets/app-icon.png");
  expect(app.shows("仅显示前 200 项结果，请输入更具体的关键词缩小范围，或从本地文件选择。")).toBe(true);
  await app.type("logo-file-search", "late");
  await app.waitFor("logo-file-deep/late-icon.icns");
  expect(app.shows("仅显示前 200 项结果，请输入更具体的关键词缩小范围，或从本地文件选择。")).toBe(false);
  await app.clear("logo-file-search");
  await app.type("logo-file-search", "broken");
  await app.waitFor("logo-file-assets/broken.png");
  expect(app.shows("logo-file-assets/app-icon.png")).toBe(false);
  await app.keyboard.press("enter");
  await app.waitFor("logo-picker-error");
  expect(app.shows("project-logo-picker")).toBe(true);
  expect(app.texts("project-row-/work")).toEqual(["Wwork"]);
  app.onPick(() => null);
  await app.press("logo-pick-external");
  await app.wait(80);
  expect(app.shows("project-logo-picker")).toBe(true);
  expect(app.storage()["kavo.projectLogos.v1"]).toBeUndefined();
  app.onPick(() => [{ name: "bad.svg", type: "image/svg+xml", data: new Uint8Array([0, 1]) }]);
  await app.press("logo-pick-external");
  await app.waitFor("无法读取图标，请使用有效的 PNG、JPEG、WebP、SVG 或 ICNS。");
  expect(app.shows("project-logo-picker")).toBe(true);
  await app.clear("logo-file-search");
  await app.waitFor("logo-file-assets/app-icon.png");
  await app.keyboard.press("enter");
  await app.waitUntil(() => !!app.storage()["kavo.projectLogos.v1"]);
  await app.waitFor("project-logo-picker", { state: "gone" });
  const saved = JSON.parse(app.storage()["kavo.projectLogos.v1"]) as Record<string, string>;
  const workId = Object.keys(saved)[0];
  expect(saved[workId]).toBe(validPng);
  expect(app.shows("id:project-row-/work >> id:project-logo-image-" + workId)).toBe(true);
  expect(app.texts("project-row-/work")).toEqual(["work"]);
  await app.hover("message");
  await app.hover("project-/work");
  await app.waitFor("project-info-/work");
  expect(app.shows("id:project-info-/work >> id:project-logo-image-" + workId)).toBe(true);
  await app.press("项目导航设置");
  await app.waitFor("settings-project-logo-section");
  expect(app.shows("settings-project-logo-reset")).toBe(true);
  await app.press("settings-project-logo-pick");
  await app.waitFor("project-logo-picker");
  await app.keyboard.press("escape");
  await app.waitFor("project-logo-picker", { state: "gone" });
  expect(app.shows("settings-dialog")).toBe(true);
  await app.press("选择要设置的项目");
  await app.press("text:/other");
  await app.press("settings-project-logo-pick");
  await app.waitFor("logo-file-brand/logo.png");
  await app.press("logo-file-brand/logo.png");
  await app.waitFor("project-logo-picker", { state: "gone" });
  const both = JSON.parse(app.storage()["kavo.projectLogos.v1"]) as Record<string, string>;
  const otherId = Object.keys(both).find((id) => id !== workId)!;
  expect(both[otherId]).toBe(validPng);
  await app.press("选择要设置的项目");
  await app.press("id:settings-project-option-" + workId);
  await app.waitFor("settings-project-logo-reset");
  await app.press("settings-project-logo-reset");
  await app.waitUntil(() => !(workId in JSON.parse(app.storage()["kavo.projectLogos.v1"])));
  expect(app.shows("settings-project-logo-reset")).toBe(false);
  await app.keyboard.press("escape");
  await app.waitFor("settings-dialog", { state: "gone" });
  expect(app.texts("project-row-/work")).toEqual(["Wwork"]);
  expect(app.shows("id:project-row-/other >> id:project-logo-image-" + otherId)).toBe(true);
});
