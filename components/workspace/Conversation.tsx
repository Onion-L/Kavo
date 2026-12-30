import {
  Clipboard, cleanup, computed, effect, linkedSignal, List, Overlay, reduceMotion, Scroll, signal, Text, View,
  type Bounds, type ListRef, type ViewRef,
} from "nsh";
import { Button, TextView, type TextViewRange, type TextViewRef } from "nsh/base";
import { Tooltip } from "../ui";
import { Action, appearance, font, Icon, Label, muted, t, themePalette, tones, tc, foreground } from "./controls";
import { projectTurns, type Turn } from "./turns";
import type { Message } from "./preview";
import type { Chat, Daily } from "./daily";
import { ReviewCards } from "./daily/ReviewCards";
import { Attachments } from "./daily/Attachments";
import { skillParts } from "./daily/mention";
import { conversationColumn, conversationGutter } from "./daily/layout";
import { clockTime, elapsed, promptLink, replyTime, workLabel } from "./daily/timeline";
import type { SkillRef, Turn as SavedTurn } from "./contracts";
import {
  annotateDocument, locateQuoteRange, quoteContext, quoteError, replyOpening, selectionQuote, type MatchedQuote,
  type QuoteRef, type SelectionQuote,
} from "./daily/quoteState";
import { QuotePin, type EditingQuote } from "./daily/Quotes";
import { withCodeWrap } from "./appearanceTheme";
import { displayText, fontSizes, fontWeights, fontSmoothing } from "./themeBridge";
import { TimelineMinimap, minimapTargetOffset } from "./daily/Minimap";
import { FindBar, findIn, type Finder } from "./daily/FindBar";
import { fileLink, literal, messageReader, requiredCharacters, textHits, type FileLocation } from "./daily/findText";
import { compactionTime, type Approval } from "./codex";
import { ChangedFiles, Tools } from "./Tools";
import { Questions } from "./daily/Questions";
import { BackgroundTasks } from "./daily/BackgroundTasks";
import type { ToolRecord } from "./codex";
import { harnessLabel } from "./handoff";
import { motion, pressClass, pressTransition } from "./motion";

export { quotePreview, selectionQuote, type QuoteRef, type SelectionQuote } from "./daily/quoteState";

type Props = {
  app: Daily;
  chat: Chat;
  height?: number;
  rightInset?: number;
  hidden?: boolean;
  finder?: Finder;
  onFile?: (path: string, changes?: boolean, turnKey?: string, location?: FileLocation) => void;
  onEditQuote?: (editing: EditingQuote | undefined) => void;
  onReply?: () => void;
  jumpRef?: (jump: (start: number) => void) => void;
  editingQuote?: EditingQuote;
  blocked?: boolean;
  onRewind?: (turn: SavedTurn) => void;
  onTask?: (record: ToolRecord) => void;
  onStopTask?: (record: ToolRecord) => void;
};

function background(groups: Turn["tools"]) {
  return groups.flatMap((group) => group.calls()).filter((call) => call.value().background);
}

function unsentAttachments(message: Message) {
  return message.kind === "status" ? message.attachments ?? [] : [];
}

function unsentReviews(message: Message) {
  return message.kind === "status" ? message.reviews : undefined;
}

function statusText(text: string, turn: Turn) {
  if (text === "Stopped") return "已停止";
  if (text === "Codex finished without a text reply.") return "Codex 已结束本轮，没有文字回复。";
  if (text === "OpenCode finished without a text reply.") {
    return turn.tools.length
      ? "OpenCode 已结束本轮，没有文字回复。"
      : "OpenCode 未返回文字。请检查当前模型是否可用，或切换模型。";
  }
  return text;
}

function link(p: Props, url: string) {
  try {
    const file = fileLink(url, p.chat.project.path);
    if (file && "external" in file) {
      void Clipboard.writeText(url);
      p.chat.error.set("外部链接已复制");
      return;
    }
    if (file) p.onFile?.(file.path, false, undefined, file.location);
    else p.chat.error.set("请在项目内选择文件");
  } catch {
    p.chat.error.set("无法解析文件路径");
  }
}

type NumberedQuote = { quote: QuoteRef; number: number };
type Hit = TextViewRange & { index: number; turn: number };
const noQuotes: NumberedQuote[] = [];

export function replyDocuments() {
  const recent = new Map<string, { math: boolean; document: ReturnType<typeof TextView.parse> }>();
  return (text: string, math: boolean, streaming: boolean) => {
    const reusable = !streaming && text.length <= 8192;
    const saved = reusable ? recent.get(text) : undefined;
    if (saved && saved.math === math) return saved.document;
    const document = TextView.parse(text, { html: false, images: false, math, streaming });
    if (reusable) {
      if (!saved && recent.size >= 32) recent.delete(recent.keys().next().value!);
      recent.set(text, { math, document });
    }
    return document;
  };
}

function answerMatches(parsed: ReturnType<typeof TextView.parse>, items: NumberedQuote[], anchor?: number) {
  if (!items.length && anchor === undefined) return { doc: parsed, ranges: [], placedIds: new Set<string>() };
  const plain = TextView.plainText(parsed);
  const matches: MatchedQuote[] = [];
  for (const item of items) {
    const range = locateQuoteRange(plain, item.quote);
    if (range) matches.push({ quote: item.quote, number: item.number, range });
  }
  return annotateDocument(parsed, matches, plain, anchor);
}

function Answer(p: {
  app: Daily;
  index: number;
  text: string;
  size: number;
  streaming: boolean;
  markdown?: ReturnType<typeof replyDocuments>;
  hits: Hit[];
  current?: Hit;
  onFind: (view: ViewRef, hit: Hit) => Promise<void>;
  quotes: NumberedQuote[];
  onPin: (id: string, bounds: Bounds) => void;
  onLink: (url: string) => void;
}) {
  const prefs = p.app.device.values;
  const text = computed(() => p.text);
  const streaming = computed(() => p.streaming);
  const math = computed(() => prefs().mathRendering);
  const wrap = computed(() => prefs().wordWrap);
  const parsed = computed(() => p.markdown ? p.markdown(text(), math(), streaming()) : {
    blocks: [{ type: "paragraph" as const, content: [{ type: "text" as const, text: text() }] }],
  });
  const wrapped = computed(() => withCodeWrap(parsed(), wrap()));
  let view: TextViewRef;
  const active = computed(() => p.current?.index === p.index ? p.current : undefined);
  const pending = linkedSignal(active);
  const annotated = computed(() => answerMatches(wrapped(), p.quotes, pending()?.start));
  effect(() => {
    const hit = active();
    if (!hit) return;
    const frame = requestAnimationFrame(() => view.revealRange(hit));
    return () => cancelAnimationFrame(frame);
  });
  return (
    <TextView
      ref={(node) => (view = node)}
      testID={p.markdown ? "message-" + p.index : undefined}
      document={annotated().doc}
      searchMatches={p.hits.length ? p.hits : annotated().ranges}
      currentSearchMatch={active() ? p.hits.findIndex((hit) => hit.start === active()?.start) : undefined}
      selectable
      links="report"
      onLinkPress={({ url }) => p.onLink(url)}
      codeBlockActions={[{ id: "copy", label: "复制代码" }]}
      renderCustom={(node) => {
        if (node.name === "findAnchor") {
          return <View class="size-px" ref={(ref) => {
            const hit = pending();
            if (hit && hit.start === node.data) void p.onFind(ref, hit).then(() => {
              if (pending() === hit) pending.set(undefined);
            });
          }} />;
        }
        if (node.name !== "quotePin" || !node.data || typeof node.data !== "object") return <></>;
        const data = node.data as { id: string; number: number; comment?: string };
        return (
          <QuotePin
            inline
            number={data.number}
            comment={data.comment}
            onPress={(bounds) => p.onPin(data.id, bounds)}
          />
        );
      }}
      styles={{
        root: {
          fontFamily: font.content,
          fontWeight: fontWeights().content(),
          fontSize: p.size,
          lineHeight: p.size + (p.markdown ? 11 : 10),
          color: p.markdown ? themePalette().inkSoft : themePalette().bubbleInk,
          fontSmoothing: prefs().fontSmoothing ? "antialiased" : undefined,
        },
        strong: { color: themePalette().ink, fontWeight: 600 },
        code: { fontFamily: font.code, fontWeight: fontWeights().code(), fontSize: fontSizes().code(), backgroundColor: themePalette().inlineBg },
        codeBlock: { backgroundColor: themePalette().codeBg, borderRadius: 10, padding: 12 },
        codeBlockCode: {
          fontFamily: font.code,
          fontWeight: fontWeights().code(),
          fontSize: fontSizes().code(),
          lineHeight: Math.round(fontSizes().code() * 1.6),
          color: themePalette().codeInk,
        },
        link: { color: themePalette().link },
        searchMatch: { backgroundColor: p.hits.length ? "#DF9D394D" : "#2554A8" },
        currentSearchMatch: { backgroundColor: "#EBA335", color: "#241703" },
      }}
    />
  );
}

function UserText(p: {
  text: string;
  skills: SkillRef[];
  size: number;
  quotes: NumberedQuote[];
  onPin: (id: string, bounds: Bounds) => void;
}) {
  const segments = computed(() => {
    const parts = skillParts(p.text, p.skills);
    if (!p.quotes.length) return { parts, matches: [] as MatchedQuote[] };
    const matches: MatchedQuote[] = [];
    for (const item of p.quotes) {
      const range = locateQuoteRange(p.text, item.quote);
      if (range) matches.push({ quote: item.quote, number: item.number, range });
    }
    matches.sort((a, b) => a.range.start - b.range.start);
    return { parts, matches };
  });
  return (
    <Text
      style={{
        fontFamily: font.content,
        fontWeight: fontWeights().content(),
        fontSmoothing: fontSmoothing() ? "antialiased" : undefined,
        color: themePalette().bubbleInk,
        fontSize: p.size,
        lineHeight: p.size + 10,
      }}
    >
      <If when={segments().matches.length} else={
        <Each of={segments().parts} key="index">
          {(part) => (
            <Text style={part().skill ? {
              fontWeight: 500, color: themePalette().skillInk, backgroundColor: themePalette().skillBg,
            } : {}}>{part().text}</Text>
          )}
        </Each>
      }>
        {() => {
          const nodes: ({ kind: "text"; text: string; highlighted: boolean } | { kind: "pin"; quote: QuoteRef; number: number })[] = [];
          let cursor = 0;
          for (const m of segments().matches) {
            if (m.range.start < cursor) continue;
            if (m.range.start > cursor) {
              nodes.push({ kind: "text", text: p.text.slice(cursor, m.range.start), highlighted: false });
            }
            nodes.push({ kind: "text", text: p.text.slice(m.range.start, m.range.end), highlighted: true });
            nodes.push({ kind: "pin", quote: m.quote, number: m.number });
            cursor = m.range.end;
          }
          if (cursor < p.text.length) {
            nodes.push({ kind: "text", text: p.text.slice(cursor), highlighted: false });
          }
          return (
            <Each of={nodes} key="index">
              {(node) => (
                <If when={node().kind === "pin"} else={
                  <Text style={node().kind === "text" && (node() as { highlighted: boolean }).highlighted
                    ? { backgroundColor: "#2554A8" } : {}}>
                    {(node() as { text: string }).text}
                  </Text>
                }>
                  <QuotePin
                    inline
                    number={(node() as { number: number }).number}
                    comment={(node() as { quote: QuoteRef }).quote.comment}
                    onPress={(bounds) => p.onPin((node() as { quote: QuoteRef }).quote.id, bounds)}
                  />
                </If>
              )}
            </Each>
          );
        }}
      </If>
    </Text>
  );
}

function Elapsed(p: { since: number }) {
  const now = signal(performance.now());
  const timer = setInterval(() => now.set(performance.now()), 1000);
  cleanup(() => clearInterval(timer));
  return <Label color={muted} size={12}>{elapsed(now() - p.since, appearance().chinese())}</Label>;
}

function ReplyTime(p: { ms?: number }) {
  return (
    <If when={p.ms === undefined ? undefined : replyTime(p.ms)}>
      {(stamp) => (
        <View testID="reply-time" tooltip={<Tooltip>{stamp().full}</Tooltip>}>
          <Label literal size={12.5} color={muted}>{stamp().label}</Label>
        </View>
      )}
    </If>
  );
}

function ReplyProgress() {
  return (
    <View
      testID="reply-progress"
      class="select-none flex-row items-center gap-1 h-[26px] self-start"
      role="status"
      accessibilityLabel={t("Running")}
    >
      <Each of={[0, 160, 320]}>
        {(delay) => (
          <View
            class="size-[5px] rounded-full"
            style={{
              backgroundColor: tones().muted,
              animationName: reduceMotion() ? "none" : "pulse",
              animationDuration: 1200,
              animationDelay: delay(),
              animationTimingFunction: "ease-in-out",
              animationIterationCount: "infinite",
              animationFrameRate: 30,
            }}
          />
        )}
      </Each>
    </View>
  );
}

const anchors = new WeakMap<Chat, { index: number; offset: number }>();
const followDistance = 42;

export function Conversation(p: Props) {
  const prefs = p.app.device.values;
  const textSize = () => prefs().textSize;
  const turnsOf = projectTurns();
  const turns = computed(() => turnsOf(p.chat.messages()));
  const markdown = replyDocuments();
  const read = messageReader();
  const search = findIn(() => p.finder, "chat", (query) => {
    const pattern = literal(query);
    const required = requiredCharacters(query);
    const messages = p.chat.messages();
    const math = prefs().mathRendering;
    const hits: Hit[] = [];
    let turn = 0;
    const list = turns();
    for (const [index, message] of messages.entries()) {
      if (index === list[turn + 1]?.start) turn++;
      const plain = read(message, math, index === messages.length - 1 && p.chat.codex.busy(), required);
      if (!plain) continue;
      for (const range of textHits(plain, pattern)) hits.push({ ...range, index, turn });
    }
    return hits;
  }, (item, target) => item.index === target.index && item.start === target.start);
  const byMessage = computed(() => {
    const result = new Map<number, Hit[]>();
    for (const hit of search.hits()) {
      if (!result.has(hit.index)) result.set(hit.index, []);
      result.get(hit.index)!.push(hit);
    }
    return result;
  });
  const none: Hit[] = [];
  const hitsFor = (index: number) => byMessage().get(index) ?? none;
  let previousHit: Hit | undefined;
  const selectedHit = computed(() => {
    const hit = search.current();
    if (hit && previousHit && hit.index === previousHit.index && hit.turn === previousHit.turn &&
      hit.start === previousHit.start && hit.end === previousHit.end) return previousHit;
    previousHit = hit;
    return hit;
  });
  const goalCard = () => p.chat.codex.harness() === "codex" && !!p.chat.codex.goal();
  const closingCard = () => {
    const last = turns().at(-1);
    return !!last && background(last.tools).length > 0;
  };
  const compact = () => (p.height ?? 900) <= 770;
  const turnGap = () => (compact() ? 14 : 18);
  function statusLabel() {
    const { codex } = p.chat;
    if (codex.stopping()) return "正在停止…";
    if (codex.approvals().length) return "等待你确认";
    if (codex.questions().length) return "等待你回答";
    if (codex.steering()) return "正在确认补充消息…";
    if (codex.compacting()) return "正在压缩上下文…";
    if (codex.status() === "working") return "";
    return "正在连接 " + harnessLabel(codex.harness()) + "…";
  }
  const hovered = signal<() => Turn>();
  const userHover = signal<() => Turn>();
  const textExpansion = new WeakMap<Turn, Turn["tools"][number]["expanded"]>();
  function fold(turn: Turn) {
    const label = workLabel(turn.user?.turn, appearance().chinese());
    if (!label || (!turn.intermediate && !turn.tools.some((g) => g.calls().some((c) => !c.value().background)))) return;
    let expanded = turn.tools[0]?.expanded ?? textExpansion.get(turn);
    if (!expanded) {
      expanded = signal<boolean>();
      textExpansion.set(turn, expanded);
    }
    return { start: turn.start, label, expanded };
  }
  function visibleBody(turn: Turn) {
    if (!turn.intermediate) return turn.body;
    const details = fold(turn);
    if (!details || (details.expanded() ?? prefs().expandTools)) return turn.body;
    return turn.body.filter(({ index, message }) =>
      message.kind !== "reply" || index === turn.answerIndex || index === selectedHit()?.index);
  }
  const fading = signal<number>();
  effect(() => {
    if (fading() === undefined) return;
    const timer = setTimeout(() => fading.set(undefined), motion.hover);
    return () => clearTimeout(timer);
  });
  const copied = signal<{ start: number; action: "reply" | "message" | "link"; text: string }>();
  effect(() => {
    if (!copied()) return;
    const timer = setTimeout(() => copied.set(undefined), 1600);
    return () => clearTimeout(timer);
  });
  let copying = 0;
  async function copy(turn: Turn, action: "reply" | "message" | "link" = "reply") {
    const owner = p.chat;
    if (p.blocked || p.app.chat() !== owner) return;
    const text = displayText(action === "reply" ? turn.answer : turn.user?.text ?? "");
    const value = action === "link" ? promptLink(text) : text;
    if (!value) return;
    const ticket = ++copying;
    const result = await Clipboard.writeText(value).catch(() => "failed");
    if (ticket !== copying || owner !== p.chat || p.app.chat() !== owner) return;
    copied.set({
      start: turn.start, action,
      text:
        result === "written"
          ? action === "reply" ? "回复已复制" : action === "link" ? "链接已复制" : "消息已复制"
          : result === "requested"
            ? "已请求复制"
            : "请选中正文复制",
    });
  }
  let scroll: ListRef;
  let root: ViewRef;
  const area = signal<Bounds>();
  const viewable = signal<ReadonlySet<number>>(new Set());
  const windowTop = signal(0);
  const following = signal(p.chat.follow);
  const saved = p.chat.follow ? undefined : anchors.get(p.chat);
  let restoring = !p.chat.follow;
  let reading = 0;
  let returning = false;
  const quote = signal<SelectionQuote>();
  let quoteKey: string | undefined;
  let dismissedKey: string | undefined;
  let liveY = p.chat.scrollY;
  let userScrolling = false;
  cleanup(() => { reading++; quote.set(undefined); });
  let displayed = p.chat;
  effect(() => {
    if (displayed === p.chat && !p.hidden) return;
    displayed = p.chat;
    userHover.set(undefined);
    if (p.hidden) hovered.set(undefined);
    copying++;
    reading++;
    returning = false;
    following.set(true);
    fading.set(undefined);
    copied.set(undefined);
    quoteKey = undefined;
    dismissedKey = undefined;
    liveY = 0;
    userScrolling = false;
    quote.set(undefined);
    scroll.clearSelection();
    if (p.hidden) return;
    p.onEditQuote?.(undefined);
    scroll.scrollToEnd({ animated: false });
  });
  effect(() => {
    if (!p.blocked) return;
    dismissedKey = quoteKey;
    quote.set(undefined);
  });
  function selectionKey(e: { text: string; start?: number }) {
    return e.start !== undefined ? "s" + e.start + ":" + e.text : "t" + e.text;
  }
  function onSelectionChange(e: {
    text: string;
    start?: number;
    dragging: boolean;
    pageBounds?: Bounds;
    anchor?: { key: string; offset: number };
    focus?: { key: string; offset: number };
  }) {
    if (p.hidden) return;
    const key = selectionKey(e);
    if (e.dragging || !e.text.trim()) dismissedKey = undefined;
    const next = selectionQuote(e, liveY);
    if (!next || dismissedKey === key) {
      quote.set(undefined);
      return;
    }
    quoteKey = key;
    quote.set(next);
  }
  function dismissBar() {
    if (quote()) dismissedKey = quoteKey;
    quote.set(undefined);
  }
  function cancelSelection() {
    dismissedKey = undefined;
    quote.set(undefined);
    scroll.clearSelection();
  }
  function turnKey(turn: Turn, index: number) {
    const user = turn.user;
    const key = p.chat.log.last && user?.turn ? JSON.stringify([user.turn.key, user.itemId]) : index;
    return p.chat.id + ":" + key;
  }
  function turnFromKey(key: string | undefined) {
    if (!key) return undefined;
    const prefix = p.chat.id + ":";
    if (!key.startsWith(prefix)) return undefined;
    const suffix = key.slice(prefix.length);
    if (suffix.startsWith("[")) return turns().find((turn, i) => turnKey(turn, i) === key);
    return turns()[Number(suffix)];
  }
  function resolveTarget(q: SelectionQuote): {
    turnStart: number;
    messageIndex: number;
    start?: number;
    end?: number;
    prefix?: string;
    suffix?: string;
  } {
    const allTurns = turns();
    const candidates = [turnFromKey(q.anchor?.key), turnFromKey(q.focus?.key)]
      .filter((t): t is Turn => !!t);
    const searchTurns = candidates.length ? candidates : allTurns;
    for (const turn of searchTurns) {
      if (turn.user && displayText(turn.user.text).includes(q.text)) {
        const range = locateQuoteRange(displayText(turn.user.text), { text: q.text, start: q.start });
        const context = range ? quoteContext(displayText(turn.user.text), range) : {};
        return { turnStart: turn.start, messageIndex: turn.start, start: range?.start, end: range?.end, ...context };
      }
      for (const item of turn.body) {
        if (item.message.kind !== "reply") continue;
        const plain = TextView.plainText(parseReply(item.message.text));
        if (plain.includes(q.text)) {
          const range = locateQuoteRange(plain, { text: q.text, start: q.start });
          const context = range ? quoteContext(plain, range) : {};
          return { turnStart: turn.start, messageIndex: item.index, start: range?.start, end: range?.end, ...context };
        }
      }
    }
    const fallbackTurn = candidates[0]?.start ?? -1;
    return { turnStart: fallbackTurn, messageIndex: -1 };
  }
  function parseReply(text: string) {
    return markdown(displayText(text), prefs().mathRendering, false);
  }
  const numberedQuotes = computed(() => p.chat.quotes()
    .filter((q) => !q.reply)
    .map((quote, i) => ({ quote, number: i + 1 })));
  function quotesForMessage(index: number) {
    const items = numberedQuotes();
    return items.length ? items.filter((entry) => entry.quote.messageIndex === index) : noQuotes;
  }
  function fallbackPinsForTurn(turn: Turn) {
    return numberedQuotes().filter((entry) => {
      if (entry.quote.turnStart !== turn.start) return false;
      if (entry.quote.messageIndex < 0) return true;
      if (entry.quote.messageIndex === turn.start && turn.user) {
        return !locateQuoteRange(displayText(turn.user.text), entry.quote);
      }
      const bodyItem = turn.body.find((b) => b.index === entry.quote.messageIndex);
      if (!bodyItem || bodyItem.message.kind !== "reply") return true;
      const info = answerMatches(parseReply(bodyItem.message.text), [entry]);
      return !info?.placedIds.has(entry.quote.id);
    });
  }
  function openComment(id: string, bounds: Bounds) {
    if (p.blocked || p.app.chat() !== p.chat) return;
    userScrolling = false;
    p.onEditQuote?.({ id, anchor: bounds, scrollY: liveY });
  }
  let quoteSerial = 0;
  async function reply(turn: Turn) {
    if (p.blocked || p.app.chat() !== p.chat) return;
    const chat = p.chat;
    if (chat.log.before() && turn.user?.turn) {
      if (!await p.app.loadEarlier(chat, true) || chat !== p.app.chat() || chat !== p.chat || p.blocked) return;
      const restored = turns().find((item) => item.user === turn.user);
      if (!restored) return;
      turn = restored;
    }
    const plain = TextView.plainText(parseReply(turn.answer));
    const text = replyOpening(plain.trim() || displayText(turn.answer));
    const quotes = p.chat.quotes().filter((q) => !q.reply);
    const issue = quoteError(quotes.length, text);
    if (issue) return p.chat.error.set(issue);
    if (!text) return;
    p.chat.quotes.set([...quotes, {
      id: "q-" + Date.now().toString(36) + "-" + (++quoteSerial),
      reply: true, turnStart: turn.start, messageIndex: turn.answerIndex, text, comment: "",
    }]);
    dismissBar();
    scroll.clearSelection();
    p.onReply?.();
  }
  async function addQuote() {
    const q = quote();
    if (!q || !q.text || p.app.chat() !== p.chat || p.blocked) return;
    const chat = p.chat;
    if (chat.log.before() && (!await p.app.loadEarlier(chat, true) || chat !== p.app.chat() || chat !== p.chat || p.blocked)) return;
    const issue = quoteError(p.chat.quotes().length, q.text);
    if (issue) {
      p.chat.error.set(issue);
      dismissBar();
      return;
    }
    const target = resolveTarget(q);
    const id = "q-" + Date.now().toString(36) + "-" + (++quoteSerial);
    p.chat.quotes.update((list) => [
      ...list,
      {
        id,
        turnStart: target.turnStart,
        messageIndex: target.messageIndex,
        text: q.text,
        start: target.start,
        end: target.end,
        prefix: target.prefix,
        suffix: target.suffix,
        comment: "",
      },
    ]);
    dismissBar();
    scroll.clearSelection();
    openComment(id, q.bounds);
  }
  function end() {
    returning = !reduceMotion();
    reading++;
    p.chat.follow = true;
    following.set(true);
    scroll.scrollToEnd({ animated: returning });
  }
  function jump(index: number) {
    if (index < 0 || p.blocked) return;
    scroll.scrollToIndex({
      index,
      viewOffset: minimapTargetOffset - (index ? turnGap() : 0),
      animated: !reduceMotion(),
    });
  }
  effect(() => {
    if (!p.hidden) p.jumpRef?.((start) => jump(turns().findIndex((turn) => turn.start === start)));
  });
  function remember() {
    const ticket = ++reading;
    void scroll.measureScrollPosition().then((position) => {
      if (position && ticket === reading && !p.chat.follow) anchors.set(p.chat, position);
    });
  }
  function positionOf(chat: Chat) {
    return { chat, y: chat.scrollY, follow: chat.follow, anchor: anchors.get(chat) };
  }
  function restore(previous: ReturnType<typeof positionOf>) {
    const frame = requestAnimationFrame(() => {
      if (previous.chat !== p.chat) return;
      if (previous.follow) scroll.scrollToEnd({ animated: false });
      else if (previous.anchor && previous.anchor.index < turns().length) {
        scroll.scrollToIndex({ index: previous.anchor.index, viewOffset: -previous.anchor.offset, animated: false });
      } else scroll.scrollTo({ y: previous.y, animated: false });
    });
    return () => cancelAnimationFrame(frame);
  }
  let linkOrigin: ReturnType<typeof positionOf> | undefined;
  function openLink(url: string) {
    const before = !p.app.right() ? positionOf(p.chat) : undefined;
    link(p, url);
    if (before && p.app.right()) linkOrigin = before;
  }
  effect(() => {
    if (p.app.right() || !linkOrigin) return;
    const previous = linkOrigin;
    linkOrigin = undefined;
    return restore(previous);
  });
  let bookmark: ReturnType<typeof positionOf> | undefined;
  effect(() => {
    const chat = p.chat;
    if (search.request()) {
      if (bookmark?.chat !== chat) bookmark = positionOf(chat);
      return;
    }
    const previous = bookmark;
    bookmark = undefined;
    if (!previous || previous.chat !== chat) return;
    return restore(previous);
  });
  let centered: Hit | undefined;
  async function centerHit(node: ViewRef, hit: Hit) {
    if (centered === hit) return;
    const [mark, viewport, position] = await Promise.all([node.measure(), scroll.measure(), scroll.measureScrollPosition()]);
    if (!mark || !viewport || !position || hit !== selectedHit()) return;
    centered = hit;
    const dy = mark.pagePosition.y - viewport.pagePosition.y - viewport.bounds.size.height / 2;
    scroll.scrollToIndex({ index: position.index, viewOffset: -position.offset - dy, animated: false });
  }
  effect(() => {
    const hit = selectedHit();
    centered = undefined;
    if (!hit) return;
    returning = false;
    restoring = false;
    const frame = requestAnimationFrame(() => {
      if (centered !== hit) scroll.scrollToIndex({ index: hit.turn, animated: false });
    });
    return () => cancelAnimationFrame(frame);
  });
  return (
    <View
      class="flex-1 min-h-0"
      testID={p.hidden ? undefined : "conversation"}
      ref={(node) => (root = node)}
      onLayout={(e) => {
        area.set(e.bounds);
        void root.measure().then((position) => {
          if (position) windowTop.set(position.pagePosition.y);
        });
      }}
    >
      <If when={search.request()}>
        <FindBar search={search} label="查找当前会话" />
      </If>
      <View class="flex-1 min-h-0" selectable onSelectionChange={onSelectionChange}>
        <List
          each={turns()}
          keyExtractor={turnKey}
          class="flex-1"
          testID={p.hidden ? undefined : "transcript"}
          style={{ marginRight: -(p.rightInset ?? 0) }}
          scrollbar={{
            motion: { exit: motion.popup },
            vertical: {
              class: "absolute inset-y-0 right-0 w-3 pl-[6px] pr-[2px] py-1",
              thumbClass: "w-full rounded-full bg-ink/35 hover:bg-ink/50 active:bg-ink/60",
              accessibilityLabel: "会话滚动条",
            },
          }}
          ref={(v) => (scroll = v)}
          onViewableItemsChange={({ viewableItems }) => viewable.set(new Set(viewableItems.map((item) => item.index)))}
          estimatedItemSize={180}
          initialScrollAtEnd={p.chat.follow}
          initialScrollIndex={saved?.index}
          maintainVisibleContentPosition={{
            autoscrollToBottomThreshold: followDistance,
            animated: !reduceMotion(),
          }}
          contentStyle={{
            paddingRight: p.rightInset ?? 0,
            paddingTop: compact() ? 10 : 22,
            paddingBottom: goalCard() ? 38 : closingCard() ? 4 : compact() ? 15 : 28,
          }}
          onLayout={() => {
            if (!restoring) return;
            restoring = false;
            if (saved && saved.index < turns().length) {
              scroll.scrollToIndex({ index: saved.index, viewOffset: -saved.offset, animated: false });
            } else scroll.scrollTo({ y: p.chat.scrollY, animated: false });
          }}
          onWheel={() => { userScrolling = true; linkOrigin = undefined; }}
          onScrollDragStart={() => { returning = false; userScrolling = true; linkOrigin = undefined; }}
          onScrollEnd={() => { returning = false; userScrolling = false; }}
          onScroll={({ offset, contentSize, size }) => {
            if (p.hidden) return;
            liveY = offset.y;
            const q = quote();
            if (q && Math.abs(offset.y - q.scrollY) > 1) dismissBar();
            const editing = p.editingQuote;
            if (userScrolling && editing?.scrollY !== undefined && Math.abs(offset.y - editing.scrollY) > 1) {
              p.onEditQuote?.(undefined);
            }
            if (restoring) return;
            if (search.request()) {
              following.set(contentSize.height - offset.y - size.height < followDistance);
              return;
            }
            if (offset.y < p.chat.scrollY) returning = false;
            p.chat.scrollY = offset.y;
            p.chat.follow = returning || contentSize.height - offset.y - size.height < followDistance;
            following.set(p.chat.follow);
            if (!p.chat.follow) remember();
          }}
          footer={
            <View class="select-none w-full self-center" style={conversationColumn(p.height, prefs().chatWidth)}>
              <If when={p.chat.busy()}>
                <View class="flex-row items-center gap-2">
                  <If when={statusLabel()} else={<ReplyProgress />}>
                    {(label) => <Label color={muted} size={12}>{label()}</Label>}
                  </If>
                  <If when={p.chat.runningSince() !== undefined}>
                    <Elapsed since={p.chat.runningSince()!} />
                  </If>
                </View>
              </If>
            </View>
          }
        >
          {(turn, i) => (
            <View
              class="w-full self-center"
              style={{
                ...conversationColumn(p.height, prefs().chatWidth),
                paddingTop: i() ? turnGap() : 0,
              }}
            >
              <If when={turn().user?.handoff}>
                <View class="select-none flex-row items-center gap-3 mb-4">
                  <View class="flex-1 h-px bg-[#FFFFFF12]" />
                  <Label color={muted} size={12}>{turn().user?.handoff}</Label>
                  <View class="flex-1 h-px bg-[#FFFFFF12]" />
                </View>
              </If>
              <If when={turn().user?.text === "/compact" ? undefined : turn().user}>
                {(user) => (
                  <View
                    class="items-end"
                    onMouseEnter={() => userHover.set(turn)}
                    onMouseLeave={() => { if (userHover() === turn) userHover.set(undefined); }}
                  >
                    <View
                      testID={"message-" + turn().start}
                      class="max-w-[89%] rounded-2xl bg-bubble"
                      style={{
                        paddingHorizontal: compact() ? 16 : 17,
                        paddingVertical: compact() ? 10 : 11,
                      }}
                      selectable
                    >
                      <If when={user().turn?.consumed.reviews}>
                        {(reviews) => <ReviewCards reviews={reviews()} />}
                      </If>
                      <Attachments app={p.app} files={user().attachments ?? []} />
                      <If when={hitsFor(turn().start).length} else={<UserText
                        text={displayText(user().text)}
                        skills={user().skills ?? []}
                        size={textSize()}
                        quotes={quotesForMessage(turn().start)}
                        onPin={openComment}
                      />}>
                        <Answer app={p.app} index={turn().start} text={displayText(user().text)} size={textSize()}
                          streaming={false} hits={hitsFor(turn().start)} current={selectedHit()} onFind={centerHit}
                          quotes={quotesForMessage(turn().start)} onPin={openComment} onLink={openLink} />
                      </If>
                    </View>
                    <View class="select-none h-6 flex-row items-center gap-0.5 mr-1">
                      <If when={userHover() === turn && !p.blocked}>
                        <If when={copied()?.start === turn().start && copied()?.action !== "reply"}>
                          <Label size={11.5} color={muted}>{copied()?.text}</Label>
                        </If>
                        <If when={user().turn?.sentAt !== undefined}>
                          <View class="mr-1.5" tooltip={<Tooltip>{new Date(user().turn!.sentAt!).toLocaleString()}</Tooltip>}>
                            <Label literal size={12} color={muted}>{clockTime(user().turn!.sentAt!)}</Label>
                          </View>
                        </If>
                        <If when={p.onFile && user().turn?.sentAt !== undefined && !p.chat.project.id.startsWith("solo:") &&
                          user().turn?.request.mode !== "readOnly" && ["completed", "interrupted", "failed"].includes(user().turn?.status ?? "")}>
                          <Action label="查看本轮差异" icon="diff" size={24} glyphSize={13}
                            onPress={() => p.onFile?.("", true, user().turn?.key)} />
                        </If>
                        <If when={user().turn && p.onRewind}>
                          <Action label="从这里编辑" icon="pen" size={24} glyphSize={13}
                            disabled={p.app.rewindBlocked(p.chat)}
                            onPress={() => {
                              const target = user().turn;
                              if (target && !p.blocked && !p.app.rewindBlocked(p.chat)) p.onRewind?.(target);
                            }} />
                        </If>
                        <Action label="复制消息" icon="copy" size={24} glyphSize={13} onPress={() => void copy(turn(), "message")} />
                        <If when={promptLink(displayText(user().text))}>
                          <Action label="复制提示词链接" icon="link" size={24} glyphSize={14} onPress={() => void copy(turn(), "link")} />
                        </If>
                      </If>
                    </View>
                  </View>
                )}
              </If>
              <View
                class={compact() ? "gap-[7px]" : "gap-2"}
                onMouseEnter={() => {
                  if (fading() === turn().start) fading.set(undefined);
                  hovered.set(turn);
                }}
                onMouseLeave={() => {
                  if (hovered() !== turn) return;
                  fading.set(turn().start);
                  hovered.set(undefined);
                }}
              >
                <If when={fold(turn()) || turn().tools.some((g) => g.calls().some((c) => !c.value().background))} else={
                  <If when={workLabel(turn().user?.turn, appearance().chinese())}>
                    {(label) => <View class="select-none h-6 justify-center"><Label size={13} color={muted}>{label()}</Label></View>}
                  </If>
                }>
                  <Tools
                    group={turn().tools}
                    fold={fold(turn())}
                    defaultOpen={prefs().expandTools}
                    approvals={p.chat.codex.approvals()}
                    turnActive={i() === turns().length - 1 && p.chat.codex.busy()}
                  />
                </If>
                <If when={workLabel(turn().user?.turn, appearance().chinese()) && turn().answer}>
                  <View class="h-px bg-line" />
                </If>
                <Each of={visibleBody(turn())} key={(item, i) => item.message.kind === "reply" ? i : item.message}>
                  {(item) => (
                    <>
                      <If when={item().message.kind === "reply"}>
                        <Answer
                          app={p.app}
                          size={textSize()}
                          index={item().index}
                          markdown={markdown}
                          hits={hitsFor(item().index)}
                          current={selectedHit()}
                          onFind={centerHit}
                          text={displayText(item().message.text)}
                          streaming={p.chat.codex.busy() && item().index === p.chat.messages().length - 1}
                          quotes={quotesForMessage(item().index)}
                          onPin={openComment}
                          onLink={openLink}
                        />
                      </If>
                      <If when={item().message.kind === "status" && compactionTime(item().message.text) !== undefined}>
                        <View testID="context-compacted" class="select-none flex-row items-center gap-3 py-1">
                          <View class="flex-1 h-px bg-[#FFFFFF18]" />
                          <Label size={12} color={muted}>上下文已压缩</Label>
                          <View class="flex-1 h-px bg-[#FFFFFF18]" />
                        </View>
                      </If>
                      <If when={item().message.kind === "error" ||
                        (item().message.kind === "status" && compactionTime(item().message.text) === undefined)}>
                        <If when={unsentReviews(item().message)}>
                          {(reviews) => <ReviewCards reviews={reviews()} />}
                        </If>
                        <Attachments app={p.app} files={unsentAttachments(item().message)} />
                        <Text
                          testID={"message-" + item().index}
                          style={{
                            fontFamily: font.regular,
                            fontSize: 13,
                            lineHeight: 21,
                            color:
                              item().message.kind === "error" ? tones().error : tones().muted,
                          }}
                        >
                          {displayText(statusText(item().message.text, turn()))}
                        </Text>
                      </If>
                    </>
                  )}
                </Each>
                <If when={turn().tools.length && p.onFile}>
                  <ChangedFiles
                    groups={turn().tools}
                    root={p.chat.project.path}
                    compact={compact()}
                    onFile={p.onFile!}
                  />
                </If>
                <If when={fallbackPinsForTurn(turn()).length}>
                  <View class="select-none flex-row items-center gap-1.5">
                    <Each of={fallbackPinsForTurn(turn())} key={(entry) => entry.quote.id}>
                      {(entry) => (
                        <QuotePin
                          number={entry().number}
                          comment={entry().quote.comment}
                          onPress={(bounds) => openComment(entry().quote.id, bounds)}
                        />
                      )}
                    </Each>
                  </View>
                </If>
                <If when={
                  turn().answer &&
                  !background(turn().tools).length &&
                  !(p.chat.codex.busy() && i() === turns().length - 1)
                }>
                  <View
                    class="select-none h-7 flex-row gap-1.5 items-center"
                    style={{
                      opacity: hovered() === turn ? 1 : 0,
                      transitionProperty: "opacity",
                      transitionDuration: motion.hover,
                      transitionTimingFunction: "ease",
                    }}
                  >
                    <If
                      when={hovered() === turn}
                      else={
                        <If when={fading() === turn().start}>
                          <View
                            testID="reply-action-fade"
                            class="flex-row items-center gap-1.5"
                            accessibilityElementsHidden
                            style={{ pointerEvents: "none" }}
                          >
                            <View class="size-7 items-center justify-center"><Icon name="copy" size={13} /></View>
                            <If when={p.app.canFork(p.chat, turn())}>
                              <View class="size-7 items-center justify-center"><Icon name="fork" size={13} /></View>
                            </If>
                            <View class="size-7 items-center justify-center"><Icon name="reply" size={13} /></View>
                            <ReplyTime ms={turn().updatedAt} />
                          </View>
                        </If>
                      }
                    >
                      <Action label="复制回复" glyphSize={13} icon="copy" onPress={() => void copy(turn())} />
                      <If when={p.app.canFork(p.chat, turn())}>
                        <Action
                          label="从这条回复分叉"
                          glyphSize={13}
                          icon="fork"
                          disabled={p.blocked || p.app.managing()}
                          onPress={() => void p.app.fork(p.chat, turn())}
                        />
                      </If>
                      <Action label="回复这条回答" glyphSize={13} icon="reply" disabled={p.blocked} onPress={() => reply(turn())} />
                      <ReplyTime ms={turn().updatedAt} />
                      <If when={copied()?.start === turn().start && copied()?.action === "reply"}>
                        <Label size={11.5} color={muted}>
                          {copied()?.text}
                        </Label>
                      </If>
                    </If>
                  </View>
                </If>
                <If when={background(turn().tools).length}>
                  <BackgroundTasks
                    records={() => background(turn().tools)}
                    onOpen={(record) => p.onTask?.(record)}
                    onStop={p.onStopTask ? (record) => p.onStopTask?.(record) : undefined}
                  />
                </If>
              </View>
            </View>
          )}
        </List>
      </View>
      <If when={p.blocked ? undefined : quote()}>
        {(q) => (
          <Overlay
            anchor={q().bounds}
            placement="top"
            align="center"
            offset={8}
            margin={10}
            testID="selection-quote-bar"
            onPressOutside={dismissBar}
            onCancel={cancelSelection}
            class="select-none bg-[#262626] border border-[#FFFFFF1F] rounded-[10px] p-0.5 shadow-xl"
          >
            <Button
              testID="selection-quote"
              accessibilityLabel="添加到对话"
              class={"select-none flex-row items-center justify-center h-7 px-2.5 rounded-[8px] hover:bg-[#FFFFFF14] " + pressClass}
              style={pressTransition}
              onPress={addQuote}
            >
              <Label size={12.5} color="#EAEAEA">添加到对话</Label>
            </Button>
          </Overlay>
        )}
      </If>
      <TimelineMinimap
        turns={turns}
        viewable={viewable}
        size={() => area()}
        gutter={() => conversationGutter(area()?.size.width ?? 0, p.height, prefs().chatWidth)}
        centre={p.height === undefined ? undefined : () => p.height! / 2 - windowTop()}
        room={p.height === undefined ? undefined : () => p.height!}
        blocked={p.blocked}
        onJump={jump}
      />
      <If when={!following()}>
        <Button
          class={"absolute self-center items-center justify-center bottom-2 rounded-full size-8 bg-elevated hover:bg-selected border border-line-strong shadow-lg " + pressClass}
          style={pressTransition}
          accessibilityLabel="回到底部"
          tooltip={<Tooltip>回到底部</Tooltip>}
          onPress={end}
        >
          <Icon name="bottom" size={17} color={tc("#DDDDDD")} />
        </Button>
      </If>
    </View>
  );
}

const labels: Record<string, string> = {
  allow: "允许一次",
  deny: "拒绝",
  cancel: "拒绝并停止",
};

function Request(p: Props & { request: Approval }) {
  const { chat, app, request } = p;
  const compact = () => (p.height ?? 900) < 680;
  const code = { fontFamily: font.mono, fontSize: 12.5, lineHeight: 19, color: "#E9E9E9" };
  return (
    <View
      testID="approval-bar"
      class="bg-selected border border-line-strong rounded-xl mb-2"
      style={{ padding: compact() ? 10 : 12, gap: compact() ? 6 : 8 }}
    >
      <View class="flex-row items-center gap-2">
        <Label size={14} weight={500} flex>
          {request.title}
        </Label>
        <Label size={12} color={muted}>
          {harnessLabel(chat.codex.harness()) + " · " + chat.codex.approvals().length + " 项待确认"}
        </Label>
        <Action label="停止" icon="stop" onPress={() => app.cancel(chat)} />
      </View>
      <Scroll style={{ maxHeight: request.patch ? (compact() ? 57 : 96) : 125 }}>
        <View selectable class="gap-1">
          <Text testID="approval-target" style={code}>{request.target}</Text>
          <If when={request.reason}>
            <Text style={{ fontFamily: font.regular, fontSize: 12, lineHeight: 17, color: foreground("#C4C4C4") }}>
              {request.reason}
            </Text>
          </If>
        </View>
      </Scroll>
      <If when={request.patch}>
        {(patch) => (
          <View class="rounded-lg bg-canvas px-2.5 py-1.5">
            <Scroll testID="approval-patch" style={{ maxHeight: compact() ? 76 : 114 }}>
              <View selectable>
                <Text style={code}>{patch()}</Text>
              </View>
            </Scroll>
          </View>
        )}
      </If>
      <View class="flex-row items-center gap-2 justify-end">
        <If when={request.cwd}>
          <View
            testID="approval-directory"
            class="flex-1 min-w-0 flex-row items-center gap-1.5"
            tooltip={<Tooltip>{request.cwd}</Tooltip>}
            selectable
          >
            <Icon name="folder" size={14} />
            <Label literal flex middle size={12} color={muted}>{request.cwd}</Label>
          </View>
        </If>
        <Each of={request.choices.filter((option) => labels[option])}>
          {(choice) => (
            <Button
              class={"px-3 py-2 bg-selected hover:bg-hover rounded-lg disabled:opacity-40 " + pressClass}
              style={pressTransition}
              testID={"decide-" + choice()}
              disabled={!!chat.codex.answering()}
              onPress={() => {
                if (chat.codex.approvals()[0] === request) app.answer(chat, request.id, choice());
              }}
            >
              <Label size={13} color={choice() === "allow" ? "#ACC3FC" : "#E9E9E9"}>
                {labels[choice()]}
              </Label>
            </Button>
          )}
        </Each>
      </View>
    </View>
  );
}

export function Decision(p: Props) {
  const c = p.chat;
  return (
    <View>
      <Each of={c.codex.approvals().slice(0, 1)}>
        {(request) => <Request app={p.app} chat={c} height={p.height} request={request()} />}
      </Each>
      <Each of={c.codex.approvals().length ? [] : c.codex.questions().slice(0, 1)}>
        {(form) => <Questions app={p.app} chat={c} blocked={p.blocked} height={p.height} form={form()} />}
      </Each>
      <If when={c.codex.needsReview()}>
        <View class="bg-hover rounded-xl px-4 py-3 mb-2 gap-2">
          <Text
            style={{ fontFamily: font.regular, fontSize: 13, lineHeight: 20, color: foreground("#F3CE99") }}
          >
            {"结果未知，已暂停发送。先核对原线程及项目文件，避免重复执行。\n" +
              c.project.path +
              (c.codex.threadId() ? "\n" + harnessLabel(c.codex.harness()) + " · " + c.codex.threadId() : "")}
          </Text>
          <Button
            testID="acknowledge"
            class={"self-start py-1 rounded-md hover:opacity-85 " + pressClass}
            style={pressTransition}
            onPress={() => void p.app.acknowledge(c)}
          >
            <Label size={13}>我已核对，解除限制</Label>
          </Button>
        </View>
      </If>
    </View>
  );
}
