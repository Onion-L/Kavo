import assert from "node:assert/strict";
import { isDeepStrictEqual as same } from "node:util";
import old from "../autonomy/answers.json";
import { faults } from "../autonomy/suite-score.mjs";
import { revision } from "../autonomy/protocol.mjs";
import { rev,oracle } from "../commons/bench.mjs";
import { apply,retrieve } from "../commons/library.mjs";
import { entries } from "../commons/store.json";

assert.equal(revision,rev);
const configs = retrieve(entries,{project:"Kavo",revision,allowed:["Q","C","S"]},["Q","C","S"],true);
const previous = (tests,op) => tests.filter(([k])=>k===op).map(([,args,y])=>[args,y]);
const {A,B} = old.suite;

// Each package claims readiness for all required faults of one interface.
export const packs = {
  A:["S",[[["a",false,9,4],true],[["",false,3,2],false],[["x",true,7,8],false],[["z",false,0,0],false]]],
  B:["Q",previous(A.tests,"Q")],
  C:["C",[[[0,5334,0],true],[[16000,0,3],true],[[16001,0,0],true]]],
  D:["C",previous(A.second.tests,"C")],
  E:["S",previous(B.tests,"S")],
  F:["Q",[[[63,64000,0,0],"ok"],[[64,1,0,0],"count"],[[1,0,21334,0],"size"],[[64,66000,0,0],"size"]]],
  G:["C",previous(A.tests,"C")],
  H:["Q",previous(A.second.tests,"Q")],
  I:["S",[[["ab",false,0,7],false],[[" ",false,2,2],false],[["h",true,7,9],false],[["b",false,6,1],true]]],
  J:["S",[[["",false,2,3],false],[["a",true,3,3],false],[["x",false,3,0],true]]],
  K:["Q",[[[64,0,0,0],"count"],[[2,64000,0,0],"ok"],[[12,40000,8001,0],"size"],[[10,64000,0,1],"size"]]],
  L:["C",[[[16000,0,5],false],[[4,5333,0],true]]],
};
export const ids = Object.keys(packs);
export const table = (keys,f) => Object.fromEntries(keys.map(k=>[k,f(k)]));
export const kinds = ["S","Q","C"];
export const defects = table(kinds,op => Object.values(faults).filter(([k])=>k===op));
export function baseline(id) {
  const [op,tests] = packs[id];
  return tests.map(([input,y]) => {
    const output = oracle[op](input);
    assert(same(apply(op,configs[op],input),output));
    return same(y,output) ? 1:0;
  });
}
export function probe(id) {
  const [op,tests] = packs[id];
  const ok = baseline(id);
  const caught = [];
  for (const [i,[,field,changed]] of defects[op].entries()) {
    const mutant = [...configs[op]];
    mutant[field] = changed;
    const outputs = tests.map(([input])=>apply(op,mutant,input));
    if (outputs.some((value,j)=>ok[j] && !same(value,tests[j][1]))) caught.push(i+1);
  }
  return {pass:ok.join(""),caught};
}
export function verdict(id) {
  const {pass,caught} = probe(id);
  return pass.includes("0") ? "invalid" : caught.length===defects[packs[id][0]].length ? "ready":"weak";
}
