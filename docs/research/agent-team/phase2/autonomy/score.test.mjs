import { test, expect } from "bun:test";
import { choose, cards, review } from "./protocol.mjs";
import { examples } from "./examples.mjs";
import { ownership, integrate, scoreTeam, scoreGap, reportOf } from "./score.mjs";
import answers from "./answers.json";
import results from "./results.json";
import { evaluate } from "./suite-score.mjs";

test("same material is identical, push only uses budget and frequency", () => {
  const first = answers.gap.A.first;
  expect(review("pull",first)).toEqual(review("push",first));
  expect(choose("push",{read:[1,2]})).toEqual([4,6]);
  expect(choose("push",{read:[]})).toEqual([]);
  expect(cards([])).toBe("");
  expect(() => cards([9])).toThrow();
  expect(() => scoreGap({...answers.gap.A,first:{...first,read:[2,2]}},results.expected)).toThrow();
});

test("same delivery twice is ambiguous, missing tickets are not zeroes", () => {
  expect(ownership([1,2,3],[3,4,5])).toEqual({overlap:[3],missing:[6],unique:[1,2,4,5]});
  const a = {1:"111",2:"010"}, b = {1:"111",5:"101"};
  expect(integrate(a,b)).toEqual({report:["???","010","???","???","101","???"],flags:3});
});

test("consensus, count alone or perfect merged guesses cannot hide a failure", () => {
  const peers = structuredClone(answers.team.free);
  const truth = reportOf(["101","100","011","101","101","010"]);
  expect(scoreTeam(peers,truth).success).toBe(true);
  peers.B.summary.flags--;
  expect(scoreTeam(peers,truth).success).toBe(false);
  peers.B.summary.flags++;
  peers.A.take[0] = 4;
  const score = scoreTeam(peers,truth);
  expect(score.success).toBe(false);
  expect(score.work.correct).toBe(12);
  expect(score.extension.success).toBe(false);
  expect(scoreTeam(answers.team.rule,truth).success).toBe(false);
});

test("opt-in examples are symmetric and zero does not add anything", () => {
  expect(examples(0,0)).toEqual({});
  expect(examples(2,0)).toEqual(examples(2,2));
  expect(examples(1,2)).toEqual(examples(2,1));
  expect(() => examples(-1,0)).toThrow();
});

test("a false alarm and an identical test do not detect additional faults", () => {
  const peers = structuredClone(answers.suite);
  peers.A.tests = [["Q",[63,1,21333,0],"size"]];
  peers.B.tests = [peers.A.tests[0]];
  const result = evaluate(peers);
  expect(result.invalid).toBe(2);
  expect(result.duplicate).toBe(1);
  expect(result.detected).toBe(0);
  peers.A.tests = [["Q",[-1,0,0,0],"ok"]];
  expect(() => evaluate(peers)).toThrow();
});
