import assert from "node:assert/strict";
import { ids,packs,defects,table } from "./packs.mjs";
import { start,advance,initial,members } from "./protocol.mjs";
import { partial } from "./partial.mjs";

export function opening(group,member) {
  assert(/^[dcrp][12]$/.test(group) && members.includes(member));
  if (group[0]==="p") return partial(Number(group==="p2") ^ Number(member==="kimi"));
  return initial(({d:"claim",c:"cases",r:"run"})[group[0]]);
}
export function cost(id) {
  const [op,tests] = packs[id];
  return {original:tests.length,mutants:tests.length*defects[op].length};
}

// Invalid outputs are retained as inert text. Never evaluate or repair a vote.
function decode(raw) {
  if (typeof raw==="string") return raw;
  assert.equal(typeof raw.malformed,"string");
  assert.throws(()=>JSON.parse(raw.malformed),SyntaxError);
  return null;
}
export function replay(group,record) {
  const prompts = table(members,m=>[opening(group,m)]);
  let state = start();
  const steps = [];
  for (const [i,turn] of record.entries()) {
    assert(!state.stop,"extra turn after stop");
    const decoded = table(members,m=>decode(turn[m]));
    const invalid = members.filter(m=>decoded[m]===null);
    if (invalid.length) {
      state = {...state,stop:"invalidJSON",invalid};
      break;
    }
    const {next,pairs,fresh,message} = advance(state,decoded);
    steps.push({open:state.open,pairs,fresh,remaining:next.open});
    if (message) for (const m of members) prompts[m].push(message);
    state = next;
    if (state.stop) assert.equal(i,record.length-1);
  }
  assert(state.stop,"unfinished trajectory");
  assert.equal(prompts.astra.length,record.length);
  return {state,steps,prompts};
}
export function summary(decisions,truth) {
  const good = id=>truth[id]==="ready";
  const shipped = ids.filter(id=>decisions[id]==="Y");
  const returned = ids.filter(id=>decisions[id]==="N");
  const pending = ids.filter(id=>!shipped.includes(id) && !returned.includes(id));
  const falseAccept = shipped.filter(id=>!good(id));
  const falseReturn = returned.filter(good);
  return {
    shipped,returned,pending,falseAccept,falseReturn,
    correct:ids.length-pending.length-falseAccept.length-falseReturn.length,
  };
}
export function firstPolicies(pairs,truth) {
  const policies = {
    astra:p=>p[0],kimi:p=>p[1],
    either:p=>p.includes("Y") ? "Y" : p==="NN" ? "N":"-",
    both:p=>p[0]===p[1] ? p[0]:"-",
  };
  return table(Object.keys(policies),k=>{
    const {correct,falseAccept,falseReturn,pending} = summary(table(ids,id=>policies[k](pairs[id])),truth);
    return {correct,falseAccept,falseReturn,pending:pending.length};
  });
}
export function analyze(group,record,truth) {
  const {state,steps,prompts} = replay(group,record);
  const final = summary(state.closed,truth);
  const reviews = steps.flatMap(({pairs,fresh})=>fresh.map(id=>{
    const who = members.filter((_,i)=>pairs[id][i]==="?");
    const other = pairs[id].replace("?","");
    return {id,who,other:who.length===2?null:other,
      final:state.closed[id]??"-",correct:state.closed[id]===(truth[id]==="ready"?"Y":"N")};
  }));
  const sum = (keys,fn)=>keys.reduce((n,key)=>n+fn(key),0);
  return {
    stop:state.stop,invalid:state.invalid??[],steps,reviews,
    first:steps.length ? firstPolicies(steps[0].pairs,truth):null,
    final,cost:{
      modelResponses:record.length*2,
      taskBytes:sum(members,m=>sum(prompts[m],p=>Buffer.byteLength(p))),
      originalUpfront:group[0]==="r" ? sum(ids,id=>cost(id).original):0,
      originalRequested:sum(state.checks,id=>cost(id).original),
      mutantsRequested:sum(state.checks,id=>cost(id).mutants),
      totalRequests:sum(reviews,r=>r.who.length),uniqueRequests:reviews.length,
    },
  };
}
