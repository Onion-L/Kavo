import { expect, open, test } from "nsh/test";
import { formatReset } from "../components/workspace/daily/ContextMeter";

const project = decodeURIComponent(new URL(".", import.meta.url).pathname.slice(0, -1));

test("quota reset formatting matches relative and absolute windows", () => {
  const now = new Date(2026, 11, 28, 0, 0, 0).getTime();
  expect(formatReset(now / 1000 - 10, now)).toBe("即将重置");
  expect(formatReset(now / 1000 + 5 * 3600, now)).toBe("5 小时后重置");
  expect(formatReset(now / 1000 + 7 * 3600 + 59 * 60, now)).toBe("7 小时 59 分钟后重置");
  expect(formatReset(now / 1000 + 25 * 60, now)).toBe("25 分钟后重置");
  const later = new Date(2027, 0, 18, 14, 9, 0).getTime();
  expect(formatReset(later / 1000, now)).toBe("将于 1月18日 14:09 重置");
});

test("daily context: OpenCode without usage can compact the bound thread and keep the slash draft", async () => {
  const app = await open("../App.tsx", { platform: "macos", width: 1120, height: 740 });
  await app.waitFor("Settings");
  await app.press("Settings");
  await app.press("settings-Providers");
  await app.clear("codex-command");
  await app.paste("codex-command", { text: project + "/app-server.sh" });
  await app.clear("opencode-command");
  await app.paste("opencode-command", { text: project + "/acp.py" });
  await app.press("confirm");
  await app.press("new-standalone");
  await app.waitFor("message");
  await app.press("model-picker");
  await app.press("opencode-filter");
  await app.waitFor("model-local/basic");
  await app.press("model-local/basic");
  await app.keyboard.press("escape");
  expect(app.texts("model-picker").join("")).toBe("basic");
  await app.type("message", "empty-acp");
  await app.press("send");
  await app.waitFor("OpenCode 未返回文字。请检查当前模型是否可用，或切换模型。");
  await app.waitFor("send");
  await app.type("message", "/");
  await app.keyboard.press("escape");
  await app.hover("context-meter");
  await app.waitFor("context-panel");
  const missing = app.texts("context-panel").join("");
  expect(missing.includes("%")).toBe(false);
  expect(missing).toContain("OpenCode 未返回当前模型的用量");
  expect(missing).toContain("OpenCode 暂未上报套餐限额");
  expect(app.shows("compact-context")).toBe(false);
  await app.keyboard.press("escape");
  await app.clear("message");
  await app.type("message", "/compact");
  await app.keyboard.press("escape");
  await app.press("send");
  await app.waitFor("context-compacted");
  await app.waitFor("send");
  await app.press("context-meter");
  await app.waitFor("context-panel");
  expect(app.shows("15%")).toBe(true);
  expect(app.shows("已用 15,000 / 100,000 tokens · 剩余 85,000")).toBe(true);
  expect(app.texts("quota-section").join("")).toContain("OpenCode 暂未上报套餐限额");
});
