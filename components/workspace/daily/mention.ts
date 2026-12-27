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
