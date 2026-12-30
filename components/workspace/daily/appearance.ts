import { colorScheme, computed, cleanup, effect, setColorScheme, setFontScale, setTheme, signal } from "nsh";
import { codexSwatch } from "../codexThemes";
import type { Backdrop } from "nsh/desktop";
import {
  THEME_ROLES,
  BUILTIN_THEMES,
  THEME_ID_PATTERN,
  buildPalette,
  completeThemeColors,
  isReservedThemeId,
  uniqueThemeId,
  uniqueThemeName,
  type AppearanceMode,
  type AppearanceScheme,
  type CustomTheme,
  type Palette,
  normalizeHex,
  type PaletteOptions,
  type ParsedTheme,
  type ThemeColors,
  type ThemeRole,
} from "../appearanceTheme";
import {
  installThemeRuntime,
  type FontSlot,
  type FontValue,
} from "../themeBridge";
import type { devicePreferences, Preferences } from "./preferences";
import regular from "../../../assets/fonts/Geist.ttf";
import mono from "../../../assets/fonts/GeistMono.ttf";

export interface ThemeTarget {
  id: string;
  name: string;
  hint: string;
  builtin: boolean;
  light?: ThemeColors;
  dark?: ThemeColors;
}

function quoteFamily(name: string): string {
  if (name.includes(",")) return name;
  return `"${name.replace(/"/g, "").trim()}"`;
}

export function appearanceCssVars(p: Palette): Record<string, string> {
  return {
    canvas: p.canvas,
    chrome: p.chrome,
    sidebar: p.sidebar,
    surface: p.surface,
    elevated: p.elevated,
    hover: p.hover,
    active: p.active,
    selected: p.selected,
    line: p.line,
    "line-strong": p.lineStrong,
    ink: p.ink,
    "ink-soft": p.inkSoft,
    "muted-fg": p.muted,
    "subtle-fg": p.subtle,
    brand: p.accent,
    "brand-soft": p.accentSoft,
    "on-brand": p.onAccent,
    link: p.link,
    focus: p.focus,
    bubble: p.bubble,
    "code-bg": p.codeBg,
    "code-ink": p.codeInk,
    overlay: p.overlay,
    background: p.canvasSolid,
    foreground: p.ink,
    card: p.surface,
    "card-foreground": p.ink,
    popover: p.surface,
    "popover-foreground": p.ink,
    primary: p.primary,
    "primary-foreground": p.onPrimary,
    secondary: p.elevated,
    "secondary-foreground": p.ink,
    muted: p.hoverSolid,
    "muted-foreground": p.muted,
    accent: p.hoverSolid,
    "accent-foreground": p.ink,
    destructive: p.error,
    border: p.line,
    input: p.lineStrongSolid,
    ring: p.focus,
    "sidebar-foreground": p.ink,
    "sidebar-primary": p.primary,
    "sidebar-primary-foreground": p.onPrimary,
    "sidebar-accent": p.hoverSolid,
    "sidebar-accent-foreground": p.ink,
    "sidebar-border": p.line,
    "sidebar-ring": p.focus,
    "chart-1": p.accent,
    "chart-2": p.link,
    "chart-3": p.added,
    "chart-4": p.waiting,
    "chart-5": p.inkSoft,
  };
}

export function createAppearance(device: ReturnType<typeof devicePreferences>) {
  const preview = signal<{ colors: ThemeColors; scheme: AppearanceScheme } | null>(null);

  const targets = computed<ThemeTarget[]>(() => {
    const builtins: ThemeTarget[] = BUILTIN_THEMES.map((t) => ({
      id: t.id, name: t.name, hint: t.hint, builtin: true, light: t.light, dark: t.dark,
    }));
    const custom = device.themes().map((t) => ({
      id: t.id, name: t.name, hint: "自定义主题", builtin: false, light: t.light, dark: t.dark,
    }));
    return [...custom, ...builtins];
  });

  function targetFor(id: string) {
    return targets().find((t) => t.id === id) ?? BUILTIN_THEMES[0];
  }

  function halfColors(id: string, half: AppearanceScheme): ThemeColors {
    return targetFor(id)[half] ?? BUILTIN_THEMES[0][half];
  }

  function paletteOptions(scheme: AppearanceScheme): PaletteOptions {
    const v = device.values();
    return {
      scheme,
      swatch: preview()?.scheme === scheme ? undefined : codexSwatch(scheme === "light" ? v.lightTheme : v.darkTheme, scheme),
      contrast: v.contrast,
      highContrast: v.highContrast,
      glassEnabled: v.glassEnabled,
      glassOpacity: v.glassOpacity,
      sidebarTranslucent: v.sidebarTranslucent,
    };
  }

  function mergedHalfColors(id: string, half: AppearanceScheme): ThemeColors {
    const base = halfColors(id, half);
    const v = device.values();
    const overrides = half === "light" ? v.lightOverrides : v.darkOverrides;
    const merged: ThemeColors = { ...base, ...overrides };
    if (overrides.accent && base.primary.toLowerCase() === base.accent.toLowerCase()) {
      merged.primary = overrides.accent;
    }
    return merged;
  }

  function paletteFor(scheme: AppearanceScheme) {
    let last = "";
    return computed<Palette>((previous) => {
      const pv = preview();
      const id = scheme === "light" ? device.values().lightTheme : device.values().darkTheme;
      const colors = pv?.scheme === scheme ? pv.colors : mergedHalfColors(id, scheme);
      const options = paletteOptions(scheme);
      const key = JSON.stringify([colors, options]);
      if (previous && key === last) return previous;
      last = key;
      return buildPalette(colors, options);
    });
  }

  const lightPalette = paletteFor("light");
  const darkPalette = paletteFor("dark");
  const palette = (): Palette => (colorScheme() === "light" ? lightPalette() : darkPalette());

  function resolveFont(slot: FontSlot): FontValue {
    const v = device.values();
    switch (slot) {
      case "regular":
        if (v.uiFont === "System") return undefined;
        if (!v.uiFont || v.uiFont === "Geist") return regular;
        return quoteFamily(v.uiFont);
      case "mono":
        if (!v.monoFont || v.monoFont === "Geist Mono") return mono;
        return quoteFamily(v.monoFont);
      case "prompt":
        if (v.separateFonts && v.promptFont) return quoteFamily(v.promptFont);
        return resolveFont("regular");
      case "terminal":
        if (v.separateFonts && v.terminalFont) return quoteFamily(v.terminalFont);
        return resolveFont("mono");
      case "content":
        if (v.contentFont) return v.contentFont === "System" ? undefined : quoteFamily(v.contentFont);
        return resolveFont("regular");
    }
  }

  installThemeRuntime({
    palette,
    fonts: {
      regular: () => resolveFont("regular"),
      mono: () => resolveFont("mono"),
      prompt: () => resolveFont("prompt"),
      terminal: () => resolveFont("terminal"),
      content: () => resolveFont("content"),
    },
    fontSmoothing: () => device.values().fontSmoothing,
    weights: {
      ui: () => (device.values().uiFontWeight === "semibold" ? 600 : device.values().uiFontWeight === "medium" ? 500 : 400),
      content: () => (device.values().contentFontWeight === "semibold" ? 600 : device.values().contentFontWeight === "medium" ? 500 : 400),
      code: () => (device.values().codeFontWeight === "bold" ? 700 : device.values().codeFontWeight === "medium" ? 500 : 400),
    },
    streamerMode: () => device.values().streamerMode,
    sizes: {
      code: () => device.values().codeFontSize,
      prompt: () => (device.values().separateFonts ? device.values().promptFontSize : 14),
      promptLine: () => (device.values().separateFonts ? device.values().promptFontSize : 14) + 10,
      terminal: () => (device.values().separateFonts ? device.values().terminalFontSize : device.values().codeFontSize),
      terminalLine: () => (device.values().separateFonts ? device.values().terminalFontSize : device.values().codeFontSize) + 6,
    },
  });
  cleanup(() => installThemeRuntime(null));

  let lastColorScheme: string = "";
  let lastFontScale = 0;
  let applied: { light: Palette; dark: Palette; sansToken: string; monoToken: string } | undefined;
  let run = 0;

  function applyGlobals() {
    const v = device.values();
    const pv = preview();
    const schemeMode: AppearanceMode = pv ? pv.scheme : (v.appearanceMode as AppearanceMode);
    if (schemeMode !== lastColorScheme) {
      lastColorScheme = schemeMode;
      setColorScheme(schemeMode);
    }
    const scale = v.uiFontSize / 13;
    if (scale !== lastFontScale) {
      lastFontScale = scale;
      setFontScale(scale);
    }
    const light = lightPalette();
    const dark = darkPalette();
    const sansToken = (() => {
      const f = resolveFont("regular");
      return typeof f === "string" && f !== regular ? f : v.uiFont === "System" ? "sans-serif" : regular;
    })();
    const monoToken = (() => {
      const f = resolveFont("mono");
      return typeof f === "string" ? f : mono;
    })();
    if (applied?.light === light && applied.dark === dark &&
        applied.sansToken === sansToken && applied.monoToken === monoToken) return;
    const lightVars = { ...appearanceCssVars(light), "font-sans": sansToken, "font-mono": monoToken };
    const darkVars = { ...appearanceCssVars(dark), "font-sans": sansToken, "font-mono": monoToken };
    setTheme({ cssVars: { light: lightVars, dark: darkVars } });
    applied = { light, dark, sansToken, monoToken };
  }

  effect(() => {
    const v = device.values();
    void v;
    preview();
    lightPalette();
    darkPalette();
    const token = ++run;
    queueMicrotask(() => {
      if (token === run) applyGlobals();
    });
  });
  cleanup(() => {
    run++;
  });

  function windowAttributes(): { transparent: boolean; backdrop: Backdrop } {
    const v = device.values();
    const glassOn = (v.glassEnabled || v.sidebarTranslucent) && v.glassOpacity < 100;
    return { transparent: glassOn, backdrop: glassOn ? (v.windowMaterial as Backdrop) : "none" };
  }

  async function setMode(mode: AppearanceMode) {
    await device.update({ appearanceMode: mode });
  }

  async function applyTheme(id: string): Promise<{ light: boolean; dark: boolean }> {
    const t = targetFor(id);
    const patch: Partial<Preferences> = {};
    if (t.light) patch.lightTheme = id;
    if (t.dark) patch.darkTheme = id;
    if (Object.keys(patch).length) await device.update(patch);
    return { light: !!patch.lightTheme, dark: !!patch.darkTheme };
  }

  async function applyPreset(id: string) {
    const t = targetFor(id);
    const paired = !!codexSwatch(id, "light") === !!codexSwatch(id, "dark");
    const patch: Partial<Preferences> = {};
    if (t.light && (paired || colorScheme() === "light")) {
      patch.lightTheme = id;
      patch.lightOverrides = {};
    }
    if (t.dark && (paired || colorScheme() === "dark")) {
      patch.darkTheme = id;
      patch.darkOverrides = {};
    }
    await device.update(patch);
  }

  async function setColorOverride(role: ThemeRole, value: string) {
    const hex = normalizeHex(value);
    if (!hex) return;
    const half: AppearanceScheme = colorScheme() === "light" ? "light" : "dark";
    if (!THEME_ROLES.includes(role)) return;
    if (half === "light") await device.update({ lightOverrides: { ...device.values().lightOverrides, [role]: hex } });
    else await device.update({ darkOverrides: { ...device.values().darkOverrides, [role]: hex } });
  }

  async function assignHalf(id: string, half: AppearanceScheme) {
    await device.update(half === "light" ? { lightTheme: id } : { darkTheme: id });
  }

  function startPreview(colors: ThemeColors, scheme: AppearanceScheme) {
    preview.set({ colors, scheme });
  }

  function stopPreview() {
    preview.set(null);
  }

  async function saveCustomTheme(input: {
    id?: string;
    name: string;
    light?: ThemeColors;
    dark?: ThemeColors;
  }, applyAfter = true): Promise<CustomTheme> {
    const name = input.name.trim();
    const existing = input.id ? device.themes().find((t) => t.id === input.id) : undefined;
    const takenIds = new Set([
      ...BUILTIN_THEMES.map((t) => t.id),
      ...device.themes().filter((t) => t.id !== input.id).map((t) => t.id),
      "system", "light", "dark",
    ]);
    let id = input.id && THEME_ID_PATTERN.test(input.id) && !isReservedThemeId(input.id)
      ? input.id
      : uniqueThemeId(input.id || name, takenIds);
    if (!existing && takenIds.has(id)) id = uniqueThemeId(id, takenIds);
    const custom: CustomTheme = {
      id,
      name,
      light: input.light ? completeThemeColors("light", input.light) : undefined,
      dark: input.dark ? completeThemeColors("dark", input.dark) : undefined,
      updatedAt: Date.now(),
    };
    await device.saveTheme(custom);
    if (applyAfter) await applyTheme(custom.id);
    return custom;
  }

  async function importThemes(
    drafts: ParsedTheme[],
    strategy: "keepBoth" | "overwrite",
  ): Promise<CustomTheme[]> {
    const saved: CustomTheme[] = [];
    let currentThemes = [...device.themes()];
    const usedNames = () => [
      ...BUILTIN_THEMES.map((t) => t.name),
      ...currentThemes.map((t) => t.name),
    ];
    const usedIds = () => [
      ...BUILTIN_THEMES.map((t) => t.id),
      ...currentThemes.map((t) => t.id),
      "system", "light", "dark",
    ];
    for (const draft of drafts) {
      const matchedCustom = currentThemes.find(
        (t) => t.id === draft.id || t.name.toLowerCase() === draft.name.toLowerCase(),
      );
      const builtinClash = BUILTIN_THEMES.some(
        (t) => t.id === draft.id || t.name.toLowerCase() === draft.name.toLowerCase(),
      ) || isReservedThemeId(draft.id);
      let id = draft.id;
      let name = draft.name;
      if (matchedCustom && strategy === "overwrite") {
        id = matchedCustom.id;
        name = uniqueThemeName(draft.name, [
          ...currentThemes.filter((t) => t.id !== id).map((t) => t.name),
          ...BUILTIN_THEMES.map((t) => t.name),
        ]);
      } else if (matchedCustom || builtinClash) {
        id = uniqueThemeId(draft.id, usedIds());
        name = uniqueThemeName(draft.name, usedNames());
      } else {
        if (usedIds().includes(id)) id = uniqueThemeId(id, usedIds());
        name = uniqueThemeName(draft.name, usedNames());
      }
      const custom: CustomTheme = {
        id,
        name,
        light: draft.light ? completeThemeColors("light", draft.light) : undefined,
        dark: draft.dark ? completeThemeColors("dark", draft.dark) : undefined,
        updatedAt: Date.now(),
      };
      saved.push(custom);
      const idx = currentThemes.findIndex((t) => t.id === id);
      currentThemes = idx >= 0
        ? currentThemes.map((t) => (t.id === id ? custom : t))
        : [...currentThemes, custom];
    }
    await device.saveThemes(saved);
    if (saved[0]) await applyTheme(saved[0].id);
    return saved;
  }

  async function resetAppearanceTheme() {
    stopPreview();
    await device.update({ appearanceMode: defaultsMode, lightTheme: "graphite", darkTheme: "graphite" });
  }

  return {
    palette,
    lightPalette,
    darkPalette,
    targets,
    preview,
    startPreview,
    stopPreview,
    windowAttributes,
    setMode,
    applyTheme,
    applyPreset,
    setColorOverride,
    assignHalf,
    saveCustomTheme,
    importThemes,
    resetAppearanceTheme,
  };
}

const defaultsMode: AppearanceMode = "dark";
