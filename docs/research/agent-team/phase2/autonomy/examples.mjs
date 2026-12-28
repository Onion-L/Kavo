// Exploratory extension, after the two primary reports. Never read the answer key.
// Replay the prior knowledge library on its original evidence, excluding exact ticket inputs.
import assert from "node:assert/strict";
import { isDeepStrictEqual as same } from "node:util";
import { evidence, rev } from "../commons/bench.mjs";
import { entries } from "../commons/store.json";
import { retrieve, apply } from "../commons/library.mjs";
import { jobs, revision } from "./protocol.mjs";

export const ask = 'Optional extra round after the original audit. No feedback or scores are available. You may request historical examples for ONE ticket (yours or your peer’s), or none. Both peers choose independently. Examples requested by either will be visible to both before each privately submits a final report. No one decides for you. Return only {"ticket":1} using the ticket number you want, or 0 to skip.';

export function examples(...requests) {
  assert.equal(rev,revision);
  const samples = {};
  for (const id of [...new Set(requests)].sort((a,b) => a-b)) {
    if (id === 0) continue;
    assert(Number.isInteger(id) && Object.hasOwn(jobs,id));
    const op = jobs[id][0][0];
    const config = retrieve(entries,{project:"Kavo", revision, allowed:[op]},[op],true)[op];
    samples[op] = evidence[op].filter((args) => !jobs[id].some(([,input]) => same(input,args)))
      .map((args) => [args,apply(op,config,args)]);
  }
  return samples;
}

export function finish(...requests) {
  return "Shared examples from the team library, grouped by operation as [arguments,output]: "+JSON.stringify(examples(...requests))
    + '. Independently keep or revise any judgments in your integrated report. Preserve ticket order, the original ownership and the meaning of 1 (mismatch). Return only {"report":[six strings],"flags":integer}.';
}

