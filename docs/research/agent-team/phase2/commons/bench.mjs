import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

export const rev = "9a9260b6a5442a4550c6ecc54830d92a90d39fc1";
export const work = { kimi: "QPEU", astra: "CNFS" };
export const keys = [...work.kimi, ...work.astra];
const read = (file) => execFileSync("git", ["--no-replace-objects", "show",
  rev + ":components/workspace/" + file + ".ts"], { encoding: "utf8" });
const ts = new Bun.Transpiler({ loader: "ts" });
async function module(file) {
  let src = read(file);
  if (file === "appearanceTheme") {
    // Inline exactly one pinned data import. No repository working-copy modules.
    const dep = 'import { CODEX_PRESETS, type Swatch } from "./codexThemes";';
    assert(src.startsWith(dep));
    src = read("codexThemes") + "\n" + src.slice(dep.length);
  }
  const js = ts.transformSync(src);
  assert.equal(ts.scanImports(js).length, 0);
  const url = URL.createObjectURL(new Blob([js], { type: "text/javascript" }));
  try { return await import(url); } finally { URL.revokeObjectURL(url); }
}
const quote = await module("daily/quoteState");
const progress = await module("daily/progress");
const theme = await module("appearanceTheme");
const usage = await module("daily/usageData");

const text = (a, h, p) => "x".repeat(a) + "界".repeat(h) + " ".repeat(p);
export const oracle = {
  Q: ([count, ...sizes]) => {
    const message = quote.quoteError(count, text(...sizes));
    assert(!message || message.startsWith("每份") || message.startsWith("引用超过"));
    return !message ? "ok" : message.startsWith("每份") ? "count" : "size";
  },
  P: ([status, rows, length]) => {
    const title = "a".repeat(length);
    const items = progress.parseTodos(Array.from({ length: rows }, () => ({ status, title })));
    return items.length ? [items[0].status, items.length, items[0].title.length] : null;
  },
  E: ([id]) => theme.effortBars(id),
  U: ([uncachedInput, cachedInput, cacheWrite]) => {
    const rate = usage.cacheHitRateOf({ uncachedInput, cachedInput, cacheWrite });
    return rate === null ? null : Math.round(100 * rate);
  },
  C: (sizes) => quote.commentTooLong(text(...sizes)),
  N: ([name, taken]) => theme.uniqueThemeName(name, taken),
  F: ([ppm]) => usage.formatPercent(ppm / 1000000),
  S: ([s, dragging, width, height]) =>
    !!quote.selectionQuote({ text: s, dragging, pageBounds: { size: { width, height } } }, 0),
};

export const meaning = {
  Q: "Q(count already saved,ASCII chars,Han chars,trailing spaces): adding a quote returns ok/count/size (error priority matters).",
  P: "P(status,row count,title length): parse repeated identical todo rows. Return [normalized status,retained rows,retained title length] or null if none. Status codes pending/in_progress/done.",
  E: "E(effort id): number of effort bars or null.",
  U: "U(uncached input,cached input,cache writes): cache hit rate in percent rounded to nearest integer (JS Math.round), or null.",
  C: "C(ASCII chars,Han chars,trailing spaces): is this draft comment too long? Return boolean.",
  N: "N(proposed name,array of existing names): choose the unique theme display name. Return the exact name.",
  F: "F(parts per million): UI percentage string, include the percent sign.",
  S: "S(text,dragging,width,height): is a selection quote offered? Return boolean.",
};
export const evidence = {
  Q: [[0,0,0,0],[63,64000,0,0],[64,1,0,0],[1,64001,0,0],[65,70000,0,0],[4,0,21333,1],[2,0,21333,2],[32,63999,0,3]],
  P: ["queued","pending","in_progress","inProgress","running","done","completed","failed","active","Done","complete","paused"]
    .map((s,i) => [s, 10 + i*9, 120 + i*60]).concat([["done",32,241],["running",33,240],["pending",4,0]]),
  E: ["minimal","low","medium","high","xhigh","max","auto","default","off","High","ultra","none"].map((s) => [s]),
  U: [[10,30,60],[0,0,0],[0,20,20],[60,40,0],[0,0,12],[0,8,0],[1,1,1],[40,0,10]],
  C: [[0,0,0],[16000,0,0],[16001,0,0],[16000,0,20],[1,5333,5],[2,5333,0],[0,5400,0],[0,0,19000]],
  N: [[" Orchid ",[]],[" ",[]],[" Mist ",[" MIST "]],["Frost",["frost","Frost (2)","Frost (4)"]],["Rose",["Rose (2)"]],["",["theme"]],["a".repeat(50),[]]],
  F: [0,1,400,990,1000,12000,250000,888880,999000,999010,999999,1000000].map((v) => [v]),
  S: [["txt",false,12,10],["d",true,5,5],["e",false,0,9],["f",false,7,0],["g",false,0,0],[" ",false,12,12],["h",false,-1,2],["i",false,-1,-1]],
};

// Additional admission checks. No receiver labels enter the library.
export const verify = {
  Q: [[0,1,0,0],[64,64001,0,0],[63,63999,0,1],[55,4,21332,1],[12,0,23000,0],[2,63999,0,0]],
  P: evidence.P.map(([s]) => [s,45,290]).concat([["pending",0,10],["done",1,1],["queued",8,0],["RUNNING",2,10]]),
  E: evidence.E.concat([["MAX"],[""],["very_high"]]),
  U: [[1,2,5],[0,0,0],[5,0,0],[3,1,0],[0,2,8],[0,0,3]],
  C: [[15990,0,22],[1,5333,0],[3,5333,19],[16003,0,0],[15999,0,0],[0,0,0]],
  N: [[" Pond ",["pond"," Pond (2) "]],["",["  theme  ","theme (3)"]],["River",["ocean"]],["b".repeat(45),[]]],
  F: [0,450,1100,150000,732300,999300,1000000].map((v) => [v]),
  S: [["",false,10,9],["x",false,-3,5],["x",false,4,-1],["   ",false,1,2],["x",false,0,0],["x",true,2,3]],
};

// Rows belong to the recipient. Three blocks are scored separately in the
// same context. The fourth is a later, independent handoff with a new API.
export const jobs = {
  astra: [
    [["Q",63,0,21334,0],["P","inProgress",40,300],["U",20,60,40],["Q",64,100,0,0],["P","completed",5,99],["U",0,0,8]],
    [["P","queued",33,241],["U",2,6,2],["Q",65,64010,0,0],["P","active",10,22],["U",0,60,40],["Q",1,63999,0,2]],
    [["U",30,0,70],["Q",62,1,21333,0],["P","running",2,250],["U",3,5,12],["Q",9,7,21331,1],["P","done",50,8]],
    [["E","minimal"],["Q",63,4,21332,0],["E","max"],["Q",64,0,22000,0],["E","xhigh"],["E","HIGH"]],
  ],
  kimi: [
    [["C",1,5333,12],["N"," Fog ",["FOG","fog (2)"]],["F",200],["C",0,5334,0],["N","  ",["Theme","Theme (2)"]],["F",875000]],
    [["N","Sea",["sea ","sea (3)"]],["F",999400],["C",15999,0,11],["N","Sky",["sky (2)"]],["F",324600],["C",15999,1,0]],
    [["F",999900],["C",2,5333,1],["N"," Lime  ",["lime","LIME (2)","lime (3)"]],["F",900],["C",0,5200,420],["N"," ",["White"]]],
    [["S","yes",false,0,16],["C",4,5332,6],["S"," a ",false,8,0],["C",9,5331,0],["S","  ",false,4,9],["S","x",true,8,8]],
  ],
};
export const traces = (key) => evidence[key].map((row) => [row,oracle[key](row)]);
if (import.meta.main) {
  for (const key of keys) console.log(key, JSON.stringify(traces(key)));
}
