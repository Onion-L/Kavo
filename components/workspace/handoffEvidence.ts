import type { StoredTool } from "./contracts";

// A command is untrusted text. Export only known runner names, never the
// arguments, environment, output, task description or the shell wrapper.
const runner = /^(?:(?:bun|npm|pnpm|yarn) (?:run )?(?:test|check|lint|build|typecheck)|cargo (?:test|check|clippy|build)|go test|nsh (?:test|check)|python3? -m (?:pytest|unittest)|pytest|vitest|jest|dotnet test|node --test|sh tests\/test\.sh)(?=\s|$)/;

function commandName(command: string) {
  const shell = /^(?:\/bin\/)?(?:bash|zsh|sh) -l?c (["'])(.*)\1$/.exec(command.trim());
  const name = runner.exec((shell?.[2] ?? command).trim().replace(/\s+/g, " "))?.[0];
  return name && !/[|;&`$\n\r]/.test(command) ? name : "命令";
}

function toolResult(call: StoredTool) {
  switch (call.state) {
    case "done": return "已完成";
    case "failed": return "已失败";
    case "stopped": return "已停止";
    case "denied": return "已拒绝";
    default: return "结果未知";
  }
}

function localPath(path: string, root: string) {
  const prefix = root.replace(/\/$/, "") + "/";
  const file = root && path.startsWith(prefix) ? path.slice(prefix.length) : path;
  // A label supplied by a provider is not necessarily a local file name.
  if (!file || file.length > 512 || file.startsWith("/") || /[:\\\p{C}]/u.test(file) ||
      file.split("/").some((s) => !s || s === ".." || s === "." || s === "~")) return "";
  return file;
}

export function handoffEvidence(call: StoredTool, project = "") {
  const result = toolResult(call);
  if (call.action === "Run") {
    const name = commandName(call.invocation || call.target);
    const code = Number.isSafeInteger(call.exitCode) ? "退出码 " + call.exitCode : "缺少退出码";
    return { summary: (call.background ? "后台" : "") + name + " · " + result + " · " + code, paths: [] };
  }
  if (call.action !== "Patch") return;
  // No file contents are read. Paths are optional even when the tool completed.
  const changes = call.target.trim() ? call.target.split("\n") : [];
  const paths = changes.flatMap((change) => {
    const pair = change.split(" → ").map((path) => localPath(path, project || call.cwd));
    return pair.every(Boolean) ? [pair.join(" → ")] : [];
  });
  const count = changes.length ? changes.length + " 项" : "缺少路径";
  return { summary: "文件修改 · " + result + " · " + count, paths };
}
