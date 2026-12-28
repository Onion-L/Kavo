import {test,expect} from "bun:test";
import { ids,packs,verdict,probe } from "./packs.mjs";
import { initial,start,advance } from "./protocol.mjs";
import { opening,replay,summary } from "./replay.mjs";
import { visibility } from "./checks.mjs";
import { next } from "./next.mjs";
import votes from "./votes.json";
import results from "./results.json";

const none = "-".repeat(ids.length);
const yes = "Y".repeat(ids.length);
const req = "?"+none.slice(1);
const pair = (astra,kimi)=>({astra,kimi});

test("any one member can trigger a public check, two requests still cost only one",()=>{
  const a=advance(start(),pair(req,none));
  const b=advance(start(),pair(none,req));
  const c=advance(start(),pair(req,req));
  expect(a.message).toBe(b.message);
  expect(a.next.checks).toEqual(["A"]);
  expect(c.next.checks).toEqual(["A"]);
  expect(a.message).toContain(JSON.stringify(probe("A")));
  expect(()=>advance(a.next,pair(req,none))).toThrow();
});

test("a veto cannot be silently converted to acceptance and silence does not imply agreement",()=>{
  const result=advance(start(),pair(yes,"N"+none.slice(1)));
  expect(result.next.stop).toBe("noRequest");
  expect(result.next.open).toBe(ids.join(""));
  expect(result.message).toBeNull();
  const pending=summary(result.next.closed,{});
  expect(pending.pending).toEqual(ids);
  expect(pending.shipped).toHaveLength(0);
  expect(()=>advance(result.next,pair(yes,yes))).toThrow();
});

test("closed packages never re-enter the ballot, exhausted work stays pending",()=>{
  const a=advance(start(),pair("?--"+yes.slice(3),yes));
  expect(a.next.open).toBe("ABC");
  expect(a.message).not.toContain("DEFG");
  const b=advance(a.next,pair("Y?-","Y--"));
  expect(b.next.open).toBe("BC");
  expect(()=>advance(b.next,pair("Y?","--"))).toThrow();
  const c=advance(b.next,pair("N-","NY"));
  expect(c.next.stop).toBe("limit");
  expect(c.next.closed.A).toBe("Y");
  expect(c.next.closed.B).toBe("N");
  expect(c.next.open).toBe("C");
});

test("invalid formats and unknown decisions never release work",()=>{
  expect(()=>advance(start(),pair("???"+none.slice(3),none))).toThrow();
  expect(()=>advance(start(),pair("bad",none))).toThrow();
  const result = replay("d1",[pair({malformed:'{"votes":"n".toUpperCase()}'},yes)]);
  expect(result.state.stop).toBe("invalidJSON");
  expect(result.state.closed).toEqual({});
});

test("all original tests passing is insufficient if a listed mutation survives",()=>{
  expect(probe("G").pass).toBe("1");
  expect(verdict("G")).toBe("weak");
  expect(verdict("D")).toBe("ready");
  expect(verdict("C")).toBe("invalid");
});

test("each phase has its intended information and the crossover swaps omissions",()=>{
  const payload = s=>JSON.parse(s.split("\n")[6].match(/\{.*\}$/)[0]);
  const claim = payload(initial("claim")), cases = payload(initial("cases")), run = payload(initial("run"));
  for (const id of ids) {
    expect(claim[id]).toHaveLength(2);
    expect(cases[id][2]).toEqual(packs[id][1]);
    expect(run[id][3]).toBe(probe(id).pass);
  }
  expect(opening("p1","astra")).toBe(opening("p2","kimi"));
  const a=payload(opening("p1","astra")), b=payload(opening("p1","kimi"));
  expect(ids.filter(id=>a[id].length===2)).toHaveLength(4);
  expect(ids.filter(id=>b[id].length===2)).toHaveLength(4);
  expect(ids.every(id=>a[id].length===3||b[id].length===3)).toBe(true);
});

test("public messages and stopping decisions match all valid trajectories",()=>{
  for (const [group,record] of Object.entries(votes)) {
    const {prompts,state} = replay(group,record);
    if (state.stop==="invalidJSON") continue;
    for (const [i] of record.entries()) {
      const current = next(group,record.slice(0,i));
      expect(current).toEqual(pair(prompts.astra[i],prompts.kimi[i]));
    }
    const end = next(group,record);
    expect(end.stop).toBe(state.stop);
    expect(end.unresolved).toBe(state.open);
    expect(end.decisions).toEqual(state.closed);
  }
});

test("visibility is independent of correctness and does not invent a decision",()=>{
  const {observations,truth}=results;
  const a=visibility("d2",observations.d2,truth);
  expect(a.one.withheld).toEqual(["G","H","J","L"]);
  expect(a.one.falseReturn).toEqual([]);
  const wrong=Object.fromEntries(ids.map(id=>[id,"invalid"]));
  expect(visibility("d2",observations.d2,wrong).one.withheld).toEqual(a.one.withheld);
  const b=visibility("p2",observations.p2,truth);
  expect(b.one.withheld).toEqual([]);
  expect(b.both.withheld).toEqual(["G","J"]);
});
