import assert from "node:assert/strict";
import { isDeepStrictEqual as same } from "node:util";
import { keys, jobs, evidence, verify, rev } from "./bench.mjs";
import { contribute } from "./prompts.mjs";
import { packet } from "./packet.mjs";
import { follow, followPrompt } from "./followup.mjs";
import { checks } from "./checks.mjs";
import { direct, durability, truth } from "./replay.mjs";
import answers from "./answers.json";
import extra from "./followup-answers.json";
import { fresh } from "./fresh.mjs";
import freshAnswers from "./fresh-answers.json";
import db from "./store.json";

const actors = ["astra","kimi"];
const conditions = { main:["none","examples","demand","all"], late:["none","demand"] };
const sum = (a) => a.reduce((n,x) => n+x,0);
const object = (list,f) => Object.fromEntries(list.map((x) => [x,f(x)]));
const identify = (a,select) => a.flatMap((value,i) => select(value,i) ? [i+1] : []);
function evaluate(values,correct) {
  assert.equal(values.length,correct.length);
  const bits = values.map((value,i) => Number(same(value,correct[i])));
  const byWave = [];
  for (let i=0;i<bits.length;i+=6) byWave.push(sum(bits.slice(i,i+6)));
  return { score:sum(bits), byWave, missed:identify(bits,(hit) => !hit) };
}
const bytes = (s) => Buffer.byteLength(s);
const report = {
  revision:rev,checks:checks(),
  authors:object(actors,(actor) => ({inputBytes:bytes(contribute(actor)),
    accepted:db.entries.filter((card) => card.author===actor).map((card) => card.id[2])})),
  admission:object(keys,(k) => ({shown:evidence[k].length,extra:verify[k].length,
    unique:new Set([...evidence[k],...verify[k]].map((args) => JSON.stringify(args))).size})),
  trials:{}, followup:{},
};
for (const [phase,modes] of Object.entries(conditions)) {
  const trials = {};
  const queries = [];
  for (const actor of actors) {
    const expected = packet(actor,phase,"none").queries;
    queries.push(...expected);
    const correct = truth(expected);
    const seen = identify(expected,([k,...args]) => evidence[k].some((row) => same(row,args)));
    const base = answers[actor][phase].none;
    const results = object(modes,(condition) => {
      const input = packet(actor,phase,condition);
      assert.deepEqual(input.queries,expected);
      const reply = answers[actor][phase][condition];
      const fixed = identify(reply,(v,i) => !same(base[i],correct[i]) && same(v,correct[i]));
      const lost = identify(reply,(v,i) => same(base[i],correct[i]) && !same(v,correct[i]));
      return { ...evaluate(reply,correct), fixed,lost, materialBytes:bytes(input.material),
        taskBytes:bytes(input.prompt), replyBytes:bytes(JSON.stringify(reply)) };
    });
    trials[actor] = { correct,seen,results };
  }
  const combined = object(modes,(condition) => {
    const pair = actors.map((a) => trials[a].results[condition]);
    return { score:sum(pair.map((r) => r.score)), total:queries.length,
      byWave:pair[0].byWave.map((v,i) => v+pair[1].byWave[i]),
      fixed:sum(pair.map((r) => r.fixed.length)), lost:sum(pair.map((r) => r.lost.length)),
      materialBytes:sum(pair.map((r) => r.materialBytes)), taskBytes:sum(pair.map((r) => r.taskBytes)) };
  });
  report.trials[phase] = {trials,combined,worker:await direct(queries)};
}
const deltas = Object.values(report.trials).flatMap(({combined:c}) =>
  c.demand.byWave.map((v,i) => v-c.none.byWave[i]));
report.primary = { deltas, passed:deltas.every((v) => v>0) };
const {all,examples,demand} = report.trials.main.combined;
const upFront = sum(actors.map((a) => report.authors[a].inputBytes));
const saved = examples.taskBytes-demand.taskBytes;
report.cost = { snapshotInputBytes:upFront, savedVsExamples:saved, savedVsAll:all.taskBytes-demand.taskBytes,
  pairedRunsToCoverInput:saved>0?Math.ceil(upFront/saved):null };
const more = truth(follow);
report.followup = { correct:more, scores:object(actors,(a) => object(["map","formula"],(mode) =>
  ({...evaluate(extra[a][mode],more),taskBytes:bytes(followPrompt(mode))}))),worker:await direct(follow) };
report.extraStream = await durability();
report.fresh = {};
for (const actor of actors) {
  const { rows } = fresh(actor,"none");
  const correct = truth(rows);
  report.fresh[actor] = {
    rows,correct,worker:await direct(rows),
    scores:object(["none","demand"],(mode) => {
      const input = fresh(actor,mode);
      assert.deepEqual(input.rows,rows);
      return {...evaluate(freshAnswers[actor][mode],correct),taskBytes:bytes(input.prompt)};
    }),
  };
}
const late = report.trials.late.trials;
report.lateWithoutLookup = object(["none","demand"],(mode) => {
  const scopes = actors.map((actor) => {
    const t = late[actor];
    const kept = t.correct.map((_,i) => i+1).filter((i) => !t.seen.includes(i));
    return [kept.filter((i) => !t.results[mode].missed.includes(i)).length,kept.length];
  });
  return {score:sum(scopes.map(([n]) => n)),total:sum(scopes.map(([,n]) => n))};
});
assert.equal(Object.values(jobs).flat(2).length,48);
if (process.argv.includes("--json")) console.log(JSON.stringify(report,null,2));
else {
  assert.deepEqual(report,await Bun.file(new URL("results.json",import.meta.url)).json());
  console.log("Verified archive, participant scores, transfer and negative controls",report.primary);
}
