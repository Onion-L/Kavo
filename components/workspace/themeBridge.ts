import { maskSensitiveText } from "./redaction";
import { colorScheme } from "nsh";
import { defaultPalette, type Palette } from "./appearanceTheme";

export type FontValue = string | undefined;
export type FontSlot = "regular" | "mono" | "prompt" | "terminal" | "content";

export interface FontSizes {
  code: () => number;
  prompt: () => number;
  promptLine: () => number;
  terminal: () => number;
  terminalLine: () => number;
}

export interface FontWeights {
  ui: () => number;
  content: () => number;
  code: () => number;
}

export interface ThemeRuntime {
  palette: () => Palette;
  fonts: Record<FontSlot, () => FontValue>;
  sizes: FontSizes;
  weights: FontWeights;
  streamerMode: () => boolean;
  fontSmoothing: () => boolean;
}

const defaultWeights: FontWeights = {
  ui: () => 400,
  content: () => 400,
  code: () => 400,
};

export function fontWeights(): FontWeights {
  return runtime ? runtime.weights : defaultWeights;
}

export function streamerMode(): boolean {
  return runtime ? runtime.streamerMode() : false;
}

export function displayText(text: string): string {
  return streamerMode() ? maskSensitiveText(text) : text;
}

const defaultSizes: FontSizes = {
  code: () => 12,
  prompt: () => 14,
  promptLine: () => 24,
  terminal: () => 12,
  terminalLine: () => 18,
};

export function fontSizes(): FontSizes {
  return runtime ? runtime.sizes : defaultSizes;
}

let runtime: ThemeRuntime | null = null;

export function installThemeRuntime(value: ThemeRuntime | null) {
  runtime = value;
}

export function hasThemeRuntime() {
  return runtime !== null;
}

export function palette(): Palette {
  return runtime ? runtime.palette() : defaultPalette(colorScheme());
}

export function fontSlot(slot: FontSlot): FontValue {
  return runtime ? runtime.fonts[slot]() : undefined;
}

export function fontSmoothing(): boolean {
  return runtime ? runtime.fontSmoothing() : false;
}

const TC_MAP: Record<string, keyof Palette> = {
  "#161616": "canvas",
  "#0a0a0a": "chrome",
  "#0d0d0d": "chrome",
  "#141414": "codeBg",
  "#101010": "codeBg",
  "#f6f6f7": "codeBg",
  "#151515": "surface",
  "#191919": "surface",
  "#1b1b1b": "surface",
  "#1e1e1e": "elevated",
  "#1c1c1c": "elevated",
  "#202020": "elevated",
  "#242424": "elevated",
  "#272727": "elevated",
  "#2a2a2a": "elevated",
  "#343434": "elevated",
  "#282828": "bubble",
  "#262626": "inlineBg",
  "#f1f1f3": "inlineBg",
  "#222222": "selected",
  "#181818": "hoverSolid",
  "#333333": "lineStrongSolid",
  "#373737": "lineStrongSolid",
  "#383838": "lineStrongSolid",
  "#414141": "lineStrongSolid",
  "#444444": "lineStrongSolid",
  "#474747": "lineStrongSolid",
  "#464646": "lineStrongSolid",
  "#555555": "lineStrongSolid",
  "#323232": "lineStrongSolid",
  "#303030": "lineStrongSolid",
  "#535353": "subtle",
  "#8f8f8f": "subtle",
  "#8a8a8a": "subtle",
  "#898989": "subtle",
  "#888888": "subtle",
  "#858585": "subtle",
  "#828282": "subtle",
  "#777777": "subtle",
  "#747474": "subtle",
  "#717171": "subtle",
  "#686868": "subtle",
  "#666666": "subtle",
  "#808080": "subtle",
  "#ededed": "ink",
  "#efefef": "ink",
  "#f5f5f5": "ink",
  "#fafafa": "ink",
  "#eeeeee": "primary",
  "#f3f3f3": "bubbleInk",
  "#d6d6d6": "inkSoft",
  "#d4d4d4": "inkSoft",
  "#d2d2d2": "inkSoft",
  "#dddddd": "inkSoft",
  "#e5e5e5": "inkSoft",
  "#cbcbcb": "inkSoft",
  "#c9c9c9": "inkSoft",
  "#c7c7c7": "inkSoft",
  "#c4c4c4": "inkSoft",
  "#bdbdbd": "inkSoft",
  "#dedede": "inkSoft",
  "#bbb": "muted",
  "#bbbbbb": "muted",
  "#aaaaaa": "muted",
  "#adadad": "muted",
  "#a4a4a4": "muted",
  "#a1a1a1": "muted",
  "#b4b4b4": "muted",
  "#999999": "muted",
  "#929292": "muted",
  "#979797": "muted",
  "#171717": "onPrimary",
  "#111111": "onPrimary",
  "#1f1f1f": "onPrimary",
  "#ffffff": "surface",
  "#fff": "surface",
  "#fdfdfd": "surface",
  "#000": "chrome",
  "#000000": "chrome",
  "#acc3fc": "link",
  "#b8d7ff": "link",
  "#b8d9ff": "link",
  "#9bc9ff": "link",
  "#8fb4df": "link",
  "#98b6ee": "link",
  "#5da7ff": "link",
  "#1664b2": "link",
  "#166cc0": "link",
  "#d1c2ff": "link",
  "#bad8fa": "link",
  "#91b5ff": "focus",
  "#397af6": "accent",
  "#ff928a": "error",
  "#ff817c": "error",
  "#b32626": "error",
  "#be3e39": "error",
  "#e6a699": "removed",
  "#eba49b": "removed",
  "#302120": "removedBg",
  "#fdebec": "removedBg",
  "#59332e": "removedWord",
  "#ffc8c8": "removedWord",
  "#ffbf70": "waiting",
  "#f3ce99": "waiting",
  "#ecbe7f": "waiting",
  "#e7b380": "waiting",
  "#e6b878": "waiting",
  "#914600": "waiting",
  "#f4cfad": "waiting",
  "#becb95": "added",
  "#adc68a": "added",
  "#11613c": "added",
  "#25291d": "addedBg",
  "#e6f6ec": "addedBg",
  "#3b4528": "addedWord",
  "#bce9cd": "addedWord",
  "#3b364d": "skillBg",
  "#27374a": "skillBg",
  "#273947": "skillBg",
  "#463222": "warningSoft",
  "#30291e": "warningSoft",
  "#323439": "codeInk",
  "#e9e9e9": "codeInk",
  "#e4e4e4": "codeInk",
  "#ffffff12": "line",
  "#ffffff10": "line",
  "#ffffff14": "line",
  "#ffffff0f": "hover",
  "#00000012": "line",
  "#00000014": "line",
  "#ffffff0c": "hover",
  "#ffffff0d": "hover",
  "#ffffff0b": "hover",
  "#ffffff0e": "hover",
  "#ffffff0a": "hover",
  "#ffffff13": "hover",
  "#ffffff05": "hover",
  "#ffffff09": "hover",
  "#0000000c": "hover",
  "#0000000e": "hover",
  "#0000000a": "hover",
  "#ffffff11": "overlay",
  "#ffffff16": "lineStrong",
  "#ffffff1a": "lineStrong",
  "#ffffff24": "lineStrong",
  "#ffffff17": "lineStrong",
  "#ffffff3b": "lineStrong",
  "#e6e6e6": "line",
  "#ffffff18": "active",
  "#ffffff1c": "active",
  "#00000019": "active",
  "#00000013": "hoverSolid",
  "#ffffff40": "focus",
};

const TEXT_MAP: Record<string, keyof Palette> = {
  "#ededed": "ink",
  "#efefef": "ink",
  "#f5f5f5": "ink",
  "#f3f3f3": "ink",
  "#fafafa": "ink",
  "#d6d6d6": "inkSoft",
  "#dedede": "inkSoft",
  "#c9c9c9": "inkSoft",
  "#bdbdbd": "inkSoft",
  "#c7c7c7": "inkSoft",
  "#c4c4c4": "inkSoft",
  "#adadad": "muted",
  "#aaaaaa": "muted",
  "#a4a4a4": "muted",
  "#a1a1a1": "muted",
  "#929292": "muted",
  "#999999": "muted",
  "#979797": "muted",
  "#858585": "subtle",
  "#898989": "subtle",
  "#8f8f8f": "subtle",
  "#888888": "subtle",
  "#828282": "subtle",
  "#717171": "subtle",
  "#747474": "subtle",
  "#686868": "subtle",
  "#666666": "subtle",
  "#5da7ff": "link",
  "#acc3fc": "link",
  "#91b5ff": "link",
  "#1664b2": "link",
  "#ff928a": "error",
  "#ff817c": "error",
  "#b32626": "error",
  "#ffbf70": "waiting",
};

const paletteValueCache = new WeakMap<Palette, Set<string>>();

function isPaletteValue(p: Palette, color: string): boolean {
  let set = paletteValueCache.get(p);
  if (!set) {
    set = new Set<string>();
    for (const v of Object.values(p)) {
      if (typeof v === "string" && v.startsWith("#")) set.add(v.toLowerCase());
    }
    paletteValueCache.set(p, set);
  }
  return set.has(color.toLowerCase());
}

export function tc(color: string): string {
  const p = palette();
  if (isPaletteValue(p, color)) return color;
  const key = TC_MAP[color.toLowerCase()];
  return key ? p[key] : color;
}

export function foregroundColor(color: string): string {
  const p = palette();
  const lower = color.toLowerCase();
  if (isPaletteValue(p, color)) return color;
  const key = TEXT_MAP[lower];
  if (key) return p[key];
  return color;
}
