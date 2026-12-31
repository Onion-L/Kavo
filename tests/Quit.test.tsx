import { expect, open, test } from "nsh/test";
import type { Snapshot } from "../components/workspace/contracts";

async function workspace() {
  const saves: Snapshot[] = [];
  const calls: string[] = [];
  const hold = { fail: false, stale: false, attempts: 0, delay: undefined as Promise<void> | undefined };
  async function checkWrite() {
    hold.attempts++;
    if (hold.delay) await hold.delay;
    if (hold.stale) throw new Error("store.staleRevision");
    if (hold.fail) throw new Error("store.readOnly");
  }
  const app = await open("../App.tsx", {
    platform: "macos",
    width: 800,
    height: 600,
    clock: {},
    modules: {
      "kavo-native": {
        "LocalStore.load": () => {
          calls.push("load");
          return JSON.stringify({ snapshot: null, receipts: [] });
        },
        "LocalStore.save": async (raw: string) => {
          await checkWrite();
          saves.push(JSON.parse(raw));
        },
        "LocalStore.saveDraft": checkWrite,
        "Projects.standalone": () => ({ path: "/isolated", identity: "solo:3:1" }),
        "Projects.folders": (path: string) => ({ path, entries: path === "~" ? ["project"] : [] }),
        "Projects.inspect": () => ({ path: "/project", identity: "3:7" }),
        "Projects.validate": () => {
          calls.push("validate");
        },
        "CodexModels.list": () => {
          calls.push("models");
          return JSON.stringify([
            { id: "test", name: "Test", isDefault: true, efforts: [], defaultEffort: "" },
          ]);
        },
        "CodexModels.source": () => {
          calls.push("source");
          throw new Error("测试检查已结束");
        },
      },
    },
  });
  await app.waitFor("add-project");
  await app.press("add-project");
  await app.waitFor("project");
  await app.paste("folder-search", { text: "/project" });
  await app.press("add-folder");
  await app.waitFor("message");
  await app.wait(250);
  await app.type("message", "待发送");
  return { app, saves, calls, hold };
}

function delayed() {
  return open("./QuitFlow.tsx", { platform: "macos", width: 800, height: 600, clock: {} });
}

test("quit: closing and reopening the last window preserves the draft", async () => {
  const { app, calls, saves } = await workspace();
  await app.window("main").pressClose();
  expect(app.windowIds()).toEqual([]);
  expect(app.quit()).toBe(false);
  await app.reopen();
  await app.waitFor("message");
  expect(app.value("message")).toBe("待发送");
  expect(saves.at(-1)?.sessions[0].draft.text).toBe("待发送");
  expect(calls).toEqual(["load", "validate", "models"]);
});

test("quit: a hidden active task asks first, escape returns, stop waits for the last save", async () => {
  const app = await delayed();
  await app.press("start");
  await app.window("main").pressClose();
  await app.wait(550);
  await app.quitRequest();
  await app.waitFor("quit-return");
  await app.keyboard.press("escape");
  expect(app.shows("quit-confirm")).toBe(false);
  expect(app.shows("active")).toBe(true);
  expect(app.shows("writes=1,stops=0")).toBe(true);
  await app.quitRequest();
  await app.window("main").pressClose();
  expect(app.windowIds()).toEqual(["main"]);
  await app.press("quit-confirm");
  await app.quitRequest();
  expect(app.accessibility("quit-confirm")?.disabled).toBe(true);
  await app.wait(450);
  expect(app.quit()).toBe(false);
  await app.wait(400);
  expect(app.quit()).toBe(true);
});

test("quit: a task finishing while deciding leaves an explicit save or return choice", async () => {
  const app = await delayed();
  await app.press("short");
  await app.quitRequest();
  await app.waitFor("停止并退出");
  await app.wait(900);
  await app.waitFor("保存并退出");
  expect(app.quit()).toBe(false);
  await app.press("quit-return");
  expect(app.shows("idle")).toBe(true);
  expect(app.shows("writes=0,stops=0")).toBe(true);
});

test("quit: failed saves keep the latest draft and retry never starts a turn", async () => {
  const { app, saves, hold, calls } = await workspace();
  hold.fail = true;
  await app.window("main").pressClose();
  await app.waitFor("save-retry");
  await app.quitRequest();
  await app.waitFor("重试保存并退出");
  expect(app.quit()).toBe(false);
  await app.press("quit-return");
  await app.type("message", "修改");
  await app.quitRequest();
  await app.waitFor("重试保存并退出");
  hold.fail = false;
  await app.press("quit-confirm");
  await app.waitUntil(() => app.quit());
  expect(saves.at(-1)?.sessions[0].draft.text).toBe("待发送修改");
  expect(calls).toEqual(["load", "validate", "models"]);
});

test("quit: a stale workspace can leave without overwriting the other window", async () => {
  const { app, hold, saves } = await workspace();
  hold.stale = true;
  const writes = saves.length;
  await app.wait(250);
  await app.quitRequest();
  await app.waitFor("保存失败，尚未退出");
  expect(app.quit()).toBe(false);
  expect(app.shows("重试保存并退出")).toBe(false);
  await app.press("quit-return");
  expect(app.value("message")).toBe("待发送");
  const attempts = hold.attempts;
  await app.type("message", "修改");
  await app.wait(250);
  await app.press("save-conflict");
  await app.waitFor("放弃更改并退出");
  await app.keyboard.press("escape");
  expect(app.value("message")).toBe("待发送修改");
  await app.quitRequest();
  await app.waitFor("放弃更改并退出");
  await app.press("quit-confirm");
  await app.waitUntil(() => app.quit());
  expect(hold.attempts).toBe(attempts);
  expect(saves.length).toBe(writes);
});

test("quit: closing and quitting an already saved window do not advance the shared revision", async () => {
  const { app, hold } = await workspace();
  await app.wait(250);
  expect(app.shows("save-retry")).toBe(false);
  const writes = hold.attempts;
  hold.stale = true;
  await app.window("main").pressClose();
  await app.wait(100);
  expect(hold.attempts).toBe(writes);
  await app.quitRequest();
  await app.waitUntil(() => app.quit());
  expect(hold.attempts).toBe(writes);
});

test("quit: an in-flight autosave must finish before the window can exit", async () => {
  const { app, hold } = await workspace();
  let release!: () => void;
  hold.delay = new Promise<void>((resolve) => { release = resolve; });
  const writes = hold.attempts;
  await app.wait(250);
  expect(hold.attempts).toBe(writes + 1);
  await app.quitRequest();
  await app.wait(50);
  expect(app.quit()).toBe(false);
  hold.stale = true;
  release();
  await app.waitFor("放弃更改并退出");
  expect(app.quit()).toBe(false);
  expect(hold.attempts).toBe(writes + 1);
});

test("quit: a second instance can reopen the store once the first quits", async () => {
  let locked = true;
  let writes = 0;
  const app = await open("../App.tsx", {
    platform: "macos", width: 800, height: 600, clock: {},
    modules: { "kavo-native": {
      "LocalStore.load": () => {
        if (locked) throw new Error("store.inUse");
        return JSON.stringify({ snapshot: null, receipts: [] });
      },
      "LocalStore.save": () => { writes++; },
      "Projects.standalone": () => ({ path: "/isolated", identity: "solo:3:1" }),
    } },
  });
  await app.wait(100);
  expect(app.shows("重新打开记录")).toBe(true);
  await app.press("reopen-history");
  await app.waitFor("重新打开记录");
  expect(app.shows("message")).toBe(false);
  expect(writes).toBe(0);
  locked = false;
  await app.press("reopen-history");
  await app.waitFor("message");
  expect(app.shows("重新打开记录")).toBe(false);
});

test("quit: repeated idle quit requests wait for one outstanding write", async () => {
  const app = await delayed();
  await app.quitRequest();
  await app.wait(300);
  await app.quitRequest();
  expect(app.quit()).toBe(false);
  await app.wait(250);
  expect(app.quit()).toBe(true);
});
