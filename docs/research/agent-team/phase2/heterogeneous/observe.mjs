import assert from "node:assert/strict";
import { isDeepStrictEqual as same } from "node:util";
import { git, load, older, reference, versions } from "../engine.mjs";
import { changes, domains, files, historical, probes } from "../probes.mjs";
import { extra, revision } from "./holdout.mjs";

const origin = { c: "codex", a: "claude", o: "opencode" };
const state = { ok: "completed", fail: "failed", unsent: "notSent", running: "running" };
const str = (s) => typeof s === "string" && s.length <= 90;
const num = (n) => Number.isInteger(n) && n >= 0 && n <= 70000;
const bool = (b) => typeof b === "boolean";
function expand(s) {
  assert(str(s));
  return s.replace(/\{(\d+)\}/g, (_, n) => {
    assert(+n >= 1 && +n <= 6000);
    return "x".repeat(+n);
  });
}
function handoff(m, rows) {
  assert(rows.length >= 1 && rows.length <= 6);
  const hiddenReplies = new Set();
  const turns = rows.map((row) => {
    assert(Array.isArray(row) && row.length <= 5);
    const [user, list, from = "c", status = "ok", to = ""] = row;
    assert(Array.isArray(list) && list.length <= 5);
    assert(Object.hasOwn(origin, from) && Object.hasOwn(state, status));
    assert(to === "" || Object.hasOwn(origin, to));
    const items = list.map((s) => {
      const text = expand(s);
      const item = { kind: text.startsWith("#") ? "tools" : "reply", text };
      if (text.startsWith("!")) hiddenReplies.add(item);
      return item;
    });
    const handoff = to ? { target: origin[to], context: "approved fragment" } : undefined;
    return { items, status: state[status], consumed: { harness: origin[from], text: expand(user), handoff } };
  });
  return m.contextFor({ turns, hiddenReplies }, "opencode");
}
const bytes = (n) => "界".repeat(Math.floor(n / 3)) + "x".repeat(n % 3);
function hints(o) {
  return o && typeof o === "object" && !Array.isArray(o) &&
    Object.entries(o).every(([k, v]) =>
      (["start", "end"].includes(k) && num(v)) || (["prefix", "suffix"].includes(k) && str(v)));
}
const actions = {
  M: {
    at: [[str, str], [str, str, num, num], (m, a, b, start, end) =>
      m.mention(a, b, start === undefined ? undefined : { start, end })],
    skills: [[str], (m, s) => m.skillMentions(s, [{ name: "qa" }, { name: "qa-2" }])],
  },
  Q: {
    pick: [[str, bool, num, num], (m, text, dragging, width, height) =>
      m.selectionQuote({ text, dragging, pageBounds: { size: { width, height } } }, 12)],
    preview: [[str], (m, s) => m.quotePreview(s)],
    format: [[str, str], (m, text, comment) => m.formatQuotes([{ text, comment }])],
    locate: [[str, str, hints], (m, s, text, hint) => m.locateQuoteRange(s, { text, ...hint })],
    context: [[str, num, num, num], (m, s, start, end, w) => m.quoteContext(s, { start, end }, w)],
    limit: [[num, num], (m, n, length) => m.quoteError(n, bytes(length))],
    comment: [[num, bool], (m, n, pad) => m.commentTooLong(pad ? "  " + bytes(n) + "  " : bytes(n))],
  },
  L: {
    name: [[str], [str, str], (m, ...args) => m.shortModelLabel(...args)],
    effort: [[str], (m, id) => m.effortLabel(id)],
  },
};

// Model output is data only. No model-supplied code or paths.
function observe(d, m, input) {
  assert(Array.isArray(input));
  if (d === "H") return handoff(m, input);
  const [op, ...args] = input;
  assert(str(op) && Object.hasOwn(actions[d], op));
  const def = actions[d][op];
  assert(def.slice(0, -1).some((types) =>
    types.length === args.length && types.every((test, i) => test(args[i]))), JSON.stringify(input));
  return def.at(-1)(m, ...args);
}

const bench = {}, references = {};
export const legacy = {};
for (const d of domains) {
  const src = git("show", revision + ":components/workspace/" + files[d]);
  const clean = await load(src);
  references[d] = clean;
  const control = await load(src + "\n// control");
  const variants = await Promise.all([...changes[d], ...extra[d]].map(([before, after, occurrence]) => {
    assert.equal(src.split(before).length - 1, occurrence === 0 ? 2 : 1, before);
    return load(src.replace(before, () => after));
  }));
  assert.equal(variants.length, 24);
  legacy[d] = variants.map((mod) =>
    probes[d].map((run, i) => Number(!same(run(mod), reference[d][i]))).join(""));
  // Carry the 48 pre-existing probes across revisions and check the old 64
  // changes on both snapshots, including the exact returned values.
  for (const [i, run] of probes[d].entries()) {
    assert(same(run(clean), reference[d][i]));
    for (const [j, previous] of versions[d].entries()) {
      assert(same(run(variants[j]), run(previous)), d + " probe " + i + " change " + j);
    }
  }
  bench[d] = (input, calibration) => {
    const run = (m) => observe(d, m, input);
    const expected = run(clean);
    assert(same(expected, run(control)));
    return variants.slice(0, calibration ? 8 : 24).map((m) => Number(!same(expected, run(m)))).join("");
  };
  extra[d].forEach(([, , witness], i) => assert.equal(bench[d](witness, false)[16 + i], "1", d + (i + 1)));
}

// Independent descriptive check on the same historical snapshots as Phase 2.
// A missing entry point is not a detected difference.
const prior = await Promise.all(historical.map(async ([d, rev]) => [d, rev, await older(rev, d)]));
export function history(packet) {
  return Object.fromEntries(prior.map(([d, rev, mod]) => {
    const bits = packet[d].map((input) => {
      const op = input[0];
      if (d === "L" && op !== "effort") return "-";
      if (d === "Q" && ["limit", "comment", "context"].includes(op)) return "-";
      return Number(!same(observe(d, mod, input), observe(d, references[d], input)));
    }).join("");
    return [d + "-" + rev.slice(0, 7), bits];
  }));
}

export function scoreOne(domain, input) {
  assert(domains.includes(domain));
  return bench[domain](input, false);
}

export function score(packet, calibration = false) {
  assert.deepEqual(Object.keys(packet).sort(), [...domains].sort());
  return Object.fromEntries(domains.map((d) => {
    const rows = packet[d];
    assert.equal(rows.length, 4);
    assert.equal(new Set(rows.map((row) => JSON.stringify(row))).size, 4);
    return [d, rows.map((row) => bench[d](row, calibration))];
  }));
}
if (import.meta.main) {
  for (const file of process.argv.slice(2)) {
    const packet = await Bun.file(file).json();
    console.log(JSON.stringify({ packet, calibration: score(packet, true) }));
  }
  if (process.argv.length === 2) console.log("Verified 32 new witnesses");
}
