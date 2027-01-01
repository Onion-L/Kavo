import { expect, open, test } from "nsh/test";

async function line(app: Awaited<ReturnType<typeof open>>, text: string) {
  for (const ch of text) await app.keyboard.press(ch);
  await app.keyboard.press("enter");
}

async function openTerminal(draft = "原会话") {
  const app = await open("../App.tsx", {
    platform: "macos", width: 1120, height: 740,
    modules: { "kavo-native": {
      "LocalStore.saveChanges": () => {},
      "LocalStore.saveDraft": () => {},
      "LocalStore.select": () => {},
    } },
  });
  await app.waitFor("message");
  await app.type("message", draft);
  await app.press("Toggle terminal");
  await app.waitFor("PTY ready");
  return app;
}

test("terminal: floating actions split real shells, stack the group and switch without mixing input", async () => {
  const app = await openTerminal();
  expect(app.shows("左右分屏")).toBe(true);
  expect(app.shows("上下分屏")).toBe(true);
  expect(app.shows("新建终端")).toBe(true);
  expect(app.shows("terminal-sidebar")).toBe(false);
  const top = app.layout("terminal-panel")!.y;
  expect(app.layout("terminal-screen-1")!.y - top).toBeLessThan(12);
  const bar = app.layout("terminal-tools")!;
  expect(bar.height).toBeLessThanOrEqual(26);
  expect(bar.y - top).toBeLessThanOrEqual(10);
  const panel = app.layout("terminal-panel")!;
  expect(panel.x + panel.width - bar.x - bar.width).toBe(8);
  const buttons = ["左右分屏", "上下分屏", "新建终端", "结束终端", "收起终端"];
  for (let i = 1; i < buttons.length; i++) {
    expect(app.layout(buttons[i])!.x).toBeGreaterThan(app.layout(buttons[i - 1])!.x);
  }
  await line(app, "alpha");
  await app.waitFor("received [alpha]");
  await app.press("左右分屏");
  await app.waitFor("terminal-sidebar");
  await app.waitFor("id:terminal-screen-2 >> text:PTY ready");
  await app.waitUntil(() => app.accessibility("send")?.disabled === true);
  expect(app.layout("terminal-screen-2")!.x).toBeGreaterThan(app.layout("terminal-screen-1")!.x);
  expect(app.layout("terminal-screen-2")!.y).toBe(app.layout("terminal-screen-1")!.y);
  await line(app, "beta");
  await app.waitFor("id:terminal-screen-2 >> text:received [beta]");
  expect(app.shows("id:terminal-screen-1 >> text:received [beta]")).toBe(false);
  await app.press("received [alpha]");
  await app.press("上下分屏");
  await app.waitFor("id:terminal-screen-3 >> text:PTY ready");
  const middle = app.layout("terminal-screen-3")!;
  expect(middle.x).toBe(app.layout("terminal-screen-1")!.x);
  expect(middle.y).toBeGreaterThan(app.layout("terminal-screen-1")!.y);
  expect(middle.y).toBeLessThan(app.layout("terminal-screen-2")!.y);
  await app.press("新建终端");
  await app.waitFor("id:terminal-screen-4 >> text:PTY ready");
  expect(app.shows("received [alpha]")).toBe(false);
  await line(app, "delta");
  await app.waitFor("received [delta]");
  await app.press("terminal-select-2");
  await app.waitFor("received [alpha]");
  await app.waitFor("received [beta]");
  expect(app.shows("received [delta]")).toBe(false);
  await app.press("收起终端");
  await app.keyboard.press("ctrl+`");
  await app.waitFor("received [beta]");
  await line(app, "again");
  await app.waitFor("id:terminal-screen-2 >> text:received [again]");
  await app.press("terminal-group-4");
  await app.waitFor("received [delta]");
  expect(app.value("message")).toBe("原会话");
  await app.quitRequest();
  await app.press("quit-confirm");
  await app.waitUntil(() => app.quit());
}, 30000);

test("terminal: shortcuts respect focus, the four-pane limit and the active group", async () => {
  const app = await openTerminal();
  await app.keyboard.press("mod+d");
  await app.waitFor("id:terminal-screen-2 >> text:PTY ready");
  await app.keyboard.press("mod+shift+d");
  await app.waitFor("id:terminal-screen-3 >> text:PTY ready");
  await app.keyboard.press("mod+shift+d");
  await app.waitFor("id:terminal-screen-4 >> text:PTY ready");
  expect(app.accessibility("左右分屏")?.disabled).toBe(true);
  expect(app.accessibility("上下分屏")?.disabled).toBe(true);
  await app.keyboard.press("mod+d");
  expect(app.shows("terminal-screen-5")).toBe(false);
  await app.setViewport(780, 520);
  expect(app.layout("terminal-screen-4")!.height).toBeGreaterThanOrEqual(18);
  expect(app.layout("terminal-tools")!.clipped).toBe(false);
  expect(app.layout("composer")!.clipped).toBe(false);
  await app.keyboard.press("mod+n");
  await app.waitFor("id:terminal-screen-5 >> text:PTY ready");
  expect(app.accessibility("左右分屏")?.disabled).toBe(false);
  expect(app.shows("terminal-screen-4")).toBe(false);
  await app.keyboard.press("mod+shift+]");
  await app.waitFor("terminal-screen-1");
  await app.waitUntil(() => app.accessibility("send")?.disabled === true);
  await app.setViewport(1120, 740);
  await line(app, "one");
  await app.waitFor("id:terminal-screen-1 >> text:received [one]");
  await app.keyboard.press("mod+shift+[");
  await app.waitFor("terminal-screen-5");
  await app.waitUntil(() => app.accessibility("send")?.disabled === true);
  await app.keyboard.press("mod+w");
  await app.waitFor("end-terminal");
  await app.keyboard.press("escape");
  await app.waitUntil(() => app.accessibility("send")?.disabled === true);
  await line(app, "five");
  await app.waitFor("received [five]");
  await app.keyboard.press("mod+w");
  await app.press("end-terminal");
  await app.waitFor("terminal-screen-4");
  await app.waitUntil(() => app.accessibility("send")?.disabled === true);
  await line(app, "last");
  await app.waitFor("id:terminal-screen-4 >> text:received [last]");
  await app.press("terminal-select-3");
  await app.waitUntil(() => app.accessibility("send")?.disabled === true);
  await line(app, "exit");
  await app.waitFor("terminal-screen-3", { state: "gone" });
  await app.waitUntil(() => app.accessibility("send")?.disabled === true);
  await line(app, "neighbor");
  await app.waitFor("id:terminal-screen-4 >> text:received [neighbor]");
  expect(app.accessibility("上下分屏")?.disabled).toBe(false);
  expect(app.value("message")).toBe("原会话");
  await app.press("收起终端");
  await app.keyboard.press("mod+n");
  await app.waitFor("terminal-panel", { state: "gone" });
  expect(app.value("message")).toBe("");
  await app.quitRequest();
  await app.press("quit-confirm");
  await app.waitUntil(() => app.quit());
}, 30000);

test("terminal: closing a background row preserves the selected shell, exiting the last one returns to chat", async () => {
  const app = await openTerminal();
  await app.press("左右分屏");
  await app.waitFor("id:terminal-screen-2 >> text:PTY ready");
  await app.press("新建终端");
  await app.waitFor("id:terminal-screen-3 >> text:PTY ready");
  await app.hover("terminal-select-1");
  await app.press("terminal-close-1");
  await app.waitFor("结束终端 1 并清除输出？");
  await app.press("end-terminal");
  await app.waitFor("terminal-select-1", { state: "gone" });
  expect(app.shows("terminal-screen-3")).toBe(true);
  await line(app, "exit");
  await app.waitFor("id:terminal-screen-2 >> text:PTY ready");
  await app.waitUntil(() => app.accessibility("send")?.disabled === true);
  expect(app.shows("terminal-sidebar")).toBe(false);
  await line(app, "exit");
  await app.waitFor("terminal-panel", { state: "gone" });
  await app.keyboard.press("x");
  expect(app.value("message")).toBe("原会话x");
  await app.quitRequest();
  await app.waitUntil(() => app.quit());
}, 30000);

test("terminal: PTY input, resize, view recovery and shutdown stay with the original chat", async () => {
  const writes: string[] = [];
  const app = await open("../App.tsx", {
    platform: "macos", width: 1120, height: 740,
    modules: {
      "kavo-native": {
        "LocalStore.saveChanges": (raw: string) => { writes.push(raw); },
        "LocalStore.saveDraft": (...args: unknown[]) => { writes.push(JSON.stringify(args)); },
        "LocalStore.select": () => {},
      },
    },
  });
  await app.waitFor("message");
  await app.press("new-standalone");
  await app.waitFor("我们来做些什么？");
  await app.type("message", "终端原稿");
  expect(app.shows("terminal-panel")).toBe(false);
  expect(app.accessibility("Toggle terminal")?.pressed).toBe("false");
  await app.press("Toggle terminal");
  await app.waitFor("terminal-screen-1");
  expect(app.accessibility("Toggle terminal")?.pressed).toBe("true");
  await app.hover("chat-title");
  expect(app.viewStyle("Toggle terminal")?.backgroundColor).toBeFalsy();
  await app.waitFor("PTY ready");
  const panel = app.layout("terminal-panel")!;
  await app.drag("resize-top", { y: -40 });
  expect(app.layout("terminal-panel")!.height).toBe(panel.height + 40);
  expect(app.shows("终端繁忙，未调整尺寸。")).toBe(false);
  await app.press("PTY ready");
  await line(app, "marker");
  await app.waitFor("received [marker]");
  expect(app.value("message")).toBe("终端原稿");
  await app.keyboard.press("mod+shift+c");
  await app.waitUntil(() => !!app.clipboard()?.includes("received [marker]"));
  await app.press("收起终端");
  await app.waitFor("terminal-panel", { state: "gone" });
  await app.keyboard.press("ctrl+`");
  await app.waitFor("received [marker]");
  await app.setViewport(780, 520);
  expect(app.layout("terminal-panel")!.clipped).toBe(false);
  expect(app.layout("composer")!.clipped).toBe(false);
  await app.setViewport(1120, 740);
  await app.keyboard.press("mod+alt+n");
  await app.waitFor("terminal-panel", { state: "gone" });
  await app.type("message", "另一草稿");
  await app.press("终端原稿");
  await app.waitFor("received [marker]");
  await app.keyboard.press("x");
  expect(app.value("message")).toBe("终端原稿x");
  await app.press("PTY ready");
  await line(app, "exit");
  await app.waitFor("terminal-panel", { state: "gone" });
  await app.press("Toggle terminal");
  await app.waitFor("PTY ready");
  expect(app.shows("received [marker]")).toBe(false);
  await app.press("结束终端");
  await app.press("end-terminal");
  await app.waitFor("terminal-panel", { state: "gone" });
  expect(writes.some((raw) => raw.includes("终端原稿"))).toBe(true);
  expect(writes.some((raw) => raw.includes("marker"))).toBe(false);
  await app.press("Toggle terminal");
  await app.waitFor("PTY ready");
  await app.window("main").pressClose();
  await app.quitRequest();
  await app.waitFor("quit-return");
  await app.press("quit-return");
  await app.waitFor("PTY ready");
  await app.quitRequest();
  await app.press("quit-confirm");
  await app.waitUntil(() => app.quit());
}, 30000);

test("terminal: a stale project prevents startup and leaves the draft intact", async () => {
  const app = await open("../App.tsx", {
    platform: "macos",
    modules: {
      "kavo-native": {
        "LocalStore.load": () => JSON.stringify({ snapshot: null, receipts: [] }),
        "LocalStore.save": () => {},
        "LocalStore.saveDraft": () => {},
        "Projects.standalone": () => ({ path: "/", identity: "solo:0:0" }),
      },
    },
  });
  await app.waitFor("message");
  await app.type("message", "保留此稿");
  await app.press("Toggle terminal");
  await app.waitFor("重新启动终端");
  expect(app.shows("PTY ready")).toBe(false);
  await app.press("收起终端");
  expect(app.value("message")).toBe("保留此稿");
  await app.quitRequest();
  await app.waitUntil(() => app.quit());
});

test("terminal: a hidden shell blocks deletion until it exits", async () => {
  const app = await openTerminal("保留正在运行的会话");
  await app.press("新建终端");
  await app.waitFor("id:terminal-screen-2 >> text:PTY ready");
  await line(app, "exit");
  await app.waitFor("terminal-screen-1");
  await app.press("收起终端");
  const remove = async () => {
    await app.press("Session menu");
    await app.press("删除会话");
    await app.press("confirm");
  };
  await remove();
  await app.waitFor("请先结束相关会话的终端。");
  expect(app.value("message")).toBe("保留正在运行的会话");
  await app.press("Toggle terminal");
  await app.waitFor("PTY ready");
  await line(app, "exit");
  await app.waitFor("terminal-panel", { state: "gone" });
  await remove();
  await app.waitFor("保留正在运行的会话", { state: "gone" });
  await app.waitFor("message");
  expect(app.value("message")).toBe("");
  await app.quitRequest();
  await app.waitUntil(() => app.quit());
});

test("excerpt: capture the selected terminal output and keep it after more output", async () => {
  const app = await openTerminal();
  await line(app, "alpha");
  await app.waitFor("received [alpha]");
  await app.drag("text:received [alpha]", "text:PTY ready");
  await app.waitFor("terminal-quote-1");
  await app.press("terminal-quote-1");
  await app.waitFor("quote-chip-1");
  expect(app.value("message")).toBe("原会话");
  expect(app.texts("quote-chip-1")).toEqual(["终端 1 · 第 1-3 行"]);
  expect(app.shows("terminal-quote-1")).toBe(false);
  await app.press("received [alpha]");
  await line(app, "later");
  expect(app.value("message")).toBe("原会话");
  await app.waitFor("received [later]");
  await app.press("收起终端");
  await app.press("quote-chip-1");
  await app.waitFor("excerpt-text");
  expect(app.value("excerpt-text")).toBe("ready\nalpha\nreceive");
  await app.keyboard.press("escape");
  await app.quitRequest();
  await app.press("quit-confirm");
  await app.waitUntil(() => app.quit());
});

test("excerpt: a split terminal identifies its own selection and returns typing to the composer", async () => {
  const app = await openTerminal();
  await app.press("左右分屏");
  const ready = "id:terminal-screen-2 >> text:PTY ready";
  await app.waitFor(ready);
  await app.drag(ready, { x: 46, y: 0 });
  await app.waitFor("terminal-quote-2");
  expect(app.shows("terminal-quote-1")).toBe(false);
  await app.press("terminal-quote-2");
  await app.waitFor("quote-chip-1");
  expect(app.texts("quote-chip-1")).toEqual(["终端 2 · 第 1 行"]);
  await app.keyboard.press("x");
  expect(app.value("message")).toBe("原会话x");
  await app.press("quote-chip-1");
  await app.waitFor("excerpt-text");
  await app.press("excerpt-remove");
  expect(app.shows("quote-chip-1")).toBe(false);
  await app.quitRequest();
  await app.press("quit-confirm");
  await app.waitUntil(() => app.quit());
});
