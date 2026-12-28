import {test,expect} from "bun:test";
import { actors,first,full,ids,names,pairs,parse,opening,union } from "./protocol.mjs";
import { decide,execute,validateBase } from "./engine.mjs";
import { exhaustive,grade,recommendations } from "./score.mjs";
import { Ledger,playback } from "./ledger.mjs";
import { backstop,select } from "./backstop.mjs";
import votes from "./answers.json";

test("all original expectations pass and crossing masks changes only visibility",()=>{
  validateBase();
  expect(opening("both","astra")).toBe(opening("both","kimi"));
  expect(opening("odd","astra")).toBe(opening("even","kimi"));
  for (const id of ids) {
    for(const who of actors) expect(full("odd",who,id)).not.toBe(full("even",who,id));
    expect(actors.filter(w=>full("odd",w,id))).toHaveLength(1);
  }
});
test("a change inside one interface need not invalidate both packs",()=>{
  expect(execute("aB")).toEqual({failed:[3]});
  expect(execute("aH")).toEqual({failed:[]});
  expect(decide(execute("hE"))).toBe("reopen");
  expect(decide(execute("hJ"))).toBe("keep");
  expect(decide(execute("cH"))).toBe("keep");
});
test("new obligation requires a counterexample, a changed output is a success here",()=>{
  expect(decide(execute("bE"))).toBe("keep");
  expect(decide(execute("bJ"))).toBe("reopen");
  expect(decide(execute("jB"))).toBe("reopen");
  expect(decide(execute("jH"))).toBe("keep");
  expect(decide(execute("mD"))).toBe("hold");
});
test("each check runs once and no unrequested evidence enters the packet",()=>{
  const calls=[];
  first({astra:{a:"B",b:"J"},kimi:{b:"J"}},k=>{calls.push(k);return execute(k);});
  expect(calls).toEqual(["aB","bJ"]);
  expect(first({astra:{},kimi:{}},execute)).toBeNull();
  expect(()=>parse({a:"D"})).toThrow();
  expect(()=>parse({b:"JJ"})).toThrow();
  expect(()=>recommendations({reopen:{m:"D"},hold:{m:"D"}})).toThrow();
});
test("unknown is neither a confirmed defect nor a confirmed pass",()=>{
  const {truth}=exhaustive();
  expect(grade({reopen:["mD"]},truth).unknownReopened).toEqual(["mD"]);
  expect(grade({reopen:[]},truth).missingHold).toEqual(["mD"]);
  expect(grade({reopen:[],hold:["mD"]},truth).missingHold).toEqual([]);
});
test("duplicates coalesce while a job is pending and after completion",()=>{
  const ledger=new Ledger();
  ledger.advance("B",1);
  const job=ledger.request("aB",1);
  expect(ledger.request("aB",1)).toBeNull();
  ledger.deliver(job);
  ledger.deliver(job);
  expect(ledger.request("aB",1)).toBeNull();
  expect(ledger.runs).toBe(1);
  expect(ledger.transitions).toHaveLength(1);
  expect(ledger.entries.get("H").status).toBe("signed");
  expect(()=>ledger.advance("B",1)).toThrow();
});
test("the same failure recurring later reopens again, never on an obsolete receipt",()=>{
  const r=playback();
  expect(r.trace.map(x=>x.status)).toEqual(["signed","waiting","reopened","reopened","reopened","signed","signed","reopened"]);
  expect(r.transitions.map(t=>t.to)).toEqual(["waiting","reopened","signed","reopened"]);
  expect(r.duplicates).toBe(202);
  expect(r.late).toBe(3);
  expect(r.runs).toBe(7);
  expect(r.pending).toBe(0);
  expect(r.unchanged).toEqual(names.filter(k=>k!=="D"));
});
test("missing material cannot clear a previously reproduced failure",()=>{
  const ledger=new Ledger();
  for (const [g,k] of [[1,"dD"],[2,"mD"]]) {
    ledger.advance("D",g);
    ledger.deliver(ledger.request(k,g));
  }
  expect(ledger.entries.get("D").status).toBe("reopened");
});
test("backstop depends on the changed interface, not on the measured test result",()=>{
  const selected=select("scope",[]);
  expect(selected).toContain("aH");
  expect(selected).not.toContain("cH");
  expect(selected).not.toContain("fJ");
  expect(selected).toContain("eH");
  expect(select("empty",["gB"])).not.toContain("gH");
  expect(select("scope",["gB"])).toContain("gH");
  const {truth}=exhaustive();
  expect(union(truth.reopen,truth.keep,truth.hold)).toEqual(pairs);
  const t=backstop(votes.odd.first,truth);
  expect([t.peer.complete,t.empty.complete,t.scope.complete]).toEqual([0,5,9]);
});
