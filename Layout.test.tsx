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
