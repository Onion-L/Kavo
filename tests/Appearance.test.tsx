import { expect, open, test } from "nsh/test";
import type { Snapshot } from "../components/workspace/contracts";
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
  presetBadgeColors,
  rgbaToHex,
  rgbaToOklch,
  serializeTheme,
  solveContrast,
  stripJsonc,
  themeIdFromName,
  uniqueThemeId,
  uniqueThemeName,
  withCodeWrap,
} from "../components/workspace/appearanceTheme";
import { CODEX_PRESETS, codexSwatch } from "../components/workspace/codexThemes";
import { maskSensitiveText } from "../components/workspace/redaction";
import { defaults, sanitizePreferences } from "../components/workspace/daily/preferences";

const tick = (ms = 80) => new Promise((resolve) => setTimeout(resolve, ms));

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

function launch(opts: { snapshot?: Snapshot; storage?: Record<string, string>; withEffort?: boolean } = {}) {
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
  return open("../App.tsx", {
    platform: "macos",
    width: 1512,
    height: 949,
    clock: {},
    storage,
    modules: {
      "kavo-native": {
        "LocalStore.load": () => JSON.stringify({ snapshot: opts.snapshot ?? null, receipts: [] }),
        "LocalStore.save": () => {},
        "LocalStore.select": () => {},
        "Projects.standalone": () => ({ path: "/isolated/1", identity: "solo:3:1" }),
        "Projects.folders": (path: string) => ({ path, entries: path === "~" ? ["work"] : [] }),
        "Projects.inspect": (path: string) => ({ path, identity: "3:81" }),
        "Projects.validate": () => {},
        "Projects.prompts": () => [],
        "Projects.references": () => [],
        "Projects.entries": () => [{ name: "math.md", directory: false }],
        "Projects.read": () => "内容",
        "Projects.changes": () => ({ branch: "main", files: [" M src/a.ts"] }),
        "Projects.patch": () => "diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1 +1 @@\n-old\n+new\n",
        "Fonts.installed": () => fakeFontsJson(),
        "CodexModels.cached": () => modelsJson,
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

async function choosePreset(app: Awaited<ReturnType<typeof open>>, id: string) {
  await app.press("theme-select-trigger");
  await app.waitFor("id:theme-option-" + id);
  await app.press("id:theme-option-" + id);
  await tick(90);
}

test("appearance color math: parsing, OKLCH round-trip, high contrast and sidebar glass", () => {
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

  const normal = buildPalette(BUILTIN_THEMES[0].dark, { scheme: "dark" });
  const hc = buildPalette(BUILTIN_THEMES[0].dark, { scheme: "dark", highContrast: true });
  expect(contrastRatio(hc.muted, hc.canvasSolid)).toBeGreaterThan(contrastRatio(normal.muted, normal.canvasSolid));
  expect(contrastRatio(hc.muted, hc.canvasSolid)).toBeGreaterThan(10);

  const low = buildPalette(BUILTIN_THEMES[0].dark, { scheme: "dark", contrast: 50 });
  expect(contrastRatio(low.ink, low.canvasSolid)).toBeLessThan(contrastRatio(normal.ink, normal.canvasSolid));

  const sidebarGlass = buildPalette(BUILTIN_THEMES[0].dark, { scheme: "dark", sidebarTranslucent: true, glassOpacity: 80 });
  expect(parseColor(sidebarGlass.canvas)?.a).toBe(1);
  expect(parseColor(sidebarGlass.sidebar)?.a).toBeLessThan(1);

  const glass60 = buildPalette(BUILTIN_THEMES[0].dark, { scheme: "dark", glassEnabled: true, glassOpacity: 60 });
  expect(parseColor(glass60.canvas)?.a).toBeCloseTo(0.6, 2);
  const glass100 = buildPalette(BUILTIN_THEMES[0].dark, { scheme: "dark", glassEnabled: true, glassOpacity: 100 });
  expect(parseColor(glass100.canvas)?.a).toBe(1);
});

test("contrast adjustment keeps rounded channel values for opaque and translucent colors", () => {
  expect(solveContrast("#909090", "#aaa", 4.5)).toBe("#3f3f3f");
  expect(solveContrast("#ffffff40", "#141414", 7)).toBe("#a0a0a0");
  expect(solveContrast("rgba(255, 0, 64, .5)", "#ff0", 4.5)).toBe("#b25916");
  expect(solveContrast("#fff", "#777", 21)).toBe("#000000");
  expect(solveContrast("oklch(0.5 1e200 45)", "#888", 4.5)).toBe("#000000");
});

test("appearance built-in presets pass contrast floors and badge legibility", () => {
  expect(BUILTIN_THEMES.length).toBe(35);
  expect(BUILTIN_THEMES.filter((t) => t.light).length).toBe(26);
  expect(BUILTIN_THEMES.filter((t) => t.dark).length).toBe(34);
  const ids = new Set<string>();
  for (const t of BUILTIN_THEMES) {
    expect(ids.has(t.id)).toBe(false);
    ids.add(t.id);
    for (const half of ["light", "dark"] as const) {
      const c = t[half];
      if (!c) continue;
      expect(t[half]).toBe(c);
      for (const role of THEME_ROLES) expect(c[role]).toMatch(/^#/);
      expect(contrastRatio(c.ink, c.canvas)).toBeGreaterThanOrEqual(7);
      expect(contrastRatio(c.muted, c.canvas)).toBeGreaterThanOrEqual(4.5);
      const b = presetBadgeColors(c);
      expect(contrastRatio(b.fg, b.bg)).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test("Codex palette variants cover both mode lists and keep their diff colors", () => {
  expect(CODEX_PRESETS.length).toBe(29);
  expect(CODEX_PRESETS.filter((p) => p.light).length).toBe(16);
  expect(CODEX_PRESETS.filter((p) => p.dark).length).toBe(28);
  for (const preset of CODEX_PRESETS) {
    const target = BUILTIN_THEMES.find((t) => t.id === preset.id)!;
    expect(target.name).toBe(preset.name);
    for (const scheme of ["light", "dark"] as const) {
      const swatch = codexSwatch(preset.id, scheme);
      if (!swatch) continue;
      const palette = buildPalette(target[scheme]!, { scheme, swatch });
      expect(palette.canvasSolid).toBe(swatch.canvas);
      expect(palette.accent).toBe(swatch.accent);
      if (swatch.added) expect(palette.added).toBe(swatch.added);
      if (swatch.removed) expect(palette.removed).toBe(swatch.removed);
    }
  }
});

test("appearance theme JSON import/export supports Kavo, role palettes and VS Code JSONC", () => {
  const custom = {
    id: "night-owl",
    name: "Night Owl",
    dark: completeThemeColors("dark", { canvas: "#101828", accent: "#58A6FF" }),
  };
  const roundTrip = parseThemeImport(serializeTheme(custom));
  expect(roundTrip.length).toBe(1);
  expect(roundTrip[0].id).toBe("night-owl");
  expect(roundTrip[0].dark?.canvas).toBe("#101828");
  expect(roundTrip[0].dark?.accent).toBe("#58a6ff");

  const roleParsed = parseThemeImport(JSON.stringify({
    version: 1,
    id: "role-palette",
    name: "Role Palette",
    appearance: "dark",
    colors: {
      canvas: "oklch(0.16 0.02 260)",
      surface: "oklch(0.22 0.02 260)",
      text: "oklch(0.95 0.01 260)",
      textMuted: "oklch(0.72 0.02 260)",
      messageSurface: "oklch(0.3 0.04 260)",
      accent: "oklch(0.72 0.17 300)",
      terminalBackground: "#111111",
    },
    variants: {
      light: { canvas: "#FAF8FF", surface: "#FFFFFF", text: "#221833", textMuted: "#5D5270", accent: "#7C4DFF", messageSurface: "#EFE8FF" },
    },
  }));
  expect(roleParsed[0].dark?.canvas).toBe(normalizeHex("oklch(0.16 0.02 260)"));
  expect(roleParsed[0].light?.accent).toBe("#7c4dff");
  expect(roleParsed[0].light?.bubble).toBe("#efe8ff");

  const vsParsed = parseThemeImport(`// exported\n{\n "name": "Oceanic VS", "type": "dark",\n "colors": { "editor.background": "#102030", "sideBar.background": "#0C1824", "button.background": "#2A85E0", },\n}\n`);
  expect(vsParsed[0].dark?.canvas).toBe("#102030");
  expect(vsParsed[0].dark?.sidebar).toBe("#0c1824");

  expect(JSON.parse(stripJsonc('{"url":"https://a.com//b/*x*/", // c\n}')).url).toBe("https://a.com//b/*x*/");
  expect(() => parseThemeImport("{ broken")).toThrow();
  expect(() => parseThemeImport(JSON.stringify({ version: 1, name: "X", id: "dark", dark: { accent: "#fff" } }))).toThrow(/保留标识/);
  expect(() => parseThemeImport(JSON.stringify({ version: 1, name: "X", dark: { canvas: "garbage" } }))).toThrow(/canvas/);
  expect(() => parseThemeImport(JSON.stringify({ version: 1, name: "X" }))).toThrow(/light 或 dark/);
  expect(() => parseThemeImport("x".repeat(260 * 1024))).toThrow(/256 KB/);

  const stored = parseStoredThemes(JSON.stringify([custom, { bad: true }, { ...custom, name: "Duplicate" }]));
  expect(stored.length).toBe(1);

  const zhId = themeIdFromName("暮光之城");
  expect(zhId).toMatch(/^[a-z0-9][a-z0-9-]{0,47}$/);
  expect(uniqueThemeId("night", ["night", "night-2"])).toBe("night-3");
  expect(uniqueThemeName("Night", ["Night", "night (2)"])).toBe("Night (3)");
});

test("redaction masks secrets, emails, IPs and phones while leaving code intact", () => {
  const input = [
    "email: alice.dev+test@example.co.uk",
    "mobile 13812345678 and intl +1 415-555-0134",
    "ip 192.168.1.1, keep 999.1.1.1 and version 0.11.1",
    "fake token sk-ant-abcdefghijklmnop123456 and ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ1234",
    "Bearer abcdefghijklmnopqrstuvwxyz123456",
    'password="superSecretPass" and 密码：我的密码123',
    "-----BEGIN OPENSSH PRIVATE KEY-----\nabc123\n-----END OPENSSH PRIVATE KEY-----",
    "const value = user.name.trim();",
  ].join("\n");
  const masked = maskSensitiveText(input);
  expect(masked.includes("alice.dev")).toBe(false);
  expect(masked.includes("13812345678")).toBe(false);
  expect(masked.includes("415-555-0134")).toBe(false);
  expect(masked.includes("192.168.1.1")).toBe(false);
  expect(masked.includes("999.1.1.1")).toBe(true);
  expect(masked.includes("0.11.1")).toBe(true);
  expect(masked.includes("abcdefghijklmnop")).toBe(false);
  expect(masked.includes("superSecretPass")).toBe(false);
  expect(masked.includes("我的密码123")).toBe(false);
  expect(masked.includes("abc123")).toBe(false);
  expect(masked.includes("const value = user.name.trim();")).toBe(true);
  expect(maskSensitiveText(masked)).toBe(masked);
});

test("appearance preference validation and legacy migrations", () => {
  expect(sanitizePreferences({ wideChat: true }).chatWidth).toBe("wide");
  expect(sanitizePreferences({ systemFont: true }).uiFont).toBe("System");
  expect(sanitizePreferences({ textSize: "large" }).textSize).toBe(17);
  expect(sanitizePreferences({ textSize: "giant" }).textSize).toBe(15);
  expect(sanitizePreferences({ textSize: 99 }).textSize).toBe(22);
  expect(sanitizePreferences({ uiScale: 110 }).uiFontSize).toBe(14);
  expect(sanitizePreferences({ contrast: 999 }).contrast).toBe(200);
  expect(sanitizePreferences({ appearanceMode: "neon" }).appearanceMode).toBe("dark");
  expect(sanitizePreferences({ uiFont: "x".repeat(250) }).uiFont).toBe("");
  expect("unknownField" in sanitizePreferences({ unknownField: 123 })).toBe(false);
  expect(sanitizePreferences({ lightOverrides: { accent: "#ABCDEF", bogus: "#123456", ink: "bad" } }).lightOverrides)
    .toEqual({ accent: "#abcdef" });
  expect(effortBars("low")).toBe(1);
  expect(effortBars("high")).toBe(3);
  expect(effortBars("xhigh")).toBe(4);
  expect(effortBars("default")).toBeNull();
  expect(defaults.fontSmoothing).toBe(true);
});

test("appearance lists built-in themes together by name in both color modes", async () => {
  const app = await launch();
  await openAppearance(app);
  for (const mode of ["dark", "light"]) {
    await app.press("appearance-mode-" + mode);
    await tick();
    await app.press("theme-select-trigger");
    await app.waitFor("theme-option-abyss");
    expect(app.shows("预设主题")).toBe(true);
    const abyss = app.layout("theme-option-abyss")!;
    expect(app.layout("id:theme-option-codex:absolutely")!.y).toBeLessThan(abyss.y);
    expect(app.layout("theme-option-ayu")!.y).toBeGreaterThan(abyss.y);
    await app.keyboard.press("escape");
  }
});

test("Codex presets follow the displayed mode and keep the other mode intact for one-sided themes", async () => {
  const app = await launch();
  await openAppearance(app);
  await app.press("appearance-mode-dark");
  await choosePreset(app, "codex:codex");
  expect(app.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe("#181818ff");
  await app.press("theme-select-trigger");
  await app.waitFor("id:theme-option-codex:matrix");
  expect(app.shows("id:theme-option-codex:proof")).toBe(false);
  await app.press("id:theme-option-codex:matrix");
  await tick(90);
  expect(app.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe("#040805ff");
  await app.press("preference-accentColor");
  await app.waitFor("强调色预设 #4FA8FF");
  await app.press("强调色预设 #4FA8FF");
  await app.press("preference-accentColor-done");
  await tick(60);
  await app.press("appearance-mode-light");
  await tick();
  expect(app.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe("#ffffffff");
  await app.press("theme-select-trigger");
  await app.waitFor("id:theme-option-codex:proof");
  expect(app.shows("id:theme-option-codex:matrix")).toBe(false);
  await app.press("id:theme-option-codex:proof");
  await tick(90);
  expect(app.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe("#f5f3edff");
  const stored = JSON.parse(app.storage()["kavo.device.v1"]);
  expect(stored.darkTheme).toBe("codex:matrix");
  expect(stored.darkOverrides.accent).toBe("#4fa8ff");
  expect(stored.lightTheme).toBe("codex:proof");

  const reopened = await launch({ storage: app.storage() });
  await openAppearance(reopened);
  expect(reopened.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe("#f5f3edff");
  await reopened.press("appearance-mode-dark");
  await tick();
  expect(reopened.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe("#040805ff");
  await reopened.press("theme-select-trigger");
  await reopened.waitFor("theme-option-graphite");
  await reopened.scroll("theme-option-graphite", 1800);
  expect(reopened.layout("id:theme-option-codex:xcode")?.clipped).toBe(false);
  await reopened.press("id:theme-option-codex:xcode");
  await tick();
  expect(reopened.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe("#1f1f24ff");
});

test("color mode tiles, preset dropdown, color overrides and high contrast apply live and persist", async () => {
  const app = await launch();
  await openAppearance(app);

  expect(app.shows("选择应用中显示的颜色和字体")).toBe(true);
  expect(app.accessibility("appearance-mode-light")?.role).toBe("radio");
  expect(app.texts("appearance-mode-system")).toEqual(["跟随系统"]);
  expect(app.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe("#161616ff");

  await app.press("appearance-mode-light");
  await tick();
  expect(app.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe("#ffffffff");
  expect(app.spanStyle("text:视觉风格").color.toLowerCase()).toBe("#171717ff");
  expect(app.spanStyle("text:选择应用中显示的颜色和字体").color.toLowerCase()).toBe("#555555ff");

  await app.press("appearance-mode-dark");
  await tick();
  expect(app.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe("#161616ff");

  await choosePreset(app, "catppuccin");
  expect(app.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe("#1e1e2eff");

  await app.press("preference-bgColor");
  await app.waitFor("背景颜色预设 #161616");
  await app.press("背景颜色预设 #161616");
  await app.press("preference-bgColor-done");
  await tick(80);
  expect(JSON.parse(app.storage()["kavo.device.v1"]).darkOverrides.canvas).toBe("#161616");
  expect(app.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe("#161616ff");

  await app.press("preference-accentColor");
  await app.waitFor("强调色预设 #4FA8FF");
  await app.press("强调色预设 #4FA8FF");
  await app.press("preference-accentColor-done");
  await tick(60);
  expect(JSON.parse(app.storage()["kavo.device.v1"]).darkOverrides.accent).toBe("#4fa8ff");

  await choosePreset(app, "github");
  const afterSwitch = JSON.parse(app.storage()["kavo.device.v1"]);
  expect(afterSwitch.darkOverrides).toEqual({});
  expect(afterSwitch.darkTheme).toBe("github");
  expect(app.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe("#0d1117ff");

  const mutedBefore = app.spanStyle("text:让颜色较淡的文本、图标和控件更清晰易辨").color;
  await app.press("preference-highContrast");
  await tick(90);
  expect(JSON.parse(app.storage()["kavo.device.v1"]).highContrast).toBe(true);
  expect(app.spanStyle("text:让颜色较淡的文本、图标和控件更清晰易辨").color).not.toBe(mutedBefore);

  await app.press("settings-General");
  await app.press("preference-runningFirst");
  await app.press("settings-Appearance");
  await app.press("reset-settings");
  await tick(90);
  const reset = JSON.parse(app.storage()["kavo.device.v1"]);
  expect(reset.darkTheme).toBe("graphite");
  expect(reset.highContrast).toBe(false);
  expect(reset.appearanceMode).toBe("dark");
  expect(reset.runningFirst).toBe(true);
  expect(app.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe("#161616ff");
});

test("custom theme create, live preview, duplicate entry, cancel restore, persistence and delete", async () => {
  const app = await launch();
  await openAppearance(app);

  await app.press("theme-select-trigger");
  await app.waitFor("theme-menu-create");
  await app.press("theme-menu-create");
  await app.waitFor("theme-save");
  await app.type("theme-name", "午夜松林");

  await app.press("seed-canvas");
  await app.waitFor("背景种子色预设 #161616");
  await app.press("背景种子色预设 #161616");
  await app.press("seed-canvas-done");
  await app.press("seed-accent");
  await app.waitFor("强调种子色预设 #4FA8FF");
  await app.press("强调种子色预设 #4FA8FF");
  await app.press("seed-accent-done");
  await app.press("theme-save");
  await app.waitFor("appearance-hero");
  await tick(90);

  const saved = JSON.parse(app.storage()["kavo.themes.v1"]);
  expect(saved.length).toBe(1);
  expect(saved[0].name).toBe("午夜松林");
  const id = saved[0].id;
  expect(app.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe(saved[0].dark.canvas + "ff");

  const againApp = await launch({ storage: app.storage() });
  await openAppearance(againApp);
  expect(againApp.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe(saved[0].dark.canvas + "ff");

  await againApp.press("theme-copy-current");
  await againApp.waitFor("theme-save");
  expect(againApp.value("theme-name")).toBe("午夜松林 副本");
  await againApp.press("theme-editor-cancel");
  await againApp.waitFor("appearance-hero");
  expect(JSON.parse(againApp.storage()["kavo.themes.v1"]).length).toBe(1);

  await againApp.press("theme-select-trigger");
  await againApp.waitFor("theme-menu-edit");
  await againApp.press("theme-menu-edit");
  await againApp.waitFor("role-canvas");
  await againApp.press("role-canvas");
  await againApp.waitFor("画布背景预设 #FFFFFF");
  await againApp.press("画布背景预设 #FFFFFF");
  await againApp.press("role-canvas-done");
  await tick(90);
  expect(againApp.viewStyle("workspace")?.backgroundColor?.toLowerCase()).not.toBe(saved[0].dark.canvas + "ff");
  await againApp.press("theme-editor-cancel");
  await againApp.waitFor("appearance-hero");
  await tick(90);
  expect(againApp.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe(saved[0].dark.canvas + "ff");

  await againApp.press("theme-select-trigger");
  await againApp.waitFor("theme-menu-delete");
  await againApp.press("theme-menu-delete");
  await againApp.waitFor("confirm");
  await againApp.press("confirm");
  await againApp.waitFor("appearance-hero");
  await tick(90);
  expect(JSON.parse(againApp.storage()["kavo.themes.v1"])).toEqual([]);
  expect(againApp.viewStyle("workspace")?.backgroundColor?.toLowerCase()).toBe("#161616ff");
  expect(id).toBeTruthy();
});

test("theme import conflicts and export current theme JSON", async () => {
  const app = await launch();
  await openAppearance(app);

  const nightJson = JSON.stringify({ version: 1, name: "Night", dark: { canvas: "#0B1220", accent: "#38BDF8" } });
  await app.press("add-theme");
  await app.waitFor("theme-import-json");
  await app.paste("theme-import-json", { text: nightJson });
  await app.press("theme-import-submit");
  await app.waitFor("appearance-hero");
  await tick(60);
  expect(JSON.parse(app.storage()["kavo.themes.v1"]).length).toBe(1);

  for (const mode of ["keep-both", "overwrite"] as const) {
    await app.press("add-theme");
    await app.waitFor("theme-import-json");
    await app.paste("theme-import-json", { text: nightJson });
    await tick(30);
    await app.press("theme-import-submit");
    await app.waitFor("import-conflict-box");
    await app.press(mode === "keep-both" ? "import-keep-both" : "import-overwrite");
    await app.waitFor("appearance-hero");
    await tick(60);
  }
  expect(JSON.parse(app.storage()["kavo.themes.v1"]).length).toBe(2);

  await app.press("theme-select-trigger");
  await app.waitFor("theme-menu-export");
  await app.press("theme-menu-export");
  await app.waitFor("export-copy");
  await app.press("export-copy");
  await app.waitFor("已复制 JSON 到剪贴板");
});

test("theme import keeps typed JSON quotes and double hyphens literal", async () => {
  const app = await open("../App.tsx", { platform: "macos", width: 1140, height: 810 });
  await openAppearance(app);
  await app.press("add-theme");
  await app.waitFor("theme-import-json");
  await app.clear("theme-import-json");
  for (const key of ["shift+'", "n", "a", "m", "e", "shift+'", "space", "-", "-", "space"]) {
    await app.keyboard.press(key);
  }
  expect(app.value("theme-import-json")).toBe('"name" -- ');
});

test("composer: saved smart punctuation does not opt prompts into automatic correction", async () => {
  const app = await launch({ storage: { "kavo.device.v1": JSON.stringify({ smartPunctuation: true }) } });
  await app.waitFor("message");
  const draft = "cre sasd. git mv iOS API";
  await app.type("message", draft);
  expect(app.value("message")).toBe(draft);
  expect(app.texts("chat-title")).toEqual([draft]);
  expect(app.shows("id:sidebar >> text:" + draft)).toBe(true);
  await openAppearance(app);
  expect(app.accessibility("preference-smartPunctuation")?.checked).toBe("false");
});

test("fonts, sizes, weights, automatic correction, diff markers, cursor, full width and inline reset", async () => {
  const app = await launch();
  await openAppearance(app);

  await app.press("preference-uiFont");
  await app.waitFor("preference-uiFont-search");
  await app.type("preference-uiFont-search", "Noto Sans SC");
  await app.waitFor("选择字体 Noto Sans SC");
  await app.press("选择字体 Noto Sans SC");
  await tick(60);
  expect(app.spanStyle("text:视觉风格").fontFamily).toContain("Noto Sans SC");

  await app.press("preference-monoFont");
  await app.waitFor("preference-monoFont-search");
  await app.waitFor("选择字体 Menlo");
  expect(app.shows("选择字体 Noto Sans SC")).toBe(false);
  await app.press("选择字体 Menlo");
  await tick(40);
  expect(JSON.parse(app.storage()["kavo.device.v1"]).monoFont).toBe("Menlo");

  await app.press("preference-uiFontWeight");
  await app.press("半粗");
  await tick(40);
  expect(app.spanStyle("text:视觉风格").fontWeight).toBe(600);

  await app.press("preference-contentFont");
  await app.waitFor("preference-contentFont-search");
  await app.type("preference-contentFont-search", "Avenir");
  await app.waitFor("选择字体 Avenir Next");
  await app.press("选择字体 Avenir Next");
  await app.press("preference-contentFontWeight");
  await app.press("中等");
  await tick(40);

  const baseGreeting = app.spanStyle("text:我们来做些什么").fontSize;
  await app.clear("preference-uiFontSize");
  await app.type("preference-uiFontSize", "16");
  await app.submit("preference-uiFontSize");
  await app.clear("preference-textSize");
  await app.type("preference-textSize", "17");
  await app.submit("preference-textSize");
  await app.clear("preference-codeFontSize");
  await app.type("preference-codeFontSize", "14");
  await app.submit("preference-codeFontSize");
  await tick(90);

  let stored = JSON.parse(app.storage()["kavo.device.v1"]);
  expect(stored.contentFont).toBe("Avenir Next");
  expect(stored.contentFontWeight).toBe("medium");
  expect(stored.uiFontSize).toBe(16);
  expect(stored.textSize).toBe(17);
  expect(stored.codeFontSize).toBe(14);
  expect(app.spanStyle("text:我们来做些什么").fontSize).toBeGreaterThan(baseGreeting);

  expect(app.accessibility("preference-smartPunctuation")?.checked).toBe("false");
  await app.press("preference-smartPunctuation");
  await tick(40);
  expect(JSON.parse(app.storage()["kavo.device.v1"]).composerAutoCorrect).toBe(true);
  expect(app.accessibility("preference-smartPunctuation")?.checked).toBe("true");

  expect(app.accessibility("preference-diffMarkers-color")?.role).toBe("radio");
  await app.press("preference-diffMarkers-color");
  expect(app.accessibility("preference-diffMarkers-color")?.checked).toBe("true");
  await tick(20);
  expect(JSON.parse(app.storage()["kavo.device.v1"]).diffMarkers).toBe("color");
  await app.press("preference-diffMarkers-signs");
  await tick(20);
  expect(JSON.parse(app.storage()["kavo.device.v1"]).diffMarkers).toBe("signs");

  await app.press("preference-pointerCursor");
  await tick(20);
  expect(JSON.parse(app.storage()["kavo.device.v1"]).pointerCursor).toBe(true);
  await app.press("preference-fullWidth");
  await tick(40);
  expect(JSON.parse(app.storage()["kavo.device.v1"]).chatWidth).toBe("full");

  await app.press("reset-appearance-inline");
  await tick(90);
  stored = JSON.parse(app.storage()["kavo.device.v1"]);
  expect(stored.uiFont).toBe("");
  expect(stored.monoFont).toBe("");
  expect(stored.uiFontSize).toBe(13);
  expect(stored.textSize).toBe(15);
  expect(stored.codeFontSize).toBe(12);
  expect(stored.composerAutoCorrect).toBe(false);
  expect(stored.pointerCursor).toBe(false);
  expect(stored.chatWidth).toBe("comfortable");
  expect(app.spanStyle("text:我们来做些什么").fontSize).toBeCloseTo(baseGreeting, 1);
});

async function reviewSidebar(preferences: Partial<typeof defaults> = {}) {
  const title = "优化侧边栏会话状态的显示与布局";
  const app = await launch({
    storage: { "kavo.device.v1": JSON.stringify({ sidebarStatusText: true, ...preferences }) },
    snapshot: {
      revision: 1, current: "sample",
      preferences: { left: true, right: false, leftWidth: 216, rightWidth: 344, command: "codex", favorites: [] },
      projects: [{ id: "p", path: "/example", name: "Example", identity: "3:7" }],
      sessions: [{
        id: "sample", projectId: "p", title, updated: 1, identity: "3:7",
        draft: { id: "d", text: "原稿", files: [], revision: 1, settings: { model: "test", mode: "readOnly", effort: "" } },
        activeBindingId: null, needsReview: true, bindings: [], turns: [],
      }],
    },
  });
  await app.waitFor("session-sample");
  return { app, title };
}

test("sidebar: the menu replaces the status icon on hover without moving the title", async () => {
  const { app, title } = await reviewSidebar();
  const heading = "id:session-sample >> text:" + title;
  const status = "session-status-sample";
  const menu = "session-menu-sample";
  const before = app.layout(heading)!;
  const idle = app.layout(status)!;
  expect(app.texts("session-sample")).toEqual([title]);
  expect(app.accessibility("session-sample")?.description).toBe("待核对");
  expect(before.width).toBeGreaterThan(0);
  expect(app.viewStyle(status)?.effectiveOpacity).toBe(1);
  expect(app.viewStyle(menu)?.opacity).toBe(0);
  for (const target of ["session-sample", menu]) {
    await app.hover(target);
    expect(app.viewStyle(menu)?.opacity).toBe(1);
    expect(app.viewStyle(status)?.effectiveOpacity).toBe(0);
    const button = app.layout(menu)!;
    expect(before.x + before.width).toBeLessThanOrEqual(button.x);
    expect(idle.x + idle.width / 2).toBe(button.x + button.width / 2);
    expect(idle.y + idle.height / 2).toBe(button.y + button.height / 2);
    expect(app.layout(heading)).toEqual(before);
  }
  await app.hover("message");
  expect(app.layout(status)).toEqual(idle);
  expect(app.viewStyle(status)?.effectiveOpacity).toBe(1);
  expect(app.viewStyle(menu)?.opacity).toBe(0);
  await app.rightClick("session-sample");
  await app.hover("重命名会话");
  expect(app.viewStyle(status)?.effectiveOpacity).toBe(0);
  await app.press("重命名会话");
  await app.keyboard.press("escape");
  expect(app.value("message")).toBe("原稿");
});

test("sidebar: the menu replaces compact status icons on keyboard focus", async () => {
  const { app } = await reviewSidebar({ compactRows: true });
  expect(app.shows("id:session-sample >> text:待核对")).toBe(false);
  expect(app.accessibility("session-sample")?.description).toBe("待核对");
  const menu = "session-menu-sample";
  expect(app.viewStyle("session-status-sample")?.effectiveOpacity).toBe(1);
  for (let i = 0; i < 24 && !app.viewStyle(menu)?.opacity; i++) await app.keyboard.press("tab");
  expect(app.viewStyle(menu)?.opacity).toBe(1);
  expect(app.viewStyle("session-status-sample")?.effectiveOpacity).toBe(0);
  await app.hover("session-sample");
  expect(app.viewStyle("session-status-sample")?.effectiveOpacity).toBe(0);
  await app.waitUntil(() => app.texts().some((text) => text.endsWith("待核对")));
  await app.press("筛选会话");
  await app.press("待核对");
  expect(app.shows("待核对 · 1")).toBe(true);
});

test("sidebar: project names and details are legible in the light theme", async () => {
  const { app } = await reviewSidebar({ appearanceMode: "light" });
  const background = app.viewStyle("sidebar")!.backgroundColor!;
  for (const label of ["id:project-no-project >> text:No project", "id:project-/example >> text:Example"]) {
    expect(contrastRatio(app.spanStyle(label).color, background)).toBeGreaterThanOrEqual(4.5);
  }
  await app.hover("project-/example");
  await app.waitFor("project-info-/example");
  const surface = buildPalette(BUILTIN_THEMES[0].light, { scheme: "light" }).surface;
  for (const text of ["1 个会话", "/example"]) {
    expect(contrastRatio(app.spanStyle("id:project-info-/example >> text:" + text).color, surface)).toBeGreaterThanOrEqual(4.5);
  }
});

test("streamer mode masks titles, quoted drafts and search snippets before truncation", async () => {
  const email = "demo@example.org";
  const app = await launch({
    storage: { "kavo.device.v1": JSON.stringify({ streamerMode: true }) },
    snapshot: {
      revision: 1, current: "sample",
      preferences: { left: true, right: false, leftWidth: 254, rightWidth: 344, command: "codex", favorites: [] },
      projects: [{ id: "p", path: "/example", name: "Example", identity: "3:7" }],
      sessions: [{
        id: "sample", projectId: "p", title: email, updated: 1, identity: "3:7",
        draft: {
          id: "d", text: "", files: [], revision: 1, settings: { model: "test", mode: "readOnly", effort: "" },
          quotes: [{ id: "q", text: "contact " + email, comment: email, turnStart: -1, messageIndex: -1 }],
        },
        activeBindingId: null, needsReview: false, bindings: [], turns: [],
      }],
    },
  });
  await app.waitFor("session-sample");
  await app.waitFor("quote-chip-1");
  for (const id of ["session-sample", "chat-title", "quote-chip-1"]) {
    expect(app.texts(id).join("")).toContain("[邮箱已隐藏]");
    expect(app.texts(id).join("").includes(email)).toBe(false);
  }
  await app.press("quote-actions");
  expect(app.texts("quote-detail-1").join("")).toContain("contact [邮箱已隐藏]");
  expect(app.texts("quote-detail-1").join("").includes(email)).toBe(false);
  await app.keyboard.press("escape");
  await app.keyboard.press("mod+k");
  await app.type("session-search", "contact");
  expect(app.texts("session-results").join("")).toContain("contact");
  expect(app.texts("session-results").join("").includes(email)).toBe(false);
});

test("appearance preferences preserve valid workspace scripts and ignore malformed entries", () => {
  const run = { name: "test", command: "bun test" };
  const settings = sanitizePreferences({ scripts: { p: [run, null, { name: "missing" }], q: 1 }, editor: "vscode" });
  expect(settings.scripts.p).toEqual([run]);
  expect(settings.scripts.q).toBe(undefined);
  expect(settings.editor).toBe("vscode");
  expect(sanitizePreferences({ scripts: null }).scripts).toEqual({});
});

test("streamer mode hides provider settings and persists", async () => {
  const app = await launch();
  await openAppearance(app);

  await app.press("preference-streamerMode");
  await tick(30);
  expect(JSON.parse(app.storage()["kavo.device.v1"]).streamerMode).toBe(true);
  await app.press("settings-Providers");
  await app.waitFor("streamer-providers-hidden");
  expect(app.shows("provider-expand-codex")).toBe(false);
  expect(app.shows("codex-command")).toBe(false);

  await app.press("settings-Appearance");
  await app.waitFor("appearance-hero");
  await app.press("preference-streamerMode");
  await app.press("settings-Providers");
  await app.waitFor("provider-expand-codex");
  await app.press("provider-expand-codex");
  await app.waitFor("codex-command");
  expect(app.shows("streamer-providers-hidden")).toBe(false);
});

test("effort bars, separate fonts, wrap, math and sidebar translucency persist", async () => {
  const app = await launch({ withEffort: true });
  await app.waitFor("High");
  await openAppearance(app);

  await app.press("preference-effortDisplay");
  await app.press("条形");
  await app.keyboard.press("escape");
  await tick(60);
  expect(app.shows("effort-bars")).toBe(true);
  expect(app.accessibility("model-picker")?.name).toContain("High");

  await app.keyboard.press("mod+,");
  await app.waitFor("settings-dialog");
  await app.press("settings-Appearance");
  await app.waitFor("preference-separateFonts");
  await app.press("preference-separateFonts");
  await app.waitFor("preference-promptFontSize");
  await app.clear("preference-promptFontSize");
  await app.type("preference-promptFontSize", "16");
  await app.submit("preference-promptFontSize");
  await app.clear("preference-terminalFontSize");
  await app.type("preference-terminalFontSize", "15");
  await app.submit("preference-terminalFontSize");

  await app.press("preference-wordWrap");
  await app.press("preference-mathRendering");
  await app.press("preference-compactRows");
  await app.press("preference-sidebarTranslucent");
  await tick(60);
  await app.drag("slider-thumb-preference-glassOpacity", { x: -20 });
  await tick(60);

  const saved = JSON.parse(app.storage()["kavo.device.v1"]);
  expect(saved.promptFontSize).toBe(16);
  expect(saved.terminalFontSize).toBe(15);
  expect(saved.wordWrap).toBe(false);
  expect(saved.mathRendering).toBe(false);
  expect(saved.compactRows).toBe(true);
  expect(saved.sidebarTranslucent).toBe(true);
  expect(saved.glassOpacity).toBeLessThan(85);

  const again = await launch({ storage: app.storage() });
  await openAppearance(again);
  const againSaved = JSON.parse(again.storage()["kavo.device.v1"]);
  expect(againSaved.sidebarTranslucent).toBe(true);
  expect(againSaved.promptFontSize).toBe(16);
});

test("pure code wrap transform covers nested code blocks", () => {
  const doc = TextView.parse("> q\n\n```ts\nconst a = 1;\n```", { math: false });
  const wrapped = withCodeWrap(doc, true);
  expect(JSON.stringify(wrapped)).toContain('"wrap":true');
  expect(JSON.stringify(doc)).not.toContain('"wrap":true');
});

test("restoring defaults and changing unrelated settings keep both palettes until their inputs change", async () => {
  const app = await open("./AppearanceLoad.tsx", { platform: "macos", clock: {}, storage: {} });
  await app.waitFor("loading", { state: "gone" });
  expect(app.texts()).toEqual(["ready"]);
});
