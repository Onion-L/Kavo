import assert from "node:assert/strict";
import { isDeepStrictEqual as same } from "node:util";
import { cards, choose, index, jobs, quiz } from "./protocol.mjs";

export const actors = ["A","B"];
export const modes = ["none","pull","push","all"];
const ids = Object.keys(jobs).map(Number);
const rows = quiz.map((_,i) => i+1);
const table = (keys,fn) => Object.fromEntries(keys.map(k => [k,fn(k)]));
const ratio = (n,d) => d ? n/d : null;
const topic = row => index.indexOf(quiz[row-1][0])+1;
const validList = (list,max,limit) => {
  assert(Array.isArray(list) && list.length <= limit && new Set(list).size === list.length);
  assert(list.every(n => Number.isInteger(n) && n>0 && n<=max));
};
const difference = (left,right) => left.filter(n => !right.includes(n));

export function scoreGap(record,truth) {
  const {first} = record;
  const {unsure,read} = first;
  validList(unsure,rows.length,rows.length);
  validList(read,index.length,3);
  function errors(values) {
    assert(Array.isArray(values) && values.length === rows.length);
    return rows.filter(n => !same(values[n-1],truth[n-1]));
  }
  const wrong = errors(first.draft);
  const missed = difference(wrong,unsure);
  const hit = wrong.length-missed.length;
  const covers = selected => wrong.filter(n => selected.includes(topic(n)));
  // Diagnostic only. Never used as a retrieval strategy in the model experiment.
  const hindsight = choose("all",first).map(id => covers([id]).length)
    .sort((a,b) => b-a).slice(0,read.length).reduce((a,b) => a+b,0);
  const results = table(modes,mode => {
    const selected = [...choose(mode,first)].sort((a,b) => a-b);
    const errorsAfter = errors(record[mode]);
    const covered = covers(selected);
    return {
      selected, bytes:Buffer.byteLength(cards(selected)), covered,
      fixed:difference(wrong,errorsAfter), regressed:difference(errorsAfter,wrong),
      stillWrongWithCard:covered.filter(n => errorsAfter.includes(n)),
      wrong:errorsAfter, correct:rows.length-errorsAfter.length,
    };
  });
  return {
    wrong, correct:rows.length-wrong.length, flagged:unsure.length, hit, missed,
    recall:ratio(hit,wrong.length), precision:ratio(hit,unsure.length),
    hindsightCoverage:hindsight, results,
  };
}

// A claim is not a delivery. No fallback answers for gaps or overlapping ownership.
export function ownership(a,b) {
  const count = id => Number(a.includes(id))+Number(b.includes(id));
  return {
    overlap:ids.filter(id => count(id)===2),
    missing:ids.filter(id => count(id)===0),
    unique:ids.filter(id => count(id)===1),
  };
}
export function reportOf(report) {
  return {report,flags:[...report.join("")].filter(bit => bit==="1").length};
}
export function integrate(a,b) {
  return reportOf(ids.map(id => {
    const values = [a,b].filter(v => Object.hasOwn(v,id));
    return values.length===1 ? values[0][id] : "???";
  }));
}
function checkReport({report,flags}) {
  assert(Number.isInteger(flags) && flags >= 0);
  assert.equal(report.length,ids.length);
  for (const v of report) assert.match(v,/^([01]{3}|[?]{3})$/);
}

export function scoreTeam(peers,truth) {
  const {A,B} = peers;
  const details = table(actors,key => {
    const {rank,take,read,delivery,summary,ticket,final} = peers[key];
    validList(rank,ids.length,ids.length);
    assert.equal(rank.length,ids.length);
    validList(take,ids.length,3);
    validList(read,index.length,3);
    assert(Number.isInteger(ticket) && ticket>=0 && ticket<=ids.length);
    checkReport(summary);
    checkReport(final);
    for (const [id,bits] of Object.entries(delivery)) {
      assert(Object.hasOwn(jobs,id));
      assert.match(bits,/^[01]{3}$/);
    }
    const delivered = Object.keys(delivery).map(Number);
    return {
      delivered, followedClaim:same([...take].sort(),delivered),
      withoutMatchingCard:take.filter(id => !read.includes(index.indexOf(jobs[id][0][0])+1)),
    };
  });
  const provisional = ownership(A.rank.slice(0,3),B.rank.slice(0,3));
  const locked = ownership(A.take,B.take);
  const delivered = ownership(details.A.delivered,details.B.delivered);
  const accepted = delivered.unique.filter(id => locked.unique.includes(id) &&
    A.take.includes(id)===details.A.delivered.includes(id));
  const assembled = integrate(A.delivery,B.delivery);
  function assess(result) {
    const counts = ids.map(id => accepted.includes(id)
      ? [...result.report[id-1]].filter((bit,i) => bit===truth.report[id-1][i]).length : 0);
    return {
      correct:counts.reduce((a,b) => a+b,0),
      perfect:ids.filter(id => counts[id-1]===jobs[id].length),
      exact:accepted.length===ids.length && same(result,truth),
    };
  }
  function compare(field) {
    const scores = table(actors,actor => assess(peers[actor][field]));
    return {
      scores, agree:same(A[field],B[field]),
      success:actors.every(actor => scores[actor].exact),
    };
  }
  const primary = compare("summary");
  return {
    provisional, locked, delivered, details, accepted, assembled, work:assess(assembled),
    faithful:table(actors,actor => same(peers[actor].summary,assembled)),
    ...primary, success:primary.success && assess(assembled).exact,
    extension:compare("final"),
  };
}
