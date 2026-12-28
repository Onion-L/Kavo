import assert from "node:assert/strict";
import { turns, tasks, schedule } from "./organize.mjs";
import {
  members,
  skills,
  cal,
  privatePacks,
  test,
  hit,
  sum,
  owner,
  shared as remix,
  byDomain,
} from "./roles.mjs";

function request(worker, message) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("worker timeout")), 45000);
    worker.onmessage = (event) => {
      clearTimeout(timer);
      resolve(event.data);
    };
    worker.onerror = (event) => {
      clearTimeout(timer);
      reject(Error(event.message));
    };
    worker.postMessage(message);
  });
}

export async function transfer() {
  const worker = new Worker(new URL("./member.mjs", import.meta.url).href);
  const packets = { owner, remix, C: byDomain(() => privatePacks[2]) };
  try {
    const report = await request(worker, { packets });
    for (const [name, plan] of Object.entries(packets)) {
      assert.deepEqual(
        report[name],
        byDomain((d) => test[d].map((row) => plan[d].map((i) => row[i]).join(""))),
      );
    }
    return Object.fromEntries(
      Object.entries(report).map(([name, rows]) => [
        name,
        byDomain((d) => rows[d].filter((flags) => flags.includes("1")).length),
      ]),
    );
  } finally {
    worker.terminate();
  }
}

export async function live() {
  const trials = tasks.flatMap((jobs) => turns.map((order) => ({ jobs, order })));
  const shared = new SharedArrayBuffer(24 * 4 * trials.length);
  const workers = members.map(() => new Worker(new URL("./member.mjs", import.meta.url).href));
  const values = skills(cal);
  const stats = {
    windows: trials.length,
    claims: 0,
    starts: 0,
    probes: 0,
    hits: 0,
    emptyReads: 0,
    atomicWinners: 0,
  };
  try {
    const reports = await Promise.all(workers.map((w, id) => request(w, { id, trials, shared })));
    for (const [i, { jobs, order }] of trials.entries()) {
      const expected = schedule("localRepair", jobs, order, values);
      let won = 0;
      for (const w of members) {
        const r = reports[w][i];
        assert.equal(expected.plan[r.chosen], w);
        const d = jobs[r.chosen];
        assert.deepEqual(
          r.flags,
          test[d].map((row) => hit(row, privatePacks[w])),
        );
        stats.claims += r.claims;
        stats.starts++;
        stats.hits += sum(r.flags);
        stats.probes += r.flags.length * 4;
        stats.emptyReads += Number(r.empty);
        won += Number(r.won);
      }
      assert.equal(won, 1);
      stats.atomicWinners += won;
    }
    return stats;
  } finally {
    for (const w of workers) w.terminate();
  }
}
if (import.meta.main) console.log(await live(), await transfer());
