import type { SkillRef } from "../contracts";

// Only explicitly selected sources make a $name a skill. Keep the same
// boundaries for the editor, draft cleanup and the sent message.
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
  // Some input methods report selection changes after the text change.
  // Only use the prior selection if replacing it explains the new text.
  if (
    selection &&
    selection.end <= before.length &&
    text.length >= selection.start + before.length - selection.end &&
    text.startsWith(before.slice(0, selection.start)) &&
    text.endsWith(before.slice(selection.end))
  ) {
    end -= before.length - selection.end;
  } else {
    // A repeated letter ("@ap" → "@app") belongs to the edit, not the suffix.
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

export function mention(before: string, text: string, selection?: Selection) {
  const end = editedEnd(before, text, selection);
  const token = text.slice(0, end).match(/(?:^|[^A-Za-z0-9._%+@-])(@[^\s@]*)$/)?.[1];
  return token ? { start: end - token.length, end, query: token.slice(1) } : undefined;
}
