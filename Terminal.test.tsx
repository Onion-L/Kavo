import { expect, open, test } from "nsh/test";

async function line(app: Awaited<ReturnType<typeof open>>, text: string) {
  for (const ch of text) await app.keyboard.press(ch);
  await app.keyboard.press("enter");
}

test("terminal: PTY input, resize, view recovery and shutdown stay with the original chat", async () => {
  const writes: string[] = [];
  const app = await open("./App.tsx", {
    platform: "macos", width: 1120, height: 740,
    modules: {
      "kavo-native": {
        "LocalStore.save": (raw: string) => { writes.push(raw); },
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
  await app.waitFor("terminal-screen");
  expect(app.accessibility("Toggle terminal")?.pressed).toBe("true");
  await app.waitFor("PTY ready");
  const panel = app.layout("terminal-panel")!;
  await app.drag("resize-top", { y: -40 });
  expect(app.layout("terminal-panel")!.height).toBe(panel.height + 40);
  expect(app.shows("终端繁忙，未调整尺寸。")).toBe(false);
  await app.press("PTY ready");
  await line(app, "marker");
  await app.waitFor("received [marker]");
  expect(app.value("message")).toBe("终端原稿");
  await app.press("复制终端输出");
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
  await app.waitFor("退出码 0");
  await app.press("重新启动终端");
  await app.waitFor("PTY ready");
  expect(app.shows("received [marker]")).toBe(false);
  await app.press("结束终端");
  await app.press("end-terminal");
  await app.waitFor("已结束");
  expect(writes.some((raw) => raw.includes("终端原稿"))).toBe(true);
  expect(writes.some((raw) => raw.includes("marker"))).toBe(false);
  await app.press("重新启动终端");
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
  const app = await open("./App.tsx", {
    platform: "macos",
    modules: {
      "kavo-native": {
        "LocalStore.load": () => JSON.stringify({ snapshot: null, receipts: [] }),
        "LocalStore.save": () => {},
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
  const app = await open("./App.tsx", {
    platform: "macos", width: 1120, height: 740,
    modules: { "kavo-native": {
      "LocalStore.load": () => JSON.stringify({ snapshot: null, receipts: [] }),
      "LocalStore.save": () => {},
      "LocalStore.select": () => {},
    } },
  });
  await app.waitFor("message");
  await app.type("message", "保留正在运行的会话");
  await app.press("Toggle terminal");
  await app.waitFor("PTY ready");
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
  await app.waitFor("退出码 0");
  await remove();
  await app.waitFor("保留正在运行的会话", { state: "gone" });
  await app.waitFor("message");
  expect(app.value("message")).toBe("");
  await app.quitRequest();
  await app.waitUntil(() => app.quit());
});
