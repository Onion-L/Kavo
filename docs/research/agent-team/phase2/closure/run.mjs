import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { revision } from "../autonomy/protocol.mjs";
import { ids,table,probe,verdict } from "./packs.mjs";
import { analyze,replay,summary,cost } from "./replay.mjs";
import { alternate,visibility } from "./checks.mjs";
import votes from "./votes.json";

const hash = s=>createHash("sha256").update(s).digest("hex");
const pinned = {
  "design.md":"7562642afbbc4e168a3c591b80f733f13b3b533fe94b3ec64ce15026ccdc89be",
  "packs.mjs":"668d748a883fbaa1b745532ab607e60a2b3a7c2664f9fa808ec73f1490543427",
  "protocol.mjs":"09c8135294056ddae230a1a7f0d7a4f060a8337bcac9a3690ffba71f0dc98018",
};
const originalDesign = execFileSync("git", [
  "--no-replace-objects", "show",
  "7c4e92fcffcc2708a2c314f3404f41a29094c92b:docs/research/agent-team/phase2/closure/design.md",
]);
assert.equal(hash(originalDesign), pinned["design.md"], "original design.md");
const localFiles = { ...pinned, "design.md": "2b2263812955d7eb8c4321b54b35f176260019896e3e52e9ddd8cccdfb6687c0" };
for (const [file,digest] of Object.entries(localFiles)) {
  assert.equal(hash(await Bun.file(new URL(file,import.meta.url)).text()),digest,file);
}
const groups = ["d1","c1","r1","d2","c2","r2","p1","p2"];
assert.deepEqual(Object.keys(votes).sort(),[...groups].sort());

if (process.argv[2]==="--prompt") {
  const [group,member,n] = process.argv.slice(3);
  assert(groups.includes(group) && ["astra","kimi"].includes(member));
  const text = replay(group,votes[group]).prompts[member][Number(n)-1];
  assert(text,"no such turn");
  console.log(text);
} else {
  const receipts = table(ids,probe);
  const truth = table(ids,verdict);
  const observations = table(groups,group=>analyze(group,votes[group],truth));
  const promptDigests = table(groups,group=>hash(JSON.stringify(replay(group,votes[group]).prompts)));
  const control = {
    passOnly:summary(table(ids,id=>receipts[id].pass.includes("0") ? "N":"Y"),truth),
    // All-specified-fault checks define the benchmark's acceptance contract.
    full:summary(table(ids,id=>truth[id]==="ready" ? "Y":"N"),truth),
    original:ids.reduce((n,id)=>n+cost(id).original,0),
    mutants:ids.reduce((n,id)=>n+cost(id).mutants,0),
  };
  const offline = table(groups,key=>{
    const first = observations[key].steps[0];
    return first ? {...alternate(first.pairs,truth),visibility:visibility(key,observations[key],truth)} : null;
  });
  const result = {revision,pinned,promptDigests,receipts,truth,control,observations,offline};
  if (process.argv.includes("--json")) console.log(JSON.stringify(result,null,2));
  else {
    assert.deepEqual(result,await Bun.file(new URL("results.json",import.meta.url)).json());
    console.log("Verified closure study",revision);
    for (const [name,{stop,final,cost:c}] of Object.entries(observations)) {
      console.log(name,stop,"correct",final.correct,"bad releases",final.falseAccept.length,
        "bad returns",final.falseReturn.length,"pending",final.pending.length,
        "probes",c.uniqueRequests,"responses",c.modelResponses);
    }
  }
}
