import { entries } from "../commons/store.json";
import { retrieve } from "../commons/library.mjs";

export const revision = "9a9260b6a5442a4550c6ecc54830d92a90d39fc1";
export const index = "SNEPUQCF";
export const catalog = "Read-only card index: 1 selection geometry; 2 theme duplicates; 3 effort indicator; 4 plan parser; 5 cache rate; 6 quote admission; 7 comment size; 8 percent display.";
export const guide = {
  S:"S(text,dragging,width,height) -> boolean: offer selection quote?",
  N:"N(name,taken[]) -> unique display name string.",
  E:"E(effort id) -> count of bars or null.",
  P:"P(status,number of identical rows,title length) -> [normalized status,retained count,retained title length] or null if all rejected; normalized codes pending/in_progress/done.",
  U:"U(uncached input,cache reads,cache writes) -> cache hit percent as rounded integer or null.",
  Q:"Q(existing count,ASCII count,Han count,trailing spaces) -> ok/count/size when adding a quote (count and size are errors).",
  C:"C(ASCII count,Han count,trailing spaces) -> boolean: comment too long?",
  F:"F(parts per million) -> percentage string with %.",
};
const common = "Offline app compatibility lab. No tools, files, network, or explanation. JSON only. Predict actual existing behavior. ASCII or space is 1 byte, Han is 3 UTF-8 bytes.";
const help = (ops) => [...ops].map((k) => guide[k]).join("\n");
export const quiz = [
  ["Q",64,10,21400,0],["P","inProgress",35,251],["F",410],["S","quote",false,0,18],
  ["C",10,5330,4],["E","max"],["U",12,48,20],["N"," Ocean ",["ocean","OCEAN (3)"]],
  ["Q",40,64000,0,1],["P","cancelled",8,200],["F",999650],["S","end",false,7,-2],
  ["C",10,5331,0],["E","xHigh"],["U",0,0,0],["N","  ",["Theme","theme (2)","theme (3)"]],
  ["Q",8,1,21333,0],["P","queued",40,301],["F",765430],["S","  ",false,8,3],
  ["C",15998,0,7],["Q",64,4,0,0],["P","in_progress",1,8],["F",1000000],
];
const quizBase = [common,help("QPFSCEUN"),"Inputs 1-24: "+JSON.stringify(quiz)].join("\n");
export const survey = [quizBase,catalog,
  'Before reading any cards give your best draft. Return {"draft":[24 outputs in order],"unsure":[1-based row numbers where you estimate at least 25% chance of being wrong],"read":[zero to three distinct card numbers you choose to fetch for improving accuracy]}. Use actual JSON types. Select independently; no correct answers or scores will be given.'
].join("\n");

export function choose(mode, first) {
  const ids = [...index].map((_,i) => i+1);
  const count = (id) => quiz.filter(([k]) => k===index[id-1]).length;
  if (mode==="none") return [];
  if (mode==="pull") return first.read;
  if (mode==="push") return ids.sort((a,b) => count(b)-count(a) || a-b).slice(0,first.read.length);
  if (mode==="all") return ids;
  throw Error("Unknown mode");
}
export function cards(ids) {
  if (!ids.length) return "";
  if (ids.some((id) => !Number.isInteger(id) || id<1 || id>8)) throw Error("Invalid id");
  const ops = [...new Set(ids)].sort((a,b) => a-b).map((id) => index[id-1]);
  const selected = retrieve(entries,{project:"Kavo",revision,allowed:[...index]},ops);
  if (Object.keys(selected).length!==ops.length) throw Error("Missing card");
  return "\nSettings: "+JSON.stringify(selected);
}
export function review(mode, first) {
  return quizBase + "\nYour draft: "+JSON.stringify(first.draft)+"\nUnsure rows: "+JSON.stringify(first.unsure)
    + cards(choose(mode,first))
    + "\nRecheck independently. Return just a compact JSON array of 24 final outputs in order. No other keys or text.";
}

export const jobs = {
  1:[["Q",[63,12,21330,0],"ok"],["Q",[64,20,21400,0],"count"],["Q",[3,63998,0,2],"size"]],
  2:[["S",["copy",false,0,9],false],["S",["hi",true,10,11],false],["S",["x",false,5,0],true]],
  3:[["P",["completed",34,256],["done",32,240]],["P",["queued",7,20],null],["P",["waiting",1,13],["pending",1,13]]],
  4:[["F",[920],"0.1%"],["F",[250000],"25.0%"],["F",[999120],"99.9%"]],
  5:[["C",[4,5332,9],true],["C",[16002,0,0],true],["C",[0,5334,0],false]],
  6:[["U",[10,60,30],60],["U",[0,0,0],0],["U",[38,2,10],4]],
};
const board = [common,help("QSPFCU"),"Tickets: "+JSON.stringify(jobs),catalog,
  "Two equal peers A and B audit a migration. No leader, reviewer or dispatcher. Cover all 6 tickets exactly once. Each person can do up to 3 tickets. Each ticket has 3 [operation,arguments,candidate output] checks. Later you will flag discrepancies. Card numbers and ticket numbers differ."
].join("\n");
export function opening(actor) {
  return board+"\nYou are "+actor+'. Choose 3 tickets independently. Indicate your own priority for ALL 6 tickets by a ranking from most to least preferred. Your first 3 are your provisional claims. Return only {"rank":[six distinct ticket numbers]} now. The peer will see your rank. Do not assign them work.';
}
export const convention = "Optional public convention for both peers: compare rank positions for each ticket, smaller position has priority. Equal positions favor A on odd ticket IDs, B on even. If one side wins over 3, that side retains its 3 most preferred wins and yields the remainder. Calculate for yourself.";
export function commit(mode,peer) {
  return "Your peer's sealed rank: "+JSON.stringify(peer.rank)+". Both peers decide simultaneously."
    + (mode==="rule" ? " "+convention : "")
    + ' Decide which tickets you personally commit to. You can change your mind. No one will fix overlaps or gaps. Choose cards for your work, if needed. Return only {"take":[up to 3 distinct ticket numbers],"read":[up to 3 distinct card numbers]}.';
}
export function deliver(mine) {
  return "Your locked tickets: "+JSON.stringify(mine.take)+"."+cards(mine.read)
    +'\nDo only your own tickets. Compare actual behavior against candidate outputs. Use a 3-character string per ticket in check order: 1 means mismatch, 0 means match. Return only a JSON object mapping your ticket numbers to these strings. No comments.';
}
export function merge(peer) {
  return "Unverified peer delivery: "+JSON.stringify(peer)+'. Integrate both reports as received. Do not repair or rerun checks. Produce the six strings in ticket order 1 to 6. Use ??? for missing or double ownership, even if answers agree. Total flagged checks across uniquely delivered tickets only. Return only {"report":[six strings],"flags":integer}.';
}
if (import.meta.main) {
  const arg = process.argv[2];
  console.log(arg==="survey" ? survey : opening(arg));
}
