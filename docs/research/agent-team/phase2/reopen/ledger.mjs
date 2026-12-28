import assert from "node:assert/strict";
import {names,pairs} from "./protocol.mjs";
import {execute,decide} from "./engine.mjs";

// Deterministic one-process replay, not a distributed lock. Scope is one signed pack.
// "generation" is assigned by the project, never by the person filing the objection.
export class Ledger {
  entries=new Map(names.map(k=>[k,{generation:0,status:"signed",last:null}]));
  seen=new Map();
  pending=new Map();
  transitions=[];
  runs=0;
  duplicates=0;
  late=0;

  // Only a change to the relevant input, package or contract advances its generation.
  // The prior status remains historical, never a pass for a newer generation.
  advance(pack,generation) {
    const entry=this.entries.get(pack);
    assert(entry && Number.isSafeInteger(generation) && generation>entry.generation);
    entry.generation=generation;
    entry.status=entry.status==="reopened" ? "reopened":"pending";
    entry.last=null;
  }
  request(pair,generation) {
    assert(pairs.includes(pair));
    const pack=pair[1], entry=this.entries.get(pack);
    if (generation!==entry.generation) { this.late++; return null; }
    const key=generation+"/"+pair;
    if (this.seen.has(key)) { this.duplicates++; return null; }
    // Within this replay one generation binds exactly one branch per pack.
    // A new relevant witness or changed condition needs a new generation.
    assert(!entry.last,"conflicting branch within one generation");
    entry.last=key;
    this.seen.set(key,true);
    this.pending.set(key,{pack,generation,result:execute(pair)});
    this.runs++;
    return key;
  }
  deliver(key) {
    const job=this.pending.get(key);
    if (!job) {this.duplicates++;return;}
    this.pending.delete(key);
    const entry=this.entries.get(job.pack);
    if (job.generation!==entry.generation || entry.last!==key) {this.late++;return;}
    const previous=entry.status;
    const decision=decide(job.result);
    if (decision==="hold") {
      if (previous!=="reopened") entry.status="waiting";
    } else {
      entry.status=decision==="reopen"?"reopened":"signed";
    }
    if (entry.status!==previous) this.transitions.push({key,from:previous,to:entry.status});
  }
}

export function playback() {
  const ledger=new Ledger();
  const d=ledger.entries.get("D");
  const trace=[];
  const snapshot=event=>trace.push({event,generation:d.generation,status:d.status,runs:ledger.runs});
  const issue=(v,id)=>{
    ledger.advance("D",v);
    return ledger.request(id+"D",v);
  };
  snapshot("baseline");
  const missing=issue(1,"m");
  ledger.deliver(missing);
  for(let i=0;i<100;i++) ledger.request("mD",1);
  snapshot("unavailable and repeated");
  const oldGreen=issue(2,"i");
  const failing=issue(3,"d");
  ledger.request("dD",3); // peer asks before first receipt arrives
  ledger.deliver(failing);
  for(let i=0;i<100;i++) ledger.request("dD",3);
  snapshot("reproduced and repeated");
  ledger.deliver(oldGreen);
  snapshot("late green");
  const stillFailing=issue(4,"d");
  ledger.deliver(stillFailing);
  snapshot("failed repair");
  const oldRed=issue(5,"d");
  const fixed=issue(6,"i");
  ledger.deliver(fixed);
  snapshot("verified repair");
  ledger.deliver(oldRed);
  ledger.request("dD",3);
  ledger.deliver(fixed);
  snapshot("late red, stale notice, duplicate receipt");
  ledger.deliver(issue(7,"d"));
  snapshot("recurrence");
  return {trace,transitions:ledger.transitions,runs:ledger.runs,duplicates:ledger.duplicates,
    late:ledger.late,pending:ledger.pending.size,unchanged:names.filter(name=>ledger.entries.get(name).generation===0)};
}
