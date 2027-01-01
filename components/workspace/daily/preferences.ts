import { batch, Notifications, signal, Storage } from "nsh";
import { harnesses, type Harness } from "../contracts";
import { harnessNames } from "../handoff";
import {
  THEME_ROLES,
  normalizeHex,
  parseStoredThemes,
  type CustomTheme,
  type ThemeColors,
} from "../appearanceTheme";

export type ProjectScript = { name: string; command: string };

export const defaults = {
  notifications: false,
  inApp: false,
  runningFirst: false,
  projectOrder: "added",
  textSize: 15,
  chatWidth: "comfortable",
  compactRows: false,
  commandEnter: false,
  hints: true,
  expandTools: false,
  contextMeter: true,
  newChat: "last",
  showMascot: true,
  disabledProviders: [] as Harness[],
  includeHistory: true,
  projectPaths: false,
  changesFirst: false,
  showBranch: true,
  editor: "",
  scripts: {} as Record<string, ProjectScript[]>,
  appearanceMode: "dark",
  lightTheme: "graphite",
  darkTheme: "graphite",
  contrast: 100,
  highContrast: false,
  glassEnabled: false,
  glassOpacity: 85,
  windowMaterial: "sidebar",
  sidebarTranslucent: false,
  wordWrap: true,
  mathRendering: true,
  effortDisplay: "label",
  panelDurationMs: 200,
  fontSmoothing: true,
  composerAutoCorrect: false,
  streamerMode: false,
  diffMarkers: "signs",
  pointerCursor: false,
  uiFont: "",
  uiFontSize: 13,
  uiFontWeight: "regular",
  contentFont: "",
  contentFontWeight: "regular",
  monoFont: "",
  codeFontSize: 12,
  codeFontWeight: "regular",
  separateFonts: false,
  promptFont: "",
  promptFontSize: 14,
  terminalFont: "",
  terminalFontSize: 12,
  lightOverrides: {} as Partial<ThemeColors>,
  darkOverrides: {} as Partial<ThemeColors>,
};

export const choices = {
  projectOrder: { added: "添加顺序", recent: "最近活跃", name: "项目名称" },
  newChat: { last: "上次使用", ...harnessNames },
  chatWidth: { comfortable: "适中 · 736", wide: "宽屏 · 960", full: "全宽自适应" },
  appearanceMode: { system: "跟随系统", light: "浅色", dark: "深色" },
  windowMaterial: { sidebar: "侧栏材质", window: "窗口材质", popover: "浮层材质", hud: "HUD 材质" },
  effortDisplay: { label: "文字", bars: "条形" },
  uiFontWeight: { regular: "常规", medium: "中等", semibold: "半粗" },
  contentFontWeight: { regular: "常规", medium: "中等", semibold: "半粗" },
  codeFontWeight: { regular: "常规", medium: "中等", bold: "粗体" },
  diffMarkers: { color: "颜色", signs: "+/-" },
};

export type Preference = keyof typeof defaults;
export type Preferences = typeof defaults;

const numberRanges: Partial<Record<Preference, [number, number]>> = {
  contrast: [50, 200],
  glassOpacity: [40, 100],
  textSize: [12, 22],
  uiFontSize: [12, 20],
  codeFontSize: [10, 18],
  promptFontSize: [12, 20],
  terminalFontSize: [8, 20],
  panelDurationMs: [0, 400],
};

const longStrings: Partial<Record<Preference, number>> = {
  uiFont: 200,
  contentFont: 200,
  monoFont: 200,
  promptFont: 200,
  terminalFont: 200,
  lightTheme: 64,
  darkTheme: 64,
};

const key = "kavo.device.v1";
const themesKey = "kavo.themes.v1";
const logosKey = "kavo.projectLogos.v1";
const logoDataPattern = /^data:image\/(png|jpeg|webp|svg\+xml);base64,([A-Za-z0-9+/]+={0,2})$/;
const maxLogoDataLength = 96 * 1024;

export function isValidProjectLogo(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > maxLogoDataLength) {
    return false;
  }
  const match = logoDataPattern.exec(value);
  return !!match && match[2].length % 4 === 0;
}

export function parseStoredProjectLogos(raw: string | null): Record<string, string> {
  const out: Record<string, string> = Object.create(null);
  if (!raw) return out;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return out;
    for (const [id, value] of Object.entries(parsed)) {
      if (id && isValidProjectLogo(value)) out[id] = value;
    }
  } catch {
    return out;
  }
  return out;
}

function sanitizeOverrides(raw: unknown): Partial<ThemeColors> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Partial<ThemeColors> = {};
  for (const role of THEME_ROLES) {
    const v = (raw as Record<string, unknown>)[role];
    if (typeof v === "string" && normalizeHex(v)) out[role] = normalizeHex(v)!;
  }
  return out;
}

export function sanitizePreferences(raw: unknown): Preferences {
  const prefs: Preferences = { ...defaults };
  if (!raw || typeof raw !== "object") return prefs;
  const saved = { ...(raw as Record<string, unknown>) };
  if (saved.chatWidth === undefined && saved.wideChat === true) saved.chatWidth = "wide";
  if (saved.uiFont === undefined && saved.systemFont === true) saved.uiFont = "System";
  if (saved.textSize === "small") saved.textSize = 13;
  else if (saved.textSize === "medium") saved.textSize = 15;
  else if (saved.textSize === "large") saved.textSize = 17;
  if (saved.uiFontSize === undefined && typeof saved.uiScale === "number" && Number.isFinite(saved.uiScale)) {
    saved.uiFontSize = Math.round(13 * saved.uiScale / 100);
  }
  for (const k of Object.keys(defaults) as Preference[]) {
    if (!Object.hasOwn(saved, k)) continue;
    const value = saved[k];
    if (k === "disabledProviders") {
      if (!Array.isArray(value)) continue;
      const disabled = harnesses.filter((h) => value.includes(h));
      if (disabled.length < harnesses.length) prefs.disabledProviders = disabled;
      continue;
    }
    if (k === "scripts") {
      if (!value || typeof value !== "object" || Array.isArray(value)) continue;
      const scripts: Record<string, ProjectScript[]> = Object.create(null);
      for (const [id, list] of Object.entries(value)) {
        if (!Array.isArray(list)) continue;
        scripts[id] = list.filter((s) => typeof s?.name === "string" && typeof s?.command === "string");
      }
      prefs.scripts = scripts;
      continue;
    }
    if (k === "lightOverrides" || k === "darkOverrides") {
      Object.assign(prefs, { [k]: sanitizeOverrides(value) });
      continue;
    }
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
  if (prefs.disabledProviders.some((h) => h === prefs.newChat)) prefs.newChat = "last";
  return prefs;
}

export function devicePreferences() {
  const values = signal<Preferences>(defaults);
  const themes = signal<CustomTheme[]>([]);
  const projectLogos = signal<Record<string, string>>(Object.create(null));
  const error = signal("");
  const requesting = signal(false);
  let revision = 0;
  let themeRevision = 0;
  let logoQueue: Promise<unknown> = Promise.resolve();

  async function load() {
    try {
      const [raw, rawThemes, rawLogos] = await Promise.all([
        Storage.getItem(key),
        Storage.getItem(themesKey),
        Storage.getItem(logosKey),
      ]);
      batch(() => {
        if (raw) values.set(sanitizePreferences(JSON.parse(raw)));
        const restored = parseStoredThemes(rawThemes);
        if (restored.length || themes().length) themes.set(restored);
        projectLogos.set(parseStoredProjectLogos(rawLogos));
      });
    } catch {
      error.set("无法读取本机设置，已使用默认值。");
    }
  }

  function setProjectLogo(id: string, logo?: string): Promise<boolean> {
    const task = logoQueue.then(async () => {
      if (!id) return false;
      if (logo !== undefined && !isValidProjectLogo(logo)) {
        error.set("无法保存无效的项目图标。");
        return false;
      }
      const next: Record<string, string> = Object.assign(Object.create(null), projectLogos());
      if (logo === undefined) delete next[id];
      else next[id] = logo;
      error.set("");
      try {
        await Storage.setItem(logosKey, JSON.stringify(next));
        projectLogos.set(next);
        return true;
      } catch {
        error.set("项目图标保存失败，请检查存储空间后重试。");
        return false;
      }
    });
    logoQueue = task.catch(() => {});
    return task;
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

  return { values, themes, projectLogos, load, update, error, requesting, enableNotifications, saveTheme, saveThemes, deleteTheme, setProjectLogo };
}

const appearanceKeys = [
  "textSize", "compactRows", "appearanceMode", "lightTheme", "darkTheme",
  "contrast", "highContrast", "glassEnabled", "glassOpacity", "windowMaterial", "sidebarTranslucent",
  "chatWidth", "wordWrap", "mathRendering", "effortDisplay", "panelDurationMs",
  "fontSmoothing", "composerAutoCorrect", "streamerMode", "diffMarkers", "pointerCursor",
  "uiFont", "uiFontSize", "uiFontWeight", "contentFont", "contentFontWeight",
  "monoFont", "codeFontSize", "codeFontWeight",
  "separateFonts", "promptFont", "promptFontSize", "terminalFont", "terminalFontSize",
  "lightOverrides", "darkOverrides",
] as const satisfies readonly Preference[];

export function appearanceDefaultsPatch(): Partial<Preferences> {
  const patch: Partial<Preferences> = {};
  for (const k of appearanceKeys) Object.assign(patch, { [k]: defaults[k] });
  return patch;
}
