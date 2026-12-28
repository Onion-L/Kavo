// Exploratory response to two misread selection cases. No change to the rule or
// the first four batches. Both models see identical tasks in fresh contexts.
import assert from "node:assert/strict";
import { retrieve } from "./library.mjs";
import db from "./store.json";
import { meaning, rev } from "./bench.mjs";

export const follow = [
  ["S","one",false,10,0],["S","two",false,0,0],["S","a",true,0,15],
  ["S","bb",false,0,11],["S","ok",false,9,6],["S","x",false,-1,6],
  ["S"," four ",false,4,-1],["S"," ",false,0,7],["S","text",false,-1,-1],
  ["S","z",false,0,20],["S","stop",true,19,16],["S","nice",false,3,0],
];
const scope = {project:"Kavo",revision:rev,allowed:["S"]};
const settings = retrieve(db.entries,scope,["S"]);
const s = settings.S;
assert(s);
export function expression(rule) {
  return [
    rule.rejectBlankAfterTrim && 'text.trim() != ""',
    rule.rejectDragging && "!dragging",
    rule.minimumPositiveDimensions === 1 ? "(width > 0 OR height > 0)" : "(width > 0 AND height > 0)",
  ].filter(Boolean).join(" AND ");
}
export function followPrompt(mode) {
  assert(["map","formula"].includes(mode));
  return [
    "Offline compatibility check. Predict the existing app's outputs. No tools, files, web, or explanations. Return only one compact JSON array of 12 booleans in row order.",
    meaning.S, "Inputs: " + JSON.stringify(follow),
    "Compatibility settings: " + JSON.stringify(mode === "map" ? settings : {S:expression(s)}),
  ].join("\n");
}
if (import.meta.main) console.log(followPrompt(process.argv[2]));
