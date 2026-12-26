import { expect, open, test } from "nsh/test";

function layout(reducedMotion = false) {
  const widths: number[][] = [];
  const app = open("./App.tsx", {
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
    await app.press("Toggle left sidebar");
    await app.press("Toggle left sidebar");
    await app.wait(220);
    expect(app.layout("workspace")?.x).toBe(254);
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
