import assert from "node:assert/strict";
import { expect } from "bun:test";
import { BASE } from "./probes.mjs";
import { git, load, older, versions } from "./engine.mjs";
import { owner, shared, privatePacks, test, hit } from "./roles.mjs";

// Extract only the named, synchronous, pure unit tests. Keep their original assertions.
const cases = [
  ["M", "DailyUI.test.tsx", "daily references: a middle insertion"],
  ["M", "DailyUI.test.tsx", "daily references: a doubled at sign"],
  ["Q", "Daily.test.tsx", "daily quote: selection events filter"],
];
async function fixture([d, path, name]) {
  const source = git("show", BASE + ":" + path);
  const prefix = 'test("' + name;
  assert.equal(source.split(prefix).length, 2);
  const i = source.indexOf(prefix),
    end = source.indexOf("\n});", i);
  assert(end > i);
  const bindings =
    d === "M" ? "mention" : "formatQuotes, locateQuoteRange, quoteContext, quotePreview, selectionQuote";
  const mod = await load(
    "export function run(test,expect,{" + bindings + "}) {\n" + source.slice(i, end + 4) + "\n}",
  );
  function fails(snapshot) {
    let seen = 0;
    try {
      mod.run(
        (title, fn) => {
          assert(title.startsWith(name));
          seen++;
          assert.equal(fn(), undefined);
        },
        expect,
        snapshot,
      );
    } catch (error) {
      assert.equal(seen, 1);
      const missingMatch =
        d === "M" && error instanceof TypeError && /(?:found|next)\.query/.test(error.message);
      if (!missingMatch && !String(error).includes("expect(")) throw error;
      return 1;
    }
    assert.equal(seen, 1);
    return 0;
  }
  assert.equal(fails(await older(BASE, d)), 0);
  return { d, name, flags: versions[d].map(fails).join("") };
}
export async function existing() {
  const results = [];
  for (const c of cases) results.push(await fixture(c));
  const flags = {};
  for (const d of ["M", "Q"]) {
    const originals = test[d].map((_, i) =>
      Number(results.some((r) => r.d === d && r.flags[8 + i] === "1")),
    );
    const union = (p) => test[d].map((row, i) => originals[i] || hit(row, p)).join("");
    flags[d] = {
      original: originals.join(""),
      withOwner: union(owner[d]),
      withShared: union(shared[d]),
      withC: union(privatePacks[2]),
    };
  }
  return { results, flags };
}
if (import.meta.main) console.log(await existing());
