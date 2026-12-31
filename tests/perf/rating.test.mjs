import { expect, test } from "bun:test";
import { harnesses } from "../../components/workspace/contracts.ts";
import { adapterResults, aggregate, dimensions, improvement, interactiveResults, rating, tier } from "./score.mjs";
import { verifyOffline } from "./run.mjs";

test("scores cover each weighted category and every supported adapter exactly once", () => {
  expect(dimensions.length).toBe(10);
  expect(dimensions.reduce((n, d) => n + d[1], 0)).toBe(100);
  const metrics = dimensions.flatMap(d => d[2]);
  expect(new Set(metrics.map(m => m.id)).size).toBe(metrics.length);
  const round = {};
  for (const { id, limits, stat } of metrics) {
    expect(limits.length).toBe(4);
    expect(limits.every((n, i) => n > 0 && (!i || n > limits[i - 1]))).toBe(true);
    round[id] = stat === "value" ? limits[0] : { [stat]: limits[0] };
  }
  const result = aggregate([round, round, round]);
  expect(result.score).toBe(100);
  expect(result.adapters.map(a => a.h)).toEqual([...harnesses]);
  expect(result.adapters.every(a => a.rows.length === 5)).toBe(true);
  expect(() => aggregate([round, round])).toThrow();
  expect(() => aggregate([{}, round, round])).toThrow();
  expect(aggregate([round, round, { ...round, idle: 900 }]).score).toBe(100);
});

test("absolute grades and changes have separate inclusive boundaries", () => {
  expect([90,80,70,60,59.999].map(rating)).toEqual(["A","B","C","D","E"]);
  expect([5,10,25,50,51].map(n => tier(n, [5,10,25,50]))).toEqual(["A","B","C","D","E"]);
  expect([50,75,90,100,110].map(n => improvement(n, 100).tier)).toEqual(["A","B","C","D","E"]);
  expect(improvement(0, 0)).toBeNull();
  expect(improvement(null, 12)).toBeNull();
  expect(tier(null, [1,2,3,4])).toBe("N/A");
  expect(() => tier(NaN, [])).toThrow();
});

test("a missing count, an external CLI or a missing timing sample cannot pass", () => {
  const text = "Local CLI starts: Codex 0, OpenCode 0, Claude 0, agents 0\nUnexpected CLI launches: 0";
  verifyOffline(text);
  expect(() => verifyOffline(text.replace("agents 0", "agents 1"))).toThrow();
  expect(() => verifyOffline(text.replace(", agents 0", ""))).toThrow();
  expect(() => verifyOffline(text.replace("launches: 0", "launches: 1"))).toThrow();
  expect(() => interactiveResults("")).toThrow();
  expect(() => adapterResults("")).toThrow();
});

test("first send, resume and cancellation must have complete, ordered records for each adapter", () => {
  const log = harnesses.map(h => "KAVO_TIME create 3\n" +
    Array.from({ length: 24 }, (_, i) =>
      "KAVO_ADAPTER " + h + " " + (i >= 14 ? "cancel" : i ? "next" : "new") +
      " 2 3 8 " + (i >= 14 ? "5" : "0")).join("\n")).join("\n");
  expect(adapterResults(log)["opencode.stop"].p95).toBe(5);
  expect(() => adapterResults(log.replace("cancel 2", "new 2"))).toThrow();
  expect(() => adapterResults(log.replace("next 2", "next 4"))).toThrow();
  expect(() => adapterResults(log.replace("cancel 2 3 8 5", "cancel 2 3 8 6"))).toThrow();
});

test("missing or failed real peers have no grade and host drift disables relative gains", async () => {
  const { realSummary, compare } = await import("./score-report.mjs");
  const { cliNames, fixed } = await import("./score.mjs");
  const row = Object.fromEntries(cliNames.map(k => [k, { status: "ok", ms: 100, memory: [25, 30] }]));
  const rows = realSummary([row, row, { ...row, grok: { status: "auth" } }]);
  expect(rows.find(r => r.name === "grok")).toMatchObject({ count: 2, startup: "N/A", memory: "N/A" });
  expect(rows.find(r => r.name === "pi").startup).toBe("A");
  expect(() => realSummary([row, row, {}])).toThrow();
  const round = Object.fromEntries(dimensions.flatMap(d => d[2].map(m => [m.id, m.stat === "value" ? 1 : { [m.stat]: 1 }])));
  const base = { passed: true, schema: 1, commit: fixed, environment: { cpu: "M5" }, rounds: [round, round, round] };
  expect(compare({ ...base, environment: { cpu: "M4" } }, base).differences).toEqual(["cpu"]);
  expect(() => compare(base, { ...base, commit: "other" })).toThrow();
  expect(() => compare(base, { ...base, passed: false })).toThrow();
});

test("performance warnings require consistent slowdown beyond prior noise", async () => {
  const { regression } = await import("./score-report.mjs");
  expect(regression([11, 12, 11], [10, 10, 10])).toBe(true);
  expect(regression([11, 12, 11], [8, 10, 10])).toBe(false);
  expect(regression([9, 15, 15], [10, 10, 10])).toBe(false);
  expect(regression([10.5, 10.5, 10.5], [10, 10, 10])).toBe(false);
});

test("reports isolate peer versions, baseline changes and absolute ratings", async () => {
  const { render } = await import("./score-report.mjs");
  const { cliNames, fixed } = await import("./score.mjs");
  const round = Object.fromEntries(dimensions.flatMap(d => d[2].map(m =>
    [m.id, m.stat === "value" ? 1 : { n: 20, p50: 1, p95: 1, max: 1 }])));
  const real = Object.fromEntries(cliNames.map(k => [k, { status: "ok", version: "1.0.0", ms: 100, memory: [25, 30] }]));
  const base = { passed: true, schema: 1, commit: fixed, environment: { cpu: "M5" }, rounds: [round, round, round],
    memory: [], scroll: [], real: [real, real, real] };
  const now = { ...base, real: base.real.map(r => ({ ...r, pi: { ...r.pi, version: "2.0.0" } })) };
  const report = render(now, base, base);
  expect(report).toContain("固定收益");
  expect(report).toContain("滚动收益");
  const pi = report.split("\n").find(line => line.startsWith("| pi | 2.0.0 |"));
  expect(pi).toEndWith("— | — | — | — |");
  expect(render(base)).toContain("尚无相对收益");
  expect(() => render(base, { ...base, dirty: true })).toThrow();
  expect(() => render({ ...base, passed: false })).toThrow();
});

test("the recorded main baseline can be replayed and compared without moving its anchor", async () => {
  const { fixed } = await import("./score.mjs");
  const { render } = await import("./score-report.mjs");
  const base = await Bun.file("docs/perf/baseline-7becbc0.json").json();
  expect(base).toMatchObject({ schema: 1, passed: true, dirty: false, commit: fixed });
  expect(aggregate(base.rounds).score).toBeCloseTo(92.85, 2);
  const report = render(base, base);
  expect(report).toContain("A · 92.85 / 100");
  expect(report).toContain("0.00% D");
  expect(report).not.toMatch(/NaN|undefined|需交替复测/);
  expect(() => render(base, { ...base, schema: 0 })).toThrow();
});

test.if(process.platform === "darwin")("process CPU counters agree with an independent nanosecond clock", () => {
  const result = Bun.spawnSync(["python3", "-c", `
import os, runpy, time
usage = runpy.run_path("tests/perf/processes.py")["usage"]
pid = os.getpid()
start = usage(pid)[2]
clock = time.process_time_ns()
while time.process_time_ns() - clock < 100000000:
    pass
elapsed = time.process_time_ns() - clock
ratio = (usage(pid)[2] - start) / elapsed
if abs(ratio - 1) > .02:
    raise ValueError(ratio)
`]);
  expect(result.exitCode).toBe(0);
});

test("packaged energy requires three ordered, complete rounds and uses actual elapsed time", async () => {
  const { packagedResults } = await import("./score.mjs");
  const samples = Array.from({ length: 65 }, (_, i) => [1.01, i === 0 ? 202000000 : 5050000, 2, 60]);
  const log = [1, 2, 3].map(i => "KAVO_ENERGY " + JSON.stringify([i, 50, samples])).join("\n");
  const rows = packagedResults(log);
  expect(rows).toHaveLength(3);
  expect(rows[0].cpu).toBeCloseTo(.5);
  expect(rows[0].busy).toBeCloseTo(20);
  expect(rows[0].wake).toBeCloseTo(2 / 1.01);
  for (const bad of ["", log.replace("[1,50", "[2,50"), log.replace(",50,", ",48,"),
    log.replace("202000000", "-1"), log.replace("1.01", "2.5"), log.replace("[1.01,202000000,2,60],", "")])
    expect(() => packagedResults(bad)).toThrow();
});

test("only the packaged client scores energy and cross-version comparisons skip just those metrics", async () => {
  const { compare, render } = await import("./score-report.mjs");
  const base = await Bun.file("docs/perf/baseline-7becbc0.json").json();
  const now = { ...base, schema: 2, nsh: base.rounds.map(({ cpu, busy, wake }) => ({ cpu, busy, wake })),
    rounds: base.rounds.map(r => ({ ...r, cpu: 0, busy: 20, wake: 1 })) };
  const report = render(now, base, base);
  expect(report).toContain("真实打包版");
  expect(report).toContain("NSH 自动化宿主");
  expect(report).toContain("| CPU 与能耗 | 5% | 100.00 | A |");
  expect(report).toContain("92.85");
  expect(report.split("\n").find(line => line.startsWith("| 空闲中断唤醒 |"))).toEndWith("— | — |");
  expect(compare(now, base).values.has("idle")).toBe(true);
  for (const key of ["cpu", "busy", "wake"]) {
    expect(compare(now, base).values.has(key)).toBe(false);
    expect(compare(now, now, false).values.has(key)).toBe(true);
  }
  expect(() => render({ ...now, nsh: [] }, base)).toThrow();
  expect(() => render({ ...now, rounds: now.rounds.map(r => ({ ...r, cpu: undefined })) }, base)).toThrow();
});

function profileLog() {
  const starts = [1500, 360, 340, 380].map((ms, i) => "KAVO_START " + JSON.stringify([i, ms, 50 + i]));
  const samples = [64, 72, 65].map((peak, i) => {
    const data = Array.from({ length: 65 }, (_, n) => [1, 1000000, 1, n ? [52, 61, 53][i] : peak]);
    return "KAVO_ENERGY " + JSON.stringify([i + 1, 50, data]);
  });
  return [...starts, "KAVO_IDLE 50", ...samples].join("\n");
}

test("packaged startup separates first launch and memory uses local peaks and worst settled growth", async () => {
  const { profileResults } = await import("./score.mjs");
  const log = profileLog();
  const { first, rounds, settled } = profileResults(log);
  expect(first).toEqual({ ms: 1500, idle: 50 });
  expect(rounds.map(r => r.launch.p50)).toEqual([360, 340, 380]);
  expect(rounds.map(r => r.idle)).toEqual([51, 52, 53]);
  expect(rounds.map(r => r.peak)).toEqual([64, 72, 65]);
  expect(settled).toEqual([50, 52, 61, 53]);
  expect(rounds.map(r => r.growth)).toEqual([11, 11, 11]);
  expect(profileResults(log.replace("IDLE 50", "IDLE 80")).rounds[0].growth).toBe(0);
  for (const bad of [log.slice(log.indexOf("\n")), log.replace("[1,360", "[2,360"),
    log.replace("340,52", "340,0"), log.replace("IDLE 50", "IDLE 0"),
    log.replace(",72]", ",null]"), log.replace(",64]", "]"), log.replace("380,53", "0,53")])
    expect(() => profileResults(bad)).toThrow();
});

test("version three compares the four migrated metrics only with genuine packaged samples", async () => {
  const { profileResults, applyProfile } = await import("./score.mjs");
  const { compare, render } = await import("./score-report.mjs");
  const base = await Bun.file("docs/perf/baseline-7becbc0.json").json();
  const profile = profileResults(profileLog());
  const data = applyProfile(base, profile);
  const prior = { ...base, schema: 2, nsh: data.nsh };
  expect(data.schema).toBe(3);
  expect(data.rounds[0].launch.p50).toBe(360);
  expect(data.nsh[0].launch).toEqual(base.rounds[0].launch);
  expect(data.rounds[0].heap).toBe(base.rounds[0].heap);
  const v2 = compare(data, prior, false).values;
  for (const id of ["launch", "idle", "growth", "peak"]) expect(v2.has(id)).toBe(false);
  expect(v2.has("wake")).toBe(true);
  expect(compare(data, base).values.size).toBe(73);
  expect(compare(data, data, false).values.size).toBe(80);
  const extra = { schema: 3, commit: base.commit, date: base.date, environment: base.environment, profile };
  expect(compare(data, base, true, extra).values.get("idle").value).toBe(52);
  expect(() => compare(data, base, true, { ...extra, commit: "other" })).toThrow();
  expect(compare(data, base, true, { ...extra, environment: { cpu: "other" } }).values.size).toBe(73);
  const report = render(data, base, prior, extra);
  expect(report).toContain("首次启动");
  expect(report).toContain("1500.00");
  expect(report).toContain("打包版空闲物理占用");
  expect(report).not.toMatch(/NaN|undefined/);
  expect(() => render({ ...data, settled: [] })).toThrow();
  expect(() => render({ ...data, nsh: data.nsh.map(r => ({ ...r, peak: null })) })).toThrow();
  expect(() => render({ ...data, rounds: data.rounds.map(r => ({ ...r, growth: 0 })) })).toThrow();
});

test("packaged reference is pinned and leaves the other 73 fixed measurements intact", async () => {
  const { applyProfile, clientKeys, energyKeys, fixed } = await import("./score.mjs");
  const { compare, render } = await import("./score-report.mjs");
  const base = await Bun.file("docs/perf/baseline-7becbc0.json").json();
  const extra = await Bun.file("docs/perf/packaged-7becbc0.json").json();
  expect(extra).toMatchObject({ schema: 3, commit: fixed, environment: base.environment });
  const data = applyProfile(base, extra.profile);
  const comparison = compare(data, base, true, extra);
  expect(comparison.supplemented).toBe(true);
  expect(comparison.values.size).toBe(80);
  for (const [i, round] of data.rounds.entries()) {
    for (const key of Object.keys(round)) {
      const source = [...clientKeys, ...energyKeys].includes(key) ? extra.profile : base;
      expect(round[key]).toEqual(source.rounds[i][key]);
    }
  }
  expect(render(data, base, undefined, extra)).not.toMatch(/NaN|undefined|需交替复测/);
  expect(aggregate(base.rounds).score).toBeCloseTo(92.85, 2);
});
