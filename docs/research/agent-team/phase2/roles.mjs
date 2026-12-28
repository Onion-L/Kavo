import { matrix, past } from "./measure.mjs";
import { domains } from "./probes.mjs";

export const range = (n) => Array.from({ length: n }, (_, i) => i);
export const sum = (xs) => xs.reduce((a, b) => a + b, 0);
export const byDomain = (fn) => Object.fromEntries(domains.map((d) => [d, fn(d)]));
export const hit = (row, packet) => Number(packet.some((i) => row[i] === "1"));
const cover = (rows, packet) => sum(rows.map((row) => hit(row, packet)));
const choose = (xs, n) =>
  n === 0 ? [[]] : xs.flatMap((x, i) => choose(xs.slice(i + 1), n - 1).map((tail) => [x, ...tail]));
export const members = range(3);
const all = range(12);
export const privatePacks = members.map((w) => all.slice(w * 4, w * 4 + 4));
const candidates = choose(all, 4);
const best = (rows, options) => {
  const scores = options.map((p) => cover(rows, p));
  const max = Math.max(...scores);
  return options.filter((_, i) => scores[i] === max);
};
export const cal = byDomain((d) => matrix[d].slice(0, 8));
export const test = byDomain((d) => matrix[d].slice(8));
export const owner = byDomain((d) => best(cal[d], privatePacks)[0]);
export const shared = byDomain((d) => best(cal[d], candidates)[0]);
export const skills = (rows) => byDomain((d) => privatePacks.map((p) => cover(rows[d], p)));
const fmt = (p) => p.map((i) => i + 1);
const summary = (d, p) => ({
  probes: fmt(p),
  train: cover(cal[d], p),
  evaluation: cover(test[d], p),
  past: Object.entries(past)
    .filter(([k]) => k.startsWith(d))
    .map(([, row]) => hit(row, p)),
});
function ties(d) {
  const optimal = best(cal[d], candidates);
  const hist = {};
  for (const p of optimal) {
    const n = cover(test[d], p);
    hist[n] = (hist[n] ?? 0) + 1;
  }
  return { optimal: optimal.length, hist, randomTotal: sum(candidates.map((p) => cover(test[d], p))) };
}
function removal(d) {
  return members.map((w) => {
    const available = privatePacks.filter((_, i) => i !== w);
    const incumbent = available.includes(owner[d]);
    const substitute = best(cal[d], available)[0];
    return {
      frozen: incumbent ? cover(test[d], owner[d]) : 0,
      reassign: cover(test[d], substitute),
      copy: cover(test[d], owner[d]),
      remix: cover(test[d], shared[d]),
    };
  });
}
// A full independent audit becomes visible only after each decision.
// Reverse and rotated orders are sensitivity checks, not new samples.
function online(d, order, options) {
  const seen = cal[d].slice();
  let prev,
    changes = 0,
    detected = 0;
  const trace = [];
  for (const i of order) {
    const p = best(seen, options)[0];
    if (prev && p !== prev) changes++;
    prev = p;
    const result = hit(test[d][i], p);
    trace.push({ variant: i + 1, probes: fmt(p), result });
    detected += result;
    seen.push(test[d][i]);
  }
  return { detected, changes, trace };
}
const orders = [range(8), range(8).reverse()].flatMap((xs) =>
  xs.map((_, i) => xs.slice(i).concat(xs.slice(0, i))),
);
export function roles() {
  const updated = (options) => orders.map((order) => byDomain((d) => online(d, order, options)));
  const sequential = updated(privatePacks);
  const rebuilt = updated(candidates);
  const totals = (runs) => runs.map((run) => sum(domains.map((d) => run[d].detected)));
  return {
    train: skills(cal),
    evaluation: skills(test),
    owner: byDomain((d) => summary(d, owner[d])),
    shared: byDomain((d) => summary(d, shared[d])),
    all: byDomain((d) => summary(d, all)),
    candidates: candidates.length,
    splits: splitStudy(),
    ties: byDomain(ties),
    removal: byDomain(removal),
    online: {
      owners: totals(sequential),
      shared: totals(rebuilt),
      firstOwner: sequential[0],
      firstShared: rebuilt[0],
    },
  };
}
if (import.meta.main) {
  const r = roles();
  console.log({ ...r, online: { owners: r.online.owners, shared: r.online.shared } });
}

// Exhaustive split sensitivity. The same eight row positions calibrate all four domains.
// A bit in a packet mask says only whether that variant is detected by any of its four probes.
function splitStudy() {
  const bits = new Uint8Array(1 << 16);
  for (let i = 1; i < bits.length; i++) bits[i] = bits[i >> 1] + (i & 1);
  const masks = (pool) =>
    byDomain((d) => pool.map((p) => sum(matrix[d].map((row, i) => hit(row, p) << i))));
  const byMember = masks(privatePacks),
    mixed = masks(candidates);
  const counts = { n: 0, owner: 0, mixed: 0, single: 0, win: 0, loss: 0, tie: 0 };
  const bestIndex = (pool, select) => {
    let best = 0;
    for (let i = 1; i < pool.length; i++) if (select(pool[i]) > select(pool[best])) best = i;
    return best;
  };
  for (let mask = 0; mask < bits.length; mask++) {
    if (bits[mask] !== 8) continue;
    const train = (x) => bits[x & mask],
      evaluate = (x) => bits[x & ~mask];
    const score = (table) => sum(domains.map((d) => evaluate(table[d][bestIndex(table[d], train)])));
    const chosen = bestIndex(members, (w) => sum(domains.map((d) => train(byMember[d][w]))));
    const owner = score(byMember),
      mix = score(mixed);
    counts.n++;
    counts.owner += owner;
    counts.mixed += mix;
    counts.single += sum(domains.map((d) => evaluate(byMember[d][chosen])));
    counts[mix > owner ? "win" : mix < owner ? "loss" : "tie"]++;
  }
  return counts;
}
