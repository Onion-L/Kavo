import type { DiffLineRange } from "nsh/base";
import type { ReviewComment } from "../contracts";

type Source = Pick<ReviewComment, "path" | "source"> & {
  patch: string;
  saved?: { key: string; before: string; after: string };
};

export function reviewVersion(file: Source, side: ReviewComment["side"]) {
  if (file.saved) return file.saved.key;
  return /^index ([a-f0-9]+)\.\.([a-f0-9]+)/m.exec(file.patch)?.[side === "old" ? 1 : 2] ?? "";
}

type Row = { index: number; text: string };
type Anchor = { review: ReviewComment; range?: DiffLineRange; changed: boolean };

// Patch line numbers skip undisplayed context, but NSH's selection and
// annotation indices count only displayed rows. Keep only the rows we need.
export function reviewAnchors(reviews: ReviewComment[], file: Source): Anchor[] {
  const relevant = reviews.filter((r) => r.path === file.path && r.source === file.source &&
    (!file.saved || r.version === file.saved.key));
  if (!relevant.length) return [];
  const wanted = { old: new Set<number>(), new: new Set<number>() };
  const rows = { old: new Map<number, Row>(), new: new Map<number, Row>() };
  for (const r of relevant) {
    for (let n = r.start; n <= r.end; n++) wanted[r.side].add(n);
  }
  if (file.saved) {
    for (const side of ["old", "new"] as const) {
      const lines = (side === "old" ? file.saved.before : file.saved.after).split(/\r?\n/);
      for (const n of wanted[side]) {
        if (n <= lines.length) rows[side].set(n, { index: n - 1, text: lines[n - 1] });
      }
    }
  } else {
    let old = 0, next = 0, left = 0, right = 0, inHunk = false;
    for (const [line] of file.patch.matchAll(/[^\n]+/g)) {
      if (line.startsWith("@@ ")) {
        const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
        inHunk = !!header;
        if (header) {
          old = Number(header[1]);
          next = Number(header[2]);
        }
        continue;
      }
      if (!inHunk) continue;
      if (line[0] === " " || line[0] === "-") {
        if (wanted.old.has(old)) rows.old.set(old, { index: left, text: line.slice(1).replace(/\r$/, "") });
        old++;
        left++;
      }
      if (line[0] === " " || line[0] === "+") {
        if (wanted.new.has(next)) rows.new.set(next, { index: right, text: line.slice(1).replace(/\r$/, "") });
        next++;
        right++;
      }
      if (rows.old.size === wanted.old.size && rows.new.size === wanted.new.size) break;
    }
  }
  const versions = { old: reviewVersion(file, "old"), new: reviewVersion(file, "new") };
  return relevant.map((review) => {
    const { side, start, end, code } = review;
    const lines = rows[side];
    const first = lines.get(start);
    const excerpt = code.split(/\r?\n/);
    const matches = first && end - start + 1 === excerpt.length &&
      excerpt.every((text, i) => lines.get(start + i)?.text === text);
    return {
      review,
      range: matches ? { side, start: first.index, end: first.index + end - start } : undefined,
      changed: versions[side] !== review.version,
    };
  });
}
