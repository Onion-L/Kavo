import assert from "node:assert/strict";
import { domains } from "./probes.mjs";
import { members, cal, test, skills, owner, privatePacks, hit, sum } from "./roles.mjs";

const orders = (xs, n) =>
  n === 0
    ? [[]]
    : xs.flatMap((x) =>
        orders(
          xs.filter((y) => y !== x),
          n - 1,
        ).map((t) => [x, ...t]),
      );
export const tasks = orders(domains, 3);
export const turns = orders(members, 3);
const records = skills(cal);
const observed = skills(test);
const assignments = turns.map((p) => p.slice());
const methods = ["queue", "once", "pull", "central", "localRepair", "hybrid", "copied", "copiedC"];

export function schedule(method, jobs, order, values) {
  const score = (worker, j) => values[jobs[j]][worker];
  const choose = (worker, free) => free.reduce((a, b) => (score(worker, b) > score(worker, a) ? b : a));
  const first = order.map((w) => choose(w, members));
  const conflict = new Set(first).size < 3;
  const central = method === "central" || (method === "hybrid" && conflict);
  let claims = 0,
    rounds = 1;
  const total = (p) => sum(p.map((w, j) => score(w, j)));
  if (central) {
    // Same tie precedence as the queue, relative to that trial's arrival order.
    const permutations = assignments.map((p) => p.map((i) => order[i]));
    const plan = permutations.reduce((a, b) => (total(b) > total(a) ? b : a));
    return {
      plan,
      conflict,
      central,
      claims: method === "hybrid" ? 3 : 0,
      rounds: method === "hybrid" ? 2 : 1,
    };
  }
  if (["queue", "copied", "copiedC"].includes(method))
    return { plan: order, conflict, central, claims: 0, rounds };
  const plan = [-1, -1, -1];
  let waiting = order;
  for (let step = 0; step < 3 && waiting.length; step++) {
    const free = members.filter((j) => plan[j] === -1);
    const bids = waiting.map((w) => {
      const j = choose(w, free);
      const alt = free.filter((k) => k !== j);
      const loss = score(w, j) - (alt.length ? score(w, choose(w, alt)) : 0);
      return { w, j, loss };
    });
    claims += bids.length;
    if (method === "localRepair") bids.sort((a, b) => b.loss - a.loss);
    for (const { w, j } of bids) if (plan[j] === -1) plan[j] = w;
    waiting = waiting.filter((w) => !plan.includes(w));
    rounds = step + 1;
    if (method === "once") break;
  }
  return { plan, conflict, central, claims, rounds };
}
export function organization() {
  const results = {};
  const example = [];
  for (const method of methods) {
    const r = {
      events: 0,
      firstConflict: 0,
      central: 0,
      claims: 0,
      rounds: 0,
      assigned: 0,
      train: 0,
      evaluation: 0,
      byDomain: { H: 0, M: 0, Q: 0, L: 0 },
      urgentMiss: 0,
      min: 24,
      max: 0,
    };
    for (const jobs of tasks)
      for (const order of turns) {
        const plan = schedule(method, jobs, order, records);
        const used = plan.plan.filter((w) => w !== -1);
        assert.equal(used.length, new Set(used).size);
        if (method !== "once") assert.equal(used.length, 3);
        r.events++;
        r.firstConflict += Number(plan.conflict);
        r.central += Number(plan.central);
        r.assigned += used.length;
        r.claims += plan.claims;
        r.rounds += plan.rounds;
        let count = 0;
        jobs.forEach((d, j) => {
          const w = plan.plan[j];
          if (w === -1) {
            if (d === "H") r.urgentMiss++;
            return;
          }
          const p =
            method === "copied" ? owner[d] : method === "copiedC" ? privatePacks[2] : privatePacks[w];
          const n = sum(test[d].map((row) => hit(row, p)));
          if (!method.startsWith("copied")) assert.equal(n, observed[d][w]);
          if (d === "H" && !hit(test.H[0], p)) r.urgentMiss++;
          count += n;
          r.byDomain[d] += n;
          r.train += sum(cal[d].map((row) => hit(row, p)));
        });
        r.evaluation += count;
        r.min = Math.min(count, r.min);
        r.max = Math.max(count, r.max);
        if (jobs.join("") === "HMQ" && order.join("") === "012") example.push({ method, ...plan, count });
      }
    results[method] = r;
  }
  // One missing skill report, and a check over small artificial score tables.
  const missing = { n: 0, worse: 0, equal: 0, better: 0, trainLoss: 0 };
  for (const jobs of tasks)
    for (const order of turns) {
      for (const d of jobs)
        for (const w of members) {
          if (!records[d][w]) continue;
          const values = { ...records, [d]: records[d].map((v, i) => (i === w ? 0 : v)) };
          const local = schedule("localRepair", jobs, order, values).plan;
          const central = schedule("central", jobs, order, values).plan;
          const gain = (table) => sum(jobs.map((key, j) => table[key][local[j]] - table[key][central[j]]));
          missing.n++;
          if (gain(values) < 0) missing.trainLoss++;
          const diff = gain(observed);
          missing[diff === 0 ? "equal" : diff > 0 ? "better" : "worse"]++;
        }
    }
  const artificial = { n: 0, loss: 0, maxGap: 0 };
  for (let k = 0; k < 3 ** 9; k++) {
    const jobs = domains.slice(0, 3);
    const values = Object.fromEntries(
      jobs.map((d, j) => [d, members.map((w) => Math.floor(k / 3 ** (w * 3 + j)) % 3)]),
    );
    const solve = (m) => schedule(m, jobs, members, values).plan;
    const local = solve("localRepair"),
      central = solve("central");
    const gap = sum(jobs.map((d, j) => values[d][central[j]] - values[d][local[j]]));
    artificial.n++;
    if (gap > 0) {
      artificial.loss++;
      if (gap > artificial.maxGap) Object.assign(artificial, { maxGap: gap, values, local, central });
    }
  }
  return { results, example, missing, artificial };
}
if (import.meta.main) console.log(JSON.stringify(organization()));
