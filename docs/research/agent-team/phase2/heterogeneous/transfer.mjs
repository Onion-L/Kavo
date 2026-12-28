import assert from "node:assert/strict";
import { domains } from "../probes.mjs";
import { layers, pairs } from "./compare.mjs";

function replay(inputs) {
  const worker = new Worker(new URL("./receiver.mjs", import.meta.url).href);
  let timer;
  return new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(Error("handoff timeout")), 45000);
    worker.onmessage = (event) => resolve(event.data);
    worker.onerror = (event) => reject(Error(event.message));
    worker.postMessage(inputs);
    worker.onmessageerror = () => reject(Error("invalid reply"));
  }).finally(() => {
    clearTimeout(timer);
    worker.terminate();
  });
}

function measure(rows) {
  return pairs(Object.keys(layers), (name) => {
    const identified = [];
    for (const d of domains) {
      for (let i = 0; i < 8; i++) {
        if (rows[d].some((bits) => bits[layers[name] + i] === "1")) identified.push(d + (i + 1));
      }
    }
    return identified;
  });
}

export async function transfer(packets, initial) {
  const assemble = (table, plan) => pairs(domains, (d, i) => table[plan[i]][d]);
  const { whole, dispatch, rows } = initial;
  const inputs = {
    whole: assemble(packets, whole),
    dispatch: assemble(packets, dispatch),
    // Post-hoc repair chosen AFTER observing the Q3 miss. Do not rank as a blind policy.
    addition: packets.A.Q[3],
  };
  assert.deepEqual(inputs.addition, ["limit", 63, 64001]);
  const reply = await replay(inputs);
  assert.deepEqual(reply.whole, assemble(rows, whole));
  assert.deepEqual(reply.dispatch, assemble(rows, dispatch));
  assert.equal(reply.addition, rows.A.Q[3]);
  const base = measure(reply.whole);
  const repaired = measure({ ...reply.whole, Q: [...reply.whole.Q, reply.addition] });
  const split = measure(reply.dispatch);
  return {
    addition: inputs.addition,
    verifiedRows: 33,
    callsPerSplit: { whole: 128, dispatch: 128, repaired: 136 },
    outcomes: pairs(Object.keys(layers), (name) => {
      assert.equal(initial.totals[whole][name].total, base[name].length);
      assert.equal(initial.totals[dispatch][name].total, split[name].length);
      return { whole: base[name].length, dispatch: split[name].length, repaired: repaired[name].length,
        gained: repaired[name].filter((id) => !base[name].includes(id)) };
    }),
  };
}
