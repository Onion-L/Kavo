import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { actors,groups,opening,first,ids,names,packs,pairs,table } from "./protocol.mjs";
import { tree,execute,validateBase } from "./engine.mjs";
import { evaluate,exhaustive,stress } from "./score.mjs";
import { playback } from "./ledger.mjs";
import { backstop } from "./backstop.mjs";
import answers from "./answers.json";

const digest=s=>createHash("sha256").update(s).digest("hex");
const locked={
  "design.md":"344764e257ca88704515aece854b6709590b252df36c8648a9b742f6ec54a83a",
  "protocol.mjs":"745b9cce5c58760f166a943a23cf71a2e1867294a6a8238abd3799768e737662",
  "engine.mjs":"14f09e19c62227987beaae55c5af48a511d7511be01fd86a884c40ca68b188a1",
};
const originalDesign = execFileSync("git", [
  "--no-replace-objects", "show",
  "7c4e92fcffcc2708a2c314f3404f41a29094c92b:docs/research/agent-team/phase2/reopen/design.md",
]);
assert.equal(digest(originalDesign), locked["design.md"], "original design.md");
const localFiles = { ...locked, "design.md": "c9d5ca860bbe82dba0842edaff141d7d4c21aeb6ec67097a1d4070ebf6fdb311" };
for(const [file,d] of Object.entries(localFiles)) {
  assert.equal(digest(await Bun.file(new URL(file,import.meta.url)).text()),d,file);
}
validateBase();
if (process.argv[2]==="--prompt") {
  const [g,who,step]=process.argv.slice(3);
  assert(groups.includes(g) && actors.includes(who) && ["first","final"].includes(step));
  console.log(step==="first"?opening(g,who):first(answers[g].first,execute));
} else {
  const {truth,receipts,relatedRows}=exhaustive();
  const attempts=table(groups,g=>evaluate(g,answers[g],truth));
  const replay=table(groups,g=>stress(answers[g],truth));
  const controls={
    fullCandidates:ids.length*names.length,
    fullRowsIfAllAvailable:ids.length*names.reduce((n,name)=>n+packs[name][1].length,0),
    relatedCandidates:pairs.length,relatedRows,unavailable:truth.hold.length,
  };
  const prompts=table(groups,g=>({
    first:table(actors,who=>digest(opening(g,who))),
    final:digest(first(answers[g].first,execute)),
  }));
  const fallback=table(groups,g=>backstop(answers[g].first,truth));
  const result={tree,locked,prompts,controls,truth,receipts,attempts,replay,fallback,ledger:playback()};
  if(process.argv.includes("--json")) console.log(JSON.stringify(result,null,2));
  else {
    assert.deepEqual(result,await Bun.file(new URL("results.json",import.meta.url)).json());
    console.log("Verified reopening study",tree);
    for(const [g,x] of Object.entries(attempts)) {
      console.log(g,"first either / both",x.first.either.hit,x.first.both.hit,
        "verified",x.verifiedGrade.hit,"unknown",x.verified.hold,"rows",x.costs.rows);
    }
  }
}
