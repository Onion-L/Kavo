import { Notifications, signal, Storage } from "nsh";
import { harnessNames } from "../handoff";

export type ProjectScript = { name: string; command: string };

// Device preferences never change a thread's binding, permissions or draft.
export const defaults = {
  notifications: false,
  inApp: false,
  timestamps: true,
  runningFirst: false,
  projectOrder: "added",
  systemFont: false,
  textSize: "medium",
  wideChat: false,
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
  // The workspace card keeps the last editor used and a few commands per project.
  editor: "",
  scripts: {} as Record<string, ProjectScript[]>,
};

export const choices = {
  projectOrder: { added: "添加顺序", recent: "最近活跃", name: "项目名称" },
  textSize: { small: "小 · 13", medium: "标准 · 15", large: "大 · 17" },
  newChat: { last: "上次使用", ...harnessNames },
};

export type Preference = keyof typeof defaults;
const key = "kavo.device.v1";

export function devicePreferences() {
  const values = signal(defaults);
  const error = signal("");
  const requesting = signal(false);
  let revision = 0;
  async function load() {
    try {
      const raw = await Storage.getItem(key);
      if (!raw) return;
      const saved = JSON.parse(raw);
      const prefs = { ...defaults };
      for (const k of Object.keys(defaults) as Preference[]) {
        if (saved?.[k] === null || typeof saved?.[k] !== typeof defaults[k]) continue;
        if (k in choices && !Object.hasOwn(choices[k as keyof typeof choices], saved[k])) continue;
        Object.assign(prefs, { [k]: saved[k] });
      }
      values.set(prefs);
    } catch {
      error.set("无法读取本机设置，已使用默认值。");
    }
  }
  async function update(patch: Partial<typeof defaults>) {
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
  return { values, load, update, error, requesting, enableNotifications };
}
