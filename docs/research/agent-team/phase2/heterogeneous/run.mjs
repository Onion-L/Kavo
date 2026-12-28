import assert from "node:assert/strict";
import { isDeepStrictEqual as same } from "node:util";
import { join } from "node:path";
import { domains } from "../probes.mjs";
import { history, legacy, score } from "./observe.mjs";
import { revision } from "./holdout.mjs";
import { analyze, members, pairs, layers, sensitivity, sum } from "./compare.mjs";
import { prompt } from "./revise.mjs";
import { transfer } from "./transfer.mjs";

const path = (file) => Bun.file(join(import.meta.dir, file));
const packets = {};

// Old hand-designed packets are a fixed, out-of-sample reference. They never
// enter either participant's menu or feedback.
const oldPackets = pairs(["A", "B", "C"], (_, i) =>
  pairs(Object.keys(layers), (split) => {
    const start = layers[split];
    return domains.map((d) => legacy[d].slice(start, start + 8)
      .filter((bits) => bits.slice(i * 4, i * 4 + 4).includes("1")).length);
  }));
assert.deepEqual(Object.values(oldPackets).map((x) => sum(x.original)), [15, 12, 24]);
const results = { revision, members, oldPackets, rounds: {} };
for (const mode of ["initial", "solo", "peer"]) {
  const rows = {};
  const past = {};
  const usage = {};
  for (const [id, name] of Object.entries(members)) {
    const suffix = mode === "initial" ? "" : "-" + mode;
    const packet = await path(name + suffix + ".json").json();
    rows[id] = score(packet);
    past[id] = history(packet);
    const message = mode === "initial" ? (await path("task.txt").text()).trimEnd() : await prompt(name, mode);
    usage[id] = { taskBytes: Buffer.byteLength(message), packetBytes: Buffer.byteLength(JSON.stringify(packet)) };
    if (mode === "initial") packets[id] = packet;
    else {
      const self = packets[id];
      const other = packets[id === "A" ? "B" : "A"];
      const overlap = { self: [], peerOnly: [], other: [] };
      for (const d of domains) {
        packet[d].forEach((item, i) => {
          const contains = (base) => base[d].some((v) => same(item, v));
          overlap[contains(self) ? "self" : contains(other) ? "peerOnly" : "other"].push(d + (i + 1));
        });
      }
      usage[id].overlap = overlap;
    }
  }
  results.rounds[mode] = { rows, usage, past, ...analyze(rows.A, rows.B) };
  if (mode === "initial") results.omitOne = sensitivity(rows.A, rows.B);
  if (process.argv.includes("--initial")) break;
}

const collect = process.argv.includes("--collect");
if (!collect) results.transfer = await transfer(packets, results.rounds.initial);
if (collect || process.argv.includes("--json") || process.argv.includes("--initial")) {
  console.log(JSON.stringify(results, null, 2));
} else {
  assert.deepEqual(results, await path("results.json").json());
  for (const [mode, run] of Object.entries(results.rounds)) {
    const fresh = (p) => run.totals[p].fresh.total;
    console.log(mode, "dispatch", run.dispatch, fresh(run.dispatch), "whole", run.whole, fresh(run.whole));
  }
  console.log("Verified all packets, scores, assignments and comparisons");
}
