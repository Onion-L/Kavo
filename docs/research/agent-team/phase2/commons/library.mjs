// Frozen data language for the eight compatibility jobs. No code from a participant runs.
import { isDeepStrictEqual as same } from "node:util";

const flag = (v) => typeof v === "boolean";
const number = (hi) => (v) => Number.isSafeInteger(v) && v > 0 && v <= hi;
const small = number(4096);
const symbol = (v) => typeof v === "string" && /^[A-Za-z_]{1,25}$/.test(v);
const dict = (test) => (v) => v && Object.getPrototypeOf(v) === Object.prototype &&
  Object.keys(v).length <= 24 && Object.entries(v).every(([key,val]) =>
    symbol(key) && !Object.hasOwn(Object.prototype,key) && test(val));
const types = {
  Q: [small,number(1e6),number(4),flag,flag],
  P: [small,small,dict((x) => ["pending","done","in_progress"].includes(x))],
  U: [flag,(v) => v === null || v === 0],
  C: [number(1e6),number(4),flag],
  N: [symbol,number(100),number(99),flag,flag,(s) => [" (#)","-#"," #"," (#.)"].includes(s)],
  F: [number(5),number(1e6),number(1e6),flag],
  S: [flag,flag,number(2)],
};
export function valid(key, value) {
  if (key === "E") return !!dict(number(10))(value);
  return Object.hasOwn(types,key) && Array.isArray(value) &&
    value.length === types[key].length && types[key].every((test,i) => test(value[i]));
}
const names = {
  Q: ["firstRejectedCount","maxSizeInclusive","unitsPerHan","ignoreTrailingSpaces","countErrorWinsTies"],
  P: ["maxRows","maxTitleLength","exactStatusMapRejectOthersOrEmpty"],
  U: ["includeCacheWritesInDenominator","emptyTotalResult"],
  C: ["maxSizeInclusive","unitsPerHan","ignoreTrailingSpaces"],
  N: ["fallbackName","maxBaseLength","firstSuffixNumber","caseInsensitive","trimNames","suffixPattern"],
  F: ["decimalPlaces","tinyCutoffPPM","nearFullCutoffPPM","showInequalitySigns"],
  S: ["rejectBlankAfterTrim","rejectDragging","minimumPositiveDimensions"],
};
const lookup = (map,id) => Object.hasOwn(map,id) ? map[id] : null;
export function apply(k, rule, input) {
  if (!valid(k,rule)) throw Error("Invalid configuration");
  const [x,y,z,w] = input;
  switch (k) {
    case "Q": {
      const [count,limit,unit,trim,first] = rule;
      const large = y + z*unit + (trim ? 0 : w) > limit;
      return x >= count && (first || !large) ? "count" : large ? "size" : "ok";
    }
    case "P": {
      const code = lookup(rule[2],x);
      return !code || !y || !z ? null : [code, Math.min(y,rule[0]), Math.min(z,rule[1])];
    }
    case "E": return lookup(rule,x);
    case "U": {
      const n = x + y + (rule[0] ? z : 0);
      return n > 0 ? Math.round(y / n * 100) : rule[1];
    }
    case "C": return x + y*rule[1] + (rule[2] ? 0 : z) > rule[0];
    case "N": {
      const [fallback,max,first,fold,trim,pattern] = rule;
      const norm = (s) => trim ? s.trim() : s;
      const canonical = (s) => fold ? norm(s).toLowerCase() : norm(s);
      const taken = new Set(y.map(canonical));
      const base = norm(x).slice(0,max) || fallback;
      let candidate = base;
      for (let i=first; taken.has(canonical(candidate)); i++) {
        if (i >= 1000) return base;
        const suffix = pattern.replace("#", String(i));
        candidate = base.slice(0,48 - suffix.length) + suffix;
      }
      return candidate;
    }
    case "F": {
      const [digits,lo,hi,sign] = rule;
      const pct = (n) => (n/1e6*100).toFixed(digits) + "%";
      if (sign && x > 0 && x < lo) return "<" + pct(lo);
      if (sign && x > hi && x < 1e6) return ">" + pct(hi);
      return pct(x);
    }
    case "S": return !(rule[0] && !x.trim()) && !(rule[1] && y) &&
      Number(z > 0) + Number(w > 0) >= rule[2];
  }
}

// Work completion hook. Only a project-selected operation and bounded values can enter.
// Tests come from the harness, never from a contributing agent.
export function capture(db, job, submissions, tests) {
  const events = [];
  for (const key of job.ops) {
    const config = submissions[key];
    const cases = tests[key];
    let status;
    if (!valid(key,config)) status = "invalid";
    else if (!cases?.length || cases.some(([args,out]) => !same(apply(key,config,args),out))) {
      status = "failed";
    } else {
      const id = [job.project,job.revision,key];
      const existing = db.find((row) => same(row.id,id));
      if (!existing) {
        db.push({ id, config:structuredClone(config), author:job.author, tested:cases.length, state:"active" });
        status = "accepted";
      } else if (existing.state !== "active" || !same(existing.config,config)) {
        existing.state = "conflict";
        status = "conflict";
      } else status = "duplicate";
    }
    events.push({ key, status });
  }
  return events;
}

// The caller supplies trusted access context. Unknown projects and revisions never fall back.
export function retrieve(db, scope, ops, asData=false) {
  const result = {};
  for (const key of new Set(ops)) {
    if (!scope.allowed.includes(key)) continue;
    const matches = db.filter((row) => same(row.id,[scope.project,scope.revision,key]));
    if (matches.length !== 1 || matches[0].state !== "active") continue;
    const rule = matches[0].config;
    if (!valid(key,rule)) continue;
    result[key] = asData ? structuredClone(rule) : key === "E"
      ? { exactBarsMapElseNull:structuredClone(rule) }
      : Object.fromEntries(names[key].map((name,i) => [name,structuredClone(rule[i])]));
  }
  return result;
}
