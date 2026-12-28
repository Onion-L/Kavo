import { evidence, verify, oracle, rev, work, keys } from "./bench.mjs";
import { capture } from "./library.mjs";
import kimi from "./kimi-work.json";
import astra from "./astra-work.json";

export const policy = { project:"Kavo", revision:rev, allowed:keys };
export const tests = Object.fromEntries(keys.map((key) => [key,
  [...evidence[key],...verify[key]].map((args) => [args,oracle[key](args)])]));
export function collect() {
  const entries = [];
  const events = [];
  for (const [author, answers] of Object.entries({kimi,astra})) {
    const job = { ...policy, author, ops:work[author] };
    events.push(...capture(entries,job,answers,tests));
  }
  return { events, entries };
}
if (import.meta.main) console.log(JSON.stringify(collect(),null,2));
