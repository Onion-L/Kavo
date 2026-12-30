import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { cpus, totalmem } from "node:os";
import { run } from "./native.mjs";
import { measure } from "./run.mjs";
import { runAdapters } from "./probes.mjs";
import { adapterResults, applyProfile, desktopResults, fixed, interactiveResults, profileResults, workspaceResults } from "./score.mjs";
import { render } from "./score-report.mjs";

const file = "docs/perf/baseline-7becbc0.json";
const packagedFile = "docs/perf/packaged-7becbc0.json";
const command = (bin, ...args) => execFileSync(bin, args, { encoding: "utf8", maxBuffer: 24 * 1024 * 1024 }).trim();
const git = (...args) => command("git", ...args);
const read = path => JSON.parse(readFileSync(path, "utf8"));
const revision = () => git("rev-parse", "HEAD");
const production = ["App.tsx", "UiPreview.tsx", "components", "assets", "nsh.json", "nsh.lock", "bun.lock",
  "tsconfig.json", "package.json", "ext", "tools"];

function productChanged() {
  if (git("ls-files", "--others", "--exclude-standard", "--", ...production)) return true;
  const paths = git("diff", "--name-only", "HEAD", "--", ...production);
  if (!paths) return false;
  return paths.split("\n").some(path => {
    if (!existsSync(path)) return true;
    if (path === "ext/kavo-native/src/store/tests/perf.rs") return false;
    const before = git("show", "HEAD:" + path);
    const after = readFileSync(path, "utf8");
    if (path === "package.json") {
      const manifest = text => JSON.stringify({ ...JSON.parse(text), scripts: undefined });
      return manifest(before) !== manifest(after);
    }
    if (!["ext/kavo-native/src/terminal/pty.rs", "ext/kavo-native/src/projects/worktrees.rs"].includes(path)) return true;
    const boundary = "#[cfg(test)]\nmod tests {";
    return !after.includes(boundary) || before.split(boundary)[0] !== after.split(boundary)[0];
  });
}

function check() {
  for (const [bin, ...args] of [["bun", "run", "check"], ["cargo", "test", "--locked", "--manifest-path", "ext/kavo-native/Cargo.toml"]]) {
    console.error(bin, ...args);
    execFileSync(bin, args, { stdio: ["ignore", 2, 2] });
  }
}

function environment(hz) {
  return {
    os: command("sw_vers", "-productVersion"), arch: process.arch, cpu: cpus()[0].model, ram: totalmem() / 2 ** 30,
    hz, nsh: command("nsh", "--version"), rust: command("rustc", "--version"), bun: Bun.version,
  };
}

export function packagedBaseline(log) {
  const hz = Number(command("osascript", "-l", "JavaScript", "-e", 'ObjC.import("AppKit"); $.NSScreen.mainScreen.maximumFramesPerSecond'));
  const profile = profileResults(log);
  return { schema: 3, commit: fixed, date: new Date().toISOString(), environment: environment(hz), profile };
}

function collect() {
  const commit = revision();
  const dirty = productChanged();
  check();
  console.error("原生窗口连续切换和滚动");
  const { memory, scroll, rounds } = desktopResults(run("desktop"));
  const real = [];
  for (const [i, round] of rounds.entries()) {
    console.error("第", i + 1, "轮，工作区、存储与渲染");
    Object.assign(round, workspaceResults(measure(true)));
    console.error("八个执行端的本地适配器");
    Object.assign(round, adapterResults(runAdapters()));
    console.error("原生启动、输入和搜索");
    Object.assign(round, interactiveResults(run("interactive")));
    console.error("真实 CLI 离线握手和空闲内存");
    const log = command("python3", "tests/perf/processes.py", "real");
    real.push(Object.fromEntries(log.split("\n").map(line => JSON.parse(line))));
  }
  console.error("真实打包版首次启动、三轮进程冷启动、内存、CPU 与中断唤醒");
  const profile = profileResults(command("sh", "tests/perf/memory.sh", "profile"));
  if (commit !== revision() || dirty !== productChanged()) throw new Error("测试过程中提交或产品状态已变更");
  return applyProfile({ date: new Date().toISOString(), commit, dirty, environment: environment(scroll[0][3]),
    passed: true, memory, scroll, rounds, real }, profile);
}

function main(args) {
  if (args[0] === "--show" && args.length === 1) {
    const snapshot = read(file);
    if (snapshot.commit !== fixed || snapshot.dirty || snapshot.schema !== 1) throw new Error("基线无效");
    console.log(render(snapshot));
    return;
  }
  if (process.platform !== "darwin") throw new Error("完整评分需要 macOS 原生窗口和进程采样");
  if (args[0] === "--packaged-baseline" && args.length === 1) {
    const log = command("sh", "tests/perf/memory.sh", "profile", fixed);
    console.log(JSON.stringify(packagedBaseline(log), null, 2));
    return;
  }
  if (args.length && !(args.length === 2 && args[0] === "--rolling"))
    throw new Error("bun run perf:score [--rolling <snapshot.json> | --show | --packaged-baseline]");
  const baseline = read(file);
  const supplement = read(packagedFile);
  const rolling = args[0] === "--rolling" ? read(args[1]) : undefined;
  render(baseline, baseline, rolling);
  const data = collect();
  const report = render(data, baseline, rolling, supplement);
  const dir = "target/ratings/" + data.date.replaceAll(":", "-");
  mkdirSync(dir, { recursive: true });
  const json = JSON.stringify(data, null, 2) + "\n";
  writeFileSync(dir + "/snapshot.json", json);
  writeFileSync(dir + "/report.md", report);
  console.error(dir + "/report.md");
  console.log(report);
}

if (import.meta.main) main(process.argv.slice(2));
