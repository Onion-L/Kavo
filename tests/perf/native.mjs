import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { environment, verifyOffline } from "./run.mjs";

export function run(mode) {
  mkdirSync("target", { recursive: true });
  const dir = mkdtempSync("target/perf-");
  const desktop = mode === "desktop" || mode === "editor" || mode === "interactive";
  try {
    const entry = dir + "/native.test.ts";
    const env = { ...process.env, KAVO_PERF_DESKTOP: desktop ? "1" : "0", KAVO_PERF_SEND: desktop ? "0" : "1" };
    if (desktop) {
      writeFileSync(entry, `import {${mode}} from "../../tests/perf/${mode}"; ${mode}();`);
    } else {
      const root = JSON.stringify(process.cwd() + "/tests/");
      writeFileSync(dir + "/Send.tsx",
        `import {bench} from "../../tests/perf/Send"; bench(${root}, "${mode}");`);
      writeFileSync(entry, `
        import {test, open} from "nsh/test";
        test("send", async () => {
          const app = await open("./Send.tsx", {platform:"macos"});
          await app.waitFor("running", {state:"gone", timeout:60000});
          await app.waitFor("done");
        }, 70000);
      `);
    }
    const args = ["tests/test.sh", entry, "--target", "macos", "--release", "-v"];
    if (mode === "desktop") args.push("--fps");
    const watch = mode === "interactive";
    const { status, stdout, stderr, error } = spawnSync(watch ? "python3" : "sh",
      watch ? ["tests/perf/processes.py", "watch", "sh", ...args] : args, { encoding: "utf8", env, maxBuffer: 16 * 1024 * 1024 });
    if (error) throw error;
    const log = stdout + "\n" + stderr;
    if (status !== 0) throw new Error(log);
    if (desktop) verifyOffline(log);
    const counts = log.match(/Local CLI starts: Codex (\d+), OpenCode (\d+)/);
    if (!counts || (+counts[1] > 0) !== (mode === "codex") || (+counts[2] > 0) !== (mode === "opencode"))
      throw new Error("执行端启动记录与场景不符");
    return log;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function percentile(values, p = 0.5) {
  return values.toSorted((a, b) => a - b)[Math.ceil(values.length * p) - 1];
}

export function sends(log) {
  const client = [...log.matchAll(/KAVO_SEND (\w+) ([\d. ]+)$/gm)];
  const peer = [...log.matchAll(/KAVO_PEER (\w+) (\d+) (\d+)$/gm)];
  const stages = ["new", ...Array(23).fill("next"), "first", "end", "first", "end", "first", "end"];
  if (client.length !== stages.length || peer.length !== stages.length) throw new Error("发送样本不完整");
  return stages.map((stage, i) => {
    const parts = client[i][2].split(" ").map(Number);
    const [prepare, start, reply, tail, save] = parts;
    const toFirst = Number(peer[i][2]) / 1e6;
    const external = Number(peer[i][3]) / 1e6;
    const adapter = start + reply + tail;
    if (stage !== client[i][1] || stage !== peer[i][1] || parts.length !== 5 ||
        parts.some(n => !Number.isFinite(n) || n < 0) || !(0 <= toFirst && toFirst <= external &&
        toFirst <= start + reply && external <= adapter)) throw new Error("发送与对端样本不匹配");
    return { stage, prepare, start, reply, tail, save, toFirst, first: prepare + start + reply,
      local: prepare + save, external, mixed: adapter - external, total: prepare + adapter + save };
  });
}

function reportSend(mode) {
  const log = run(mode);
  const rows = sends(log);
  console.log(`\n### ${mode} · ms\n`);
  console.log(log.match(/Local CLI starts: .+/)?.[0] + "\n");
  console.log("| 场景 | n | 发送准备 | 至 started | started 至正文 | 正文至返回 | 保存收尾 | 发送至正文 | 本地两段 | 替身至正文 | 替身全程 | 混合 | 总计 |");
  console.log("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const [stage, label, p] of [["new","首轮",0.5],["next","续轮 p50",0.5],["next","续轮 p95",0.95],
    ["first","推迟正文 p50",0.5],["end","推迟终态 p50",0.5]]) {
    const group = rows.filter(r => r.stage === stage).slice(stage === "next" ? 3 : 0);
    const cells = ["prepare","start","reply","tail","save","first","local","toFirst","external","mixed","total"]
      .map(key => percentile(group.map(row => row[key]), p).toFixed(3));
    console.log("| " + [label, group.length, ...cells].join(" | ") + " |");
  }
}

export function desktopReport(log) {
  const phases = {};
  let phase;
  for (const line of log.split("\n")) {
    const mark = line.match(/KAVO_PHASE (\w+) (\d+)/);
    if (mark) {
      if (phase) phase.seconds = (Number(mark[2]) - phase.start) / 1000;
      phase = phases[mark[1]] = { start: Number(mark[2]), samples: [] };
    }
    const sample = line.match(/nsh::fps fps (\d+)\/(\d+) frame [\d.]+\/[\d.]+\/([\d.]+)\/([\d.]+).* over (\d+)% .* cpu (\d+)% .* mem ([\d.]+) MB/);
    if (phase && sample) {
      const [fps, hz, p95, max, over, cpu, mb] = sample.slice(1).map(Number);
      const items = Number(line.match(/ items (\d+) /)?.[1]);
      const held = line.match(/ heap ([\d.]+) MB objects \d+ nodes (\d+)/);
      phase.samples.push({ fps, hz, p95, max, over, cpu, mb, items,
        heap: Number(held?.[1]), nodes: Number(held?.[2]) });
    }
  }
  const steps = [...log.matchAll(/KAVO_STEPS (\d+)/g)].map(m => Number(m[1]));
  const memory = [], scroll = [];
  for (let i = 0; i <= 3; i++) {
    const idle = phases["idle" + i], active = phases["switch" + i];
    if (!(idle?.seconds >= 60 && idle.samples.length >= 50) || (i && !active?.samples.length))
      throw new Error("缺少静置或切换样本 " + i);
    const last = idle.samples.slice(-5);
    const round = [...(active?.samples ?? []), ...idle.samples];
    if (last.some(s => !Number.isFinite(s.heap) || !Number.isFinite(s.nodes)) ||
        active?.samples.some(s => !Number.isFinite(s.items)))
      throw new Error("缺少切换或静置节点统计 " + i);
    memory.push([i, Math.max(...round.map(s => s.mb)), percentile(last.map(s => s.mb)),
      Math.max(...round.map(s => s.cpu)), percentile(last.map(s => s.cpu)),
      active ? Math.max(...active.samples.map(s => s.p95)) : "—",
      active ? percentile(active.samples.map(s => s.items)) : "—",
      percentile(last.map(s => s.heap)), percentile(last.map(s => s.nodes))]);
    if (!i) continue;

    const moving = phases["scroll" + i];
    const samples = moving?.samples.slice(3);
    if (!(moving?.seconds >= 30 && samples.length >= 20 && steps[i-1] > 0) ||
        samples.some(s => !s.hz || s.hz !== samples[0].hz || !s.fps))
      throw new Error("缺少持续滚动或固定刷新率样本 " + i);
    scroll.push([i, moving.seconds, steps[i-1], samples[0].hz, samples.length,
      percentile(samples.map(s => s.fps)), percentile(samples.map(s => s.p95)),
      Math.max(...samples.map(s => s.p95)), Math.max(...samples.map(s => s.max)),
      Math.max(...samples.map(s => s.over))]);
  }
  return { memory, scroll };
}

function reportDesktop() {
  console.error("开始原生窗口测试，预计约 7 分钟。");
  const { memory, scroll } = desktopReport(run("desktop"));
  console.log("\n| 轮次 | 峰值 MB | 静置 MB | 峰值 CPU % | 静置 CPU % | 切换最高帧 p95 ms | 切换 items 中位 | 静置 JS 堆 MB | 静置节点 |\n| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const row of memory) console.log("| " + row.join(" | ") + " |");
  console.log("\n| 轮次 | 秒 | 滚动次数 | Hz | 读数 | FPS 中位 | 帧 p95 中位 ms | 最高 p95 | 最长帧 | 超预算最高 % |");
  console.log("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const row of scroll) console.log("| " + row.join(" | ") + " |");
}

if (import.meta.main) {
  const mode = process.argv[2] ?? "all";
  if (process.platform !== "darwin" || !["all", "send", "desktop", "editor"].includes(mode))
    throw new Error("在 macOS 上运行 bun run perf:native [send|desktop|editor]");
  environment();
  if (mode === "editor") {
    run("editor");
    console.log("通过 macOS 会话草稿、撤销、重做、选区和组字检查。");
  }
  if (mode === "send" || mode === "all") {
    reportSend("codex");
    reportSend("opencode");
  }
  if (mode === "desktop" || mode === "all") reportDesktop();
}
