import { Notifications, signal, Storage } from "nsh";
import { harnessNames } from "../handoff";
import {
  parseStoredThemes,
  type CustomTheme,
} from "../appearanceTheme";

export const defaults = {
  notifications: false,
  inApp: false,
  timestamps: true,
  runningFirst: false,
  projectOrder: "added",
  textSize: "medium",
  chatWidth: "comfortable",
  compactRows: false,
  commandEnter: false,
  hints: true,
  expandTools: false,
  contextMeter: true,
  newChat: "last",
  includeHistory: true,
  projectPaths: false,
  changesFirst: false,
  showBranch: true,
  appearanceMode: "dark",
  lightTheme: "graphite",
  darkTheme: "graphite",
  contrast: 100,
  glassEnabled: false,
  glassOpacity: 85,
  windowMaterial: "sidebar",
  wordWrap: true,
  mathRendering: true,
  effortDisplay: "label",
  sidebarStatusText: true,
  panelDurationMs: 200,
  fontSmoothing: false,
  uiFont: "",
  uiScale: 100,
  monoFont: "",
  codeFontSize: 12,
  separateFonts: false,
  promptFont: "",
  promptFontSize: 14,
  terminalFont: "",
  terminalFontSize: 12,
};

export const choices = {
  projectOrder: { added: "添加顺序", recent: "最近活跃", name: "项目名称" },
  textSize: { small: "小 · 13", medium: "标准 · 15", large: "大 · 17" },
  newChat: { last: "上次使用", ...harnessNames },
  chatWidth: { comfortable: "适中 · 736", wide: "宽屏 · 960", full: "全宽自适应" },
  appearanceMode: { system: "跟随系统", light: "浅色", dark: "深色" },
  windowMaterial: { sidebar: "侧栏材质", window: "窗口材质", popover: "浮层材质", hud: "HUD 材质" },
  effortDisplay: { label: "文字", bars: "条形" },
};

export type Preference = keyof typeof defaults;
export type Preferences = typeof defaults;

const numberRanges: Partial<Record<Preference, [number, number]>> = {
  contrast: [50, 200],
  glassOpacity: [40, 100],
  uiScale: [85, 120],
  codeFontSize: [10, 18],
  promptFontSize: [12, 20],
  terminalFontSize: [8, 20],
  panelDurationMs: [0, 400],
};

const longStrings: Partial<Record<Preference, number>> = {
  uiFont: 200,
  monoFont: 200,
  promptFont: 200,
  terminalFont: 200,
  lightTheme: 64,
  darkTheme: 64,
};

const key = "kavo.device.v1";
const themesKey = "kavo.themes.v1";

export function sanitizePreferences(raw: unknown): Preferences {
  const prefs: Preferences = { ...defaults };
  if (!raw || typeof raw !== "object") return prefs;
  const saved = raw as Record<string, unknown>;
  if (saved.chatWidth === undefined && saved.wideChat === true) prefs.chatWidth = "wide";
  if (saved.uiFont === undefined && saved.systemFont === true) prefs.uiFont = "System";
  for (const k of Object.keys(defaults) as Preference[]) {
    if (!Object.hasOwn(saved, k)) continue;
    const value = saved[k];
    if (typeof value !== typeof defaults[k]) continue;
    if (k in choices && (typeof value !== "string" || !Object.hasOwn(choices[k as keyof typeof choices], value))) continue;
    if (k in numberRanges) {
      if (typeof value !== "number" || !Number.isFinite(value)) continue;
      const [min, max] = numberRanges[k]!;
      Object.assign(prefs, { [k]: Math.min(max, Math.max(min, Math.round(value))) });
      continue;
    }
    if (k in longStrings && typeof value === "string" && value.length > longStrings[k]!) continue;
    Object.assign(prefs, { [k]: value });
  }
  return prefs;
}

export function devicePreferences() {
  const values = signal<Preferences>(defaults);
  const themes = signal<CustomTheme[]>([]);
  const error = signal("");
  const requesting = signal(false);
  let revision = 0;
  let themeRevision = 0;

  async function load() {
    try {
      const [raw, rawThemes] = await Promise.all([Storage.getItem(key), Storage.getItem(themesKey)]);
      if (raw) values.set(sanitizePreferences(JSON.parse(raw)));
      themes.set(parseStoredThemes(rawThemes));
    } catch {
      error.set("无法读取本机设置，已使用默认值。");
    }
  }

  async function update(patch: Partial<Preferences>) {
    const next = { ...values(), ...patch };
    const current = ++revision;
    values.set(next);
    error.set("");
    try {
      await Storage.setItem(key, JSON.stringify(next));
    } catch {
      if (current === revision) error.set("本机设置保存失败，本次更改只在当前窗口生效。");
    }
  }

  async function writeThemes(next: CustomTheme[]) {
    const current = ++themeRevision;
    themes.set(next);
    error.set("");
    try {
      await Storage.setItem(themesKey, JSON.stringify(next));
    } catch {
      if (current === themeRevision) error.set("主题保存失败，本次更改只在当前窗口生效。");
    }
  }

  async function saveThemes(listToSave: CustomTheme[]) {
    let next = themes();
    for (const theme of listToSave) {
      const index = next.findIndex((t) => t.id === theme.id);
      next = index >= 0 ? next.map((t) => (t.id === theme.id ? theme : t)) : [...next, theme];
    }
    await writeThemes(next);
  }

  async function saveTheme(theme: CustomTheme) {
    await saveThemes([theme]);
  }

  async function deleteTheme(id: string) {
    await writeThemes(themes().filter((t) => t.id !== id));
    const v = values();
    const patch: Partial<Preferences> = {};
    if (v.lightTheme === id) patch.lightTheme = "graphite";
    if (v.darkTheme === id) patch.darkTheme = "graphite";
    if (Object.keys(patch).length) await update(patch);
  }

  async function enableNotifications() {
    if (requesting()) return;
    requesting.set(true);
    const current = revision;
    try {
      const permission = await Notifications.requestPermission();
      if (current !== revision) return;
      if (permission === "granted") await update({ notifications: true });
      else error.set(permission === "denied" ? "请在系统设置中允许 Kavo 发送通知。" : "当前版本无法发送系统通知。");
    } catch {
      error.set("无法开启系统通知，请检查系统权限。");
    } finally {
      requesting.set(false);
    }
  }

  return { values, themes, load, update, error, requesting, enableNotifications, saveTheme, saveThemes, deleteTheme };
}

const appearanceKeys = [
  "textSize", "compactRows", "appearanceMode", "lightTheme", "darkTheme",
  "contrast", "glassEnabled", "glassOpacity", "windowMaterial", "chatWidth",
  "wordWrap", "mathRendering", "effortDisplay", "sidebarStatusText", "panelDurationMs",
  "fontSmoothing", "uiFont", "uiScale", "monoFont", "codeFontSize",
  "separateFonts", "promptFont", "promptFontSize", "terminalFont", "terminalFontSize",
] as const satisfies readonly Preference[];

export function appearanceDefaultsPatch(): Partial<Preferences> {
  const patch: Partial<Preferences> = {};
  for (const k of appearanceKeys) Object.assign(patch, { [k]: defaults[k] });
  return patch;
}
