// Compute just the next public message for a fresh run. This file never reads saved votes.
import assert from "node:assert/strict";
import { advance,members,start } from "./protocol.mjs";
import { opening } from "./replay.mjs";

export function next(group,rounds) {
  assert(Array.isArray(rounds));
  let state = start();
  if (!rounds.length) {
    return Object.fromEntries(members.map(who=>[who,opening(group,who)]));
  }
  let message;
  for (const turn of rounds) {
    assert(!state.stop,"cannot extend a stopped trajectory");
    assert.deepEqual(Object.keys(turn).sort(),members);
    const update = advance(state,turn);
    state = update.next;
    message = update.message;
  }
  if (state.stop) return {stop:state.stop,decisions:state.closed,unresolved:state.open};
  return {astra:message,kimi:message};
}

if (import.meta.main) {
  const group = process.argv[2];
  assert(/^[dcrp][12]$/.test(group));
  const input = await Bun.stdin.text();
  console.log(JSON.stringify(next(group,JSON.parse(input)),null,2));
}
