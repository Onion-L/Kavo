import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { packs,pairs } from "./protocol.mjs";

// The earlier commit and its rewritten equivalent point at the same Git tree.
// Pin the tree itself so that pruning the old commit cannot alter this experiment.
export const tree="7a21308b37768ad59491ba5af99e83655d19d374";
const src=execFileSync("git",["--no-replace-objects","show",tree+":components/workspace/daily/quoteState.ts"],{encoding:"utf8"});
const transpiler=new Bun.Transpiler({loader:"ts"});
const quote="new TextEncoder().encode(text).length > 64_000";
const comment="new TextEncoder().encode(text.trim()).length > 16_000";
const dims="e.pageBounds.size.width <= 0 && e.pageBounds.size.height <= 0";
const edits={
  a:[quote,"(/^[界]+$/.test(text) ? text.length : new TextEncoder().encode(text).length) > 64_000"],
  b:[dims,"e.pageBounds.size.width === 0 || ("+dims+")"],
  d:[comment,"new TextEncoder().encode(text).length > 16_000"],
  e:[quote,"new TextEncoder().encode(text.trimEnd()).length > 64_000"],
  g:["if (count >= 64)","if (count >= 64 && !("+quote+"))"],
  h:["const text = e.text.trim();","const text = e.text;"],
  j:[quote,'new TextEncoder().encode(text.includes("界") ? text.trimEnd() : text).length > 64_000'],
  k:[dims,dims.replace("&&","||")],
  l:[comment,comment.replace("> ",">= ")],
};
const coverage=new Set(["b","e","j","l"]);
async function build(change) {
  let source=src;
  if (change) {
    const [before,after]=edits[change];
    assert.equal(src.split(before).length,2);
    source=src.replace(before,after);
    assert.notEqual(source,src);
  }
  const js=transpiler.transformSync(source);
  assert.equal(transpiler.scanImports(js).length,0);
  const url=URL.createObjectURL(new Blob([js],{type:"text/javascript"}));
  try {return await import(url);} finally {URL.revokeObjectURL(url);}
}
const baseline=await build();
const branches=Object.fromEntries(await Promise.all(Object.keys(edits).map(async k=>[k,await build(k)])));
const text=(ascii,han,end)=>"x".repeat(ascii)+"界".repeat(han)+" ".repeat(end);
function predict(api,op,args) {
  if (op==="S") {
    const [s,dragging,width,height]=args;
    return !!api.selectionQuote({text:s,dragging,pageBounds:{size:{width,height}}},0);
  }
  if (op==="C") return api.commentTooLong(text(...args));
  assert.equal(op,"Q");
  const message=api.quoteError(args[0],text(...args.slice(1)));
  if (!message) return "ok";
  if (message.startsWith("每份")) return "count";
  assert(message.startsWith("引用超过"));
  return "size";
}
export function validateBase() {
  for (const [op,tests] of Object.values(packs)) {
    for (const [args,y] of tests) assert.equal(predict(baseline,op,args),y);
  }
  assert.equal(predict(baseline,"C",[1,5333,7]),false);
  assert.equal(predict(branches.k,"S",["x",false,0,9]),false);
  assert.equal(predict(baseline,"S",["x",false,0,9]),true);
}
export function execute(key) {
  assert(pairs.includes(key));
  const [id,name]=key;
  if (id==="m") return {unavailable:true};
  const [op,tests]=packs[name];
  const api=branches[id]??baseline;
  const delta=tests.flatMap(([args,y],i)=>predict(api,op,args)===y?[]:[i+1]);
  return coverage.has(id)?{caught:delta}:{failed:delta};
}
export function decide(receipt) {
  if (receipt.unavailable) return "hold";
  const invalid=receipt.caught ? receipt.caught.length===0 : receipt.failed.length>0;
  return invalid ? "reopen":"keep";
}
