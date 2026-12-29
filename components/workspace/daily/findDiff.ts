import type { DiffHunk, DiffSide, EditorRange } from "nsh/base";
import { lineHits } from "./findText";

export type DiffHit = { range: EditorRange; path?: string; side: DiffSide };

export function patchHits(patch: string, path: string, pattern: RegExp, hits: DiffHit[]) {
  let old = 0, next = 0, inHunk = false;
  for (const [row] of patch.matchAll(/[^\n]+/g)) {
    if (row.startsWith("@@ ")) {
      const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(row);
      inHunk = !!header;
      if (header) {
        old = Number(header[1]) - 1;
        next = Number(header[2]) - 1;
      }
      continue;
    }
    if (row.startsWith("diff --git ")) inHunk = false;
    if (!inHunk || !/^[ +-]/.test(row)) continue;
    const side = row[0] === "-" ? "old" : "new";
    lineHits(row.slice(1), pattern, (range) => hits.push({ range, side, path }), side === "old" ? old : next);
    if (row[0] !== "+") old++;
    if (row[0] !== "-") next++;
  }
}

export function savedHits(saved: { before: string; after: string }, hunks: DiffHunk[], pattern: RegExp) {
  const result: DiffHit[] = [];
  const old = saved.before.split("\n");
  const next = saved.after.split("\n");
  let current = 0;
  function add(line: number, side: DiffSide) {
    lineHits((side === "old" ? old : next)[line] ?? "", pattern, (range) => result.push({ range, side }), line);
  }
  for (const hunk of hunks) {
    while (current < hunk.newStart) add(current++, "new");
    for (let i = 0; i < hunk.oldLines; i++) add(hunk.oldStart + i, "old");
  }
  while (current < next.length) add(current++, "new");
  return result;
}
