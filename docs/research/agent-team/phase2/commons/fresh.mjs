// Exploratory delayed handoff. Three generated cases per incoming API.
// Index is derived from the frozen revision, with no resampling.
import assert from "node:assert/strict";
import { rev, keys, work, meaning, jobs, evidence, verify } from "./bench.mjs";
import { stream } from "./replay.mjs";
import { retrieve } from "./library.mjs";
import { entries } from "./store.json";
import { scope } from "./packet.mjs";

export function fresh(actor, mode) {
  const ops = [...work[actor==="kimi"?"astra":"kimi"]];
  const rows = Array.from({length:3},(_,cycle) => ops.map((k,j) => {
    const offset = 2 * (cycle*4+j);
    const n = 1 + cycle*32 + parseInt(rev.slice(offset,offset+2),16)%32;
    const row = stream(n)[keys.indexOf(k)];
    assert.equal(row[0],k);
    const seen = [...evidence[k],...verify[k]].map((args) => [k,...args]).concat(jobs[actor].flat());
    assert(!seen.some((item) => JSON.stringify(item)===JSON.stringify(row)));
    return row;
  })).flat();
  assert(["none","demand"].includes(mode));
  const material = mode==="none" ? "" : "\nCompatibility settings: "+JSON.stringify(retrieve(entries,scope,ops));
  const prompt = [
    "Offline compatibility check. Predict the existing app's actual outputs. No tools, files, web, or explanations. If uncertain give your best guess. Answer immediately with a single compact JSON array of 12 answers in row order, one per input. Use JSON null/booleans/numbers/strings/nested arrays as appropriate. ASCII or space = one unit. Each Han character has 3 UTF-8 bytes.",
    ...ops.map((k) => meaning[k]),
    "Inputs: " + JSON.stringify(rows),
  ].join("\n") + material;
  return {rows,prompt};
}
if (import.meta.main) console.log(fresh(process.argv[2],process.argv[3]).prompt);
