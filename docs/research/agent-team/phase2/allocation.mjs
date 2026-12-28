import assert from "node:assert/strict";
import { BASE, domains, files } from "./probes.mjs";
import { git, versions, probe } from "./engine.mjs";
import { cal, test, owner, byDomain, range, sum, hit, privatePacks } from "./roles.mjs";
import { turns } from "./organize.mjs";

const adjacent = {
  H: "history.ts",
  M: "daily/Composer.tsx",
  Q: "Conversation.tsx",
  L: "daily/ModelPicker.tsx",
};
const history = git(
  "log",
  "--format=:%H",
  "--first-parent",
  "--reverse",
  "--name-only",
  "--diff-merges=first-parent",
  "--no-renames",
  "--no-notes",
  "--no-decorate",
  "--no-show-signature",
  BASE,
  "--",
)
  .trim()
  .split(/^:/m)
  .slice(1)
  .map((s) => new Set(s.trim().split("\n").slice(1)));
// Use commit order and file presence only. No request, bug or severity labels come from Git.
const queues = (direct = false) =>
  history.map((paths, i) =>
    domains
      .filter((d) =>
        (direct ? [files[d]] : [files[d], adjacent[d]]).some((f) => paths.has("components/workspace/" + f)),
      )
      .map((d) => ({ d, i })),
  );
const blank = () => byDomain(() => 0);
const total = (x) => sum(Object.values(x));
function grant(traffic, policy, capacity, blocked, offset = 0) {
  const asked = blank(),
    served = blank(),
    lost = blank();
  const zero = blank(),
    longest = blank();
  let idle = 0;
  for (let t = -offset; t < traffic.length; t += 10) {
    const q = traffic.slice(Math.max(0, t), t + 10).flat();
    for (const { d } of q) asked[d]++;
    const before = { ...served };
    for (let i = 0; i < capacity; i++) {
      if (!q.length) {
        idle++;
        continue;
      }
      const priority = ({ d }) => {
        if (policy === "fifo") return 0;
        if (policy === "volume") return -asked[d];
        const ratio = served[d] / asked[d];
        if (policy === "urgent" && d === blocked) return -1;
        if (policy === "floor" && d === blocked && served[d] === before[d]) return -1;
        return ratio;
      };
      const pick = q.reduce((a, b) => (priority(b) < priority(a) ? b : a));
      served[pick.d]++;
      q.splice(q.indexOf(pick), 1);
    }
    for (const { d } of q) lost[d]++;
    for (const d of domains) {
      if (served[d] !== before[d]) zero[d] = 0;
      else if (q.some((x) => x.d === d)) zero[d]++;
      longest[d] = Math.max(longest[d], zero[d]);
    }
  }
  for (const d of domains) assert.equal(asked[d], served[d] + lost[d]);
  const coverage = domains.filter((d) => asked[d] > 0).map((d) => served[d] / asked[d]);
  const found8 = sum(domains.map((d) => served[d] * sum(test[d].map((row) => hit(row, owner[d])))));
  return {
    asked,
    served,
    lost,
    idle,
    longest,
    complete: total(served),
    minPct: Math.round(1000 * Math.min(...coverage)) / 10,
    found8,
  };
}
const policies = ["fifo", "volume", "ratio", "urgent", "floor"];
const compare = (traffic, slots, d, off = 0) =>
  Object.fromEntries(policies.map((p) => [p, grant(traffic, p, slots, d, off)]));
const service = (r, d) => [r.served[d], r.complete, r.minPct, r.found8];
function sorted(rows) {
  const n = (i) => rows.reduce((a, r) => a + Number(r[i]), 0);
  return range(12).sort((a, b) => n(b) - n(a));
}
function investment(traffic) {
  const count = byDomain((d) => traffic.flat().filter((x) => x.d === d).length);
  const fixed = turns.map((t) => t.flatMap((w) => privatePacks[w]));
  const calls = (d, order) =>
    sum(
      versions[d].slice(8).map((mod, v) => {
        const i = order.findIndex((j) => probe(d, mod, j));
        assert.equal(
          i,
          order.findIndex((j) => test[d][v][j] === "1"),
        );
        return i < 0 ? 12 : i + 1;
      }),
    );
  const data = byDomain((d) => {
    const rank = sorted(cal[d]);
    const cost = calls(d, rank);
    const base = fixed.map((order) => calls(d, order));
    const expectedSaved = (sum(base) / 6 - cost) / 8;
    return {
      opportunities: count[d],
      order: rank.map((i) => i + 1),
      base,
      cost,
      gain48: sum(base) - 6 * cost,
      breakEven: expectedSaved > 0 ? Math.ceil(96 / expectedSaved) : null,
    };
  });
  const perRound48 = sum(domains.map((d) => data[d].gain48 * count[d]));
  const caps = domains.map((d) => Math.max(0, data[d].gain48) * count[d]);
  return { data, perRound48, upperIfSelective48: sum(caps) };
}
// Never supply private arrivals to the allocator. Local fills are scored offline.
function silent(traffic, d, quota) {
  const visible = traffic.map((items) => items.filter((x) => x.d !== d));
  const publicPart = grant(visible, "ratio", 4 - quota, d);
  const local = traffic.map((items) => items.filter((x) => x.d === d));
  const privatePart = grant(local, "fifo", quota, d);
  // For a fungible budget, also try allowing previously reserved units to roll over.
  // This is infeasible for perishable capacity, e.g. a human reviewer's time.
  let bank = 0,
    used = 0,
    peak = 0;
  for (let t = 0; t < local.length; t += 10) {
    bank += quota;
    const take = Math.min(bank, local.slice(t, t + 10).flat().length);
    peak = Math.max(peak, take + 4 - quota);
    bank -= take;
    used += take;
  }
  return {
    quota,
    local: privatePart.complete,
    unusedPrivate: privatePart.idle,
    carried: { local: used, availablePeak: peak, unspent: bank, complete: publicPart.complete + used },
    others: publicPart.served,
    complete: publicPart.complete + privatePart.complete,
  };
}
export function allocation() {
  const traffic = queues();
  const main = compare(traffic, 4, "H");
  const perWindow = range(Math.ceil(history.length / 10)).map((i) =>
    traffic
      .slice(i * 10, i * 10 + 10)
      .flat()
      .map((x) => x.d)
      .join(""),
  );
  const shifts = range(10).map((i) => {
    const run = compare(traffic, 4, "H", i);
    return policies.map((p) => service(run[p], "H"));
  });
  const alternate = byDomain((d) => {
    const run = compare(traffic, 4, d);
    return policies.map((p) => service(run[p], d));
  });
  const pressure = [2, 4, 6, 8].map((cap) => {
    const run = compare(traffic, cap, "H");
    return { cap, stats: policies.map((p) => service(run[p], "H")) };
  });
  const direct = compare(queues(true), 4, "H");
  return {
    commits: history.length,
    perWindow,
    main,
    policies,
    pressure,
    shifts,
    alternate,
    direct: policies.map((p) => service(direct[p], "H")),
    directAsked: direct.fifo.asked,
    silent: range(5).map((q) => silent(traffic, "H", q)),
    investment: investment(traffic),
  };
}
if (import.meta.main) console.log(JSON.stringify(allocation()));
