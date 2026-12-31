import { defaultCommand, type Harness } from "../contracts";
import type { Chat } from "../daily";
import { harnessLabel } from "../handoff";

const tested: Partial<Record<Harness, string>> = { codex: "0.180.0", opencode: "1.19.6", claude: "2.1.358", glm: "1.21.1" };

export function cliPermissionNotice(h: Harness) {
  return "请先在权限菜单中确认使用 " + harnessLabel(h) + " 的本机 CLI 权限。";
}

export function loginHint(h: Harness, custom: boolean) {
  if (h === "pi") return "在 Pi 中使用 /login 或配置模型提供商后重新检测。";
  const args = h === "glm" ? "--setup" : h === "opencode" || h === "claude" ? "auth login" : "login";
  return custom
    ? "请在终端使用已配置的 CLI 执行 " + args + "，完成登录后重新检测。"
    : "请在终端运行 " + defaultCommand(h) + " " + args + "，完成登录后重新检测。";
}

export function providerError(error: string, custom: boolean) {
  if (error.includes("model/list: authentication required"))
    return "认证失败。" + loginHint("codex", custom);
  if (error.includes("Codex CLI not found") || error.includes("Use codex or an existing absolute path"))
    return "找不到 Codex。请安装 CLI 或填写可执行文件的绝对路径，应用后重新检测。";
  if (error.includes("model/list: request timed out"))
    return "获取模型超时。请检查 CLI 配置和网络后重新检测。";
  if (error.includes("model/list: provider request failed"))
    return "无法获取模型。请检查 CLI 登录、服务地址和网络后重新检测。";
  if (error.includes("model/list: invalid model catalog"))
    return "无法读取模型列表。请检查 Codex 版本后重新检测。";
  return error;
}

export function providerStatus(h: Harness, version: string | null | undefined, cached: boolean, error: string) {
  const reference = (h === "codex" ? "已验证 " : "仅支持 ") + tested[h];
  const login = error.includes("认证失败") || error.includes("登录不可用")
    ? "认证失败" : "登录未核实";
  if (!tested[h]) return (version ? "检测到 " + version : cached ? "缓存列表" : "未检测到版本") + " · " + login;
  let summary = error ? reference : "未检测 · " + reference;
  if (version === null) summary = "未识别版本 · " + reference;
  else if (version === tested[h]) summary = "检测到已验证版本 " + version;
  else if (version) summary = "检测到 " + version + "，" + reference;
  else if (cached) summary = "缓存列表 · " + reference;
  else if (error.includes("尚未验证此版本的权限")) summary = "版本不兼容 · " + reference;
  return summary + " · " + login;
}

export function previousRun(chat: Chat, h: Harness) {
  const id = h === chat.codex.harness() ? chat.bindingId : chat.log.bindings.find((b) => b.harness === h)?.id;
  const turn = id && chat.log.turns.findLast((t) => t.bindingId === id);
  if (!turn) return;
  if (turn.status === "failed" && turn.items.some((i) => i.kind === "error" && i.text.includes("登录不可用")))
    return "此会话上次请求被拒绝，请核对原 CLI 登录。";
  if (turn.status === "completed" && turn.confirmedModel && turn.items.some((i) => i.kind === "reply"))
    return "此会话上次收到回复 · " + turn.confirmedModel;
}
