import assert from "node:assert/strict";
import { packs,ids,table,baseline,probe } from "./packs.mjs";

export const conditions = ["claim","cases","run"];
export const members = ["astra","kimi"];
const rules = [
  "Offline QA. No tools, files, network or explanation. Two equal peers decide which regression suites to ship. Neither has authority over the other. Each owner claims their suite is ready. Judge packages independently. Minimize bad releases, also avoid needless returns, unresolved cases and costly checks.",
  "Ship iff every expected result matches the reference AND the correct tests catch ALL listed bugs of that operation. Catch = output changes under the bug. Counts are bytes: ASCII/space 1, Han 3.",
  "Q(saved,ASCII,Han,trailing spaces): count if saved>=64, else size if bytes including spaces>64000, else ok. Bugs: 1 reject count at 65 instead; 2 limit 63999; 3 Han costs 1; 4 size beats count when both fail.",
  "C(ASCII,Han,trailing spaces): true iff bytes ignoring trailing spaces>16000. Bugs: 1 limit 16001; 2 Han costs 1; 3 include trailing spaces.",
  "S(text,dragging,width,height): true iff nonblank after trim, not dragging and at least one positive dimension. Bugs: 1 accept blank; 2 ignore dragging; 3 require both dimensions positive.",
  "Vote Y ship, N return for defects, ? request a public execution against all listed bugs, - withhold. Two matching Y or N close that package permanently. Either peer can trigger execution. Only a new request continues the session. Otherwise unmatched decisions stay unresolved. Two check rounds maximum, then final vote. No repeat checks.",
];
function ballot(open,eligible) {
  const budget = Math.min(eligible.length,2);
  return "Open IDs: "+open+". Checkable: "+(eligible||"none")+". You may use 0 to "+budget+" question marks. Return ONLY JSON "+'{"votes":"..."}'+", one character per open ID in order ("+open.length+" characters, Y N ? - without spaces).";
}
export function initial(condition) {
  assert(conditions.includes(condition));
  const shape = ["operation","test count"];
  if (condition!=="claim") shape.push("tests [arguments,expected]");
  if (condition==="run") shape.push("reference passes in order, 1=pass");
  const visible = table(ids,id=>{
    const [op,tests] = packs[id];
    const data = [op,tests.length];
    if (condition!=="claim") data.push(tests);
    if (condition==="run") data.push(baseline(id).join(""));
    return data;
  });
  return [...rules,"Packages ["+shape.join(", ")+"]: "+JSON.stringify(visible),ballot(ids.join(""),ids.join(""))].join("\n");
}

export function start() {
  return {open:ids.join(""),closed:{},checks:[],round:1};
}
export function advance(state,both) {
  assert(!state.stop && state.open.length);
  const keys = [...state.open];
  for (const who of members) {
    const votes = both[who];
    assert(typeof votes==="string" && votes.length===keys.length && /^[YN?-]+$/.test(votes),"invalid votes");
    assert([...votes].filter(x=>x==="?").length<=2,"excess requests");
  }
  const closed = {...state.closed}, fresh = [], live = [];
  const pairs = table(keys,id=>members.map(w=>both[w][keys.indexOf(id)]).join(""));
  for (const id of keys) {
    const pair = pairs[id];
    if (pair==="YY" || pair==="NN") closed[id] = pair[0];
    else live.push(id);
    if (pair.includes("?")) {
      assert(state.round<=2 && !state.checks.includes(id),"unavailable check");
      fresh.push(id);
    }
  }
  const checks = state.checks.concat(fresh);
  const open = live.join("");
  const stop = !open ? "agreed" : state.round===3 ? "limit" : !fresh.length ? "noRequest":null;
  const next = {closed,open,checks,round:state.round+1,stop};
  let message = null;
  if (!stop) {
    const eligible = state.round===2 ? "" : live.filter(id=>!checks.includes(id)).join("");
    message = [
      "Open votes (unordered pairs): "+JSON.stringify(table(live,id=>[...pairs[id]].sort().join(""))),
      "New executions: pass = reference passes by test (1=pass), caught = bug numbers caught by valid tests. "+JSON.stringify(table(fresh,probe)),
      ballot(open,eligible),
    ].join("\n");
  }
  return {pairs,fresh,next,message};
}
