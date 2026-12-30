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
  const text = "Local CLI starts: Codex 0, ACP 0, Claude 0, agents 0\nUnexpected CLI launches: 0";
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
