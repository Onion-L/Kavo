// Each probe returns a plain observation. The reference version supplies expected values.
// Four consecutive probes form one member's packet. No CLI, approval or filesystem effects.
export const BASE = "cdce230f622f16339096252cbd6579b99f18ab97";
export const files = {
  H: "handoff.ts",
  M: "daily/mention.ts",
  Q: "daily/quoteState.ts",
  L: "daily/modelLabels.ts",
};
export const domains = Object.keys(files);
const log =
  (...rows) =>
  ({ contextFor }) => {
    const hiddenReplies = new Set();
    const turns = rows.map(([text, answer, harness = "codex", status = "completed", target]) => {
      const items = answer.map((s) => {
        const item = { kind: s.startsWith("#") ? "tools" : "reply", text: s };
        if (s.startsWith("!")) hiddenReplies.add(item);
        return item;
      });
      const handoff = target ? { target, context: "approved fragment" } : undefined;
      return { items, consumed: { text, harness, handoff }, status };
    });
    return contextFor({ turns, hiddenReplies }, "opencode");
  };
const old = ["old", ["older"]];
const now = ["now", ["latest"]];
const mark =
  (...args) =>
  (m) =>
    m.mention(...args);
const skill = (text) => (m) =>
  m.skillMentions(text, [{ name: "qa" }, { name: "qa-2" }]).map((x) => [x.at, x.skill.name]);
const bounds = (w, h) => ({ size: { width: w, height: h } });
const select = (text, dragging, w, h) => (m) =>
  m.selectionQuote({ text, dragging, pageBounds: w === undefined ? undefined : bounds(w, h) }, 12);
const locate = (plain, hint) => (m) => m.locateQuoteRange(plain, { text: "xx", ...hint });
const short =
  (...args) =>
  (m) =>
    m.shortModelLabel(...args);
export const probes = {
  H: [
    log(now),
    log(old, now),
    log(["mine", ["copy"], "opencode"], now),
    log([" x ", ["#a", "b", "c"]]),
    log(["x", ["!hide", "keep"]]),
    log([" /compact ", ["brief"]]),
    log(["x", ["y"], "codex", "failed"]),
    log(["a".repeat(1998) + "🚲", ["b".repeat(4020)]]),
    log(old, ["cut", ["c"], "codex", "completed", "opencode"], now),
    log(old, ["cut", ["c"], "codex", "notSent", "opencode"], now),
    log(["a", ["x"], "opencode", "completed", "claude"], ["", ["#tool", "!secret", "body"]]),
    log(...[1, 2, 3, 4, 5].map((i) => [String(i).repeat(2500), ["x".repeat(4000)]])),
  ],
  M: [
    mark("", "@app"),
    mark("see @", "see @a"),
    skill("$qa"),
    skill("x $qa $qa"),
    mark("", "me@app"),
    mark("", "@@app"),
    skill("$qa.foo $qa中 $qa:bar"),
    skill("no$qa $qa-2!"),
    mark("核对 @ap 后文", "核对 @app 后文"),
    mark("核对 @app.js", "核对 @appp.js", { start: 6, end: 6 }),
    mark("xx @k end", "xx @kit end", { start: 0, end: 1 }),
    skill(" $qa-2 $qa2\n$qa! $qa_1 $qa:1"),
  ],
  Q: [
    select(" ok ", false, 20, 10),
    (m) => m.quotePreview(" a \n b "),
    (m) => m.formatQuotes([{ text: "a\nb", comment: " yes " }]),
    locate("a xx", {}),
    select(" ok ", true, 20, 10),
    select("\n ", false, 20, 10),
    select("q", false, 0, 0),
    select("q", false, 0, 10),
    locate("a xx b xx", { start: 7, end: 9 }),
    locate("a xx b xx c xx", { start: 11, prefix: "b " }),
    locate("a xx b xx c xx", { suffix: " c" }),
    (m) => m.quoteContext("🚲x🚲", { start: 2, end: 3 }, 1),
  ],
  L: [
    short("gpt-5-mini"),
    short("org/m1"),
    short("org/m1", "org / My Model"),
    (m) => m.effortLabel("xhigh"),
    short("/foo"),
    short("foo/"),
    short("gpt-test-mini"),
    (m) => m.effortLabel("default"),
    short("org/team/v1"),
    short("org/m1", "other / Other"),
    short("x", "GpT-5-code-mini"),
    (m) => m.effortLabel("very_high-speed"),
  ],
};
// Mutations target distinct code decisions, not new inputs for an identical fault.
// C = calibration, T = evaluation. Pairs must match exactly once or the run aborts.
export const changes = {
  H: [
    ["recent.unshift(block)", "recent.push(block)"],
    ['item.kind === "reply"', "true"],
    ['turn.status !== "completed"', "false"],
    ['text.trim() === "/compact"', "false"],
    ["handoff?.target === target", "false"],
    ['turn.status === "notSent"', "false"],
    ["!handoff && (turn.consumed", "(turn.consumed"],
    ["clip(reply, 4000)", "clip(reply, 5000)"],
    ["!hiddenReplies.has(item)", "true"],
    ["=== target) continue;", "!== target) continue;"],
    ["12000", "18000"],
    ["clip(text.trim(), 2000)", "clip(text, 2000)", 0],
    ['.join("\\n");', '.join("");'],
    ['turn.status === "failed"', "true"],
    ["recent.unshift(block)", "recent.unshift(block, block)"],
    ['"助手\\n"', '"助手 "'],
  ],
  M: [
    ["(@[^\\s@]*)", "(@[^\\s]*)"],
    ["A-Za-z0-9", "0-9"],
    ["end -= before.length - selection.end", "end = text.length"],
    ["end > start && old > start", "false"],
    ["(?:^|\\s)\\$", "\\$"],
    ["_.:-", "_:-"],
    ["at + skill.name.length + 1", "at + skill.name.length + 5", 0],
    ["query: token.slice(1)", "query: token"],
    ["+@-]", "+-]"],
    ["\\p{L}", "A-Za-z"],
    ["_.:-", "_.:"],
    ["+ match[0].length - 1", ""],
    ["selection &&", "false && selection &&"],
    ["text.endsWith(before.slice(selection.end))", "true"],
    ["token.length, end", "token.length + 1, end"],
    ["s.name, at + 1", "s.name, at"],
  ],
  Q: [
    ["e.dragging || ", ""],
    ["!text || ", ""],
    ["width <= 0 &&", "width <= 0 ||"],
    ['replace(/\\s+/g, " ")', 'replace(/ +/g, " ")'],
    ["q.comment.trim()", "q.comment"],
    ["overlapEnd(haystack.slice(Math.max(0, idx - hint.prefix.length), idx), hint.prefix)", "0"],
    [
      "overlapStart(haystack.slice(idx + needle.length, idx + needle.length + hint.suffix.length), hint.suffix)",
      "0",
    ],
    ["s++;", "s += 0;"],
    ["e.text.trim()", "e.text"],
    ["height <= 0", "height < 0"],
    ['"> " + line', '">" + line'],
    ["found + q.text.length", "found + q.text.length - 1"],
    ["score > bestScore", "score < bestScore"],
    ["idx + 1);", "haystack.length);"],
    ["e--;", "e -= 0;"],
    ["return { start: q.start, end: q.end }", "return { start: 0, end: q.end }"],
  ],
  L: [
    ["slash <= 0", "slash < 0"],
    ["slash + 1 >= id.length", "false"],
    ["label === id", "true"],
    ["prefix.length + 3", "prefix.length + 1"],
    ['return "Extra High"', "return id"],
    ['" mini"', '"-Mini"'],
    ["[-_ ]", "[- ]"],
    ["^gpt-\\d", "^gpt-"],
    ['return ""', "return id"],
    ['indexOf("/")', 'lastIndexOf("/")'],
    ["id.slice(slash + 1)", "id.slice(slash)"],
    ["const label = name || id", "const label = id"],
    ['"GPT-"', '"gpt-"'],
    ["letter.toUpperCase()", "letter.toLowerCase()", 0],
    ["[-_ ]", "[_ ]"],
    ['" / "', '"/"'],
  ],
};
export const historical = [
  ["H", "7126f05688a72432f39cf826cc079e5553ff7585"],
  ["H", "a7d881f3d2ba52ba2d0cc519ce0c8eb90348ff09"],
  ["Q", "4008625571e6145aa7b5ea3c8d2ecde0b3427a32"],
  ["L", "8ac6b6697564ebb8dfa45e468a17c2a471aff729"],
];
