import type { EditorSelection } from "nsh/base";
import type { ExcerptSource } from "../contracts";

export type Excerpt = { source: ExcerptSource; text: string };

export function hasRange({ anchor, head }: EditorSelection) {
  return anchor.line !== head.line || anchor.column !== head.column;
}

export function editorExcerpts(source: ExcerptSource, text: string, selections: EditorSelection[]): Excerpt[] {
  const offsets = [0];
  for (const match of text.matchAll(/\r\n?|\n/g)) offsets.push(match.index + match[0].length);
  const parts: Excerpt[] = [];
  for (const { anchor, head } of selections) {
    const [start, end] = anchor.line < head.line || (anchor.line === head.line && anchor.column < head.column)
      ? [anchor, head] : [head, anchor];
    if (offsets[start.line] === undefined || offsets[end.line] === undefined) continue;
    const selected = text.slice(offsets[start.line] + start.column, offsets[end.line] + end.column);
    if (!selected.trim()) continue;
    parts.push({
      source: source.kind !== "markdown" && source.line ? { ...source, line: source.line + start.line } : source,
      text: selected,
    });
  }
  return parts;
}

export function terminalSource(number: number, anchor?: string, focus?: string): ExcerptSource {
  const row = Math.min(Number(anchor), Number(focus));
  return { kind: "terminal", number, line: Number.isSafeInteger(row) && row >= 0 ? row + 1 : undefined };
}

export function excerptLabel(source: ExcerptSource, text: string, short = false) {
  const name = source.kind === "terminal" ? "终端 " + source.number :
    (short ? source.path.split("/").at(-1)! : source.path).replace(/[\r\n]/g, " ");
  if (source.kind === "markdown") return name + " · 预览";
  const count = text.replace(/(?:\r\n?|\n)$/, "").split(/\r\n?|\n/).length;
  if (!source.line) return name + " · " + count + " 行";
  const range = count === 1 ? String(source.line) : source.line + "-" + (source.line + count - 1);
  return source.kind === "terminal" ? name + " · 第 " + range + " 行" : name + ":" + range;
}
