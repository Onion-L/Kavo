import type { SkillRef } from "../contracts";

export function skillMentions(text: string, skills: SkillRef[]) {
  const matches: { at: number; skill: SkillRef }[] = [];
  if (!skills.length) return matches;
  let end = 0;
  for (const match of text.matchAll(/(?:^|\s)\$/g)) {
    const at = match.index + match[0].length - 1;
    if (at < end) continue;
    const skill = skills.find((s) => text.startsWith(s.name, at + 1) &&
      !/^[\p{L}\p{N}_.:-]/u.test(text.slice(at + 1 + s.name.length)));
    if (!skill) continue;
    matches.push({ at, skill });
    end = at + skill.name.length + 1;
  }
  return matches;
}

export function skillParts(text: string, skills: SkillRef[]) {
  const parts: { text: string; skill?: SkillRef }[] = [];
  let start = 0;
  for (const { at, skill } of skillMentions(text, skills)) {
    if (at > start) parts.push({ text: text.slice(start, at) });
    parts.push({ text: "$" + skill.name, skill });
    start = at + skill.name.length + 1;
  }
  if (start < text.length) parts.push({ text: text.slice(start) });
  return parts;
}

type Selection = { start: number; end: number };

export function editedEnd(before: string, text: string, selection?: Selection) {
  let end = text.length;
  if (
    selection &&
    selection.end <= before.length &&
    text.length >= selection.start + before.length - selection.end &&
    text.startsWith(before.slice(0, selection.start)) &&
    text.endsWith(before.slice(selection.end))
  ) {
    end -= before.length - selection.end;
  } else {
    if (text.startsWith(before) || before.startsWith(text)) return end;
    let start = 0,
      old = before.length;
    while (start < old && start < end && before[start] === text[start]) start++;
    while (end > start && old > start && before[old - 1] === text[end - 1]) {
      end--;
      old--;
    }
  }
  return end;
}

export function tokenWithBoundary(text: string, end: number, marker: "@" | "$") {
  const index = text.lastIndexOf(marker, end - 1);
  return index < 0 || index >= end ? "" : text.slice(Math.max(0, index - 1), end);
}

export function mention(before: string, text: string, selection?: Selection) {
  if (!text.includes("@")) return;
  const end = editedEnd(before, text, selection);
  const token = tokenWithBoundary(text, end, "@").match(/(?:^|[^A-Za-z0-9._%+@-])(@[^\s@]*)$/)?.[1];
  return token ? { start: end - token.length, end, query: token.slice(1) } : undefined;
}
