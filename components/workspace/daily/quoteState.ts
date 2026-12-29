import type { Bounds, TextSelectionEndpoint } from "nsh";
import type { TextViewBlock, TextViewDocument, TextViewInline, TextViewRange } from "nsh/base";
import type { QuoteRef } from "../contracts";
import { excerptLabel, type Excerpt } from "./excerpts";
import type { Chat } from "../daily";

export type { QuoteRef };

export type SelectionQuote = {
  text: string;
  bounds: Bounds;
  scrollY: number;
  start?: number;
  anchor?: TextSelectionEndpoint;
  focus?: TextSelectionEndpoint;
};

export function selectionQuote(
  e: {
    text: string;
    dragging: boolean;
    pageBounds?: Bounds;
    start?: number;
    anchor?: TextSelectionEndpoint;
    focus?: TextSelectionEndpoint;
  },
  scrollY: number,
): SelectionQuote | undefined {
  const text = e.text.trim();
  if (e.dragging || !text || !e.pageBounds) return undefined;
  if (e.pageBounds.size.width <= 0 && e.pageBounds.size.height <= 0) return undefined;
  return {
    text,
    bounds: e.pageBounds,
    scrollY,
    start: e.start,
    anchor: e.anchor,
    focus: e.focus,
  };
}

export function quoteError(count: number, text: string) {
  if (count >= 64) return "每份草稿最多保留 64 条引用，请先移除一条。";
  return new TextEncoder().encode(text).length > 64_000 ? "引用超过 64,000 字节，请缩短选区。" : "";
}

export function commentTooLong(text: string) {
  return new TextEncoder().encode(text).length > 16_000;
}

let excerptId = 0;

export function appendExcerpts(chat: Chat, parts: Excerpt[]) {
  const quotes = [...chat.quotes()];
  if (!parts.length) {
    chat.error.set("请选择包含正文的片段。");
    return false;
  }
  for (const { source, text } of parts) {
    const issue = quoteError(quotes.length, text);
    if (issue) {
      chat.error.set(issue);
      return false;
    }
    quotes.push({
      id: "excerpt-" + Date.now().toString(36) + "-" + ++excerptId,
      turnStart: -1, messageIndex: -1, source, text, comment: "",
    });
  }
  chat.quotes.set(quotes);
  return true;
}

export function quotePreview(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function replyOpening(text: string) {
  return safeSlice(text.trim(), 0, 300).trimEnd();
}

export function formatQuotes(quotes: readonly QuoteRef[]): string {
  if (!quotes.length) return "";
  return quotes
    .map((q) => {
      const quoted = q.text
        .split("\n")
        .map((line) => "> " + line)
        .join("\n");
      const comment = q.comment.trim();
      const label = q.source ? (q.source.kind === "terminal" ? "" : "文件 ") + excerptLabel(q.source, q.text) + "\n" : "";
      return label + quoted + (comment ? "\n" + comment : "");
    })
    .join("\n\n");
}

function safeSlice(text: string, start: number, end: number): string {
  let s = start;
  let e = end;
  if (s > 0 && /[\uDC00-\uDFFF]/.test(text[s])) s++;
  if (e < text.length && e > s && /[\uD800-\uDBFF]/.test(text[e - 1])) e--;
  return text.slice(s, e);
}

export function quoteContext(
  plain: string,
  range: TextViewRange,
  window = 32,
): { prefix?: string; suffix?: string } {
  const prefix = safeSlice(plain, Math.max(0, range.start - window), range.start);
  const suffix = safeSlice(plain, range.end, Math.min(plain.length, range.end + window));
  return {
    ...(prefix ? { prefix } : {}),
    ...(suffix ? { suffix } : {}),
  };
}

function overlapEnd(actual: string, expected: string): number {
  let n = 0;
  const max = Math.min(actual.length, expected.length);
  while (n < max && actual[actual.length - 1 - n] === expected[expected.length - 1 - n]) n++;
  return n;
}

function overlapStart(actual: string, expected: string): number {
  let n = 0;
  const max = Math.min(actual.length, expected.length);
  while (n < max && actual[n] === expected[n]) n++;
  return n;
}

function bestOccurrence(
  haystack: string,
  needle: string,
  hint?: Pick<QuoteRef, "start" | "prefix" | "suffix">,
): number {
  let idx = haystack.indexOf(needle);
  if (idx < 0) return -1;
  if (!hint || (hint.start === undefined && !hint.prefix && !hint.suffix)) return idx;
  let best = idx;
  let bestScore = -1;
  let bestDist = hint.start !== undefined ? Math.abs(idx - hint.start) : idx;
  while (idx >= 0) {
    const score =
      (hint.prefix ? overlapEnd(haystack.slice(Math.max(0, idx - hint.prefix.length), idx), hint.prefix) : 0) +
      (hint.suffix ? overlapStart(haystack.slice(idx + needle.length, idx + needle.length + hint.suffix.length), hint.suffix) : 0);
    const dist = hint.start !== undefined ? Math.abs(idx - hint.start) : idx;
    if (score > bestScore || (score === bestScore && dist < bestDist)) {
      best = idx;
      bestScore = score;
      bestDist = dist;
    }
    idx = haystack.indexOf(needle, idx + 1);
  }
  return best;
}

export function locateQuoteRange(
  plain: string,
  q: Pick<QuoteRef, "text" | "start" | "end" | "prefix" | "suffix">,
): TextViewRange | undefined {
  if (!q.text) return undefined;
  if (
    q.start !== undefined &&
    q.end !== undefined &&
    q.start >= 0 &&
    q.end <= plain.length &&
    plain.slice(q.start, q.end) === q.text
  ) {
    return { start: q.start, end: q.end };
  }
  const found = bestOccurrence(plain, q.text, q);
  return found >= 0 ? { start: found, end: found + q.text.length } : undefined;
}

export type MatchedQuote = { quote: QuoteRef; number: number; range: TextViewRange };

function inlinePlain(nodes: TextViewInline[]): string {
  let out = "";
  for (const n of nodes) {
    if (n.type === "text" || n.type === "keyboard") out += n.text;
    else if (n.type === "code") out += n.code;
    else if (n.type === "break") out += "\n";
    else if (
      n.type === "strong" ||
      n.type === "emphasis" ||
      n.type === "strikethrough" ||
      n.type === "underline" ||
      n.type === "superscript" ||
      n.type === "subscript" ||
      n.type === "small" ||
      n.type === "highlight" ||
      n.type === "textStyle" ||
      n.type === "link"
    ) {
      out += inlinePlain(n.content);
    }
  }
  return out;
}

type Pin = { offset: number; id: string; node: TextViewInline };

function insertPinsInInline(
  nodes: TextViewInline[],
  targets: Pin[],
  cursor: { pos: number },
  placed: Set<string>,
): TextViewInline[] {
  const sorted = [...targets].sort((a, b) => a.offset - b.offset);
  const result: TextViewInline[] = [];
  const flushPins = () => {
    for (const t of sorted) {
      if (!placed.has(t.id) && cursor.pos >= t.offset) {
        placed.add(t.id);
        result.push(t.node);
      }
    }
  };
  flushPins();
  for (const node of nodes) {
    if (node.type === "text") {
      const text = node.text;
      const start = cursor.pos;
      const end = start + text.length;
      const splits = sorted.filter(
        (t) => !placed.has(t.id) && t.offset > start && t.offset < end,
      );
      if (!splits.length) {
        result.push(node);
        cursor.pos = end;
        flushPins();
      } else {
        let local = 0;
        for (const t of splits) {
          const cut = t.offset - start;
          if (cut > local) {
            result.push({ type: "text", text: text.slice(local, cut) });
            local = cut;
          }
          placed.add(t.id);
          result.push(t.node);
        }
        if (local < text.length) result.push({ type: "text", text: text.slice(local) });
        cursor.pos = end;
        flushPins();
      }
    } else if (node.type === "keyboard") {
      result.push(node);
      cursor.pos += node.text.length;
      flushPins();
    } else if (node.type === "code") {
      result.push(node);
      cursor.pos += node.code.length;
      flushPins();
    } else if (node.type === "break") {
      result.push(node);
      cursor.pos += 1;
      flushPins();
    } else if (
      node.type === "strong" ||
      node.type === "emphasis" ||
      node.type === "strikethrough" ||
      node.type === "underline" ||
      node.type === "superscript" ||
      node.type === "subscript" ||
      node.type === "small" ||
      node.type === "highlight" ||
      node.type === "textStyle" ||
      node.type === "link"
    ) {
      result.push({
        ...node,
        content: insertPinsInInline(node.content, targets, cursor, placed),
      });
      flushPins();
    } else {
      result.push(node);
    }
  }
  return result;
}

export function annotateDocument(
  doc: TextViewDocument,
  matches: MatchedQuote[],
  plain: string,
  anchor?: number,
): { doc: TextViewDocument; ranges: TextViewRange[]; placedIds: Set<string> } {
  const placedIds = new Set<string>();
  const ranges = matches.map((m) => m.range);
  if (!matches.length && anchor === undefined) return { doc, ranges, placedIds };

  let cursor = 0;
  const handleInline = (nodes: TextViewInline[]): TextViewInline[] => {
    const text = inlinePlain(nodes);
    if (!text) return nodes;
    const start = plain.indexOf(text, cursor);
    if (start < 0) return nodes;
    cursor = start + text.length;
    const targets: Pin[] = [];
    if (anchor !== undefined && anchor >= start && anchor < cursor) {
      targets.push({ offset: anchor - start, id: "", node: { type: "custom", name: "findAnchor", data: anchor } });
    }
    for (const m of matches) {
      if (placedIds.has(m.quote.id)) continue;
      if (m.range.start >= start && m.range.end <= cursor) {
        targets.push({ offset: m.range.end - start, id: m.quote.id, node: {
          type: "custom", name: "quotePin", data: { id: m.quote.id, number: m.number, comment: m.quote.comment },
        } });
      }
    }
    if (!targets.length) return nodes;
    return insertPinsInInline(nodes, targets, { pos: 0 }, placedIds);
  };

  const handleBlock = (block: TextViewBlock): TextViewBlock => {
    if (block.type === "codeBlock") {
      const start = plain.indexOf(block.code, cursor);
      if (start < 0) return block;
      cursor = start + block.code.length;
      if (anchor === undefined || anchor < start || anchor >= cursor) return block;
      const offset = anchor - start;
      const content = insertPinsInInline(block.content ?? [{ type: "text", text: block.code }], [
        { offset, id: "", node: { type: "custom", name: "findAnchor", data: anchor } },
      ], { pos: 0 }, placedIds);
      return { ...block, content };
    }
    if (block.type === "paragraph" || block.type === "heading") {
      return { ...block, content: handleInline(block.content) };
    }
    if (block.type === "blockquote") {
      return { ...block, children: block.children.map(handleBlock) };
    }
    if (block.type === "list") {
      return {
        ...block,
        items: block.items.map((item) => ({ ...item, children: item.children.map(handleBlock) })),
      };
    }
    if (block.type === "details") {
      return {
        ...block,
        summary: handleInline(block.summary),
        children: block.children.map(handleBlock),
      };
    }
    if (block.type === "table") {
      return {
        ...block,
        head: block.head.map((cell) => ({ ...cell, content: handleInline(cell.content) })),
        rows: block.rows?.map((row) =>
          row.map((cell) => ({ ...cell, content: handleInline(cell.content) })),
        ),
      };
    }
    return block;
  };

  const blocks = doc.blocks.map(handleBlock);
  const footnotes = doc.footnotes?.map((fn) => ({ ...fn, children: fn.children.map(handleBlock) }));
  return { doc: footnotes ? { ...doc, blocks, footnotes } : { ...doc, blocks }, ranges, placedIds };
}
