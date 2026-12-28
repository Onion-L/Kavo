import { survey, review, opening, commit, deliver, merge } from "./protocol.mjs";
import { ask, finish } from "./examples.mjs";
import { goal, opt, build } from "./suite.mjs";
import { reconsider, amend } from "./amend.mjs";

// Replay the handoff without sending data or invoking a model.
export function prompts({gap,team,suite}, who, mode) {
  if (!["A","B"].includes(who)) throw Error("Expected A or B");
  if (mode === "suite") {
    const mine = suite[who], peer = suite[who==="A" ? "B":"A"];
    return {
      goal:goal(who), opt:opt(peer), build:build(mine,peer),
      reconsider:reconsider(peer), amend:amend(mine.second,peer.second),
    };
  }
  if (mode === "gap") {
    return {
      survey,
      ...Object.fromEntries(["none","pull","push","all"].map((name) =>
        [name, review(name, gap[who].first)])),
    };
  }
  if (!["free","rule"].includes(mode)) throw Error("Expected gap, free, rule or suite");
  const mine = team[mode][who], peer = team[mode][who === "A" ? "B" : "A"];
  return {
    opening: opening(who),
    commit: commit(mode, peer),
    deliver: deliver(mine),
    merge: merge(peer.delivery),
    ask,
    finish: finish(mine.ticket,peer.ticket),
  };
}

if (import.meta.main) {
  const [who, mode, step] = process.argv.slice(2);
  const recorded = await Bun.file(new URL("answers.json",import.meta.url)).json();
  const map = prompts(recorded,who,mode);
  if (!Object.hasOwn(map, step)) throw Error("Expected one of " + Object.keys(map).join(", "));
  console.log(map[step]);
}
