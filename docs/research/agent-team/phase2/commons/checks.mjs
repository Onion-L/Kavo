import assert from "node:assert/strict";
import { isDeepStrictEqual as same } from "node:util";
import { collect, policy, tests } from "./collect.mjs";
import { apply, capture, retrieve } from "./library.mjs";
import { packet } from "./packet.mjs";
import { expression } from "./followup.mjs";
import { keys, work } from "./bench.mjs";
import archive from "./store.json";

export function checks() {
  assert.deepEqual(collect(),archive);
  const entries = structuredClone(archive.entries);
  const get = (ops,override={}) => retrieve(entries,{...policy,...override},ops,true);
  const post = (val) => capture(entries,{...policy,author:"test",ops:["Q"]},{Q:val},tests)[0].status;
  const original = get(["Q"]).Q;
  const duplicate = post(original);
  assert.equal(duplicate,"duplicate");
  const failed = post([64,60000,3,false,true]);
  assert.equal(failed,"failed");
  const invalid = post([...original,"extra"]);
  assert.equal(invalid,"invalid");
  assert.deepEqual(get(["Q"]).Q,original);
  for (const context of [{project:"other"},{revision:"other"},{allowed:[]}]) {
    assert.deepEqual(get(keys,context),{});
  }
  assert.deepEqual(get(["Q","Q","P","unknown"],{allowed:["Q"]}),{Q:original});
  const copy = get(["P"]);
  copy.P[2].running = "pending";
  assert.equal(get(["P"]).P[2].running,"in_progress");
  assert.deepEqual(get(["unknown"]),{});
  assert.deepEqual(get(keys).Q,original);
  // Two maps differ on an unobserved status but pass the same checks.
  const candidate = get(["P"]).P;
  candidate[2].unseen = "done";
  const clash = capture(entries,{...policy,author:"test",ops:"P"},{P:candidate},tests)[0].status;
  assert.equal(clash,"conflict");
  assert.deepEqual(get(["P"]),{});
  assert.deepEqual(get(["Q"]).Q,original);
  assert.equal(entries.length,keys.length);
  for (const [actor,own] of Object.entries(work)) {
    for (const phase of ["main","late"]) {
      const { material, asked, queries } = packet(actor,phase,"demand");
      const delivered = JSON.parse(material.split("settings: ")[1]);
      assert.deepEqual(Object.keys(delivered),asked);
      assert(queries.every(([key]) => !own.includes(key) && Object.hasOwn(delivered,key)));
      assert(!/author|tested|revision|Kavo|astra|kimi/i.test(material));
      assert.equal(packet(actor,phase,"none").material,"");
    }
  }
  // Check the translated condition for S against the same truth table
  // for all flags. The expression is never passed to eval.
  const rule = get(["S"]).S;
  const obj = retrieve(entries,policy,["S"]).S;
  assert.equal(expression(obj),'text.trim() != "" AND !dragging AND (width > 0 OR height > 0)');
  for (const text of ["a"," "]) for (const drag of [true,false])
    for (const width of [-1,0,1]) for (const height of [-1,0,1]) {
      const want = !!text.trim() && !drag && (width>0 || height>0);
      assert(same(want,apply("S",rule,[text,drag,width,height])));
    }
  return {duplicate,failed,invalid,clash,filters:["project","revision","allowed","unknown","conflict"],formulaChecks:36};
}
if (import.meta.main) console.log(checks());
