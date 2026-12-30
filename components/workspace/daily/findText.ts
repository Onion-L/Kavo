import { TextView, type EditorRange, type TextViewRange } from "nsh/base";
import type { Message } from "../preview";
import { displayText } from "../themeBridge";

export function literal(query: string) {
  return new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
}

export function textHits(text: string, pattern: RegExp) {
  const hits: TextViewRange[] = [];
  for (const match of text.matchAll(pattern)) {
    hits.push({ start: match.index, end: match.index + match[0].length });
  }
  return hits;
}

export function messageReader() {
  const cache = new WeakMap<Message, { text: string; math: boolean; streaming: boolean; plain: string }>();
  return (message: Message, math: boolean, streaming: boolean, required: ReturnType<typeof requiredCharacters>) => {
    if (message.kind === "user") return message.text === "/compact" ? "" : displayText(message.text);
    if (message.kind !== "reply") return "";
    const text = displayText(message.text);
    const saved = cache.get(message);
    if (saved && saved.text === text && saved.math === math && saved.streaming === streaming) return saved.plain;
    for (const character of required) {
      if (typeof character === "string" ? text.includes(character) : character.test(text)) continue;
      if (!text.includes("&") && !text.includes("[^")) return "";
      break;
    }
    const plain = TextView.plainText(TextView.parse(text, { html: false, images: false, math, streaming }));
    cache.set(message, { text, math, streaming, plain });
    return plain;
  };
}

export function requiredCharacters(query: string) {
  const characters = new Set<string>();
  for (const character of query) {
    if (/[\p{L}\p{N}]/u.test(character)) characters.add(character);
    if (characters.size === 4) break;
  }
  return [...characters].map((character) => /[一-鿿]/u.test(character) ? character : new RegExp(character, "iu"));
}

export type FileLocation = { line: number; end: number; column?: number };

export function fileLink(url: string, project: string) {
  const [raw, fragment = ""] = url.replace(/^file:\/\//, "").split("#");
  const decoded = decodeURIComponent(raw);
  const suffix = /:(\d+)(?::(\d+))?$/.exec(decoded);
  const anchor = /^L(\d+)(?:-L?(\d+))?$/i.exec(fragment);
  const base = suffix ? decoded.slice(0, suffix.index) : decoded;
  if (/^[a-z][\w+.-]*:/i.test(base)) return { external: true } as const;
  const prefix = project + "/";
  const path = (base.startsWith(prefix) ? base.slice(prefix.length) : base).replace(/^\.\//, "");
  if (!path || path.startsWith("/") || path.includes("\0") || path.split("/").includes("..")) return;
  const line = Number(anchor?.[1] ?? suffix?.[1]);
  const end = Number(anchor?.[2] ?? line);
  const column = !anchor && suffix?.[2] ? Number(suffix[2]) : undefined;
  const valid = Number.isSafeInteger(line) && line > 0 && Number.isSafeInteger(end) && end >= line &&
    (column === undefined || (Number.isSafeInteger(column) && column > 0));
  return { path, location: valid ? { line, end, column } : undefined };
}

export function lineHits(text: string, pattern: RegExp, add: (range: EditorRange) => void, line = 0) {
  let start = 0;
  let newline = text.indexOf("\n");
  for (const match of text.matchAll(pattern)) {
    while (newline >= 0 && newline < match.index) {
      line++;
      start = newline + 1;
      newline = text.indexOf("\n", start);
    }
    const column = match.index - start;
    add({ start: { line, column }, end: { line, column: column + match[0].length } });
  }
}

export const matchStyle = (current: boolean) => ({
  backgroundColor: current ? "#EBA335" : "#DF9D394D",
  ...(current && { color: "#241703" }),
});
