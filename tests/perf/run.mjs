import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus, totalmem } from "node:os";

const warmup = 3;
const samples = 20;
export const cases = {
  load1: "读取 1 条会话",
  save1: "修改草稿并完整保存 1 条会话",
  load200: "读取 200 条会话",
  save200: "修改一份草稿并完整保存 200 条会话",
  draft1: "只更新草稿文字，1 条会话",
  draft200: "只更新草稿文字，200 条会话",
  empty: "打开空工作区",
  restore: "打开 101 条会话的工作区",
  search: "⌘K 打开搜索",
  filter: "粘贴关键词，启动历史搜索",
  switch: "回车查找并打开 200 条消息的会话",
  scroll: "长会话上滚 480 点",
  input: "长会话输入一个字符",
  flush: "草稿定时器触发后提交文字",
};

function run(command, ...args) {
  const { status, stdout, stderr, error } = spawnSync(command, args, { encoding: "utf8" });
  if (error) throw error;
  if (status !== 0) throw new Error(stdout + stderr);
  return (stdout + "\n" + stderr).trim();
}

export function verifyOffline(log) {
  if (!/^Local CLI starts: Codex 0, OpenCode 0, Claude 0, agents 0$/m.test(log) || !/^Unexpected CLI launches: 0$/m.test(log))
    throw new Error("性能测试必须离线运行");
}

export function measure(extended = false) {
  const native = run("cargo", "test", "--locked", "--release", "--manifest-path",
    "ext/kavo-native/Cargo.toml", extended ? "perf_" : "perf_store", "--", "--ignored", "--nocapture", "--test-threads=1", "--skip", "perf_desktop");

  mkdirSync("target", { recursive: true });
  const dir = mkdtempSync("target/perf-");
  try {
    const entry = dir + "/workspace.test.ts";
    writeFileSync(entry, `import { suite, streamSuite } from "../../tests/perf/workspace"; suite(${warmup + samples});` +
      (extended ? `streamSuite(${warmup + samples});` : ""));
    const ui = run("sh", "tests/test.sh", entry, "--release");
    verifyOffline(ui);
    return (native + "\n" + ui).split("\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function summarize(lines, id) {
  const prefix = "KAVO_PERF " + id + " ";
  const times = lines.map(line => line.replace(/^test [^ ]+ \.\.\. /, ""))
    .filter(line => line.startsWith(prefix)).map(line => Number(line.slice(prefix.length)));
  if (times.length !== warmup + samples || times.some(n => !Number.isFinite(n) || n <= 0))
    throw new Error(`${id} 样本数或计时异常，得到 ${times.length} 个样本`);
  const sorted = times.slice(warmup).sort((a, b) => a - b);
  return [0.5, 0.95, 1].map(p => sorted[Math.ceil(samples * p) - 1]);
}

export function reference(text, id) {
  const rows = text.split("\n").map(line => line.split("|").map(s => s.trim()));
  const matches = rows.filter(row => row[1] === id);
  if (!matches.length && (id === "draft1" || id === "draft200") && !rows.some(row => row[1]?.startsWith("draft")))
    return reference(text, id.replace("draft", "save"));
  const pair = matches[0]?.slice(3, 5).map(Number);
  if (matches.length !== 1 || pair.length !== 2 || pair.some(n => !Number.isFinite(n) || n <= 0))
    throw new Error(`基线缺少可比较的唯一记录 ${id}`);
  return pair;
}

export function delta(now, before) {
  const percent = (now / before - 1) * 100;
  return (percent > 0 ? "+" : "") + percent.toFixed(1) + "%";
}

export function environment() {
  const commit = spawnSync("git", ["describe", "--always", "--dirty", "--abbrev=9", "--exclude=*"],
    { encoding: "utf8" }).stdout?.trim() || "源码副本";
  const os = process.platform === "darwin" ? "macOS " + run("sw_vers", "-productVersion") : process.platform;
  console.log(`# Kavo 性能测量 · ${commit} · ${new Date().toISOString().slice(0, 10)} UTC\n`);
  console.log(`- ${os} ${process.arch} · ${cpus()[0].model} · ${cpus().length} 核 · ${totalmem() / 2 ** 30} GiB`);
  console.log(`- ${run("nsh", "--version")} · ${run("rustc", "--version")} · Bun ${Bun.version}`);
}

if (import.meta.main) {
  const path = process.argv[2];
  const base = path ? readFileSync(path, "utf8") : null;
  const metrics = Object.entries(cases).map(([id, name]) => ({
    id, name, before: base === null ? [] : reference(base, id),
  }));
  environment();
  const lines = measure();
  const rows = metrics.map(({ id, name, before }) => {
    const ms = summarize(lines, id);
    const cells = [id, name, ...ms.map(n => n.toFixed(3)), ...before.map((n, i) => delta(ms[i], n))];
    return "| " + cells.join(" | ") + " |";
  });

  for (const line of lines) if (line.startsWith("KAVO_INFO ")) console.log("- " + line.slice(10));
  console.log(`- Rust Release 与 NSH 无界面测试串行，每项预热 ${warmup} 次，采样 ${samples} 次，耗时单位为 ms`);
  if (path) console.log(`- 对比 ${path}，正数表示变慢。旧报告没有独立文字保存项时，使用对应会话数的完整保存耗时对比。`);
  console.log("\n| ID | 操作 | p50 | p95 | 最大值 |" + (base ? " Δp50 | Δp95 |" : ""));
  console.log("| --- | --- | ---: | ---: | ---: |" + (base ? " ---: | ---: |" : ""));
  console.log(rows.join("\n"));
}
