import type { TextViewBlock, TextViewDocument } from "nsh/base";

export const THEME_ROLES = [
  "canvas",
  "sidebar",
  "surface",
  "elevated",
  "ink",
  "muted",
  "border",
  "accent",
  "primary",
  "bubble",
  "codeBg",
] as const;

export type ThemeRole = (typeof THEME_ROLES)[number];
export type ThemeColors = Record<ThemeRole, string>;
export type PartialThemeColors = Partial<Record<ThemeRole, string>>;
export type AppearanceScheme = "light" | "dark";
export type AppearanceMode = "system" | "light" | "dark";

export interface CustomTheme {
  id: string;
  name: string;
  light?: ThemeColors;
  dark?: ThemeColors;
  updatedAt: number;
}

export interface ThemeDefinition {
  id: string;
  name: string;
  hint: string;
  builtin: boolean;
  light: ThemeColors;
  dark: ThemeColors;
}

export interface ParsedTheme {
  id: string;
  name: string;
  light?: ThemeColors;
  dark?: ThemeColors;
}

export interface Palette {
  scheme: AppearanceScheme;
  canvas: string;
  canvasSolid: string;
  chrome: string;
  sidebar: string;
  sidebarSolid: string;
  surface: string;
  elevated: string;
  hover: string;
  hoverSolid: string;
  overlay: string;
  active: string;
  selected: string;
  line: string;
  lineStrong: string;
  lineStrongSolid: string;
  ink: string;
  inkStrong: string;
  inkSoft: string;
  muted: string;
  subtle: string;
  accent: string;
  accentSoft: string;
  link: string;
  focus: string;
  primary: string;
  onPrimary: string;
  onAccent: string;
  bubble: string;
  bubbleInk: string;
  codeBg: string;
  codeInk: string;
  inlineBg: string;
  added: string;
  removed: string;
  addedBg: string;
  removedBg: string;
  addedWord: string;
  removedWord: string;
  running: string;
  waiting: string;
  error: string;
  danger: string;
  onDanger: string;
  errorSoft: string;
  warningSoft: string;
  skillBg: string;
  skillInk: string;
  terminalBg: string;
  terminalInk: string;
}

export interface PaletteOptions {
  scheme: AppearanceScheme;
  contrast?: number;
  highContrast?: boolean;
  glassEnabled?: boolean;
  glassOpacity?: number;
  sidebarTranslucent?: boolean;
}

export const RESERVED_THEME_IDS = [
  "system",
  "light",
  "dark",
  "none",
] as const;

export const MAX_THEME_JSON_BYTES = 256 * 1024;
export const THEME_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,47}$/;

type Rgba = { r: number; g: number; b: number; a: number };

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const clamp255 = (v: number) => Math.min(255, Math.max(0, Math.round(v)));
const byteHex = (v: number) => clamp255(v).toString(16).padStart(2, "0");

export function rgbaToHex(c: Rgba): string {
  const base = `#${byteHex(c.r)}${byteHex(c.g)}${byteHex(c.b)}`;
  return c.a >= 0.999 ? base : base + byteHex(c.a * 255);
}

function linearChannel(v: number) {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function srgbByte(linear: number) {
  const v = clamp01(linear);
  return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
}

export function relativeLuminance(color: string): number {
  const c = parseColor(color);
  if (!c) return 0;
  const r = linearChannel(c.r);
  const g = linearChannel(c.g);
  const b = linearChannel(c.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function compositeOver(fg: string, bg: string): string {
  const f = parseColor(fg);
  const b = parseColor(bg);
  if (!f) return bg;
  if (!b || f.a >= 0.999) return rgbaToHex({ ...f, a: 1 });
  const a = f.a + b.a * (1 - f.a);
  if (a <= 0) return "#000000";
  return rgbaToHex({
    r: (f.r * f.a + b.r * b.a * (1 - f.a)) / a,
    g: (f.g * f.a + b.g * b.a * (1 - f.a)) / a,
    b: (f.b * f.a + b.b * b.a * (1 - f.a)) / a,
    a: 1,
  });
}

export function contrastRatio(fg: string, bg: string): number {
  const base = compositeOver(bg, "#000000");
  const top = compositeOver(fg, base);
  const l1 = relativeLuminance(top);
  const l2 = relativeLuminance(base);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function oklchToRgba(L: number, C: number, hDeg: number, a: number): Rgba {
  const h = (hDeg * Math.PI) / 180;
  const la = L + 0.3963377774 * C * Math.cos(h) + 0.2158037573 * C * Math.sin(h);
  const ma = L - 0.1055613458 * C * Math.cos(h) - 0.0638541728 * C * Math.sin(h);
  const sa = L - 0.0894841775 * C * Math.cos(h) - 1.2914855480 * C * Math.sin(h);
  const l = la * la * la;
  const m = ma * ma * ma;
  const s = sa * sa * sa;
  return {
    r: srgbByte(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: srgbByte(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: srgbByte(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
    a: clamp01(a),
  };
}

export function rgbaToOklch(color: string): { L: number; C: number; h: number } {
  const c = parseColor(color) ?? { r: 0, g: 0, b: 0, a: 1 };
  const r = linearChannel(c.r);
  const g = linearChannel(c.g);
  const b = linearChannel(c.b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
  const C = Math.sqrt(a * a + bb * bb);
  const h = ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360;
  return { L, C, h };
}

export function parseColor(input: string): Rgba | null {
  if (typeof input !== "string") return null;
  const s = input.trim().toLowerCase();
  if (/^#[0-9a-f]{3,8}$/.test(s)) {
    const hex = s.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1;
      return { r, g, b, a };
    }
    if (hex.length === 6 || hex.length === 8) {
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1,
      };
    }
    return null;
  }
  const rgbMatch = /^rgba?\(([^)]+)\)$/.exec(s);
  if (rgbMatch) {
    const parts = rgbMatch[1].split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 3 || parts.length > 4) return null;
    const ch = (token: string) => token.endsWith("%") ? (parseFloat(token) * 255) / 100 : parseFloat(token);
    const nums = parts.map(ch);
    if (nums.slice(0, 3).some((n) => !Number.isFinite(n))) return null;
    let a = parts.length === 4 ? (parts[3].endsWith("%") ? parseFloat(parts[3]) / 100 : parseFloat(parts[3])) : 1;
    if (!Number.isFinite(a)) return null;
    a = clamp01(a);
    return { r: clamp255(nums[0]), g: clamp255(nums[1]), b: clamp255(nums[2]), a };
  }
  const oklchMatch = /^oklch\(([^)]+)\)$/.exec(s);
  if (oklchMatch) {
    const parts = oklchMatch[1].split(/[\s/]+/).filter(Boolean);
    if (parts.length < 3 || parts.length > 4) return null;
    const lRaw = parts[0];
    const L = lRaw.endsWith("%") ? parseFloat(lRaw) / 100 : parseFloat(lRaw);
    const C = parseFloat(parts[1]);
    const h = parseFloat(parts[2].replace(/deg$/, ""));
    const a = parts.length === 4
      ? parts[3].endsWith("%") ? parseFloat(parts[3]) / 100 : parseFloat(parts[3])
      : 1;
    if (![L, C, h, a].every(Number.isFinite)) return null;
    return oklchToRgba(Math.min(1, Math.max(0, L)), Math.max(0, C), h, a);
  }
  return null;
}

export function normalizeHex(input: string): string | null {
  const c = parseColor(input);
  return c ? rgbaToHex(c) : null;
}

export function mixHex(a: string, b: string, t: number): string {
  const ca = parseColor(a) ?? { r: 0, g: 0, b: 0, a: 1 };
  const cb = parseColor(b) ?? { r: 0, g: 0, b: 0, a: 1 };
  const k = clamp01(t);
  const alpha = ca.a + cb.a * k - ca.a * k;
  return rgbaToHex({
    r: ca.r + (cb.r - ca.r) * k,
    g: ca.g + (cb.g - ca.g) * k,
    b: ca.b + (cb.b - ca.b) * k,
    a: alpha >= 0.999 ? 1 : alpha,
  });
}

export function alphaHex(color: string, alpha: number): string {
  const c = parseColor(color) ?? { r: 0, g: 0, b: 0, a: 1 };
  return rgbaToHex({ r: c.r, g: c.g, b: c.b, a: clamp01(alpha) });
}

export function pickOnColor(bg: string): string {
  return contrastRatio("#141414", bg) >= contrastRatio("#FFFFFF", bg) ? "#141414" : "#FFFFFF";
}

export function solveContrast(fg: string, bg: string, minRatio: number): string {
  const parsedBg = parseColor(bg);
  const base = parsedBg ? rgbaToHex({ r: parsedBg.r, g: parsedBg.g, b: parsedBg.b, a: 1 }) : "#000000";
  const target = relativeLuminance(base) < 0.1791 ? "#FFFFFF" : "#000000";
  const maxRatio = Math.max(contrastRatio("#FFFFFF", base), contrastRatio("#000000", base));
  const goal = Math.min(minRatio, maxRatio);
  const cleanFg = compositeOver(fg, base);
  if (contrastRatio(cleanFg, base) >= goal) return cleanFg;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (contrastRatio(mixHex(cleanFg, target, mid), base) >= goal) hi = mid;
    else lo = mid;
  }
  return mixHex(cleanFg, target, hi);
}

function contrastText(fg: string, canvas: string, amount: number, scheme: AppearanceScheme): string {
  const c = Math.min(200, Math.max(50, amount));
  if (c <= 100) return mixHex(canvas, fg, c / 100);
  return mixHex(fg, scheme === "dark" ? "#FFFFFF" : "#000000", (c - 100) / 100);
}

function contrastBorder(border: string, canvas: string, amount: number, scheme: AppearanceScheme): string {
  const c = Math.min(200, Math.max(50, amount));
  const parsed = parseColor(border) ?? { r: 255, g: 255, b: 255, a: 0.1 };
  if (c <= 100) {
    if (parsed.a < 0.999) return alphaHex(border, parsed.a * (c / 100));
    return mixHex(canvas, border, c / 100);
  }
  const target = scheme === "dark" ? "#FFFFFF" : "#000000";
  const k = (c - 100) / 400;
  if (parsed.a < 0.999) return alphaHex(mixHex(border, target, k * 2), Math.min(0.6, parsed.a * (1 + k * 2)));
  return mixHex(border, target, k);
}

const darkStatus = {
  added: "#B8D08A",
  removed: "#EBA49B",
  running: "#5DA7FF",
  waiting: "#FFBF70",
  error: "#FF928A",
};

const lightStatus = {
  added: "#11613C",
  removed: "#B32626",
  running: "#1664B2",
  waiting: "#914600",
  error: "#B32626",
};

export function buildPalette(colors: ThemeColors, opts: PaletteOptions): Palette {
  const scheme = opts.scheme;
  const contrast = opts.contrast ?? 100;
  const glassOn = !!opts.glassEnabled && (opts.glassOpacity ?? 100) < 100;
  const sidebarGlassOn = (glassOn || (opts.sidebarTranslucent && (opts.glassOpacity ?? 100) < 100));
  const glassAlpha = Math.min(100, Math.max(40, opts.glassOpacity ?? 85)) / 100;

  const canvasSolid = compositeOver(colors.canvas, scheme === "dark" ? "#000000" : "#FFFFFF");
  const sidebarSolid = compositeOver(colors.sidebar, canvasSolid);
  const surface = compositeOver(colors.surface, canvasSolid);
  const elevated = compositeOver(colors.elevated, surface);
  const highContrast = !!opts.highContrast;
  const rawMuted = highContrast ? solveContrast(colors.muted, canvasSolid, 10.5) : colors.muted;
  const rawSubtle = highContrast ? solveContrast(mixHex(colors.muted, canvasSolid, 0.1), canvasSolid, 7) : mixHex(colors.muted, canvasSolid, 0.26);
  const rawBorder = highContrast
    ? (parseColor(colors.border)?.a ?? 1) < 0.999
      ? alphaHex(colors.border, Math.min(0.5, (parseColor(colors.border)?.a ?? 0.1) * 2.4))
      : mixHex(colors.border, colors.ink, 0.35)
    : colors.border;
  const ink = contrastText(colors.ink, canvasSolid, contrast, scheme);
  const muted = contrastText(rawMuted, canvasSolid, contrast, scheme);
  const subtle = contrastText(rawSubtle, canvasSolid, contrast, scheme);
  const inkSoft = contrastText(mixHex(colors.ink, colors.muted, 0.22), canvasSolid, contrast, scheme);
  const line = contrastBorder(rawBorder, canvasSolid, contrast, scheme);
  const lineParsed = parseColor(line) ?? { r: 255, g: 255, b: 255, a: 0.1 };
  const lineStrong = lineParsed.a < 0.999
    ? alphaHex(line, Math.min(0.6, lineParsed.a * 1.75))
    : mixHex(line, ink, 0.3);

  const hoverAlpha = scheme === "dark" ? 0.07 : 0.06;
  const activeAlpha = scheme === "dark" ? 0.13 : 0.1;
  const overlayBase = scheme === "dark" ? "#FFFFFF" : "#000000";
  const hover = alphaHex(overlayBase, scheme === "dark" ? 0.071 : hoverAlpha);
  const active = alphaHex(overlayBase, scheme === "dark" ? 0.094 : activeAlpha);
  const overlay = alphaHex(overlayBase, scheme === "dark" ? 0.067 : 0.08);
  const hoverSolid = mixHex(canvasSolid, ink, hoverAlpha);
  const selected = mixHex(surface, ink, scheme === "dark" ? 0.11 : 0.085);
  const accent = colors.accent;
  const primary = colors.primary;
  const link = solveContrast(accent, canvasSolid, 4.5);
  const focus = solveContrast(accent, surface, 3);
  const codeBg = compositeOver(colors.codeBg, canvasSolid);
  const codeInk = solveContrast(mixHex(ink, muted, 0.16), codeBg, 7);
  const status = scheme === "dark" ? darkStatus : lightStatus;
  const addedBg = mixHex(codeBg, status.added, scheme === "dark" ? 0.15 : 0.13);
  const removedBg = mixHex(codeBg, status.removed, scheme === "dark" ? 0.15 : 0.12);
  const addedWord = mixHex(codeBg, status.added, scheme === "dark" ? 0.3 : 0.24);
  const removedWord = mixHex(codeBg, status.removed, scheme === "dark" ? 0.3 : 0.24);
  const danger = mixHex(scheme === "dark" ? "#C93B32" : "#C42B22", status.error, 0.15);
  const skillBg = mixHex(surface, accent, scheme === "dark" ? 0.2 : 0.14);
  const skillInk = solveContrast(accent, skillBg, 4.5);

  return {
    scheme,
    canvas: glassOn ? alphaHex(canvasSolid, glassAlpha) : canvasSolid,
    canvasSolid,
    chrome: sidebarGlassOn ? alphaHex(sidebarSolid, Math.max(0.25, glassAlpha - 0.06)) : sidebarSolid,
    sidebar: sidebarGlassOn ? alphaHex(sidebarSolid, Math.max(0.25, glassAlpha - 0.06)) : sidebarSolid,
    sidebarSolid,
    surface,
    elevated,
    hover,
    hoverSolid,
    overlay,
    active,
    selected,
    line,
    lineStrong,
    lineStrongSolid: mixHex(surface, ink, scheme === "dark" ? 0.17 : 0.16),
    ink,
    inkStrong: ink,
    inkSoft,
    muted,
    subtle,
    accent,
    accentSoft: alphaHex(accent, scheme === "dark" ? 0.2 : 0.16),
    link,
    focus,
    primary,
    onPrimary: pickOnColor(primary),
    onAccent: pickOnColor(accent),
    bubble: colors.bubble,
    bubbleInk: solveContrast(mixHex(colors.ink, "#FFFFFF", scheme === "dark" ? 0.08 : 0), colors.bubble, 4.5),
    codeBg,
    codeInk,
    inlineBg: mixHex(canvasSolid, ink, scheme === "dark" ? 0.11 : 0.08),
    added: status.added,
    removed: status.removed,
    addedBg,
    removedBg,
    addedWord,
    removedWord,
    running: status.running,
    waiting: status.waiting,
    error: status.error,
    danger,
    onDanger: pickOnColor(danger),
    errorSoft: mixHex(surface, status.error, scheme === "dark" ? 0.16 : 0.11),
    warningSoft: mixHex(surface, status.waiting, scheme === "dark" ? 0.14 : 0.12),
    skillBg,
    skillInk,
    terminalBg: codeBg,
    terminalInk: codeInk,
  };
}

export function deriveThemeColors(scheme: AppearanceScheme, canvasInput: string, accentInput: string): ThemeColors {
  const fallbackCanvas = scheme === "dark" ? "#161616" : "#F7F7F8";
  const fallbackAccent = scheme === "dark" ? "#5DA7FF" : "#2B6CB0";
  const canvas = compositeOver(normalizeHex(canvasInput) ?? fallbackCanvas, fallbackCanvas);
  const accent = compositeOver(normalizeHex(accentInput) ?? fallbackAccent, canvas);
  const dark = relativeLuminance(canvas) < 0.179;

  const canvasRole = dark ? canvas : compositeOver(canvas, "#FFFFFF");
  const mixLight = (t: number) => mixHex(canvasRole, "#FFFFFF", t);
  const mixDark = (t: number) => mixHex(canvasRole, "#000000", t);

  const sidebar = dark ? mixDark(0.32) : mixHex(mixHex(canvasRole, accent, 0.06), "#000000", 0.035);
  const surface = dark ? mixLight(0.055) : mixHex(mixLight(0.72), accent, 0.02);
  const elevated = dark ? mixLight(0.105) : mixLight(0.9);
  const bubble = dark ? mixHex(mixLight(0.08), accent, 0.2) : mixHex(canvasRole, accent, 0.14);
  const codeBg = dark ? mixDark(0.26) : mixHex(mixDark(0.04), accent, 0.03);

  const baseText = dark ? "#F4F4F6" : "#17181A";
  const ink = solveContrast(baseText, canvasRole, 7);
  const mutedSeed = dark ? mixHex(ink, canvasRole, 0.36) : mixHex(ink, canvasRole, 0.4);
  const muted = solveContrast(mutedSeed, surface, 4.6);
  const border = alphaHex(ink, dark ? 0.13 : 0.12);
  const cleanAccent = solveContrast(accent, canvasRole, 1.6);

  return {
    canvas: canvasRole,
    sidebar,
    surface,
    elevated,
    ink,
    muted: contrastRatio(muted, canvasRole) >= 4.5 ? muted : solveContrast(mutedSeed, canvasRole, 4.6),
    border,
    accent: cleanAccent,
    primary: cleanAccent,
    bubble,
    codeBg,
  };
}

export function completeThemeColors(scheme: AppearanceScheme, partial: PartialThemeColors): ThemeColors {
  const fallback = FALLBACK[scheme];
  const seedCanvas = typeof partial.canvas === "string" ? partial.canvas : fallback.canvas;
  const seedAccent = typeof partial.accent === "string" ? partial.accent : fallback.accent;
  const base = deriveThemeColors(scheme, seedCanvas, seedAccent);
  const out: ThemeColors = { ...base };
  for (const role of THEME_ROLES) {
    const value = partial[role];
    if (typeof value === "string" && normalizeHex(value)) out[role] = normalizeHex(value)!;
  }
  return out;
}

const graphiteDark: ThemeColors = {
  canvas: "#161616",
  sidebar: "#0A0A0A",
  surface: "#191919",
  elevated: "#242424",
  ink: "#EDEDED",
  muted: "#A1A1A1",
  border: "#FFFFFF14",
  accent: "#397AF6",
  primary: "#EEEEEE",
  bubble: "#282828",
  codeBg: "#101010",
};

const graphiteLight: ThemeColors = {
  canvas: "#FFFFFF",
  sidebar: "#F3F3F4",
  surface: "#FAFAFA",
  elevated: "#FFFFFF",
  ink: "#171717",
  muted: "#555555",
  border: "#00000014",
  accent: "#1F6FEB",
  primary: "#171717",
  bubble: "#F0F0F2",
  codeBg: "#F6F6F7",
};

const FALLBACK = { light: graphiteLight, dark: graphiteDark };

export const BUILTIN_THEMES: readonly ThemeDefinition[] = [
  {
    id: "graphite",
    name: "Graphite",
    hint: "Kavo 石墨 · 默认",
    builtin: true,
    light: graphiteLight,
    dark: graphiteDark,
  },
  {
    id: "paper",
    name: "Paper",
    hint: "暖纸与赤陶",
    builtin: true,
    light: {
      canvas: "#F7F4ED",
      sidebar: "#EFEAE0",
      surface: "#FCFAF5",
      elevated: "#FFFFFF",
      ink: "#2A241D",
      muted: "#6B5F50",
      border: "#2A241D18",
      accent: "#C0562F",
      primary: "#C0562F",
      bubble: "#EAE3D5",
      codeBg: "#EDE7DB",
    },
    dark: {
      canvas: "#1E1B18",
      sidebar: "#161411",
      surface: "#26221E",
      elevated: "#2F2A24",
      ink: "#EFE8DC",
      muted: "#B4A897",
      border: "#EFE8DC1A",
      accent: "#E59A6C",
      primary: "#E59A6C",
      bubble: "#322B24",
      codeBg: "#171411",
    },
  },
  {
    id: "abyss",
    name: "Abyss",
    hint: "深海与青蓝",
    builtin: true,
    light: {
      canvas: "#F3F7FC",
      sidebar: "#E7F0FA",
      surface: "#FFFFFF",
      elevated: "#FFFFFF",
      ink: "#132A45",
      muted: "#4A6380",
      border: "#1C497E1F",
      accent: "#1F7AE0",
      primary: "#1F7AE0",
      bubble: "#DCEBFC",
      codeBg: "#E9F1FB",
    },
    dark: {
      canvas: "#0F1824",
      sidebar: "#0A111B",
      surface: "#152130",
      elevated: "#1B2A3D",
      ink: "#E4EEF9",
      muted: "#98B2CE",
      border: "#B8D8FF1C",
      accent: "#4FA8FF",
      primary: "#4FA8FF",
      bubble: "#1D3148",
      codeBg: "#0A121C",
    },
  },
  {
    id: "moss",
    name: "Moss",
    hint: "苔原与鼠尾草",
    builtin: true,
    light: {
      canvas: "#F4F8F3",
      sidebar: "#E8F1E8",
      surface: "#FFFFFF",
      elevated: "#FFFFFF",
      ink: "#182C20",
      muted: "#4B6655",
      border: "#1F4D2E1F",
      accent: "#2B8A57",
      primary: "#2B8A57",
      bubble: "#DFF0E3",
      codeBg: "#E8F3EA",
    },
    dark: {
      canvas: "#111B15",
      sidebar: "#0B130E",
      surface: "#17241C",
      elevated: "#1F2E25",
      ink: "#E3F2E8",
      muted: "#9EC0A9",
      border: "#C4F0D11F",
      accent: "#6ED598",
      primary: "#6ED598",
      bubble: "#1E3528",
      codeBg: "#0B140F",
    },
  },
  {
    id: "dusk",
    name: "Dusk",
    hint: "暮色与紫罗兰",
    builtin: true,
    light: {
      canvas: "#F7F5FC",
      sidebar: "#EFEBFA",
      surface: "#FFFFFF",
      elevated: "#FFFFFF",
      ink: "#241B3D",
      muted: "#5E517B",
      border: "#3D24781F",
      accent: "#7A4FD0",
      primary: "#7A4FD0",
      bubble: "#EAE2FB",
      codeBg: "#EFEBFA",
    },
    dark: {
      canvas: "#161122",
      sidebar: "#0E0A18",
      surface: "#1E182E",
      elevated: "#281F3D",
      ink: "#EEE8FC",
      muted: "#B7AAD6",
      border: "#D9C8FF22",
      accent: "#B18CFF",
      primary: "#B18CFF",
      bubble: "#2A2042",
      codeBg: "#0E0A17",
    },
  },
  {
    id: "ember",
    name: "Ember",
    hint: "琥珀与炭火",
    builtin: true,
    light: {
      canvas: "#FCF6F1",
      sidebar: "#F5EAE1",
      surface: "#FFFFFF",
      elevated: "#FFFFFF",
      ink: "#331E15",
      muted: "#7A5747",
      border: "#6B341E1F",
      accent: "#D4652F",
      primary: "#D4652F",
      bubble: "#F6E2D4",
      codeBg: "#F5E8DE",
    },
    dark: {
      canvas: "#1D1410",
      sidebar: "#140D0A",
      surface: "#271B15",
      elevated: "#33231B",
      ink: "#F8EBE2",
      muted: "#C7A795",
      border: "#FFD6BE22",
      accent: "#FF9E64",
      primary: "#FF9E64",
      bubble: "#35231A",
      codeBg: "#140C09",
    },
  },
  {
    id: "catppuccin",
    name: "Catppuccin",
    hint: "Mocha 与 Latte 柔和紫调",
    builtin: true,
    light: { canvas: "#EFF1F5", sidebar: "#E6E9EF", surface: "#FFFFFF", elevated: "#FFFFFF", ink: "#4C4F69", muted: "#5C5F77", border: "#ACB0BE", accent: "#8839EF", primary: "#8839EF", bubble: "#E6E9EF", codeBg: "#E6E9EF" },
    dark: { canvas: "#1E1E2E", sidebar: "#181825", surface: "#313244", elevated: "#45475A", ink: "#CDD6F4", muted: "#A6ADC8", border: "#45475A", accent: "#CBA6F7", primary: "#CBA6F7", bubble: "#313244", codeBg: "#181825" },
  },
  {
    id: "dracula",
    name: "Dracula",
    hint: "经典紫与深夜灰蓝",
    builtin: true,
    light: { canvas: "#FAF8FF", sidebar: "#F0EBFC", surface: "#FFFFFF", elevated: "#FFFFFF", ink: "#282A36", muted: "#5A5E75", border: "#D8D0F2", accent: "#7C4DFF", primary: "#7C4DFF", bubble: "#EFE9FE", codeBg: "#F1EDFB" },
    dark: { canvas: "#282A36", sidebar: "#21222C", surface: "#2F3142", elevated: "#3D4054", ink: "#F8F8F2", muted: "#B3BCE8", border: "#44475A", accent: "#BD93F9", primary: "#BD93F9", bubble: "#383A4D", codeBg: "#21222C" },
  },
  {
    id: "github",
    name: "GitHub",
    hint: "清晰的工程蓝",
    builtin: true,
    light: { canvas: "#FFFFFF", sidebar: "#F6F8FA", surface: "#F6F8FA", elevated: "#FFFFFF", ink: "#1F2328", muted: "#656D76", border: "#D1D9E0", accent: "#0969DA", primary: "#1F6FEB", bubble: "#F6F8FA", codeBg: "#F6F8FA" },
    dark: { canvas: "#0D1117", sidebar: "#010409", surface: "#161B22", elevated: "#21262D", ink: "#E6EDF3", muted: "#8B949E", border: "#30363D", accent: "#58A6FF", primary: "#1F6FEB", bubble: "#161B22", codeBg: "#161B22" },
  },
  {
    id: "gruvbox",
    name: "Gruvbox",
    hint: "复古暖橙与羊皮纸",
    builtin: true,
    light: { canvas: "#FBF1C7", sidebar: "#F2E5BC", surface: "#F9F5D7", elevated: "#FBF1C7", ink: "#3C3836", muted: "#665C54", border: "#D5C4A1", accent: "#D65D0E", primary: "#D65D0E", bubble: "#EBDBB2", codeBg: "#F2E5BC" },
    dark: { canvas: "#282828", sidebar: "#1D2021", surface: "#3C3836", elevated: "#504945", ink: "#EBDBB2", muted: "#B8AE9C", border: "#504945", accent: "#FE8019", primary: "#FE8019", bubble: "#3C3836", codeBg: "#1D2021" },
  },
  {
    id: "nord",
    name: "Nord",
    hint: "极地冰蓝",
    builtin: true,
    light: { canvas: "#ECEFF4", sidebar: "#E5E9F0", surface: "#FFFFFF", elevated: "#FFFFFF", ink: "#2E3440", muted: "#4C566A", border: "#D8DEE9", accent: "#5E81AC", primary: "#5E81AC", bubble: "#E5E9F0", codeBg: "#E5E9F0" },
    dark: { canvas: "#2E3440", sidebar: "#272C36", surface: "#3B4252", elevated: "#434C5E", ink: "#ECEFF4", muted: "#B4BCCB", border: "#434C5E", accent: "#88C0D0", primary: "#88C0D0", bubble: "#3B4252", codeBg: "#272C36" },
  },
  {
    id: "tokyo-night",
    name: "Tokyo Night",
    hint: "霓虹夜色",
    builtin: true,
    light: { canvas: "#E1E2E7", sidebar: "#D5D6DB", surface: "#FFFFFF", elevated: "#FFFFFF", ink: "#1F2335", muted: "#4F556E", border: "#B4B5B9", accent: "#2E7DE9", primary: "#2E7DE9", bubble: "#D5D6DB", codeBg: "#D5D6DB" },
    dark: { canvas: "#1A1B26", sidebar: "#16161E", surface: "#1F2335", elevated: "#24283B", ink: "#C0CAF5", muted: "#9AA5CE", border: "#292E42", accent: "#7AA2F7", primary: "#7AA2F7", bubble: "#24283B", codeBg: "#16161E" },
  },
  {
    id: "ayu",
    name: "Ayu",
    hint: "蜜柑暖金",
    builtin: true,
    light: { canvas: "#FCFCFC", sidebar: "#F2F4F5", surface: "#FFFFFF", elevated: "#FFFFFF", ink: "#1A2430", muted: "#5C6773", border: "#E1E7ED", accent: "#E68A00", primary: "#F29718", bubble: "#EEF2F4", codeBg: "#F4F6F7" },
    dark: { canvas: "#0F1419", sidebar: "#0B0E13", surface: "#151B22", elevated: "#1C252E", ink: "#E6E1CF", muted: "#A3ADAD", border: "#25313D", accent: "#FFAE57", primary: "#FFAE57", bubble: "#1C252E", codeBg: "#0B0E13" },
  },
  {
    id: "everforest",
    name: "Everforest",
    hint: "森林苔绿",
    builtin: true,
    light: { canvas: "#FDF6E3", sidebar: "#EFEBD4", surface: "#FFFDF5", elevated: "#FFFFFF", ink: "#3D4B50", muted: "#5F6D63", border: "#E5DFC5", accent: "#8DA101", primary: "#8DA101", bubble: "#EFEBD4", codeBg: "#F4F0D9" },
    dark: { canvas: "#2D353B", sidebar: "#232A2E", surface: "#343F44", elevated: "#3D4A50", ink: "#D3C6AA", muted: "#9FA996", border: "#3D4A50", accent: "#A7C080", primary: "#A7C080", bubble: "#3A464C", codeBg: "#232A2E" },
  },
] as const;

export function findBuiltinTheme(id: string) {
  return BUILTIN_THEMES.find((t) => t.id === id);
}

export function isReservedThemeId(id: string) {
  return RESERVED_THEME_IDS.includes(id as (typeof RESERVED_THEME_IDS)[number]) || !!findBuiltinTheme(id);
}

export function themeIdFromName(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  if (slug && /^[a-z0-9]/.test(slug) && !isReservedThemeId(slug)) return slug;
  if (slug && /^[a-z0-9]/.test(slug) && isReservedThemeId(slug)) return `${slug}-theme`.slice(0, 48);
  let hash = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) {
    hash ^= name.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `theme-${(hash >>> 0).toString(36)}`;
}

export function sanitizeCustomTheme(raw: unknown): CustomTheme | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== "string" || !THEME_ID_PATTERN.test(obj.id) || isReservedThemeId(obj.id)) return null;
  if (typeof obj.name !== "string") return null;
  const name = obj.name.trim();
  if (!name || name.length > 48) return null;
  const cleanHalf = (v: unknown, mode: AppearanceScheme): ThemeColors | undefined => {
    if (!isPlainObject(v)) return undefined;
    const partial: PartialThemeColors = {};
    for (const role of THEME_ROLES) {
      const val = v[role];
      if (typeof val === "string" && normalizeHex(val)) partial[role] = normalizeHex(val)!;
    }
    return Object.keys(partial).length ? completeThemeColors(mode, partial) : undefined;
  };
  const light = cleanHalf(obj.light, "light");
  const dark = cleanHalf(obj.dark, "dark");
  if (!light && !dark) return null;
  return { id: obj.id, name, light, dark, updatedAt: typeof obj.updatedAt === "number" ? obj.updatedAt : 0 };
}

const ROLE_ALIASES: Record<string, ThemeRole> = {
  canvas: "canvas",
  background: "canvas",
  sidebar: "sidebar",
  chrome: "sidebar",
  surface: "surface",
  card: "surface",
  surfaceRaised: "elevated",
  surfaceOverlay: "elevated",
  elevated: "elevated",
  input: "elevated",
  toolbar: "elevated",
  text: "ink",
  foreground: "ink",
  textPrimary: "ink",
  textMuted: "muted",
  mutedForeground: "muted",
  muted: "muted",
  placeholder: "muted",
  border: "border",
  toolbarBorder: "border",
  accent: "accent",
  focus: "accent",
  link: "accent",
  primary: "primary",
  primaryColor: "primary",
  messageSurface: "bubble",
  bubble: "bubble",
  codeBackground: "codeBg",
  codeBg: "codeBg",
};

function extractColors(raw: unknown, mode: AppearanceScheme): ThemeColors {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`缺少 ${mode} 配色对象`);
  }
  const partial: PartialThemeColors = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const role = ROLE_ALIASES[key];
    if (!role) continue;
    if (typeof value !== "string") throw new Error(`颜色 ${key} 必须是字符串`);
    const hex = normalizeHex(value);
    if (!hex) throw new Error(`颜色 ${key} 的值无效：${value.slice(0, 32)}`);
    partial[role] = hex;
  }
  if (!Object.keys(partial).length) throw new Error("没有可识别的主题颜色字段");
  return completeThemeColors(mode, partial);
}

function isThemeMode(v: unknown): v is AppearanceScheme {
  return v === "light" || v === "dark";
}

export function stripJsonc(text: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (lineComment) {
      if (ch === "\n") {
        lineComment = false;
        out += ch;
      }
      continue;
    }
    if (blockComment) {
      if (ch === "*" && next === "/") {
        blockComment = false;
        i++;
      } else if (ch === "\n") {
        out += "\n";
      }
      continue;
    }
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === "/" && next === "/") {
      lineComment = true;
      i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      blockComment = true;
      i++;
      continue;
    }
    out += ch;
  }
  return stripTrailingCommas(out);
}

function stripTrailingCommas(text: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === ",") {
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j])) j++;
      if (text[j] === "]" || text[j] === "}") {
        i = j - 1;
        continue;
      }
    }
    out += ch;
  }
  return out;
}

function cleanName(value: unknown, fallback?: string): string {
  const raw = typeof value === "string" ? value.trim() : (fallback ?? "");
  const name = raw.slice(0, 48).trim();
  if (!name) throw new Error("主题名称需为 1–48 个字符");
  return name;
}

function cleanId(raw: unknown, name: string): string {
  if (raw !== undefined && raw !== null && raw !== "") {
    if (typeof raw !== "string" || !THEME_ID_PATTERN.test(raw)) {
      throw new Error("主题 id 需为小写字母、数字或连字符（最长 48 位）");
    }
    if (isReservedThemeId(raw)) throw new Error(`主题 id「${raw}」为内置保留标识`);
    return raw;
  }
  return themeIdFromName(name);
}

function looksLikeVsCode(data: Record<string, unknown>): boolean {
  if (data.version === 1) return false;
  if (Array.isArray(data.tokenColors)) return true;
  const colors = data.colors;
  if (colors && typeof colors === "object" && !Array.isArray(colors)) {
    if (Object.keys(colors).some((k) => k.includes("."))) return true;
    if (typeof data.type === "string") return true;
  }
  return false;
}

function vsCodeTheme(data: Record<string, unknown>): ParsedTheme {
  const workbench = (data.colors && typeof data.colors === "object" ? data.colors : {}) as Record<string, unknown>;
  const pick = (...keys: string[]) => {
    for (const k of keys) {
      const v = workbench[k];
      if (typeof v === "string") {
        const hex = normalizeHex(v);
        if (hex) return hex;
      }
    }
    return undefined;
  };
  const canvasSeed = pick("editor.background", "editorPane.background");
  if (!canvasSeed) throw new Error("VS Code 主题缺少 editor.background 颜色");
  const type = typeof data.type === "string" ? data.type.toLowerCase() : "";
  const mode: AppearanceScheme = type.startsWith("light") || type === "hc-light"
    ? "light"
    : type.startsWith("dark") || type === "hc-black"
      ? "dark"
      : relativeLuminance(canvasSeed) < 0.179 ? "dark" : "light";
  const seed = deriveThemeColors(mode, canvasSeed, pick("focusBorder", "button.background", "badge.background") ?? (mode === "dark" ? "#5DA7FF" : "#1F6FEB"));
  const partial: PartialThemeColors = {
    canvas: canvasSeed,
    sidebar: pick("sideBar.background", "activityBar.background") ?? seed.sidebar,
    surface: pick("editorWidget.background", "panel.background", "sideBar.background") ?? seed.surface,
    elevated: pick("input.background", "dropdown.background", "quickInput.background") ?? seed.elevated,
    ink: pick("editor.foreground", "foreground") ?? seed.ink,
    muted: pick("descriptionForeground", "disabledForeground") ?? seed.muted,
    border: pick("panel.border", "widget.border", "editorGroup.border", "sideBar.border") ?? seed.border,
    accent: pick("button.background", "focusBorder", "badge.background", "activityBarBadge.background") ?? seed.accent,
    primary: pick("button.background") ?? pick("focusBorder") ?? seed.primary,
    bubble: pick("chat.requestBackground", "input.background") ?? seed.bubble,
    codeBg: pick("textCodeBlock.background") ?? seed.codeBg,
  };
  const name = cleanName(data.name ?? data.label, "VS Code Theme");
  const result: ParsedTheme = { id: themeIdFromName(name), name };
  result[mode] = completeThemeColors(mode, partial);
  return result;
}

export function parseThemeImport(text: string): ParsedTheme[] {
  if (typeof text === "string" && new TextEncoder().encode(text).length > MAX_THEME_JSON_BYTES) {
    throw new Error("主题文件超过 256 KB 上限");
  }
  if (!text || !text.trim()) throw new Error("主题 JSON 为空");
  let data: unknown;
  try {
    data = JSON.parse(stripJsonc(text));
  } catch {
    throw new Error("JSON 格式无效，请检查括号、引号和逗号");
  }
  if (!data || typeof data !== "object") throw new Error("主题 JSON 顶层必须是对象");
  if (Array.isArray(data)) {
    if (!data.length || data.length > 32) throw new Error("主题数组需包含 1–32 个主题");
    return data.map((item) => {
      if (!item || typeof item !== "object") throw new Error("主题数组中包含非对象项");
      const list = parseThemeImport(JSON.stringify(item));
      return list[0];
    });
  }
  const obj = data as Record<string, unknown>;
  if (looksLikeVsCode(obj)) return [vsCodeTheme(obj)];

  const name = cleanName(obj.name);
  const id = cleanId(obj.id, name);
  const out: ParsedTheme = { id, name };
  if (isThemeMode(obj.appearance) && obj.colors !== undefined) {
    const mode = obj.appearance;
    const baseColors = extractColors(obj.colors, mode);
    out[mode] = baseColors;
    const variants = obj.variants as Record<string, unknown> | undefined;
    if (variants !== undefined) {
      if (!variants || typeof variants !== "object" || Array.isArray(variants)) throw new Error("variants 必须是对象");
      for (const key of Object.keys(variants)) {
        if (!isThemeMode(key)) throw new Error(`不支持的 variants 键：${key}`);
        if (key === mode) throw new Error(`variants 不应重复基础配色模式 ${mode}`);
      }
      for (const half of ["light", "dark"] as const) {
        if (!Object.hasOwn(variants, half)) continue;
        out[half] = extractColors(variants[half], half);
      }
    }
  } else {
    if (obj.light !== undefined) {
      if (!isPlainObject(obj.light)) throw new Error("light 配色必须是对象");
      out.light = extractColors(obj.light, "light");
    }
    if (obj.dark !== undefined) {
      if (!isPlainObject(obj.dark)) throw new Error("dark 配色必须是对象");
      out.dark = extractColors(obj.dark, "dark");
    }
  }
  if (!out.light && !out.dark) throw new Error("主题至少需要 light 或 dark 其中一套配色");
  return [out];
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

export function parseStoredThemes(text: string | null): CustomTheme[] {
  if (!text) return [];
  try {
    const raw = JSON.parse(text);
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const out: CustomTheme[] = [];
    for (const item of raw.slice(0, 200)) {
      const clean = sanitizeCustomTheme(item);
      if (!clean || seen.has(clean.id)) continue;
      seen.add(clean.id);
      out.push(clean);
    }
    return out;
  } catch {
    return [];
  }
}

export function serializeTheme(theme: { id?: string; name: string; light?: ThemeColors; dark?: ThemeColors }): string {
  const doc: Record<string, unknown> = { version: 1 };
  if (theme.id) doc.id = theme.id;
  doc.name = theme.name;
  if (theme.light) doc.light = theme.light;
  if (theme.dark) doc.dark = theme.dark;
  return JSON.stringify(doc, null, 2) + "\n";
}

export function themeSupportsHalf(theme: { light?: ThemeColors; dark?: ThemeColors }, half: AppearanceScheme) {
  return !!theme[half];
}

export function resolveHalfColors(theme: { light?: ThemeColors; dark?: ThemeColors }, half: AppearanceScheme): ThemeColors {
  return theme[half] ?? theme[half === "light" ? "dark" : "light"]!;
}

export function withCodeWrap(document: TextViewDocument, wrap: boolean): TextViewDocument {
  const mapBlocks = (blocks: TextViewBlock[] | undefined): TextViewBlock[] =>
    (blocks ?? []).map((block): TextViewBlock => {
      if (block.type === "codeBlock") return { ...block, wrap };
      if (block.type === "blockquote" || block.type === "details") {
        return { ...block, children: mapBlocks(block.children) };
      }
      if (block.type === "list") {
        return { ...block, items: block.items.map((item) => ({ ...item, children: mapBlocks(item.children) })) };
      }
      return block;
    });
  return {
    ...document,
    blocks: mapBlocks(document.blocks),
    footnotes: document.footnotes?.map((fn) => ({ ...fn, children: mapBlocks(fn.children) })),
  };
}

export function effortBars(effortId: string): number | null {
  switch (effortId) {
    case "minimal":
    case "low":
      return 1;
    case "medium":
      return 2;
    case "high":
      return 3;
    case "xhigh":
    case "max":
      return 4;
    default:
      return null;
  }
}

export function defaultPalette(scheme: AppearanceScheme): Palette {
  return buildPalette(scheme === "dark" ? graphiteDark : graphiteLight, { scheme });
}


export function uniqueThemeId(baseId: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const cleanBase = THEME_ID_PATTERN.test(baseId) && !isReservedThemeId(baseId) ? baseId : themeIdFromName(baseId);
  if (!used.has(cleanBase) && !isReservedThemeId(cleanBase)) return cleanBase;
  for (let i = 2; i < 1000; i++) {
    const suffix = `-${i}`;
    const next = cleanBase.slice(0, 48 - suffix.length).replace(/-+$/, "") + suffix;
    if (!used.has(next) && !isReservedThemeId(next)) return next;
  }
  return cleanBase.slice(0, 32) + "-" + Date.now().toString(36).slice(0, 12);
}

export function uniqueThemeName(baseName: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((n) => n.trim().toLowerCase()));
  const clean = baseName.trim().slice(0, 44) || "Theme";
  if (!used.has(clean.toLowerCase())) return clean;
  for (let i = 2; i < 1000; i++) {
    const suffix = ` (${i})`;
    const next = clean.slice(0, 48 - suffix.length) + suffix;
    if (!used.has(next.toLowerCase())) return next;
  }
  return clean;
}


export function presetBadgeColors(colors: ThemeColors): { bg: string; fg: string } {
  const bg = mixHex(colors.surface, colors.accent, 0.2);
  return { bg, fg: solveContrast(colors.accent, bg, 4.5) };
}
