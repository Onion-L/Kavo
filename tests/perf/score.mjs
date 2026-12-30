import { harnesses } from "../../components/workspace/contracts.ts";
import { desktopReport } from "./native.mjs";
import { cases, summarize } from "./run.mjs";

export const fixed = "7becbc0ba1600122b2cb4296ab689ba5ad855f3f";
export const cliNames = [...harnesses, "grokCli"];
export const tiers = ["A", "B", "C", "D", "E"];
const points = { A: 100, B: 85, C: 75, D: 65, E: 50 };
const ms = (id, name, limits, stat = "p95") => ({ id, name, limits, stat, unit: "ms" });
const resource = (id, name, limits, unit = "MB") => ({ id, name, limits, stat: "value", unit });
const ui = [50, 100, 200, 500];
const frame = [8.34, 16.67, 33.34, 50];
const small = [5, 10, 25, 50];
const adapter = [
  ms("cold", "首发至连接", [100, 200, 400, 800], "p50"),
  ms("first", "首发至正文", [150, 250, 500, 1000], "p50"),
  ms("resume", "原线程续聊至正文", ui, "p50"),
  ms("tail", "续聊至正文长尾", [100, 200, 350, 600]),
  ms("stop", "取消至确认保存", ui),
];
export const realLimits = [500, 800, 1200, 2000];
export const memoryLimits = [100, 200, 400, 800];

export const dimensions = [
  ["应用启动", 10, [
    ms("launch", "原生窗口打开至会话就绪", [500, 800, 1200, 2000], "p50"),
    ms("empty", cases.empty, [10, 20, 50, 100]),
    ms("restore", cases.restore, [30, 60, 100, 200]),
  ]],
  ["界面响应", 15, [
    ms("key", "原生输入", ui), ms("palette", "原生打开搜索", ui),
    ms("input", cases.input, frame), ms("search", cases.search, frame),
    ms("scroll", cases.scroll, frame),
    resource("frame", "滚动帧 p95 中位 / 单帧预算", [1, 1.5, 2, 3], "倍"),
    resource("switchFrame", "切换最高帧 p95 / 单帧预算", [1, 1.5, 2, 3], "倍"),
  ]],
  ["会话管理", 10, [
    ms("create", "新建独立会话", ui), ms("click", "原生点击切换", ui),
    ms("filter", cases.filter, frame), ms("switch", cases.switch, [15, 30, 60, 100]),
    ms("select200", "200 会话仅保存选择", small),
  ]],
  ["执行链路", 15, harnesses.flatMap(h => adapter.map(m => ({ ...m, id: h + "." + m.id, name: h + " " + m.name })))],
  ["流式渲染", 10, [
    ms("prose", "Markdown 更新", frame), ms("code", "100 行代码块更新", frame),
    ms("long", "长文本更新", [16.67, 33.34, 50, 100]), ms("tool", "410 行工具输出", frame),
  ]],
  ["数据持久化", 10, [
    ms("load1", cases.load1, small), ms("save1", cases.save1, small),
    ms("draft1", cases.draft1, small), ms("draft200", cases.draft200, small),
    ms("load200", cases.load200, [15, 30, 60, 120]), ms("save200", cases.save200, [20, 40, 80, 160]),
    ms("flush", cases.flush, small), ms("migrate", "200 会话旧库备份、试迁移和升级", [150, 300, 600, 1200]),
  ]],
  ["内存占用", 10, [
    resource("idle", "原生宿主空闲物理占用", [30, 50, 80, 150]),
    resource("peak", "切换期与随后静置的峰值", [80, 120, 180, 300]),
    resource("heap", "静置末段 JS 堆", [4, 8, 16, 32]),
  ]],
  ["长期稳定性", 10, [
    resource("growth", "相对初始静置的最大内存增量", [5, 10, 20, 40]),
    resource("heapGrowth", "静置 JS 堆最大增量", [.5, 1, 2, 5]),
    resource("nodes", "静置节点最大增量", [5, 20, 50, 100], "个"),
  ]],
  ["工作区操作", 5, [
    ms("files", "列出 200 个文件", [10, 20, 50, 100]), ms("diff", "Git 单文件差异", ui),
    ms("terminal", "本机 PTY 至提示符", [25, 50, 100, 200]),
    ms("checkout", "创建独立 Git 工作树", [150, 300, 600, 1200]),
  ]],
  ["CPU 与能耗", 5, [
    resource("cpu", "静置末段 CPU", [1, 3, 5, 10], "%"),
    resource("busy", "切换期和随后静置的峰值 CPU", [50, 100, 150, 200], "%"),
    resource("wake", "空闲中断唤醒", [10, 30, 60, 120], "次/s"),
  ]],
];

export function tier(value, limits) {
  if (value == null) return "N/A";
  if (!Number.isFinite(value) || value < 0) throw new Error("无效的测量值");
  return tiers[limits.filter(limit => value > limit).length];
}

function mean(values) {
  return values.reduce((sum, x) => sum + x, 0) / values.length;
}

export function rating(score) {
  return tiers[[90, 80, 70, 60].filter(limit => score < limit).length];
}

export function improvement(now, before) {
  if (before == null || before === 0 || now == null) return null;
  const gain = (before - now) / before * 100;
  return { gain, tier: gain >= 50 ? "A" : gain >= 25 ? "B" : gain >= 10 ? "C" : gain > -10 ? "D" : "E" };
}

export function percentile(values, fraction = .5) {
  if (!values.length || values.some(x => !Number.isFinite(x) || x < 0)) throw new Error("缺少有效样本");
  return values.toSorted((a, b) => a - b)[Math.ceil(values.length * fraction) - 1];
}

function stats(values, count, skip = 0) {
  if (values.length !== count || values.some(v => !Number.isFinite(v) || v <= 0))
    throw new Error("计时样本异常 " + values.length + "/" + count);
  const data = values.slice(skip);
  return { n: data.length, p50: percentile(data), p95: percentile(data, .95), max: Math.max(...data) };
}

function times(log, key) {
  return [...log.matchAll(new RegExp("KAVO_TIME " + key + " ([0-9.]+)$", "gm"))].map(m => Number(m[1]));
}

export function workspaceResults(lines) {
  const data = {};
  for (const id of [...Object.keys(cases), "files", "diff", "checkout", "terminal", "migrate", "select200", "prose", "code", "long", "tool"]) {
    const [p50, p95, max] = summarize(lines, id);
    data[id] = { n: 20, p50, p95, max };
  }
  return data;
}

export function adapterResults(log) {
  const data = { create: stats(times(log, "create"), harnesses.length) };
  const rows = [...log.matchAll(/KAVO_ADAPTER (\w+) (\w+) ([\d. ]+)$/gm)];
  if (rows.length !== harnesses.length * 24 || log.includes("KAVO_FAIL")) throw new Error("适配器样本不完整");
  for (const h of harnesses) {
    const samples = rows.filter(r => r[1] === h).map((r, i) => {
      const values = r[3].split(" ").map(Number);
      const [connected, first, end, stop] = values;
      if (values.length !== 4 || values.some(x => !Number.isFinite(x)) ||
          r[2] !== (i >= 14 ? "cancel" : i ? "next" : "new") || !(0 < connected && connected <= first && first <= end) ||
          !(i >= 14 ? stop > 0 && stop <= end - first + .001 : stop === 0)) throw new Error(h + " 发送与停止时序无效");
      return values;
    });
    if (samples.length !== 24) throw new Error(h + " 样本不完整");
    const key = h + ".";
    data[key + "cold"] = stats([samples[0][0]], 1);
    data[key + "first"] = stats([samples[0][1]], 1);
    data[key + "resume"] = data[key + "tail"] = stats(samples.slice(1, 14).map(s => s[1]), 13, 3);
    data[key + "stop"] = stats(samples.slice(14).map(s => s[3]), 10);
  }
  return data;
}

export function interactiveResults(log) {
  const samples = [...log.matchAll(/KAVO_HOST (\d+) (\d+) ([\d.]+) (\d+)/g)].map(m => m.slice(1).map(Number));
  const start = Number(log.match(/KAVO_PHASE rest (\d+)/)?.[1]);
  const end = Number(log.match(/KAVO_PHASE actions (\d+)/)?.[1]);
  const idle = samples.filter(s => s[0] >= end - 5000 && s[0] <= end);
  if (!(end - start >= 14900) || idle.length < 12 || new Set(idle.map(s => s[1])).size !== 1 ||
      idle.at(-1)[0] - idle[0][0] < 4000) throw new Error("缺少宿主空闲采样");
  return {
    launch: stats(times(log, "launch"), 1), key: stats(times(log, "key"), 13, 3),
    palette: stats(times(log, "palette"), 13, 3), idle: percentile(idle.map(s => s[2])),
    wake: 1000 * (idle.at(-1)[3] - idle[0][3]) / (idle.at(-1)[0] - idle[0][0]),
  };
}

export function desktopResults(log) {
  const { memory, scroll } = desktopReport(log);
  const clicks = times(log, "click");
  if (clicks.length !== 150 || new Set(scroll.map(s => s[3])).size !== 1) throw new Error("原生切换样本或刷新率不一致");
  return { memory, scroll, rounds: scroll.map((s, i) => {
    const m = memory[i + 1];
    const growth = col => Math.max(0, ...memory.slice(1).map(row => row[col] - memory[0][col]));
    return {
      click: stats(clicks.slice(i * 50, (i + 1) * 50), 50), frame: s[6] * s[3] / 1000,
      switchFrame: m[5] * s[3] / 1000, peak: m[1], heap: m[7], cpu: m[4], busy: m[3],
      growth: growth(2), heapGrowth: growth(7), nodes: growth(8),
    };
  }) };
}

export function aggregate(rounds) {
  if (rounds.length !== 3) throw new Error("需要三轮完整数据");
  const scores = dimensions.map(([name, weight, metrics]) => {
    const rows = metrics.map(m => {
      const results = rounds.map(round => round[m.id]);
      const values = results.map(r => m.stat === "value" ? r : r?.[m.stat]);
      const value = percentile(values);
      const grade = tier(value, m.limits);
      return { ...m, value, values, grade, score: points[grade] };
    });
    const score = mean(rows.map(row => row.score));
    return { name, weight, rows, score, grade: rating(score) };
  });
  const adapters = harnesses.map(h => {
    const rows = scores[3].rows.filter(row => row.id.startsWith(h + "."));
    const score = mean(rows.map(r => r.score));
    return { h, rows, score, grade: rating(score) };
  });
  const score = scores.reduce((s, d) => s + d.score * d.weight, 0) / 100;
  return { scores, adapters, score, grade: rating(score) };
}
