import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { BASE, files, domains, probes, changes } from "./probes.mjs";

export const git = (...args) =>
  execFileSync("git", ["--no-replace-objects", ...args], { encoding: "utf8" });
const read = (rev, d) => git("show", rev + ":components/workspace/" + files[d]);
const transpiler = new Bun.Transpiler({ loader: "ts" });
export async function load(src) {
  // Only pinned pure modules, fixed mutations and selected synchronous assertions are evaluated.
  const js = transpiler.transformSync(src);
  assert.equal(transpiler.scanImports(js).length, 0);
  const url = URL.createObjectURL(new Blob([js], { type: "text/javascript" }));
  try {
    return await import(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}
function edit(src, [before, after, occurrence]) {
  const n = src.split(before).length - 1;
  assert.equal(n, occurrence === undefined ? 1 : 2, "check mutation: " + before);
  assert(occurrence === 0 || occurrence === undefined);
  return src.replace(before, () => after);
}
export const reference = {},
  versions = {};
export function probe(d, mod, i) {
  return !isDeepStrictEqual(probes[d][i](mod), reference[d][i]);
}
for (const d of domains) {
  const src = read(BASE, d);
  const clean = await load(src);
  reference[d] = probes[d].map((run) => run(clean));
  versions[d] = await Promise.all(changes[d].map((pair) => load(edit(src, pair))));
  const control = await load(src + "\n// control");
  for (const mod of [clean, control]) {
    assert(probes[d].every((_, i) => !probe(d, mod, i)));
  }
}
export const older = (rev, d) => load(read(rev, d));
