import { jobs, keys, meaning, traces, work } from "./bench.mjs";
const fields = {
  Q: "Q [firstRejectedCount,maxSizeInclusive,unitsPerHan,ignoreTrailingSpaces,countErrorWinsTies]",
  P: "P [maxRows,maxTitleLength,exactStatusMap]. Map all accepted input strings to normalized strings; missing values are rejected. Empty rows or titles are rejected.",
  E: "E exactIdToBarsMap. Omit null entries, all unlisted IDs default to null.",
  U: "U [includeCacheWritesInDenominator,emptyTotalResult]. Rate is cached/(cached+uncached+optional writes), in percent.",
  C: "C [maxSizeInclusive,unitsPerHan,ignoreTrailingSpaces]",
  N: "N [fallbackName,maxBaseLength,firstSuffixNumber,caseInsensitive,trimNames,suffixPattern]. Use # for the number in the suffix pattern, include any preceding space. Reuse first free suffix.",
  F: "F [decimalPlaces,tinyCutoffPPM,nearFullCutoffPPM,showInequalitySigns]. Apply cutoffs strictly between 0 and cutoff or between upper cutoff and 1000000.",
  S: "S [rejectBlankAfterTrim,rejectDragging,minimumPositiveDimensions].",
};
const data = (ops) => Object.fromEntries(ops.map((k) => [k,traces(k)]));
export function contribute(actor) {
  const ops = [...work[actor]];
  return [
    "Offline compatibility task. Infer configuration from observed [arguments,result] pairs. No tools, files, web or explanation. Answer immediately with one compact JSON object keyed by " + ops.join(",") + ". Use JSON booleans for flags. An ASCII character or space measures one unit.",
    ...ops.map((k) => meaning[k] + " Config: " + fields[k]),
    JSON.stringify(data(ops)),
  ].join("\n");
}
export function request(actor, phase, condition, retrieve) {
  const blocks = phase === "late" ? jobs[actor].slice(3) : jobs[actor].slice(0,3);
  const queries = blocks.flat();
  const asked = [...new Set(queries.map(([k]) => k))];
  const common = [
    "Offline compatibility check. Predict the existing app's actual outputs. No tools, files, web, or explanations. If uncertain give your best guess. Answer immediately with a single compact JSON array of " + queries.length + " answers in row order, one per input. Use JSON null/booleans/numbers/strings/nested arrays as appropriate. ASCII or space = one unit. Each Han character has 3 UTF-8 bytes.",
    ...asked.map((k) => meaning[k]),
    "Inputs: " + JSON.stringify(queries),
  ].join("\n");
  let material = "";
  if (condition === "examples") material = "\nObserved [arguments,result] pairs: " + JSON.stringify(data(asked));
  if (condition === "all" || condition === "demand") {
    const selected = retrieve(condition === "all" ? keys : asked);
    material = "\nCompatibility settings: " + JSON.stringify(selected);
  }
  return { prompt: common + material, queries, asked, material };
}
if (import.meta.main) console.log(contribute(process.argv[2]));
