import { expect, open, test } from "nsh/test";

function layout(reducedMotion = false) {
  const widths: number[][] = [];
  const app = open("../App.tsx", {
    platform: "macos",
    width: 1512,
    height: 949,
    reducedMotion,
    clock: {},
    modules: {
      "kavo-native": {
        "LocalStore.load": () => JSON.stringify({ snapshot: null, receipts: [] }),
        "LocalStore.save": (text: string) => {
          const { leftWidth, rightWidth } = JSON.parse(text).preferences;
          widths.push([leftWidth, rightWidth]);
        },
        "Projects.standalone": () => ({ path: "/isolated", identity: "solo:3:1" }),
        "Projects.entries": () => [],
        "Projects.validate": () => { throw new Error("工作区不可用"); },
        "CodexModels.cached": () => "",
      },
    },
  });
  return { app, widths };
}

test("dividers only save the final clamped width on release", async () => {
  const setup = layout();
  const app = await setup.app;
  await app.keyboard.press("mod+alt+b");
  await app.wait(200);
  setup.widths.length = 0;
  await app.drag("resize-right", { x: 310 });
  await app.wait(200);
  expect(app.layout("sidebar")?.width).toBe(358);
  await app.drag("resize-left", { x: -325 });
  await app.wait(200);
  expect(app.layout("right-panel")?.width).toBe(520);
  await app.drag("resize-right", { x: -335 });
  await app.wait(200);
  expect(app.layout("sidebar")?.width).toBe(216);
  expect(setup.widths).toEqual([[358, 344], [358, 520], [216, 520]]);
});

test("one left toggle stays beside the window controls across resizes, folds and the drawer", async () => {
  const app = await layout().app;
  const toggle = "Toggle left sidebar";
  const check = (open: boolean) => {
    const button = app.layout(toggle)!;
    expect(button.x).toBe(88);
    expect(button.y + button.height / 2).toBe(30);
    expect(app.accessibility(toggle)?.expanded).toBe(open);
    expect(app.texts()).not.toContain("Kavo");
    if (!open) {
      const compose = app.layout("New session")!;
      expect(compose.x).toBeGreaterThanOrEqual(button.x + button.width);
      expect(compose.x + compose.width).toBeLessThanOrEqual(app.layout("chat-title")!.x);
    } else {
      expect(app.layout("New session")?.y).toBeGreaterThan(button.y + button.height);
    }
  };
  check(true);
  await app.drag("resize-right", { x: 90 });
  check(true);
  await app.press(toggle);
  await app.wait(220);
  check(false);
  await app.keyboard.press("mod+b");
  check(true);
  expect(app.layout("workspace")?.x).toBe(344);
  await app.setViewport(780, 520);
  check(false);
  await app.press(toggle);
  await app.wait(220);
  check(true);
  expect(app.layout("workspace")?.x).toBe(7);
  await app.press(toggle);
  await app.wait(220);
  check(false);
});

test("sidebar shortcuts animate both panels unless motion is reduced", async () => {
  for (const reduced of [false, true]) {
    const app = await layout(reduced).app;
    const clock = app.clock!;
    await clock.pause();
    await app.keyboard.press("mod+b");
    await app.keyboard.press("mod+alt+b");
    await clock.runFor(48);
    expect(app.shows("sidebar")).toBe(!reduced);
    expect(app.shows("right-panel")).toBe(true);
    await clock.runFor(200);
    expect(app.shows("sidebar")).toBe(false);
    expect(app.layout("right-panel")?.width).toBe(344);
    await app.keyboard.press("mod+alt+b");
    await app.keyboard.press("mod+b");
    await clock.runFor(48);
    expect(app.shows("right-panel")).toBe(!reduced);
    expect(app.shows("sidebar")).toBe(true);
    await clock.runFor(200);
    expect(app.shows("right-panel")).toBe(false);
    expect(app.layout("workspace")?.x).toBe(254);
    await app.setViewport(800, 600);
    await app.keyboard.press("mod+b");
    await clock.runFor(220);
    expect(app.shows("Close sidebar")).toBe(true);
    await app.keyboard.press("mod+alt+b");
    await clock.runFor(48);
    expect(app.shows("sidebar")).toBe(!reduced);
    await clock.runFor(200);
    expect(app.shows("sidebar")).toBe(false);
    expect(app.shows("right-panel")).toBe(true);
    await clock.resume();
  }
});

test("collapsing either sidebar reserves the workspace card gutter in the same layout update", async () => {
  for (const [width, shortcut] of [[1512, "mod+b"], [1700, "mod+alt+b"]] as const) {
    const app = await layout().app;
    await app.setViewport(width, 949);
    if (shortcut === "mod+alt+b") await app.keyboard.press(shortcut);
    await app.wait(250);
    expect(app.shows("workspace-card")).toBe(true);
    const start = app.layout("composer")!.x;
    const clock = app.clock!;
    await clock.pause();
    const before = app.workCounts().commits;
    await app.keyboard.press(shortcut);
    expect(app.workCounts().commits - before).toBe(1);
    await clock.runFor(220);
    const composer = app.layout("composer")!;
    expect(composer.x + composer.width).toBeLessThan(app.layout("workspace-card")!.x);
    if (shortcut === "mod+b") expect(composer.x).toBeLessThan(start);
    else expect(composer.x).toBeGreaterThan(start);
    await clock.resume();
  }
});

test("panel reversals preserve the draft, focus and recorded widths with either motion preference", async () => {
  for (const reduced of [false, true]) {
    const { app: window } = layout(reduced);
    const app = await window;
    await app.type("message", "草稿");
    await app.press("Toggle right sidebar");
    await app.press("Close panel");
    await app.press("Toggle right sidebar");
    await app.wait(220);
    expect(app.layout("right-panel")?.width).toBe(344);
    expect(app.layout("conversation")!.width).toBeGreaterThanOrEqual(474);
    await app.keyboard.press("escape");
    expect(app.shows("right-panel")).toBe(false);
    const clock = app.clock!;
    await clock.pause();
    await app.press("Toggle left sidebar");
    await clock.runFor(48);
    expect(app.shows("sidebar")).toBe(!reduced);
    expect(app.accessibility("Search sessions")).toBeFalsy();
    expect(app.layout("Toggle left sidebar")?.x).toBe(88);
    await app.press("Toggle left sidebar");
    await clock.runFor(220);
    await clock.resume();
    expect(app.layout("workspace")?.x).toBe(254);
    expect(app.accessibility("Search sessions")?.name).toBe("Search sessions");
    await app.setViewport(800, 600);
    await app.press("Toggle left sidebar");
    await app.press("Close sidebar");
    await app.wait(220);
    expect(app.shows("sidebar")).toBe(false);
    await app.keyboard.press("x");
    expect(app.value("message")).toBe("草稿x");
  }
});

test("a rejected first send leaves the welcome screen and focused editor intact", async () => {
  const app = await layout().app;
  await app.setViewport(800, 600);
  await app.type("message", "保留");
  await app.submit("message");
  await app.waitFor("工作区不可用");
  await app.wait(240);
  expect(app.shows("greeting")).toBe(true);
  expect(app.shows("transcript")).toBe(false);
  await app.keyboard.press("x");
  expect(app.value("message")).toBe("保留x");
});
