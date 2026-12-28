import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { domains } from "../probes.mjs";
import { analyze, pairs } from "./compare.mjs";
import { score } from "./observe.mjs";
import { prompt } from "./revise.mjs";
import sample from "./astra.json";

const blank = "0".repeat(8);
const all = "1".repeat(8);
const fixture = (training, holdout) => pairs(domains, (_, i) =>
  Array(4).fill((training[i] ? all : blank) + blank + (holdout[i] ? all : blank)));
const zeros = [0, 0, 0, 0];
const ones = [1, 1, 1, 1];
const tie = analyze(fixture(zeros, zeros), fixture(zeros, ones));
assert.equal(tie.ties.length, 6);
assert.equal(tie.dispatch, "AABB");
assert.equal(tie.whole, "AAAA");
assert.equal(tie.perDomain, "AAAA");
assert.equal(tie.totals["++++"].fresh.total, 32);
assert.equal(tie.wholeVsDispatch.fresh.rightOnly.length, 16);
assert.equal(tie.wholeVsDispatch.fresh.neither.length, 16);
const left = [0, 1, 0, 1], right = [1, 0, 1, 0];
for (const [x, y] of [[left, right], [right, left], [ones, ones]]) {
  const test = analyze(fixture(left, x), fixture(right, y));
  assert.equal(test.dispatch, "BABA");
  assert.equal(test.perDomain, "BABA");
  assert.equal(test.whole, "AAAA");
  assert.equal(test.totals.BABA.calibration.total, 32);
}
const ca = score(sample, true);
const full = score(sample);
for (const d of domains) assert.deepEqual(ca[d], full[d].map((s) => s.slice(0, 8)));
const own = await prompt("astra", "solo");
const data = JSON.parse(own.split("Your draft: ")[1]);
assert(isDeepStrictEqual(data, { packet: sample, calibration: ca }));
for (const invalid of [
  { ...sample, L: sample.L.slice(1) },
  { ...sample, L: Array(4).fill(sample.L[0]) },
  { ...sample, H: [[["{7001}", []]], ...sample.H.slice(1)] },
  { ...sample, Q: [["eval", "noop"], ...sample.Q.slice(1)] },
]) assert.throws(() => score(invalid));
console.log("Verified tie-breaks, held-out isolation, deduplication, feedback and input limits");
