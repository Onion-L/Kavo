// From the project root with the pinned Git history:
// bun docs/research/agent-team/phase2/run.mjs [--json]
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { BASE, domains } from "./probes.mjs";
import { matrix, past } from "./measure.mjs";
import { roles, sum, byDomain, skills, cal, test, members } from "./roles.mjs";
import { organization } from "./organize.mjs";
import { allocation } from "./allocation.mjs";
import { existing } from "./existing.mjs";
import { live, transfer } from "./live.mjs";

const design = roles();
const split = design.splits;
assert.equal(split.n, 12870);
assert.equal(split.loss + split.win + split.tie, split.n);
const coordination = organization();
const resources = allocation();
const baseline = await existing();
const receipt = await transfer();
const actual = await live();
const totals = (rows) => members.map((w) => sum(domains.map((d) => skills(rows)[d][w])));
const privateTotals = { cal: totals(cal), evaluation: totals(test) };
const x = coordination.results.localRepair;
assert.equal(actual.hits, x.evaluation);
assert.equal(actual.claims, x.claims);
assert.equal(actual.starts, x.assigned);
assert.equal(actual.probes, actual.starts * 8 * 4);
assert.equal(actual.atomicWinners, actual.windows);
assert.equal(actual.emptyReads, 3 * actual.windows);
for (const name of ["owner", "remix"]) {
  const results = name === "owner" ? design.owner : design.shared;
  assert.deepEqual(
    receipt[name],
    byDomain((d) => results[d].evaluation),
  );
}
for (const d of domains) {
  assert(matrix[d].every((row) => /^[01]{12}$/.test(row)));
  assert(design.shared[d].train >= design.owner[d].train);
  assert.equal(sum(Object.values(design.ties[d].hist)), design.ties[d].optimal);
}
for (const r of Object.values(resources.main))
  assert.equal(r.complete + r.idle, 4 * resources.perWindow.length);
for (const r of resources.silent) {
  assert.equal(r.local + r.unusedPrivate, 15 * r.quota);
  assert.equal(r.carried.local + r.carried.unspent, 15 * r.quota);
}
const output = {
  base: BASE,
  matrix,
  past,
  baseline,
  privateTotals,
  design,
  receipt,
  coordination,
  actual,
  resources,
};
if (process.argv.includes("--json")) {
  console.log(JSON.stringify(output, null, 2));
} else {
  const saved = JSON.parse(readFileSync(new URL("./results.json", import.meta.url), "utf8"));
  assert.deepEqual(output, saved);
  console.log("Verified", BASE, privateTotals, actual);
  console.log(
    "Completed requests",
    Object.fromEntries(resources.policies.map((p) => [p, resources.main[p].served])),
  );
}
