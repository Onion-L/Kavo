import assert from "node:assert/strict";
import { probes, domains, historical } from "./probes.mjs";
import { probe, versions, older } from "./engine.mjs";
export const matrix = {},
  past = {};
for (const d of domains) {
  const observe = (mod) => probes[d].map((_, i) => Number(probe(d, mod, i))).join("");
  matrix[d] = versions[d].map(observe);
  assert.equal(matrix[d].length, 16);
}
for (const [d, rev] of historical) {
  const mod = await older(rev, d);
  const unavailable = (i) => (d === "Q" && i === 11) || (d === "L" && ![3, 7, 11].includes(i));
  past[d + "-" + rev.slice(0, 7)] = probes[d]
    .map((_, i) => (unavailable(i) ? "-" : Number(probe(d, mod, i))))
    .join("");
}
if (import.meta.main) console.log(JSON.stringify({ matrix, past }, null, 2));
