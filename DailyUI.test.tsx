import { expect, open, test } from "nsh/test";
import { mention } from "./components/workspace/daily/mention";

function workspace(missing = true, models?: (path: string) => string) {
  const calls: string[] = [];
  const commands: string[] = [];
  const references: string[][] = [];
  let missingFile = false;
  const app = open("./App.tsx", {
    platform: "macos",
    width: 1512,
    height: 949,
    clock: {},
    modules: {
      "kavo-native": {
        "LocalStore.load": () => JSON.stringify({ snapshot: null, receipts: [] }),
        "LocalStore.save": () => {},
        "Projects.folders": (path: string) => {
          calls.push("folders " + path);
          if (path === "/missing") return { path, entries: [], errorKind: "notFound" };
          return { path, entries: path === "~" ? ["work"] : [] };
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
        "Projects.entries": (path: string, _identity: string, dir: string) => {
          calls.push("entries " + path + "/" + dir);
          return dir
            ? [{ name: "说明.md", directory: false }]
            : [
                { name: "docs", directory: true },
                { name: "read me.md", directory: false },
                { name: "api.ts", directory: false },
                { name: "app.ts", directory: false },
              ];
        },
        "Projects.read": (path: string, _identity: string, file: string) => {
          calls.push("read " + path + "/" + file);
          if (file === "removed.txt") throw new Error("文件已删除");
          return "文档内容 · " + path;
        },
        "Projects.changes": (path: string) => {
          calls.push("changes " + path);
          return {
            branch: "feature/new",
            files: [" M docs/说明.md", "?? 新目录/foo.txt", " D removed.txt"],
          };
        },
        "CodexModels.list": (path: string, command: string) => {
          calls.push("models " + path);
          commands.push(command);
          if (models) return models(path);
          if (missing) throw new Error("Codex CLI 未安装");
          return JSON.stringify([
            { id: "test", name: "Test", isDefault: true, efforts: [], defaultEffort: "" },
          ]);
        },
      },
    },
  });
  return {
    app,
    calls,
    commands,
    references,
    removeFile: () => {
      missingFile = true;
    },
  };
}

test("daily: empty startup and keyboard navigation stay local", async () => {
  const setup = workspace();
  const app = await setup.app;
  expect(app.windowIds()).toEqual(["main"]);
  expect(app.shows("从本地项目开始")).toBe(true);
  expect(app.shows("添加项目")).toBe(true);
  expect(app.layout("sidebar")?.width).toBe(264);
  expect(app.layout("workspace")?.x).toBe(264);
  expect(app.layout("workspace")?.y).toBe(8);
  expect(app.shows("project-holt")).toBe(false);
  expect(app.shows("搭建 NSH 主窗口")).toBe(false);
  expect(app.shows("message")).toBe(false);
  expect(app.shows("Scheduled")).toBe(false);
  await app.keyboard.press("mod+b");
  await app.setViewport(800, 600);
  expect(app.layout("workspace")?.x).toBe(8);
  expect(app.layout("add-project")?.clipped).toBe(false);
  await app.keyboard.press("1");
  expect(setup.calls).toEqual([]);
  await app.press("add-project");
  await app.waitFor("work");
  await app.keyboard.press("escape");
  expect(app.shows("folder-search")).toBe(false);
  expect(setup.calls).toEqual(["folders ~"]);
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
  expect(app.shows("welcome")).toBe(true);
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
  expect(app.shows("folder-search")).toBe(false);
  expect(app.shows("想在 项目 A 中做什么？")).toBe(true);
  expect(app.shows(path)).toBe(true);
  expect(app.shows("welcome")).toBe(false);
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
  await app.press("新建会话");
  expect(app.value("message")).toBe("同目录新稿");
});

test("daily: setting a CLI is explicit and never launches it on apply or cancel", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await app.press("Settings");
  await app.clear("codex-command");
  await app.type("codex-command", "/path with space/codex");
  await app.press("Cancel");
  await app.keyboard.press("mod+,");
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

test("daily: both dividers and the narrow drawer preserve the focused draft", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await add(app, "/project");
  await app.type("message", "text");
  await app.drag("resize-right", { x: 36 });
  expect(app.layout("sidebar")?.width).toBe(300);
  await app.press("Toggle right sidebar");
  await app.press("Session menu");
  await app.keyboard.press("escape");
  expect(app.shows("重命名会话")).toBe(false);
  await app.drag("resize-left", { x: -62 });
  expect(app.layout("right-panel")?.width).toBe(372);
  await app.setViewport(800, 600);
  expect(app.shows("sidebar")).toBe(false);
  expect(app.layout("conversation")?.width).toBeGreaterThanOrEqual(474);
  expect(app.layout("message")?.clipped).toBe(false);
  await app.keyboard.press("mod+b");
  expect(app.shows("sidebar")).toBe(true);
  expect(app.layout("conversation")?.width).toBeGreaterThanOrEqual(474);
  await app.keyboard.press("escape");
  expect(app.shows("sidebar")).toBe(false);
  expect(app.shows("right-panel")).toBe(true);
  await app.setViewport(1512, 949);
  expect(app.layout("sidebar")?.width).toBe(300);
  expect(app.layout("right-panel")?.width).toBe(372);
  await app.keyboard.press("mod+alt+b");
  await app.keyboard.press("mod+b");
  expect(app.shows("sidebar")).toBe(false);
  expect(app.shows("right-panel")).toBe(false);
  await app.keyboard.press("x");
  expect(app.value("message")).toBe("textx");
  expect(setup.commands.length).toBe(1);
});

test("daily: the inspector reads the selected project only and distinguishes deleted files", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await add(app, "/work");
  await rename(app, "文档");
  await add(app, "/other");
  await app.press("Toggle right sidebar");
  await app.press("file-docs");
  await app.press("file-说明.md");
  expect(app.shows("文档内容 · /other")).toBe(true);
  await app.press("Close panel");
  await app.press("Toggle right sidebar");
  expect(app.shows("文档内容 · /other")).toBe(true);
  await app.press("文档");
  expect(app.shows("文档内容 · /other")).toBe(false);
  await app.press("Changes");
  expect(app.shows("feature/new")).toBe(true);
  await app.press("change-docs/说明.md");
  expect(app.shows("文档内容 · /work")).toBe(true);
  await app.press("Back");
  await app.press("change-新目录/foo.txt");
  expect(app.shows("文档内容 · /work")).toBe(true);
  await app.press("Back");
  await app.press("change-removed.txt");
  expect(app.shows("文件已删除")).toBe(true);
  expect(app.shows("file-preview")).toBe(false);
  expect(setup.calls.filter((s) => s.startsWith("read "))).toEqual([
    "read /other/docs/说明.md",
    "read /work/docs/说明.md",
    "read /work/新目录/foo.txt",
    "read /work/removed.txt",
  ]);
});

test("daily: scrolling a long sidebar survives toggling and adjusting both columns", async () => {
  const setup = workspace(false);
  const app = await setup.app;
  await app.setViewport(1060, 600);
  await add(app, "/project");
  await rename(app, "起点");
  for (let i = 0; i < 20; i++) await app.keyboard.press("mod+n");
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

test("daily models: favorite, search and cancel leave the applied model and draft unchanged", async () => {
  const setup = workspace(false, catalog);
  const app = await setup.app;
  await add(app, "/work");
  await app.type("message", "还没发送");
  await app.press("model-picker");
  await app.press("favorite-basic");
  await app.press("favorite-filter");
  expect(app.shows("model-pro")).toBe(false);
  expect(app.shows("model-basic")).toBe(true);
  await app.type("model-search", "pro");
  expect(app.shows("未找到模型")).toBe(true);
  await app.clear("model-search");
  await app.press("model-basic");
  expect(app.shows("effort-high")).toBe(false);
  await app.press("model-cancel");
  expect(app.shows("Pro")).toBe(true);
  expect(app.shows("low")).toBe(true);
  await app.keyboard.press("1");
  expect(app.value("message")).toBe("还没发送1");
  await app.press("model-picker");
  await app.press("effort-high");
  expect(app.shows("Thorough")).toBe(true);
  await app.press("model-apply");
  expect(app.shows("high")).toBe(true);
  await app.press("model-picker");
  await app.press("favorite-filter");
  await app.press("model-basic");
  await app.press("model-apply");
  expect(app.shows("Basic")).toBe(true);
  expect(app.shows("high")).toBe(false);
  await app.press("model-picker");
  await app.press("model-pro");
  expect(app.shows("Thorough")).toBe(true);
  await app.press("model-apply");
  expect(app.shows("high")).toBe(true);
  expect(setup.commands.length).toBe(1);
});

test("daily models: keyboard selection and Escape in a compact split never send", async () => {
  const setup = workspace(false, catalog);
  const app = await setup.app;
  await add(app, "/work");
  await app.setViewport(800, 600);
  await app.press("Toggle right sidebar");
  await app.type("message", "草稿");
  const before = setup.calls.length;
  await app.press("model-picker");
  await app.type("model-search", "pro");
  await app.submit("model-search");
  expect(app.shows("effort-high")).toBe(true);
  await app.keyboard.press("down");
  await app.keyboard.press("enter");
  expect(app.shows("Thorough")).toBe(true);
  await app.keyboard.press("mod+enter");
  expect(app.shows("model-apply")).toBe(false);
  expect(app.shows("high")).toBe(true);
  await app.press("model-picker");
  await app.press("model-basic");
  await app.keyboard.press("escape");
  expect(app.shows("right-panel")).toBe(true);
  expect(app.shows("Pro")).toBe(true);
  await app.press("permissions");
  await app.keyboard.press("down");
  await app.keyboard.press("enter");
  expect(app.shows("逐次确认")).toBe(true);
  expect(app.value("message")).toBe("草稿");
  expect(setup.calls.length).toBe(before);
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
  await app.press("model-retry");
  expect(app.shows("Codex 暂无可用模型")).toBe(true);
  await app.press("model-picker");
  await app.press("model-retry");
  await app.waitFor("model-pro");
  await app.press("model-apply");
  expect(app.accessibility("send")?.disabled).toBe(false);
  expect(app.value("message")).toBe("未完成的草稿");
  expect(app.shows("transcript")).toBe(false);
  expect(setup.commands.length).toBe(3);
});

const root = import.meta.url.replace(/^asset:/, "").replace(/[^/]+$/, "");
async function localProject() {
  const app = await open("./App.tsx", {
    platform: "macos",
    width: 1512,
    height: 949,
    modules: {
      "kavo-native": {
        "LocalStore.load": () => JSON.stringify({ snapshot: null, receipts: [] }),
        "LocalStore.save": () => {},
      },
    },
  });
  await app.waitFor("add-project");
  await app.press("Settings");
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
test("daily models: a delayed first catalog cannot follow the active chat", async () => {
  const app = await localProject();
  await openLocal(app, "tests");
  await app.type("message", "甲");
  await openLocal(app, "ext");
  await app.type("message", "乙");
  await app.waitFor("other-folder");
  await app.wait(300);
  await app.press("model-picker");
  expect(app.shows("model-only-here")).toBe(false);
  expect(app.shows("model-other-folder")).toBe(true);
  await app.press("model-cancel");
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
  await app.press("model-apply");
  await app.press("model-picker");
  await app.press("model-basic");
  await app.press("Refresh Codex models");
  await app.waitFor("请登录 Codex");
  expect(app.shows("model-pro")).toBe(false);
  expect(app.shows("model-basic")).toBe(false);
  expect(app.shows("effort-high")).toBe(false);
  expect(app.accessibility("model-apply")?.disabled).toBe(true);
  await app.keyboard.press("mod+enter");
  expect(app.shows("请登录 Codex")).toBe(true);
  await app.press("model-cancel");
  expect(app.accessibility("send")?.disabled).toBe(true);
  await app.submit("message");
  expect(setup.commands.length).toBe(2);
  await app.press("model-retry");
  await app.waitFor("Pro");
  expect(app.shows("high")).toBe(true);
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
