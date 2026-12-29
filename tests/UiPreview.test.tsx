import { expect, open, test } from "nsh/test";

const preview = () => open("../UiPreview.tsx", { platform: "macos", width: 680, height: 600 });

test("form values, disabled button and dialog follow the same signals", async () => {
  const app = await preview();
  await app.clear("name");
  expect(app.enabled("review")).toBe(false);
  await app.type("name", "Demo");
  expect(app.enabled("review")).toBe(true);
  await app.press("review");
  expect(app.texts()).toContain("Demo");
  await app.press("Done");
  await app.waitFor("review");
  expect(app.shows("Done")).toBe(false);
});

test("switch, checkbox and select expose their values and reset", async () => {
  const app = await preview();
  expect(app.accessibility("resume")?.checked).toBe("true");
  await app.press("resume");
  await app.press("ask");
  expect(app.accessibility("resume")?.checked).toBe("false");
  expect(app.accessibility("ask")?.checked).toBe("true");
  expect(app.accessibility("ask")?.name).toBe("Ask before running commands");
  await app.press("Codex");
  await app.press("Kimi Code");
  expect(app.accessibility("Default agent")?.value).toBe("Kimi Code");
  await app.press("Reset");
  expect(app.shows("Codex")).toBe(true);
  expect(app.accessibility("resume")?.checked).toBe("true");
  expect(app.accessibility("ask")?.checked).toBe("false");
});

test("tabs preserve multiline text input behavior and disabled actions", async () => {
  const app = await preview();
  await app.press("Advanced");
  await app.type("notes", "one\ntwo");
  expect(app.value("notes")).toBe("one\ntwo");
  expect(app.enabled("Delete project")).toBe(false);
  expect(app.accessibility("Context usage")?.role).toBe("progressbar");
  await app.press("Reset");
  expect(app.value("notes")).toBe("");
  await app.press("General");
  expect(app.shows("name")).toBe(true);
});

test("semantic colors follow the system appearance", async () => {
  const app = await preview();
  await app.setColorScheme("light");
  const light = app.viewStyle("card")?.backgroundColor;
  expect(typeof light).toBe("string");
  await app.setColorScheme("dark");
  expect(app.viewStyle("card")?.backgroundColor).not.toBe(light);
});

test("button shows its tooltip on hover", async () => {
  const app = await preview();
  await app.hover("review");
  await app.waitFor("Preview changes");
});
