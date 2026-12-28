// Post hoc: assume the change log names the affected interface and whether
// code or acceptance criteria actually changed. It does not name failed packs.
import { ids,targets,parse,union,actors,packs,table } from "./protocol.mjs";
import { decide,execute } from "./engine.mjs";
import { grade,outcomes } from "./score.mjs";

const changed={
  a:"runtime",b:"clause",d:"runtime",e:"clause",g:"runtime",
  h:"runtime",j:"clause",k:"runtime",l:"clause",
};
export function select(mode,nominated) {
  const requested=new Set(nominated);
  for (const id of ids) {
    if (!Object.hasOwn(changed,id)) continue;
    const scope=targets(id).map(name=>id+name);
    if(mode==="scope" || (mode==="empty" && !scope.some(k=>requested.has(k)))) {
      for (const key of scope) requested.add(key);
    }
  }
  return [...requested].sort();
}
function simulate(mode,keys,truth) {
  const selected=select(mode,keys);
  const actual=outcomes(table(selected,execute));
  const result=grade(actual,truth);
  return {
    requests:selected.length,
    rows:selected.reduce((n,k)=>n+(k==="mD"?0:packs[k[1]][1].length),0),
    missed:result.missed,falseReopen:result.falseReopen,
  };
}
export function backstop(votes,truth) {
  const lists=actors.map(who=>parse(votes[who]));
  const original=union(...lists);
  // Only remove signals that no other member also nominated.
  const losses=original.filter(k=>lists.filter(list=>list.includes(k)).length===1 &&
    decide(execute(k))==="reopen");
  return table(["peer","empty","scope"],mode=>{
    const normal=simulate(mode,original,truth);
    const removed=table(losses,k=>simulate(mode,original.filter(t=>t!==k),truth));
    const runs=Object.values(removed);
    return {
      normal,removed,
      complete:runs.filter(row=>!row.missed.length&&!row.falseReopen.length).length,
      total:runs.length,
      totalRows:runs.reduce((n,r)=>n+r.rows,0),
    };
  });
}
