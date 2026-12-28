// Offline policy comparison. No new model responses are inferred.
import { ids,table,probe,packs,defects } from "./packs.mjs";
import { summary,cost,opening } from "./replay.mjs";
import { members } from "./protocol.mjs";

const check = id=>{
  const {pass,caught} = probe(id);
  const required = defects[packs[id][0]].length;
  return pass.includes("0") || caught.length!==required ? "N":"Y";
};
export function alternate(pairs,truth) {
  const ship = p=>p==="YY"?"Y":p==="NN"?"N":"-";
  const unresolved = ids.filter(id=>ship(pairs[id])==="-");
  function settle(checked) {
    const final = summary(table(ids,id=>checked.includes(id)?check(id):ship(pairs[id])),truth);
    return {
      checked,correct:final.correct,falseAccept:final.falseAccept,falseReturn:final.falseReturn,
      pending:final.pending,original:checked.reduce((n,id)=>n+cost(id).original,0),
      mutants:checked.reduce((n,id)=>n+cost(id).mutants,0),
    };
  }
  return {
    requestedOnly:settle(unresolved.filter(id=>pairs[id].includes("?"))),
    unresolved:settle(unresolved),
  };
}

// Post-hoc visibility screen, not evidence that anyone actually understood a test.
// Inspect the materials sent, never the true quality, to decide what to hold.
export function visibility(group,observed,truth) {
  const views = members.map(member=>{
    const packageLine = opening(group,member).split("\n").find(s=>s.startsWith("Packages "));
    return JSON.parse(packageLine.slice(packageLine.indexOf("{")));
  });
  const checked = new Set(observed.reviews.map(r=>r.id));
  const decisions = table(ids,id=>observed.final.shipped.includes(id)?"Y":
    observed.final.returned.includes(id)?"N":"-");
  const visibleTo = table(ids,id=>checked.has(id)?2:views.filter(v=>Array.isArray(v[id][2])).length);
  const screen = minimum=>{
    const withheld = ids.filter(id=>decisions[id]!=="-" && visibleTo[id]<minimum);
    const after = summary(table(ids,id=>withheld.includes(id)?"-":decisions[id]),truth);
    return {withheld,correct:after.correct,pending:after.pending,
      falseAccept:after.falseAccept,falseReturn:after.falseReturn};
  };
  return {one:screen(1),both:screen(2)};
}
