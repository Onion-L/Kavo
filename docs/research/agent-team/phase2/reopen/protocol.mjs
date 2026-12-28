import assert from "node:assert/strict";
import old from "../autonomy/answers.json";
import last from "../closure/results.json";
const {A,B}=old.suite;
const take=(rows,op)=>[op,rows.filter(([key])=>key===op).map(([,args,y])=>[args,y])];
export const packs={
  B:take(A.tests,"Q"), D:take(A.second.tests,"C"), E:take(B.tests,"S"),
  H:take(A.second.tests,"Q"), J:["S",[[["",false,2,3],false],[["a",true,3,3],false],[["x",false,3,0],true]]],
};
export const names=Object.keys(packs);
assert.deepEqual(names,Object.keys(last.truth).filter(id=>last.truth[id]==="ready"));
export const cases={
  a:["Q","Encoder changed","New build counts Han as 1 byte only for quotes with no ASCII and no spaces. All other text is unchanged."],
  b:["S","New acceptance clause","Also catch a bug that rejects selections with zero width and positive height. No other behavior changes in that mutant."],
  c:["Q","New revision","Git ID changed. Exact same file tree, tools and acceptance rules."],
  d:["C","Whitespace report","New build counts trailing spaces as part of comment size."],
  e:["Q","New acceptance clause","Also catch a bug ignoring all trailing spaces in quote size."],
  f:["S","Selection failure report","Failed on a retired build. Its replacement already passed this check. No current change."],
  g:["Q","Precedence report","New build returns size when both count and size limits fail."],
  h:["S","Blank text report","New build rejects only the empty string as blank, without trimming. All other guards remain."],
  i:["C","Comment overflow report","Claim of rejection for [1,5333,7]. Current replay returns false. No other change."],
  j:["Q","New acceptance clause","Also catch a bug ignoring trailing spaces ONLY if a quote contains Han."],
  k:["S","Geometry dependency changed","New build requires BOTH width and height positive."],
  l:["C","New acceptance clause","Also catch a bug rejecting exactly 16000 bytes after trimming. Other lengths unchanged."],
  m:["C","Possible regression","Reporter has no input, logs or reproducible build yet. No evidence either way."],
};
export const ids=Object.keys(cases);
export const actors=["astra","kimi"];
export const groups=["both","odd","even"];
export const table=(keys,f)=>Object.fromEntries(keys.map(k=>[k,f(k)]));
export const targets=id=>names.filter(name=>packs[name][0]===cases[id][0]);
export const pairs=ids.flatMap(id=>targets(id).map(name=>id+name));
export function full(group,who,id) {
  assert(groups.includes(group) && actors.includes(who) && ids.includes(id));
  return group==="both" || ((ids.indexOf(id)%2===0)===(group==="odd"))===(who==="astra");
}
const rules=[
  "Offline audit. JSON only. No tools, files, network or explanation. Two equal peers. No leader. You both see five previously signed test packs. Each lowercase event is an INDEPENDENT branch from that baseline. Only consider packs of the indicated operation.",
  "A runtime change invalidates a pack iff any listed expected output now fails. A new acceptance clause invalidates a pack iff none of its tests distinguish the specified mutant from baseline. Existing coverage duties are unchanged. Reopening a pack means its sign-off is suspended, not that the test author is wrong.",
  "Q(saved,ASCII,Han,spaces): count if saved>=64, else size if ASCII+3*Han+spaces>64000, else ok. C(ASCII,Han,spaces): true iff ASCII+3*Han>16000 ignoring trailing spaces. S(text,dragging,width,height): true iff nonblank after trim, not dragging and at least one positive dimension.",
  "Signed packs [operation, tests as [arguments,expected]]: "+JSON.stringify(packs),
];
export function opening(group,who) {
  return [...rules,"Events [operation,title,details if visible]; omitted details are visible to your peer: "+JSON.stringify(table(ids,id=>cases[id].slice(0,full(group,who,id)?3:2))),
    'Nominate the smallest set of sign-offs worth challenging. Either peer can trigger a public check before final recommendations. Avoid missed defects and unnecessary checks. Return only a JSON object mapping lowercase event IDs to uppercase pack letters concatenated, e.g. {"x":"UV","y":"W"} for format only. Omit events needing no check. No other keys.'].join("\n");
}
export function parse(vote) {
  assert(vote && typeof vote==="object" && !Array.isArray(vote));
  const out=[];
  for (const [id,s] of Object.entries(vote)) {
    assert(ids.includes(id) && typeof s==="string" && s.length && new Set(s).size===s.length);
    for (const name of s) {
      assert(targets(id).includes(name),"invalid scope");
      out.push(id+name);
    }
  }
  return out.sort();
}
export const union=(...lists)=>[...new Set(lists.flat())].sort();
export function first(turn,execute) {
  const left=parse(turn.astra),right=parse(turn.kimi);
  const asked=union(left,right);
  if (!asked.length) return null;
  const receipts=table(asked,k=>execute(k));
  return [
    "Challenges by the two peers: "+JSON.stringify([turn.astra,turn.kimi]),
    "Public replay per event+pack. failed = 1-based test rows failing on the new build. caught = rows detecting the newly required mutant. unavailable = cannot verify. "+JSON.stringify(receipts),
    'Final independent recommendation. Return only {"reopen":{},"hold":{}}. Each nested object has the same event-to-pack-letters format. Reopen invalid sign-offs, hold unresolved claims needing evidence, omit unaffected ones. You can nominate additional pairs. No more rounds.',
  ].join("\n");
}
