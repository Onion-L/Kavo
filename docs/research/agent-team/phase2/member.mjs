import { versions, probe } from "./engine.mjs";
import { domains } from "./probes.mjs";

function sync(board, slot) {
  if (Atomics.add(board, slot, 1) === 2) Atomics.notify(board, slot);
  for (;;) {
    const n = Atomics.load(board, slot);
    if (n === 3) return;
    if (Atomics.wait(board, slot, n, 15000) === "timed-out") throw Error("barrier timeout");
  }
}
self.onmessage = ({ data: { id, trials, shared, packets } }) => {
  if (packets) {
    // New worker, no calibration table or previous results. Probe code is preinstalled.
    const output = {};
    for (const [name, byDomain] of Object.entries(packets)) {
      output[name] = {};
      for (const d of domains) {
        const run = (mod) => byDomain[d].map((i) => Number(probe(d, mod, i))).join("");
        output[name][d] = versions[d].slice(8).map(run);
      }
    }
    self.postMessage(output);
    return;
  }
  const board = new Int32Array(shared);
  const run = (d, v) => {
    let found = 0;
    for (let i = 4 * id; i < 4 * id + 4; i++) if (probe(d, versions[d][v], i)) found = 1;
    return found;
  };
  const scores = Object.fromEntries(
    domains.map((d) => [d, Array.from({ length: 8 }, (_, i) => run(d, i)).reduce((a, b) => a + b)]),
  );
  const records = [];
  for (const [t, { jobs, order }] of trials.entries()) {
    const base = t * 24;
    let chosen = -1,
      claims = 0;
    for (let round = 0; round < 3; round++) {
      const start = base + round * 5;
      if (chosen === -1) {
        const free = [0, 1, 2].filter((j) => Atomics.load(board, base + 15 + j) === 0);
        free.sort((a, b) => scores[jobs[b]] - scores[jobs[a]]);
        const gap = scores[jobs[free[0]]] - (free.length > 1 ? scores[jobs[free[1]]] : 0);
        Atomics.store(board, start + id, 1 + free[0] + 4 * gap);
        claims++;
      }
      sync(board, start + 3);
      if (chosen === -1) {
        const bid = (w) => Atomics.load(board, start + w);
        const j = (bid(id) - 1) % 4;
        const contenders = order.filter((w) => bid(w) > 0 && (bid(w) - 1) % 4 === j);
        const first = contenders.reduce((a, b) => (bid(a) >= bid(b) ? a : b));
        if (first === id) {
          if (Atomics.compareExchange(board, base + 15 + j, 0, id + 1) !== 0) throw Error("duplicate");
          chosen = j;
        }
      }
      sync(board, start + 4);
    }
    if (chosen === -1) throw Error("unassigned");
    const d = jobs[chosen];
    const flags = Array.from({ length: 8 }, (_, i) => run(d, i + 8));
    // Separate contention probe. All three have observed a vacant slot before racing.
    const empty = Atomics.load(board, base + 18) === 0;
    sync(board, base + 19);
    const won = Atomics.compareExchange(board, base + 18, 0, id + 1) === 0;
    records.push({ chosen, claims, flags, empty, won });
  }
  self.postMessage(records);
};
