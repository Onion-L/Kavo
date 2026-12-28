import assert from "node:assert/strict";
import { isDeepStrictEqual as same } from "node:util";
import { rev,oracle } from "../commons/bench.mjs";
import { apply,retrieve } from "../commons/library.mjs";
import { entries } from "../commons/store.json";
import { revision } from "./protocol.mjs";
import { goal,opt,build } from "./suite.mjs";

// Fixed before sending the open goal. Each fault changes one library parameter.
export const faults = {
  Q_count:["Q",0,65], Q_size:["Q",1,63999], Q_utf8:["Q",2,1], Q_precedence:["Q",4,false],
  C_size:["C",0,16001], C_utf8:["C",1,1], C_trim:["C",2,false],
  S_blank:["S",0,false], S_drag:["S",1,false], S_dimensions:["S",2,2],
};
function checkInput(op,args) {
  assert(Array.isArray(args));
  if (op === "S") {
    const [s,drag,w,h] = args;
    assert(args.length===4 && typeof s==="string" && s.length<=200 && typeof drag==="boolean");
    assert([w,h].every(v => Number.isFinite(v) && Math.abs(v)<=100000));
  } else {
    assert((op==="Q" && args.length===4) || (op==="C" && args.length===3));
    assert(args.every(n => Number.isInteger(n) && n>=0 && n<=100000));
  }
}
export function evaluate(contributions) {
  assert.equal(rev,revision);
  const configs = retrieve(entries,{project:"Kavo",revision,allowed:["Q","C","S"]},["Q","C","S"],true);
  for (const [op,key,value] of Object.values(faults)) assert.notEqual(configs[op][key],value);
  const seen = new Set(), found = new Set();
  const detail = {};
  let invalid = 0, duplicate = 0;
  for (const who of ["A","B"]) {
    const mine = contributions[who], peer = contributions[who==="A" ? "B":"A"];
    assert(mine.read.length<=2 && new Set(mine.read).size===mine.read.length);
    assert(mine.tests.length<=6);
    const messages = [goal(who),opt(peer),build(mine,peer)];
    const cases = mine.tests.map(([op,args,expected]) => {
      checkInput(op,args);
      const input = JSON.stringify([op,args]);
      if (seen.has(input)) duplicate++;
      seen.add(input);
      const output = oracle[op](args);
      assert.deepEqual(apply(op,configs[op],args),output);
      const valid = same(output,expected);
      if (!valid) invalid++;
      const kills = [];
      if (valid) for (const [name,[key,i,value]] of Object.entries(faults)) {
        if (key!==op) continue;
        const rule = [...configs[op]];
        rule[i] = value;
        if (!same(apply(op,rule,args),output)) {
          found.add(name);
          kills.push(name);
        }
      }
      return {output,valid,kills};
    });
    detail[who] = {promptBytes:messages.map(v=>Buffer.byteLength(v)), cases,
      detected:[...new Set(cases.flatMap(row=>row.kills))]};
  }
  return {detail,invalid,duplicate,unique:seen.size,detected:found.size,
    missed:Object.keys(faults).filter(k => !found.has(k)),cleanSweep:!invalid && found.size===Object.keys(faults).length};
}

