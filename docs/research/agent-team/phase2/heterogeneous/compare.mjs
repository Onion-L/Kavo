import assert from "node:assert/strict";
import { domains } from "../probes.mjs";

export const pairs = (names, fn) => Object.fromEntries(names.map((key, i) => [key, fn(key, i)]));
const plans = ["AABB", "ABAB", "ABBA", "BAAB", "BABA", "BBAA"];
export const members = { A: "kimi", B: "astra" };
export const sum = (counts) => counts.reduce((a, b) => a + b, 0);
const hits = (bits) => bits.split("1").length - 1;
const union = (rows) => Array.from(rows[0], (_, i) => Number(rows.some((r) => r[i] === "1"))).join("");
const byDomain = (a, b, plan) => {
  assert(/^[AB]{4}$|^\+{4}$/.test(plan));
  return pairs(domains, (d, i) =>
    union(plan[i] === "A" ? a[d] : plan[i] === "B" ? b[d] : [...a[d], ...b[d]]));
};
export const layers = { calibration: 0, original: 8, fresh: 16 };

export function analyze(a, b) {
  // The selector can see only calibration bits. Ties keep the first eligible plan.
  const training = (rows) => pairs(domains, (d) => rows[d].map((s) => s.slice(0, 8)));
  const ca = training(a);
  const cb = training(b);
  const train = (plan) => sum(Object.values(byDomain(ca, cb, plan)).map(hits));
  const best = (choices) => choices.reduce((p, q) => train(q) > train(p) ? q : p);
  const dispatch = best(plans);
  const whole = best(["AAAA", "BBBB"]);
  const perDomain = domains.map((d) => hits(union(ca[d])) >= hits(union(cb[d])) ? "A" : "B").join("");
  const reverseTies = domains.map((d) => hits(union(ca[d])) > hits(union(cb[d])) ? "A" : "B").join("");
  const totals = {};
  for (const plan of new Set([...plans, "AAAA", "BBBB", perDomain, reverseTies, "++++"])) {
    const obs = Object.values(byDomain(a, b, plan));
    totals[plan] = pairs(Object.keys(layers), (name) => {
      const start = layers[name];
      const values = obs.map((s) => hits(s.slice(start, start + 8)));
      return { values, total: sum(values) };
    });
    const { calibration, original, fresh } = totals[plan];
    assert.equal(calibration.total, train(plan));
    totals[plan].combined = original.total + fresh.total;
  }
  const differences = (left, right) => {
    const x = byDomain(a, b, left);
    const y = byDomain(a, b, right);
    return pairs(["original", "fresh"], (name) => {
      const groups = { leftOnly: [], rightOnly: [], both: [], neither: [] };
      for (const d of domains) {
        for (let i = 0; i < 8; i++) {
          const pos = i + layers[name];
          const type = ["neither", "rightOnly", "leftOnly", "both"][2 * Number(x[d][pos]) + Number(y[d][pos])];
          groups[type].push(d + (i + 1));
        }
      }
      assert.equal(groups.leftOnly.length + groups.both.length, totals[left][name].total);
      assert.equal(groups.rightOnly.length + groups.both.length, totals[right][name].total);
      return groups;
    });
  };
  return {
    dispatch, ties: plans.filter((p) => train(p) === train(dispatch)), whole, perDomain, reverseTies,
    totals, wholeVsDispatch: differences(whole, dispatch), aVsB: differences("AAAA", "BBBB"),
  };
}

// Exploratory after the main comparison. Keep evaluation and participant
// answers frozen. Remove one past observation from both selectors each time.
export function sensitivity(a, b) {
  const groups = {};
  for (const domain of domains) {
    for (let i = 0; i < 8; i++) {
      const mask = (rows) => ({ ...rows, [domain]: rows[domain].map((s) => s.slice(0, i) + "0" + s.slice(i + 1)) });
      const { whole, dispatch, totals } = analyze(mask(a), mask(b));
      const key = whole + "/" + dispatch;
      const delta = totals[whole].fresh.total - totals[dispatch].fresh.total;
      groups[key] ??= { delta, omitted: [] };
      assert.equal(groups[key].delta, delta);
      groups[key].omitted.push(domain + (i + 1));
    }
  }
  assert.equal(sum(Object.values(groups).map((g) => g.omitted.length)), 32);
  return groups;
}
