import assert from "node:assert/strict";
import { isDeepStrictEqual as same } from "node:util";
import { jobs, oracle, keys, evidence, verify } from "./bench.mjs";
import { scope } from "./packet.mjs";
import { apply, retrieve } from "./library.mjs";
import { entries } from "./store.json";

async function launch(queries, context) {
  const worker = new Worker(new URL("./receiver.mjs", import.meta.url).href);
  let timer;
  try {
    return await new Promise((resolve,reject) => {
      timer = setTimeout(() => reject(Error("Receiver timeout")), 30000);
      worker.onerror = (error) => reject(Error(error.message));
      worker.onmessage = (event) => resolve(event.data);
      worker.postMessage({queries,scope:context});
    });
  } finally {
    clearTimeout(timer);
    worker.terminate();
  }
}

export function truth(queries) {
  return queries.map(([k,...args]) => oracle[k](args));
}
export async function direct(queries, context = scope) {
  const expected = truth(queries);
  const outputs = await launch(queries,context);
  assert.equal(outputs.length,queries.length);
  const correct = outputs.filter((r,i) => !r.abstain && same(r.value,expected[i])).length;
  const skipped = outputs.filter((r) => r.abstain).length;
  return { total:queries.length, correct, skipped, wrong:queries.length-correct-skipped };
}

// Additional generated stream, independent of scoring the language-model answers.
// Include the accepted status families, invalid identifiers and threshold neighbors.
export function stream(i) {
  const tag = "tile" + i;
  const status = ["queued","pending","in_progress","inProgress","running","done","completed","closed","RUNNING"][i%9];
  return [
    ["Q",60+i%6, 64000-3*i+(i%7)-3, i, i%3],
    ["P",status, 1+i%47, 160+i],
    ["E","custom-"+i],
    ["U",i,2*i+3,i%17],
    ["C",16000-3*i+(i%5)-2,i,i%6],
    ["N"," "+tag+" ",i%3 ? [tag.toUpperCase(),tag+" (2)"] : []],
    ["F",i%2 ? i*13 : 1000000-i*13],
    ["S",i%5 ? tag : " ",i%4===0,i-45,61-i],
  ];
}

export async function durability() {
  const earlier = new Set(keys.flatMap((k) => [...evidence[k],...verify[k]].map((args) => JSON.stringify([k,...args]))));
  for (const task of Object.values(jobs).flat(2)) earlier.add(JSON.stringify(task));
  const batches = [];
  const seen = new Set();
  for (let j=0;j<4;j++) {
    const rows = Array.from({length:24},(_,i) => stream(1+i+24*j)).flat();
    for (const row of rows) {
      const id = JSON.stringify(row);
      assert(!earlier.has(id) && !seen.has(id),id);
      seen.add(id);
    }
    batches.push(await direct(rows));
  }

  // Deliberate contract change, not an observed project change. A stale rule
  // still matches the old evidence but would silently accept oversized quotes.
  const inputs = Array.from({length:12},(_,i) => ["Q",20,59500+i*500,0,0]);
  const next = inputs.map(([, ,size]) => size > 60000 ? "size" : "ok");
  const old = retrieve(entries,scope,["Q"],true).Q;
  const staleErrors = inputs.filter(([, ...args],i) => apply("Q",old,args) !== next[i]).length;
  const safe = await launch(inputs,{...scope,revision:"simulated-change"});
  assert(safe.every((r) => r.abstain));
  return { batches, distinct:seen.size, drift:{ tasks:next.length, staleErrors, guardedAbstentions:safe.length } };
}
if (import.meta.main) console.log(await durability());
