import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { environment, summarize } from "./run.mjs";

const cases = ["empty", "1", "200", "1000", "5000", "10000", "long", "stream10", "stream10000", "attachments", "concurrent", "checkpoint"];
const scenarios = {
  empty: "空库",
  long: "单会话 10,000 轮",
  stream10: "10 轮后连续写入回复",
  stream10000: "10,000 轮后连续写入回复",
  attachments: "1,000 个会话，每个含一个 32 KiB 文本附件",
  concurrent: "1,000 个会话，两个读连接和一个增量写连接同时开始",
  checkpoint: "1,024 个 16 KiB 文件和 3 个小文件，每轮改一个文件",
};

function run(cmd, env) {
  const result = Bun.spawnSync({ cmd, env });
  if (!result.success) throw new Error(result.stdout.toString() + result.stderr.toString());
  return result;
}

function build() {
  const result = run(["cargo", "test", "--locked", "--release", "--lib", "--no-run",
    "--manifest-path", "ext/kavo-native/Cargo.toml", "--message-format=json-render-diagnostics"], process.env);
  const artifacts = result.stdout.toString().trim().split("\n").map(line => JSON.parse(line));
  const binary = artifacts.find(a => a.target?.name === "kavo_native" && a.executable)?.executable;
  if (!binary) throw new Error("未生成原生测试程序");
  return binary;
}

export function storageRows(id, text) {
  const lines = text.split("\n");
  const operations = id.startsWith("stream") ? ["start", "live", "verify", "bound", "possible", "first", "stream", "settle"] : {
    empty: ["load"], concurrent: ["reader1", "reader2", "writer"], checkpoint: ["capture"],
  }[id] ?? ["raw", "load", ...(id === "1" ? [] : ["page"]), "save", "grow", "draft", ...(["1", "long"].includes(id) ? [] : ["select"])];
  return operations.map(op => {
    const ms = summarize(lines, op);
    const written = ["save", "grow", "draft", "select", "writer", "capture", "start", "bound", "possible", "first", "stream", "settle"].includes(op)
      ? summarize(lines, op + "Bytes")[0] : 0;
    return [op, ...ms, written];
  });
}

function measure(binary, id) {
  const dir = mkdtempSync(join(tmpdir(), "kavo-scale-"));
  try {
    const env = { PATH: process.env.PATH, HOME: dir, GIT_CONFIG_NOSYSTEM: "1",
      KAVO_LAUNCH_LOG: join(dir, "starts"), KAVO_STORAGE_CASE: id };
    writeFileSync(env.KAVO_LAUNCH_LOG, "");
    const test = name => run([binary, "--exact", "store::tests::perf::scale::storage_" + name,
      "--ignored", "--nocapture", "--test-threads=1"], env);
    const log = test("scale").stdout.toString();
    const rows = storageRows(id, log);
    const reopen = test("reopen");
    if (statSync(env.KAVO_LAUNCH_LOG).size) throw new Error("评测期间尝试启动执行端");
    if (!/KAVO_RECOVERY [1-9]\d*/.test(reopen.stdout.toString())) throw new Error("未重开数据库");
    const rss = reopen.resourceUsage.maxRSS * (process.platform === "darwin" ? 1 : 1024);
    const db = Number(log.match(/KAVO_DB (\d+)/)?.[1]);
    if (!(db > 0 && rss > 0)) throw new Error("库体积或内存读数异常");
    const sizes = log.match(/KAVO_SIZE (\d+) (\d+)/);
    const info = sizes ? (id === "checkpoint" ? "首次捕获前后库大小" : "快照和初始库大小")
      + " " + sizes.slice(1).map(n => (n / 2 ** 20).toFixed(2)).join(" / ") + " MiB" : "";
    const seed = log.match(/KAVO_PERF seed (\S+)/);
    console.log("\n## " + (scenarios[id] ?? id + " 个会话") + " · SQLite " + log.match(/KAVO_SQLITE (\S+)/)[1]);
    console.log("\n" + [info, seed && "首次写入 " + Number(seed[1]).toFixed(2) + " ms",
      "最终库 " + (db / 2 ** 20).toFixed(2) + " MiB", "重开峰值 RSS " + (rss / 2 ** 20).toFixed(2) + " MiB"].filter(Boolean).join(" · "));
    console.log("\n| 操作 | p50 ms | p95 ms | 最大 ms | 写页 KiB p50 |\n| --- | ---: | ---: | ---: | ---: |");
    for (const [op, median, p95, max, written] of rows)
      console.log("| " + [op, ...[median, p95, max].map(n => n.toFixed(3)), written / 1024].join(" | ") + " |");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const selected = process.argv.slice(2);
  if (selected.some(id => !cases.includes(id))) throw new Error("可选场景 " + cases.join(", "));
  environment();
  console.log("- 默认每会话 10 轮。raw 只取工作区头，load 读取会话目录与当前最近 20 轮，page 加载另一会话或更早一页。");
  console.log("- save 增量保存定长草稿，grow 增量保存标题新增的 1 字节，draft 单独更新草稿，select 只切换会话，capture 包含 Git 检查、文件读取和保存。");
  console.log("- 每次请求分测 start 保存、live 复用连接校验、verify 重连校验（含历史回复）、bound 和 possible 登记回执、first 首段、settle 完成。首轮另测 stream 连续追加同一回复，每次 256 字节。");
  console.log("- 每项预热 3 次，采样 20 次。独立连接、热文件缓存，含开库，排除输入构造和关闭连接。");
  console.log("- 写页按 SQLite 缓存写页数折算，排除日志和文件系统开销。RSS 为独立进程只读重开一次的峰值。");
  const binary = build();
  for (const id of selected.length ? selected : cases) measure(binary, id);
}
