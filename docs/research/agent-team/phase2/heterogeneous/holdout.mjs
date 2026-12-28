// Additional changes, separate from the 32 original test changes. A witness only
// checks that the mutation changes observable behavior. Never send it to a participant.
export const revision = "8d175984018dac57865e014d98760c5c8c9e2230";
export const extra = {
  H: [
    ['turn.status === "failed"', "false", [["old", [], "c", "fail", "o"]]],
    ['turn.status !== "completed"', 'turn.status === "failed"', [["job", [], "a", "running"]]],
    ['text.trim() === "/compact"', 'text === "/compact"', [[" /compact ", ["x"]]]],
    ["clip(reply, 4000)", "clip(reply, 3999)", [["msg", ["{4000}"]]]],
    ["clip(text.trim(), 2000), reply", "clip(text.trim(), 3000), reply", [["{2050}", []]]],
    ['.replace(/[\\uD800-\\uDBFF]$/, "")', "", [["{1998}🚲x", []]]],
    ['seed = "早期请求\\n" + clip(text.trim(), 2000)', 'seed = ""', [["old", []], ["{2000}", ["{4000}"]], ["{2000}", ["{4000}"]]]],
    ['.filter(Boolean).join("\\n\\n");', '.join("\\n\\n");', [["", ["r"]]]],
  ],
  M: [
    ["A-Za-z0-9", "A-Za-z", ["at", "", "1@qq"]],
    ["._%+@-", "._+@-", ["at", "", "%@q"]],
    ["(@[^\\s@]*)", "(@[^\\s@]+)", ["at", "", "@"]],
    ["\\p{N}", "0-9", ["skills", "$qa２"]],
    ["_.:-", "_.-", ["skills", "$qa:b"]],
    ["(?:^|\\s)\\$", "(?:^| )\\$", ["skills", "a\n$qa"]],
    ["text.startsWith(before.slice(0, selection.start))", "true", ["at", "abcZZ", "@bcZZ", 3, 3]],
    ["before[old - 1] === text[end - 1]", "before[old - 1] === text[end]", ["at", "@a xy", "@ab xy"]],
  ],
  Q: [
    ["count >= 64", "count > 64", ["limit", 64, 3]],
    ["length > 64_000", "length >= 64_000", ["limit", 0, 64000]],
    ["new TextEncoder().encode(text).length", "text.length", ["limit", 0, 64001]],
    ["encode(text.trim())", "encode(text)", ["comment", 16000, true]],
    ["length > 16_000", "length >= 16_000", ["comment", 16000, false]],
    ["new TextEncoder().encode(text.trim()).length", "text.trim().length", ["comment", 16001, false]],
    ["dist < bestDist", "dist > bestDist", ["locate", "x x", "x", { start: 2 }]],
    ["width <= 0", "width < 0", ["pick", "t", false, 0, 0]],
  ],
  L: [
    ["name || id", "name ?? id", ["name", "p/x", ""]],
    ["^gpt-\\d/i", "^gpt-\\d/", ["name", "Gpt-6-foo"]],
    ["-mini$/i", "-mini/", ["name", "gpt-6-mini-alt"]],
    ["-([a-z])/g", "-([a-z])/", ["name", "gpt-6-a-b"]],
    ["label.startsWith", "label.includes", ["name", "aa/foo", "b aa / Model"]],
    ['if (id === "xhigh")', 'if (id.startsWith("xhigh"))', ["effort", "xhigh-max"]],
    ['gap ? " " : ""', "gap", ["effort", "very_high"]],
    ["([a-z])/g, (_, gap", "([a-z])/, (_, gap", ["effort", "very high"]],
  ],
};
