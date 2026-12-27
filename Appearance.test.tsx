import { expect, open, test } from "nsh/test";
import { TextView } from "nsh/base";
import {
  BUILTIN_THEMES,
  THEME_ROLES,
  buildPalette,
  completeThemeColors,
  contrastRatio,
  deriveThemeColors,
  effortBars,
  normalizeHex,
  parseColor,
  parseStoredThemes,
  parseThemeImport,
  pickOnColor,
  rgbaToHex,
  rgbaToOklch,
  serializeTheme,
  stripJsonc,
  themeIdFromName,
  uniqueThemeId,
  uniqueThemeName,
  withCodeWrap,
} from "./components/workspace/appearanceTheme";
import {
  defaults,
  sanitizePreferences,
} from "./components/workspace/daily/preferences";

const tick = (ms = 70) => new Promise((resolve) => setTimeout(resolve, ms));

function fakeFontsJson() {
  return JSON.stringify([
    { family: "Menlo", monospace: true },
    { family: "JetBrains Mono", monospace: true },
    { family: "Monaco", monospace: true },
    { family: "Noto Sans SC", monospace: false },
    { family: "PingFang SC", monospace: false },
    { family: "Avenir Next", monospace: false },
  ]);
}

function launch(opts: { storage?: Record<string, string>; withEffort?: boolean } = {}) {
  const storage = opts.storage ?? {};
  const modelsJson = opts.withEffort
    ? JSON.stringify([
        {
          id: "test",
          name: "Test",
          isDefault: true,
          efforts: [
            { id: "low", description: "" },
            { id: "medium", description: "" },
            { id: "high", description: "" },
          ],
          defaultEffort: "high",
        },
      ])
    : JSON.stringify([{ id: "test", name: "Test", isDefault: true, efforts: [], defaultEffort: "" }]);
  const cachedJson = () => modelsJson;
  return open("./App.tsx", {
    platform: "macos",
    width: 1512,
    height: 949,
    clock: {},
    storage,
    modules: {
      "kavo-native": {
        "LocalStore.load": () => JSON.stringify({ snapshot: null, receipts: [] }),
        "LocalStore.save": () => {},
        "LocalStore.select": () => {},
        "Projects.standalone": () => ({ path: "/isolated/1", identity: "solo:3:1" }),
        "Projects.folders": (path: string) => ({ path, entries: path === "~" ? ["work"] : [] }),
        "Projects.inspect": (path: string) => ({ path, identity: "3:81" }),
        "Projects.validate": () => {},
        "Projects.prompts": () => [],
        "Projects.references": () => [],
        "Projects.entries": () => [{ name: "math.md", directory: false }, { name: "wrap.ts", directory: false }],
        "Projects.read": (_path: string, _id: string, file: string) =>
          file.endsWith(".md") ? "公式 $E = mc^2$\n\n```ts\nconst longLine = 'abcdefghijklmnopqrstuvwxyz0123456789'; // tail\n```" : "const x = 1;",
        "Projects.changes": () => ({ branch: "main", files: [" M src/a.ts"] }),
        "Projects.patch": () => "diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1 +1 @@\n-old\n+new\n",
        "Fonts.installed": () => fakeFontsJson(),
        "CodexModels.cached": () => cachedJson(),
        "CodexModels.list": () => modelsJson,
      },
    },
  });
}

async function openAppearance(app: Awaited<ReturnType<typeof open>>) {
  await app.waitFor("message");
  await app.keyboard.press("mod+,");
  await app.waitFor("settings-dialog");
  await app.press("settings-Appearance");
  await app.waitFor("appearance-hero");
  await tick(60);
}

test("appearance color math: parsing, OKLCH round-trip and WCAG helpers", () => {
  expect(normalizeHex("#abc")).toBe("#aabbcc");
  expect(normalizeHex("#11223380")).toBe("#11223380");
  expect(normalizeHex("rgb(255, 0, 0)")).toBe("#ff0000");
  expect(normalizeHex("rgba(0, 0, 255, 0.5)")).toBe("#0000ff80");
  expect(normalizeHex("oklch(0.7 0.15 250)")).toMatch(/^#[0-9a-f]{6}$/);
  expect(normalizeHex("not-a-color")).toBeNull();

  let maxErr = 0;
  for (let r = 0; r <= 255; r += 85) {
    for (let g = 0; g <= 255; g += 51) {
      for (let b = 0; b <= 255; b += 51) {
        const hex = rgbaToHex({ r, g, b, a: 1 });
        const { L, C, h } = rgbaToOklch(hex);
        const back = normalizeHex(`oklch(${L} ${C} ${h})`)!;
        for (let i = 1; i <= 3; i++) {
          maxErr = Math.max(maxErr, Math.abs(parseInt(hex.slice(i * 2, i * 2 + 2), 16) - parseInt(back.slice(i * 2, i * 2 + 2), 16)));
        }
      }
    }
  }
  expect(maxErr).toBeLessThanOrEqual(1);
  expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 1);

  for (const [mode, canvas] of [["dark", "#111827"], ["light", "#F8FAFC"], ["light", "#FF5500"]] as const) {
    const colors = deriveThemeColors(mode, canvas, "#3B82F6");
    expect(contrastRatio(colors.ink, colors.canvas)).toBeGreaterThanOrEqual(6.5);
    expect(contrastRatio(colors.muted, colors.canvas)).toBeGreaterThanOrEqual(4.5);
    expect(pickOnColor(colors.primary)).toBeTruthy();
  }

  const low = buildPalette(BUILTIN_THEMES[0].dark, { scheme: "dark", contrast: 50 });
  const normal = buildPalette(BUILTIN_THEMES[0].dark, { scheme: "dark", contrast: 100 });
  const high = buildPalette(BUILTIN_THEMES[0].dark, { scheme: "dark", contrast: 200 });
  expect(contrastRatio(low.ink, low.canvasSolid)).toBeLessThan(contrastRatio(normal.ink, normal.canvasSolid));
  expect(contrastRatio(high.ink, high.canvasSolid)).toBeGreaterThan(contrastRatio(normal.ink, normal.canvasSolid));

  const glass60 = buildPalette(BUILTIN_THEMES[0].dark, { scheme: "dark", glassEnabled: true, glassOpacity: 60 });
  expect(parseColor(glass60.canvas)?.a).toBeCloseTo(0.6, 2);
  const glass100 = buildPalette(BUILTIN_THEMES[0].dark, { scheme: "dark", glassEnabled: true, glassOpacity: 100 });
  expect(parseColor(glass100.canvas)?.a).toBe(1);
});

test("appearance built-in themes pass contrast floors in both modes", () => {
  expect(BUILTIN_THEMES.length).toBeGreaterThanOrEqual(6);
  const ids = new Set<string>();
  for (const t of BUILTIN_THEMES) {
    expect(ids.has(t.id)).toBe(false);
    ids.add(t.id);
    for (const half of ["light", "dark"] as const) {
      const c = t[half];
      for (const role of THEME_ROLES) expect(c[role]).toMatch(/^#/);
      expect(contrastRatio(c.ink, c.canvas)).toBeGreaterThanOrEqual(7);
      expect(contrastRatio(c.muted, c.canvas)).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test("appearance theme JSON import/export supports Kavo, t3code roles and VS Code JSONC", () => {
  const custom = {
    id: "night-owl",
    name: "Night Owl",
    dark: completeThemeColors("dark", { canvas: "#101828", accent: "#58A6FF" }),
  };
  const serialized = serializeTheme(custom);
  const roundTrip = parseThemeImport(serialized);
  expect(roundTrip.length).toBe(1);
  expect(roundTrip[0].id).toBe("night-owl");
  expect(roundTrip[0].dark?.canvas).toBe("#101828");
  expect(roundTrip[0].dark?.accent).toBe("#58a6ff");
  expect(roundTrip[0].dark?.muted).toBeTruthy();

  const t3doc = JSON.stringify({
    version: 1,
    id: "t3-like",
    name: "T3 Palette",
    appearance: "dark",
    colors: {
      canvas: "oklch(0.16 0.02 260)",
      surface: "oklch(0.22 0.02 260)",
      surfaceRaised: "oklch(0.27 0.02 260)",
      text: "oklch(0.95 0.01 260)",
      textMuted: "oklch(0.72 0.02 260)",
      messageSurface: "oklch(0.3 0.04 260)",
      codeBackground: "oklch(0.13 0.02 260)",
      accent: "oklch(0.72 0.17 300)",
      terminalBackground: "#111111",
      sidebarRowHover: "#222222",
    },
    variants: {
      light: {
        canvas: "#FAF8FF",
        surface: "#FFFFFF",
        text: "#221833",
        textMuted: "#5D5270",
        accent: "#7C4DFF",
        messageSurface: "#EFE8FF",
      },
    },
  });
  const t3parsed = parseThemeImport(t3doc);
  expect(t3parsed.length).toBe(1);
  expect(t3parsed[0].dark?.canvas).toBe(normalizeHex("oklch(0.16 0.02 260)"));
  expect(t3parsed[0].light?.accent).toBe("#7c4dff");
  expect(t3parsed[0].light?.bubble).toBe("#efe8ff");
  expect(t3parsed[0].light?.codeBg).toBeTruthy();

  const vscode = `// VS Code exported theme
{
  "name": "Oceanic VS", // trailing comment
  "type": "dark",
  "colors": {
    "editor.background": "#102030",
    "sideBar.background": "#0C1824",
    "button.background": "#2A85E0",
    "descriptionForeground": "#8FA8BF",
  },
  "tokenColors": [],
}
`;
  const vsParsed = parseThemeImport(vscode);
  expect(vsParsed[0].name).toBe("Oceanic VS");
  expect(vsParsed[0].dark?.canvas).toBe("#102030");
  expect(vsParsed[0].dark?.sidebar).toBe("#0c1824");
  expect(vsParsed[0].light).toBeUndefined();

  const vscodeLight = parseThemeImport(JSON.stringify({
    name: "Day VS",
    type: "light",
    colors: { "editor.background": "#FAFBFC", "editor.foreground": "#20242C" },
  }));
  expect(vscodeLight[0].light?.canvas).toBe("#fafbfc");
  expect(vscodeLight[0].dark).toBeUndefined();

  expect(JSON.parse(stripJsonc('{"url":"https://a.com//b/*x*/", // c\n}')).url).toBe("https://a.com//b/*x*/");

  expect(() => parseThemeImport("{ broken")).toThrow();
  expect(() => parseThemeImport(JSON.stringify({ version: 1, name: "X", id: "dark", dark: { accent: "#fff" } }))).toThrow(/保留标识/);
  expect(() => parseThemeImport(JSON.stringify({ version: 1, name: "X", dark: { canvas: "garbage" } }))).toThrow(/canvas/);
  expect(() => parseThemeImport(JSON.stringify({ version: 1, name: "X" }))).toThrow(/light 或 dark/);
  expect(() => parseThemeImport(JSON.stringify({
    version: 1, name: "X", appearance: "dark", colors: { canvas: "#111111" }, variants: { dark: { canvas: "#222222" } },
  }))).toThrow(/不应重复/);
  expect(() => parseThemeImport("x".repeat(260 * 1024))).toThrow(/256 KB/);

  const stored = parseStoredThemes(JSON.stringify([
    custom,
    { bad: true },
    { ...custom, id: "dark" },
    { ...custom, name: "Duplicate" },
  ]));
  expect(stored.length).toBe(1);
  expect(stored[0].id).toBe("night-owl");

  const zhId = themeIdFromName("暮光之城");
  expect(zhId).toMatch(/^[a-z0-9][a-z0-9-]{0,47}$/);
  expect(themeIdFromName("暮光之城")).toBe(zhId);
  expect(uniqueThemeId("night", ["night", "night-2"])).toBe("night-3");
  expect(uniqueThemeName("Night", ["Night", "night (2)"])).toBe("Night (3)");
});

test("appearance pure helpers: code wrap, effort bars and preference validation", () => {
  const doc = TextView.parse("> quote\n\n- item\n\n```ts\nconst a = 1;\n```\n\n$$x^2$$", { math: true });
  const wrapped = withCodeWrap(doc, true);
  const unwrapCode = (blocks: { type: string; wrap?: boolean; children?: unknown[] }[]): boolean =>
    blocks.every((b) => b.type !== "codeBlock" || b.wrap === true);
  expect(unwrapCode(wrapped.blocks)).toBe(true);

  const mathDoc = TextView.parse("公式 $x^2$ 结束", { math: true, html: false });
  const plainDoc = TextView.parse("公式 $x^2$ 结束", { math: false, html: false });
  const hasMath = (blocks: unknown[]): boolean =>
    JSON.stringify(blocks).includes('"type":"math"');
  expect(hasMath(mathDoc.blocks)).toBe(true);
  expect(hasMath(plainDoc.blocks)).toBe(false);

  expect(effortBars("low")).toBe(1);
  expect(effortBars("medium")).toBe(2);
  expect(effortBars("high")).toBe(3);
  expect(effortBars("xhigh")).toBe(4);
  expect(effortBars("default")).toBeNull();
  expect(effortBars("custom-workflow")).toBeNull();

  expect(sanitizePreferences({ wideChat: true }).chatWidth).toBe("wide");
  expect(sanitizePreferences({ wideChat: true, chatWidth: "full" }).chatWidth).toBe("full");
  expect(sanitizePreferences({ systemFont: true }).uiFont).toBe("System");
  expect(sanitizePreferences({ contrast: 999 }).contrast).toBe(200);
  expect(sanitizePreferences({ contrast: 1 }).contrast).toBe(50);
  expect(sanitizePreferences({ contrast: "150" }).contrast).toBe(defaults.contrast);
  expect(sanitizePreferences({ appearanceMode: "neon" }).appearanceMode).toBe("dark");
  expect(sanitizePreferences({ uiFont: "x".repeat(250) }).uiFont).toBe("");
  expect("unknownField" in sanitizePreferences({ unknownField: 123 })).toBe(false);
});

test("appearance mode, theme halves, contrast and page reset apply globally and persist", async () => {
  const app = await launch();
  await openAppearance(app);

  expect(app.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe("#161616ff");
  expect(app.shows("preference-timestamps")).toBe(false);

  await app.press("appearance-mode-light");
  await tick();
  expect(app.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe("#ffffffff");
  expect(app.spanStyle("text:Aa 永").color.toLowerCase()).toBe("#171717ff");
  expect(app.spanStyle("text:色彩与文字在同一页面上工作").color.toLowerCase()).toBe("#555555ff");
  await app.press("appearance-mode-dark");
  await tick();
  expect(app.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe("#161616ff");

  await app.press("theme-apply-abyss");
  await tick();
  expect(app.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe("#0f1824ff");

  await app.press("half-select-light");
  await app.waitFor("设为浅色主题 Moss");
  await app.press("设为浅色主题 Moss");
  await tick();
  const v1 = JSON.parse(app.storage()["kavo.device.v1"]);
  expect(v1.lightTheme).toBe("moss");
  expect(v1.darkTheme).toBe("abyss");

  await app.press("appearance-mode-light");
  await tick();
  expect(app.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe("#f4f8f3ff");
  await app.press("appearance-mode-dark");
  await tick();
  expect(app.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe("#0f1824ff");

  await app.drag("slider-thumb-preference-contrast", { x: 30 });
  await tick(90);
  const c1 = JSON.parse(app.storage()["kavo.device.v1"]).contrast;
  expect(c1).toBeGreaterThan(100);
  await app.press("preference-contrast-reset");
  await tick(60);
  expect(JSON.parse(app.storage()["kavo.device.v1"]).contrast).toBe(100);

  await app.press("reset-settings");
  await tick(90);
  const reset = JSON.parse(app.storage()["kavo.device.v1"]);
  expect(reset.appearanceMode).toBe("dark");
  expect(reset.darkTheme).toBe("graphite");
  expect(reset.lightTheme).toBe("graphite");
  expect(app.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe("#161616ff");

  await app.press("settings-General");
  await app.press("preference-timestamps");
  await app.press("settings-Appearance");
  await app.press("reset-settings");
  await tick(60);
  expect(JSON.parse(app.storage()["kavo.device.v1"]).timestamps).toBe(false);
});

test("appearance custom theme create, live preview, cancel restore, persistence and delete", async () => {
  const app = await launch();
  await openAppearance(app);

  await app.press("create-theme");
  await app.waitFor("theme-save");
  await app.type("theme-name", "深海手稿");

  await app.press("seed-canvas");
  await app.waitFor("背景种子色预设 #161616");
  await app.press("背景种子色预设 #161616");
  await app.press("seed-canvas-done");
  await tick(60);
  await app.press("seed-accent");
  await app.waitFor("强调种子色预设 #4FA8FF");
  await app.press("强调种子色预设 #4FA8FF");
  await app.press("seed-accent-done");
  await tick(60);

  await app.press("editor-mode-advanced");
  await app.waitFor("role-canvas");
  const roleText = app.texts("editor-role-row-canvas").join(" ");
  expect(roleText).toContain("背景");

  await app.press("theme-save");
  await app.waitFor("appearance-hero");
  await tick(80);

  const savedThemes = JSON.parse(app.storage()["kavo.themes.v1"]);
  expect(savedThemes.length).toBe(1);
  expect(savedThemes[0].name).toBe("深海手稿");
  expect(savedThemes[0].dark.accent).toBe("#4fa8ff");
  const id = savedThemes[0].id;
  expect(app.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe(savedThemes[0].dark.canvas + "ff");

  const againApp = await launch({ storage: app.storage() });
  await openAppearance(againApp);
  expect(againApp.shows("深海手稿")).toBe(true);
  expect(againApp.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe(savedThemes[0].dark.canvas + "ff");

  await againApp.press("theme-edit-" + id);
  await againApp.waitFor("theme-save");
  await againApp.press("role-canvas");
  await againApp.waitFor("画布背景预设 #FFFFFF");
  await againApp.press("画布背景预设 #FFFFFF");
  await againApp.press("role-canvas-done");
  await tick(80);
  expect(againApp.viewStyle("workspace")?.backgroundColor?.toLowerCase()).not.toBe(savedThemes[0].dark.canvas + "ff");
  await againApp.press("theme-editor-cancel");
  await againApp.waitFor("appearance-hero");
  await tick(90);
  expect(againApp.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe(savedThemes[0].dark.canvas + "ff");
  expect(JSON.parse(againApp.storage()["kavo.themes.v1"])[0].dark.canvas).toBe(savedThemes[0].dark.canvas);

  await againApp.press("theme-delete-" + id);
  await againApp.press("theme-delete-confirm-" + id);
  await tick(80);
  expect(JSON.parse(againApp.storage()["kavo.themes.v1"])).toEqual([]);
  expect(JSON.parse(againApp.storage()["kavo.device.v1"]).darkTheme).toBe("graphite");
  expect(againApp.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe("#161616ff");
});

test("appearance theme import conflict flows and JSON export", async () => {
  const app = await launch();
  await openAppearance(app);

  const nightJson = JSON.stringify({
    version: 1,
    name: "Night",
    dark: { canvas: "#0B1220", accent: "#38BDF8" },
  });
  await app.press("add-theme");
  await app.waitFor("theme-import-json");
  await app.paste("theme-import-json", { text: nightJson });
  await app.waitFor("theme-import-submit");
  await app.press("theme-import-submit");
  await app.waitFor("appearance-hero");
  await tick(60);
  expect(JSON.parse(app.storage()["kavo.themes.v1"]).length).toBe(1);

  await app.press("add-theme");
  await app.waitFor("theme-import-json");
  await app.paste("theme-import-json", { text: nightJson });
  await tick(30);
  await app.press("theme-import-submit");
  await app.waitFor("import-conflict-box");
  await app.press("import-keep-both");
  await app.waitFor("appearance-hero");
  await tick(60);
  const afterKeepBoth = JSON.parse(app.storage()["kavo.themes.v1"]);
  expect(afterKeepBoth.length).toBe(2);
  expect(afterKeepBoth[0].id).not.toBe(afterKeepBoth[1].id);
  expect(afterKeepBoth[0].name).not.toBe(afterKeepBoth[1].name);

  await app.press("add-theme");
  await app.waitFor("theme-import-json");
  await app.paste("theme-import-json", { text: nightJson });
  await tick(30);
  await app.press("theme-import-submit");
  await app.waitFor("import-conflict-box");
  await app.press("import-overwrite");
  await app.waitFor("appearance-hero");
  await tick(60);
  const afterOverwrite = JSON.parse(app.storage()["kavo.themes.v1"]);
  expect(afterOverwrite.length).toBe(2);

  const firstId = afterOverwrite[0].id;
  await app.press("theme-export-" + firstId);
  await app.waitFor("export-copy");
  expect(app.texts().join(" ")).toContain("导出主题文件");
  await app.press("export-copy");
  await app.waitFor("已复制 JSON 到剪贴板");
});

test("appearance fonts, monospace filtering, font scale, wrap, math, effort bars and separate fonts", async () => {
  const app = await launch({ withEffort: true });
  await app.waitFor("High");
  await openAppearance(app);

  await app.press("preference-uiFont");
  await app.waitFor("preference-uiFont-search");
  await app.waitFor("选择字体 Noto Sans SC");
  await app.press("选择字体 Noto Sans SC");
  await tick(80);
  expect(app.spanStyle("text:让界面像作品").fontFamily).toContain("Noto Sans SC");
  expect(JSON.parse(app.storage()["kavo.device.v1"]).uiFont).toBe("Noto Sans SC");

  await app.press("preference-monoFont");
  await app.waitFor("preference-monoFont-search");
  await app.waitFor("选择字体 Menlo");
  expect(app.shows("选择字体 Noto Sans SC")).toBe(false);
  await app.type("preference-monoFont-search", "JetBrains");
  await app.waitFor("选择字体 JetBrains Mono");
  await app.press("选择字体 JetBrains Mono");
  await tick(60);
  expect(JSON.parse(app.storage()["kavo.device.v1"]).monoFont).toBe("JetBrains Mono");

  await app.press("preference-monoFont");
  await app.waitFor("preference-monoFont-search");
  await app.type("preference-monoFont-search", "My Custom Mono");
  await app.waitFor("preference-monoFont-custom");
  await app.press("preference-monoFont-custom");
  await tick(60);
  expect(JSON.parse(app.storage()["kavo.device.v1"]).monoFont).toBe("My Custom Mono");

  const baseFontSize = app.spanStyle("text:我们来做些什么").fontSize;
  await app.drag("slider-thumb-preference-uiScale", { x: 25 });
  await tick(90);
  const scaledFontSize = app.spanStyle("text:我们来做些什么").fontSize;
  expect(scaledFontSize).not.toBe(baseFontSize);
  await app.press("preference-uiScale-reset");
  await tick(90);
  expect(app.spanStyle("text:我们来做些什么").fontSize).toBeCloseTo(baseFontSize, 1);

  await app.press("preference-wordWrap");
  await tick(30);
  expect(JSON.parse(app.storage()["kavo.device.v1"]).wordWrap).toBe(false);
  await app.press("preference-mathRendering");
  await tick(30);
  expect(JSON.parse(app.storage()["kavo.device.v1"]).mathRendering).toBe(false);

  await app.press("preference-effortDisplay");
  await app.press("条形");
  await tick(60);
  await app.keyboard.press("escape");
  await tick(60);
  expect(app.shows("effort-bars")).toBe(true);
  expect(app.accessibility("model-picker")?.name).toContain("High");

  await app.keyboard.press("mod+,");
  await app.waitFor("settings-dialog");
  await app.press("settings-Appearance");
  await app.press("appearance-advanced-toggle");
  await app.waitFor("preference-separateFonts");
  await app.press("preference-separateFonts");
  await app.waitFor("preference-promptFontSize");
  await app.press("preference-promptFontSize");
  await app.press("16 px");
  await tick(40);
  expect(JSON.parse(app.storage()["kavo.device.v1"]).promptFontSize).toBe(16);
});

test("appearance glass, chat width, sidebar status text and advanced animation persist", async () => {
  const app = await launch();
  await openAppearance(app);

  await app.press("preference-glassEnabled");
  await app.waitFor("preference-glassOpacity");
  await app.drag("slider-thumb-preference-glassOpacity", { x: -20 });
  await tick(60);
  const glassVal = JSON.parse(app.storage()["kavo.device.v1"]).glassOpacity;
  expect(glassVal).toBeGreaterThanOrEqual(40);
  expect(glassVal).toBeLessThan(85);
  expect(JSON.parse(app.storage()["kavo.device.v1"]).glassEnabled).toBe(true);

  await app.press("preference-chatWidth");
  await app.press("全宽自适应");
  await tick(60);
  expect(JSON.parse(app.storage()["kavo.device.v1"]).chatWidth).toBe("full");

  await app.press("preference-sidebarStatusText");
  await tick(30);
  expect(JSON.parse(app.storage()["kavo.device.v1"]).sidebarStatusText).toBe(false);

  await app.press("appearance-advanced-toggle");
  await app.waitFor("preference-fontSmoothing");
  await app.press("preference-fontSmoothing");
  await tick(30);
  expect(JSON.parse(app.storage()["kavo.device.v1"]).fontSmoothing).toBe(true);
  await app.waitFor("preference-panelDurationMs");
  await app.drag("slider-thumb-preference-panelDurationMs", { x: 20 });
  await tick(60);
  const saved = JSON.parse(app.storage()["kavo.device.v1"]);
  expect(saved.panelDurationMs).toBeGreaterThanOrEqual(0);
  expect(saved.panelDurationMs).toBeLessThanOrEqual(400);

  const again = await launch({ storage: app.storage() });
  await openAppearance(again);
  expect(again.shows("preference-glassOpacity")).toBe(true);
  expect(JSON.parse(again.storage()["kavo.device.v1"]).chatWidth).toBe("full");
});


test("appearance search from other pages, full chat width and duplicate theme", async () => {
  const app = await launch();
  await app.waitFor("message");
  await app.keyboard.press("mod+,");
  await app.waitFor("settings-dialog");

  await app.type("settings-search", "数学公式");
  await app.waitFor("preference-mathRendering");
  expect(app.accessibility("settings-General")?.selected).toBe(false);
  expect(app.shows("preference-timestamps")).toBe(false);
  expect(app.shows("reset-settings")).toBe(false);

  await app.clear("settings-search");
  await app.type("settings-search", "zz-no-such-appearance-key");
  await app.waitFor("没有找到匹配的设置");
  expect(app.shows("preference-mathRendering")).toBe(false);
  await app.keyboard.press("escape");

  await app.press("settings-Appearance");
  await app.waitFor("appearance-hero");
  await app.press("preference-chatWidth");
  await app.press("全宽自适应");
  await tick(80);
  await app.keyboard.press("escape");
  await tick(80);
  expect(app.layout("composer")!.width).toBeGreaterThan(960);

  await app.keyboard.press("mod+,");
  await app.waitFor("settings-dialog");
  await app.press("settings-Appearance");
  await app.waitFor("appearance-hero");
  await app.press("theme-duplicate-graphite");
  await app.waitFor("theme-save");
  expect(app.value("theme-name")).toBe("Graphite 副本");
  await app.press("theme-save");
  await app.waitFor("appearance-hero");
  await tick(60);
  const customs = JSON.parse(app.storage()["kavo.themes.v1"]);
  expect(customs.length).toBe(1);
  expect(customs[0].name).toBe("Graphite 副本");
  expect(customs[0].light.canvas).toBe("#ffffff");
  expect(customs[0].dark.canvas).toBe("#161616");
});
