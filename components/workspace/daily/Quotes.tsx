import { computed, keymap, Overlay, Scroll, signal, View, type Bounds, type ViewRef } from "nsh";
import { Button, Dialog, Editor, type EditorSelection } from "nsh/base";
import { Tooltip } from "../../ui";
import { Action, font, foreground, Icon, Label, muted, tones } from "../controls";
import { pressClass, pressTransition } from "../motion";
import { ActionMenu, Item, LiteralInput, Pill } from "../overlays";
import type { Chat } from "../daily";
import { displayText, fontSizes } from "../themeBridge";
import { commentTooLong, quotePreview, type QuoteRef } from "./quoteState";
import { editorExcerpts, excerptLabel, hasRange, type Excerpt } from "./excerpts";

export type EditingQuote = {
  id: string;
  anchor: Bounds;
  scrollY?: number;
};

export function AddSelection(p: { id: string; onPress: () => void }) {
  return (
    <View class="absolute bottom-2 right-3 select-none rounded-lg bg-elevated border border-line-strong shadow-lg">
      <Pill label="加入对话" id={p.id} icon="chat" onPress={p.onPress} />
    </View>
  );
}

export function QuotePin(p: {
  number: number;
  comment?: string;
  inline?: boolean;
  onPress: (bounds: Bounds) => void;
}) {
  let node: ViewRef | undefined;
  function press() {
    if (!node) return;
    void node.measure().then((measured) => {
      if (measured) {
        p.onPress({ origin: measured.pagePosition, size: measured.bounds.size });
      }
    });
  }
  const badge = (
    <Button
      ref={(ref) => (node = ref)}
      testID={"quote-pin-" + p.number}
      accessibilityLabel={"查看引用 " + p.number + (p.comment ? "（含评论）" : "")}
      tooltip={p.comment ? <Tooltip>{displayText(p.comment)}</Tooltip> : <Tooltip>添加或编辑评论</Tooltip>}
      onPress={press}
      class={"select-none items-center justify-center rounded-full bg-[#2F7DF6] hover:bg-[#418BF8] shadow " + pressClass}
      style={{
        ...pressTransition,
        width: 20,
        height: 20,
        borderWidth: 1,
        borderColor: "#1D5DC2",
      }}
    >
      <Label size={11} weight={600} color="#FFFFFF">
        {String(p.number)}
      </Label>
    </Button>
  );
  if (!p.inline) return badge;
  return (
    <View
      copyText=""
      class="select-none"
      style={{ width: 0, height: 0, overflow: "visible" }}
    >
      <View
        class="select-none items-center"
        style={{ position: "absolute", left: -10, bottom: 16 }}
      >
        {badge}
        <View
          style={{
            width: 0,
            height: 0,
            marginTop: -1,
            borderLeftWidth: 4,
            borderRightWidth: 4,
            borderTopWidth: 4,
            borderLeftColor: "transparent",
            borderRightColor: "transparent",
            borderTopColor: "#2F7DF6",
          }}
        />
      </View>
    </View>
  );
}

function ExcerptDialog(p: {
  value: Excerpt;
  comment: string;
  onSave: (excerpt?: Excerpt & { comment: string }) => void;
  onClose: () => void;
}) {
  const part = signal(p.value);
  const comment = signal(p.comment);
  const selection = signal<EditorSelection[]>([]);
  const visible = computed(() => displayText(part().text));
  const hidden = () => visible() !== part().text;
  const tooLong = () => commentTooLong(comment().trim());
  function trim() {
    if (hidden()) return;
    const { source, text } = part();
    const parts = editorExcerpts(source, text, selection());
    if (parts.length === 1) part.set(parts[0]);
    selection.set([]);
  }
  keymap.bind("escape", p.onClose, { when: "always", overFocused: true });
  return (
    <Dialog open accessibilityLabel="核对引用" onOpenChange={(e) => { if (!e.open) p.onClose(); }}
      backdropClass="bg-black/60" class="m-auto w-[540px] max-w-[92%] p-4 gap-3 rounded-2xl bg-elevated border border-line-strong">
      <View class="flex-row items-center gap-2">
        <Icon name={p.value.source.kind === "terminal" ? "terminal" : "document"} />
        <View class="flex-1 min-w-0">
          <Label literal middle weight={500}>{displayText(excerptLabel(part().source, part().text))}</Label>
        </View>
        <Pill label="仅保留选区" id="excerpt-trim" onPress={trim} disabled={hidden() || selection().length !== 1} />
      </View>
      <Editor testID="excerpt-text" accessibilityLabel="已选原文" value={visible()} readOnly
        class="h-[180px] bg-code-bg text-code-ink rounded-lg" fontFamily={font.code} fontSize={fontSizes().code()}
        softWrap lineNumbers={false} activeLine={false} folding={false} scrollBeyondLastLine={false}
        onSelectionChange={({ selections }) => selection.set(selections.filter(hasRange))} />
      <If when={hidden()}><Label color={tones().waiting}>隐私模式已遮盖部分内容，发送时保留原文。</Label></If>
      <LiteralInput testID="quote-comment-input" accessibilityLabel="添加可选评论" placeholder="添加可选评论…"
        value={comment()} onChange={(e) => comment.set(e.value)} multiline class="h-16 p-3 rounded-lg bg-surface"
        style={{ fontFamily: font.regular, fontSize: 14, lineHeight: 22, color: foreground("#EEEEEE") }} />
      <If when={tooLong()}><Label color={tones().error}>评论超过 16,000 字节，请缩短。</Label></If>
      <View class="flex-row items-center gap-2">
        <Pill label="移除引用" id="excerpt-remove" icon="trash" onPress={() => p.onSave()} />
        <View class="flex-1" />
        <Pill label="取消" onPress={p.onClose} />
        <Pill label="保存" id="quote-comment-save" primary disabled={tooLong()}
          onPress={() => p.onSave({ ...part(), comment: comment().trim() })} />
      </View>
    </Dialog>
  );
}

export function QuoteEditor(p: {
  quote: QuoteRef;
  anchor: Bounds;
  onSave: (quote?: QuoteRef) => void;
  onClose: () => void;
}) {
  if (p.quote.source) {
    return <ExcerptDialog value={{ source: p.quote.source, text: p.quote.text }} comment={p.quote.comment}
      onSave={(part) => {
        p.onSave(part && { ...p.quote, ...part });
        p.onClose();
      }} onClose={p.onClose} />;
  }
  const value = signal(p.quote.comment);
  const overLimit = signal(false);
  function save() {
    const comment = value().trim();
    if (commentTooLong(comment)) {
      overLimit.set(true);
      return;
    }
    p.onSave({ ...p.quote, comment });
    p.onClose();
  }
  keymap.bind("escape", p.onClose, { when: "always", overFocused: true });
  return (
    <Overlay
      anchor={p.anchor}
      placement="top"
      align="start"
      offset={14}
      margin={10}
      testID="quote-comment-popover"
      onPressOutside={save}
      onCancel={p.onClose}
      class="select-none flex-row items-center bg-[#232323] border border-[#FFFFFF1A] rounded-full shadow-xl pl-4 pr-1.5 h-[42px] w-[290px] gap-2"
    >
      <LiteralInput
        autoFocus
        testID="quote-comment-input"
        accessibilityLabel="添加可选评论"
        placeholder="添加可选评论..."
        value={value()}
        submitBehavior="submit"
        class="flex-1 h-7"
        style={{
          fontFamily: font.regular,
          fontSize: 13.5,
          color: "#F3F3F3",
          placeholderColor: "#7E7E7E",
        }}
        onChange={(e) => {
          value.set(e.value);
          if (overLimit()) overLimit.set(commentTooLong(e.value.trim()));
        }}
        onSubmit={save}
      />
      {overLimit() && <Label size={11} color="#FF9E90">超过 16,000 字节</Label>}
      <Button
        testID="quote-comment-save"
        accessibilityLabel="保存评论"
        class={"size-7 rounded-full bg-[#EEEEEE] hover:bg-white items-center justify-center " + pressClass}
        style={pressTransition}
        onPress={save}
      >
        <Icon name="up" size={14} color="#171717" />
      </Button>
    </Overlay>
  );
}

export function ReplyBanner(p: { chat: Chat; focus: () => void; onJump?: (start: number) => void }) {
  function cancel() {
    p.chat.quotes.update((list) => list.filter((q) => !q.reply));
    p.focus();
  }
  return (
    <If when={p.chat.quotes().find((q) => q.reply)}>
      {(target) => (
        <View testID="reply-banner" class="flex-row items-center gap-2 pl-2 pr-1 mb-2 rounded-lg bg-selected">
          <Icon name="reply" size={14} />
          <Label size={12} color={muted}>正在回复</Label>
          <Button
            class="flex-1 min-w-0"
            accessibilityLabel="跳到原回复"
            tooltip={<Tooltip>{displayText(target().text)}</Tooltip>}
            onPress={() => p.onJump?.(target().turnStart)}
          >
            <Label literal size={13}>{quotePreview(displayText(target().text))}</Label>
          </Button>
          <Action label="取消回复" icon="close" glyphSize={14} onPress={cancel} />
        </View>
      )}
    </If>
  );
}

export function QuoteChips(p: {
  chat: Chat;
  blocked: boolean;
  onEdit: (id: string, anchor: Bounds) => void;
  focus: () => void;
}) {
  const menuOpen = signal(false);
  const quotes = computed(() => p.chat.quotes().filter((q) => !q.reply));
  let activeChipNode: ViewRef | undefined;
  function editNode(id: string, node?: ViewRef) {
    if (!node) return;
    void node.measure().then((measured) => {
      if (measured && !p.blocked) {
        p.onEdit(id, { origin: measured.pagePosition, size: measured.bounds.size });
      }
    });
  }
  function remove(id: string) {
    p.chat.quotes.update((list) => list.filter((item) => item.id !== id));
    menuOpen.set(false);
    p.focus();
  }
  function clearAll() {
    p.chat.quotes.update((list) => list.filter((q) => q.reply));
    menuOpen.set(false);
    p.focus();
  }
  return (
    <If when={quotes().length}>
      <Scroll horizontal class="mb-2 px-1">
        <View class="flex-row items-center gap-1.5">
          <Each of={quotes()} key={(q) => q.id}>
            {(q, i) => {
              let node: ViewRef | undefined;
              const preview = () => {
                const { source, text } = q();
                return source ? displayText(excerptLabel(source, text, true)) : quotePreview(displayText(text));
              };
              const tip = () => {
                const { source, text, comment } = q();
                const detail = displayText(text + (comment ? "\n评论：" + comment : ""));
                if (!source) return detail;
                const preview = detail.length > 240 ? detail.slice(0, 240) + "…" : detail;
                return displayText(excerptLabel(source, text)) + "\n" + preview;
              };
              return (
                <Button
                  ref={(el) => {
                    node = el;
                    if (i() === 0) activeChipNode = el;
                  }}
                  testID={"quote-chip-" + (i() + 1)}
                  accessibilityLabel={"引用 " + (i() + 1) + "：" + preview()}
                  tooltip={<Tooltip>{tip()}</Tooltip>}
                  class={"flex-row items-center gap-1.5 h-7 px-2 rounded-[8px] bg-[#30281F] hover:bg-[#3B3126] border border-[#D8B47C24] max-w-[240px] " + pressClass}
                  style={pressTransition}
                  onPress={() => editNode(q().id, node)}
                >
                  <Icon name={q().source?.kind === "terminal" ? "terminal" : q().source ? "document" : "chat"} size={13} color="#D8C3A3" />
                  <View class="shrink">
                    <Label literal size={12.5} color="#E9DAC2">
                      {preview()}
                    </Label>
                  </View>
                  <If when={q().comment}>
                    <View class="size-1.5 rounded-full bg-[#2F7DF6]" />
                  </If>
                </Button>
              );
            }}
          </Each>
          <ActionMenu
            label="quote-actions"
            hint="引用操作"
            above
            width={196}
            class="size-7 justify-center rounded-lg"
            open={menuOpen() && !p.blocked}
            change={menuOpen.set}
            trigger={<Icon name="dots" size={15} color={muted} />}
          >
            <If when={quotes().length === 1}>
              <Item
                id="quote-edit-comment"
                name={quotes()[0]?.source ? "核对引用" : "编辑评论"}
                icon="pen"
                onPress={() => {
                  const first = quotes()[0];
                  menuOpen.set(false);
                  if (first) editNode(first.id, activeChipNode);
                }}
              />
            </If>
            <Each of={quotes()} key={(q) => q.id}>
              {(q, i) => (
                <Item
                  id={"quote-remove-" + (i() + 1)}
                  name={"移除引用 " + (i() + 1)}
                  icon="close"
                  danger
                  onPress={() => remove(q().id)}
                />
              )}
            </Each>
            <If when={quotes().length > 1}>
              <Item
                id="quote-clear-all"
                name="清空全部引用"
                icon="trash"
                danger
                onPress={clearAll}
              />
            </If>
          </ActionMenu>
        </View>
      </Scroll>
    </If>
  );
}
