import assert from "node:assert/strict";
import { isDeepStrictEqual as same } from "node:util";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { rev, oracle } from "../commons/bench.mjs";
import { apply, retrieve } from "../commons/library.mjs";
import { entries } from "../commons/store.json";
import { jobs, quiz, revision, index } from "./protocol.mjs";
import { prompts } from "./prompts.mjs";
import { evaluate } from "./suite-score.mjs";
import { examples } from "./examples.mjs";
import { actors, modes, scoreGap, scoreTeam, reportOf } from "./score.mjs";
import answers from "./answers.json";

const table = (keys,fn) => Object.fromEntries(keys.map(k => [k,fn(k)]));
const sum = fn => actors.reduce((n,key) => n+fn(key),0);
const hash = s => createHash("sha256").update(s).digest("hex");
assert.equal(rev,revision);
const frozen = {
  "design.md":"4443a0438e861b53d1079267fe086ca9fd8b9d6bd4696f5ab34d6c9f1a3fee7f",
  "protocol.mjs":"47c07f1d5d04db1caff95a731089586da616c7a09f057f91d56ce893821d5e4b",
  "suite.mjs":"9438b072aaad6d971abb6c4313caa79f943aea9d1210ad70e238a66e12982589",
  "suite-score.mjs":"7a4208d37f5973fd9f26490492ece4e19aee2165ee639623e6ec37d13af996df",
};
const originalDesign = execFileSync("git", [
  "--no-replace-objects", "show",
  "7c4e92fcffcc2708a2c314f3404f41a29094c92b:docs/research/agent-team/phase2/autonomy/design.md",
]);
assert.equal(hash(originalDesign), frozen["design.md"], "original design.md");
const localFiles = { ...frozen, "design.md": "b60845db98441c454f0e507d0941423e3e3b68cbea9452231a05d3d0546f6de1" };
for (const [path,digest] of Object.entries(localFiles)) {
  assert.equal(hash(await Bun.file(new URL(path,import.meta.url)).text()),digest,path);
}

// The project functions are the reference, not a participant or the retrieved cards.
// Also check whether executing the previous study's cards reproduces those functions.
const configs = retrieve(entries,{project:"Kavo",revision,allowed:[...index]},[...index],true);
const checks = [];
function actual(key,args) {
  const output = oracle[key](args);
  checks.push(same(apply(key,configs[key],args),output));
  return output;
}
const expected = quiz.map(([op,...args]) => actual(op,args));
const reference = reportOf(Object.values(jobs).map(group =>
  group.map(([op,args,candidate]) => same(actual(op,args),candidate) ? "0" : "1").join("")));
const gap = table(actors,key => scoreGap(answers.gap[key],expected));
const count = key => sum(who => gap[who][key]);
const totals = {
  flagged:count("flagged"), hit:count("hit"), wrong:sum(who => gap[who].wrong.length),
  correct:count("correct"),
  reviews:table(modes,mode => {
    const data = actors.map(who => gap[who].results[mode]);
    const total = f => data.reduce((n,result) => n + f(result),0);
    return {
      correct:total(r => r.correct), covered:total(r => r.covered.length),
      fixed:total(r => r.fixed.length), regressed:total(r => r.regressed.length),
      bytes:total(r => r.bytes),
    };
  }),
};
const team = table(["free","rule"],mode => {
  const peers = answers.team[mode];
  const samples = examples(peers.A.ticket,peers.B.ticket);
  for (const [key,pairs] of Object.entries(samples)) {
    for (const [args,output] of pairs) assert.deepEqual(oracle[key](args),output);
  }
  return {
    ...scoreTeam(peers,reference),
    sampleCounts:table(Object.keys(samples),key => samples[key].length),
  };
});

const amended = table(actors,who => {
  const first = answers.suite[who], second = first.second;
  const read = [...first.read,...second.read];
  assert.equal(new Set(read).size,read.length);
  assert(read.length<=2);
  return {...first,tests:second.tests.length ? second.tests : first.tests};
});
const suite = {initial:evaluate(answers.suite),revised:evaluate(amended)};
const tasks = ["gap","free","rule","suite"];
const sent = table(actors,who => table(tasks,mode => prompts(answers,who,mode)));
for (const who of actors) {
  const {reconsider,amend} = sent[who].suite;
  suite.revised.detail[who].promptBytes.push(Buffer.byteLength(reconsider),Buffer.byteLength(amend));
}
for (const m of ["free","rule"]) assert.equal(sent.A[m].finish,sent.B[m].finish);
const promptHash = table(actors,who => table(tasks,m =>
  hash(JSON.stringify(sent[who][m]))));
const result = {
  revision, frozen, promptHash, expected, gap, totals, reference, team, suite,
  executableCards:{matched:checks.filter(Boolean).length,total:checks.length},
};
if (process.argv.includes("--json")) {
  console.log(JSON.stringify(result,null,2));
} else {
  assert.deepEqual(result,await Bun.file(new URL("results.json",import.meta.url)).json());
  console.log("Verified autonomy study",revision);
  console.log("Initial correct",totals.correct,"of",actors.length*quiz.length);
  for (const mode of modes) console.log(mode,totals.reviews[mode]);
  for (const [name,data] of Object.entries(team)) {
    console.log(name,data.work.correct,"checks. Primary",data.success,"extension",data.extension.success);
  }
  for (const [name,data] of Object.entries(suite)) {
    console.log(name,data.unique,"unique tests,",data.invalid,"invalid,",data.detected,"faults detected");
  }
}
