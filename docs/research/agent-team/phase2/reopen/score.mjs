import assert from "node:assert/strict";
import { actors,pairs,parse,table,union,first,opening,packs } from "./protocol.mjs";
import { execute,decide } from "./engine.mjs";

const intersect=(a,b)=>a.filter(key=>b.includes(key));
const minus=(a,b)=>a.filter(key=>!b.includes(key));
const units=keys=>keys.reduce((n,k)=>n+(k[0]==="m"?0:packs[k[1]][1].length),0);
const against=(receipts,status)=>Object.keys(receipts).filter(k=>decide(receipts[k])===status).sort();

export function outcomes(receipts) {
  return {reopen:against(receipts,"reopen"),hold:against(receipts,"hold"),keep:against(receipts,"keep")};
}
export function grade(predicted,truth) {
  const reopen=predicted.reopen,hold=predicted.hold??[];
  assert(!intersect(reopen,hold).length);
  return {
    hit:intersect(truth.reopen,reopen).length,
    missed:minus(truth.reopen,reopen),
    falseReopen:intersect(truth.keep,reopen),
    unknownReopened:intersect(truth.hold,reopen),
    missingHold:minus(truth.hold,hold),
    otherHeld:minus(hold,truth.hold),
  };
}
export function recommendations(ballot) {
  assert.deepEqual(Object.keys(ballot).sort(),["hold","reopen"]);
  const reopen=parse(ballot.reopen),hold=parse(ballot.hold);
  assert(!intersect(reopen,hold).length);
  return {reopen,hold};
}
function combine(a,b,truth) {
  const byActor=table(actors,who=>grade(who==="astra"?a:b,truth));
  const all=union(a.reopen,b.reopen);
  const either=grade({reopen:all,hold:minus(union(a.hold,b.hold),all)},truth);
  const both=grade({reopen:intersect(a.reopen,b.reopen),hold:intersect(a.hold,b.hold)},truth);
  return {byActor,either,both};
}
export function evaluate(group,record,truth) {
  const asked=actors.map(who=>parse(record.first[who]));
  const cache={};
  const check=k=>cache[k]??=execute(k);
  const msg=first(record.first,check);
  assert.equal(!!msg,!!record.final);
  const firstKeys=Object.keys(cache);
  const before=outcomes(cache);
  const preliminary=combine(...asked.map(reopen=>({reopen,hold:[]})),truth);
  const end=actors.map(who=>msg?recommendations(record.final[who]):{reopen:[],hold:[]});
  const final=combine(...end,truth);
  const nominations=end.flatMap(v=>v.reopen.concat(v.hold));
  for (const key of nominations) check(key);
  const unique=Object.keys(cache).sort();
  const after=outcomes(cache);
  const messages=actors.flatMap(who=>[opening(group,who),...(msg?[msg]:[])]);
  return {
    first:preliminary,final,
    initialReceipts:before,initialEvidenceGrade:grade(before,truth),
    publicReceipts:cache,verified:after,verifiedGrade:grade(after,truth),
    costs:{
      firstRequests:asked.flat().length,firstUnique:firstKeys.length,firstRows:units(firstKeys),
      overlaps:intersect(...asked),additional:minus(unique,firstKeys),
      unique:unique.length,unavailable:after.hold.length,rows:units(unique),
      reused:asked.flat().length+nominations.length-unique.length,
      completedResponses:messages.length,
      taskBytes:messages.reduce((n,s)=>n+Buffer.byteLength(s),0),
    },
  };
}

// Perturb one nomination at a time in the recorded first round, never invent a model response.
export function stress(record,truth) {
  const [a,b]=actors.map(who=>parse(record.first[who]));
  function trial(left,right) {
    const proposed=union(left,right);
    const signed=intersect(left,right);
    const verified=outcomes(table(proposed,execute));
    return {
      either:grade({reopen:proposed},truth),
      both:grade({reopen:signed},truth),
      evidence:grade(verified,truth),
    };
  }
  function totals(records) {
    return {
      scenarios:records.length,
      ...table(["either","both","evidence"],rule=>({
        missed:records.reduce((n,r)=>n+r[rule].missed.length,0),
        falseReopen:records.reduce((n,r)=>n+r[rule].falseReopen.length,0),
      })),
    };
  }
  const extra=[],lost=[];
  for(const k of minus(truth.keep,union(a,b))) {
    extra.push(trial(union(a,[k]),b),trial(a,union(b,[k])));
  }
  for(const k of intersect(a,truth.reopen)) lost.push(trial(minus(a,[k]),b));
  for(const k of intersect(b,truth.reopen)) lost.push(trial(a,minus(b,[k])));
  return {oneExtra:totals(extra),oneLost:totals(lost)};
}

export function exhaustive() {
  const receipts=table(pairs,execute);
  return {receipts,truth:outcomes(receipts),relatedRows:units(pairs)};
}
