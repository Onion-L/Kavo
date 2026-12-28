import { Clipboard, keymap, linkedSignal, Scroll, signal, Text, View } from "nsh";
import { Dialog, DiffView, Input, type DiffLineRange, type DiffViewRef } from "nsh/base";
import { Action, font, Label, muted, tc, tones, foreground } from "../controls";
import { fontSizes } from "../themeBridge";
import type { Chat } from "../daily";
import { Body, Pill } from "../overlays";

type Excerpt = { location: string; code: string };

function CommentDialog(p: { excerpt: Excerpt; add: (text: string) => void; close: () => void }) {
  const comment = signal("");
  keymap.bind("escape", p.close, { when: "always", overFocused: true });
  return (
    <Dialog open accessibilityLabel="差异批注" onOpenChange={(e) => { if (!e.open) p.close(); }}
      backdropClass="bg-black/60" class="m-auto w-[500px] max-w-[92%] p-4 gap-3 rounded-2xl bg-elevated border border-line-strong">
      <Label literal middle weight={500}>{p.excerpt.location}</Label>
      <Scroll class="max-h-[140px] rounded-lg bg-surface">
        <Text class="p-3" style={{ fontFamily: font.mono, fontSize: fontSizes().code(), color: foreground("#CCCCCC") }}>
          {p.excerpt.code}
        </Text>
      </Scroll>
      <Input multiline autoFocus testID="diff-comment" accessibilityLabel="批注内容"
        placeholder="写下反馈，可继续批注其他文件后一起发送"
        class="rounded-lg bg-surface p-3 h-[104px]"
        style={{ fontFamily: font.regular, fontSize: 14, lineHeight: 22, color: foreground("#EEEEEE") }}
        value={comment()} onChange={(e) => comment.set(e.value)} />
      <View class="flex-row justify-end gap-2">
        <Pill label="Cancel" onPress={p.close} />
        <Pill label="加入草稿" primary disabled={!comment().trim()} onPress={() => {
          const quote = p.excerpt.code.split("\n").map((line) => "> " + line).join("\n");
          p.add("审查 " + p.excerpt.location + "\n" + quote + "\n批注：" + comment().trim());
        }} />
      </View>
    </Dialog>
  );
}

export function DiffReview(p: {
  chat: Chat;
  wrap?: boolean;
  markers?: string;
  path: string;
  patch: string;
  full: boolean;
  context: () => void;
  stage: string;
  saved?: { key: string; before: string; after: string };
}) {
  const split = signal(false);
  const wide = signal(false);
  function reset() {
    void p.path;
    void p.patch;
    void p.stage;
    void p.saved?.key;
    void wide();
    return undefined;
  }
  const selected = linkedSignal<DiffLineRange | undefined>(reset);
  const excerpt = linkedSignal<Excerpt | undefined>(reset);
  const jumped = linkedSignal<number | undefined>(reset);
  const error = linkedSignal<string | undefined>(reset);
  const empty = { added: 0, deleted: 0, hunks: 0 };
  const measured = signal(empty);
  const hasHunks = () => !!p.saved || /^@@ /m.test(p.patch);
  const unresolved = () => p.patch.startsWith("* Unmerged path ") && !p.patch.includes("\ndiff --git ");
  const stats = () => hasHunks() ? measured() : empty;
  let view: DiffViewRef;
  async function jump(forward: boolean) {
    const screen = view;
    const patch = p.patch;
    const path = p.path;
    const index = await (forward ? screen.nextHunk() : screen.previousHunk());
    if (index === null || screen !== view || patch !== p.patch || path !== p.path) return;
    selected.set(undefined);
    error.set(undefined);
    screen.setSelectedLines(null);
    jumped.set(index + 1);
  }
  function hint() {
    if (!hasHunks()) return "";
    if (error()) return error();
    const range = selected();
    if (range) return range.end === range.start ? "已选 1 行" : "已选 " + (range.end - range.start + 1) + " 行";
    if (jumped()) return "已跳至 " + jumped() + " / " + stats().hunks;
    return "点或拖动行号添加批注";
  }
  function append(note: string) {
    p.chat.draft.update((text) => (text ? text + "\n\n" : "") + note);
    selected.set(undefined);
    excerpt.set(undefined);
    view.setSelectedLines(null);
    wide.set(false);
  }
  async function quote(comment: boolean) {
    const range = selected();
    if (!range) return;
    const screen = view;
    const { side, start, end } = range;
    if (end - start >= 80) {
      error.set("一次最多选 80 行");
      return;
    }
    try {
      // Native indices omit patch gaps. Use gutter numbers and reject spans
      // that skip undisplayed lines instead of inventing a contiguous quote.
      const [from, to, code] = await Promise.all([
        screen.lineInfo(side, start), screen.lineInfo(side, end), comment ? screen.selectedText() : "",
      ]);
      if (view !== screen || selected() !== range) return;
      if (!from || !to || from.file !== to.file || to.number - from.number !== end - start) {
        error.set("请在同一变更内选择");
        return;
      }
      if (code.length > 4096) {
        error.set("摘录超过 4096 字");
        return;
      }
      const lines = from.number + (end === start ? "" : "-" + to.number);
      const version = p.saved?.key ?? /^index ([a-f0-9]+)\.\.([a-f0-9]+)/m.exec(p.patch)?.[side === "old" ? 1 : 2];
      const source = [p.stage || "未暂存", side === "old" ? "旧" : "新", version].filter(Boolean).join(" · ");
      const location = p.path.replaceAll("\n", "\\n") + ":" + lines + "（" + source + "）";
      if (comment) excerpt.set({ location, code });
      else append(location + " ");
    } catch {
      if (view === screen && selected() === range) error.set("读取选区失败");
    }
  }
  function body() {
    return (
      <View class="flex-1 min-h-0">
        <View class="flex-row items-center px-2 h-9 gap-1">
          <Label literal flex middle size={12} color={muted}>{wide() ? p.path : p.stage}</Label>
          <Label color={tones().added} size={12}>{"+" + stats().added}</Label>
          <Label color={tones().removed} size={12}>{"−" + stats().deleted}</Label>
          <Action label="上一处变更" icon="up" disabled={!stats().hunks} onPress={() => void jump(false)} />
          <Action label="下一处变更" icon="bottom" disabled={!stats().hunks} onPress={() => void jump(true)} />
          <Action label="并排对比" icon="split" disabled={!hasHunks()} pressed={split()} onPress={() => split.update((v) => !v)} />
          <Action label={wide() ? "退出大图" : "放大差异"} icon={wide() ? "close" : "expand"}
            onPress={() => wide.update((v) => !v)} />
        </View>
        <If when={hasHunks()} else={
          <Scroll class="flex-1">
            <View class="p-3 gap-2" selectable>
              <Body>{!p.patch ? "没有可显示的差异，请刷新变更列表。" :
                unresolved() ? "冲突尚未解决，工作区与 ours 没有可显示的差异。" :
                /^Binary files /m.test(p.patch) ? "二进制文件，无法逐行比较" : "文件或权限变更"}</Body>
              <Text style={{ fontFamily: font.mono, color: foreground(tc("#A1A1A1")), fontSize: fontSizes().code() }}>{p.patch}</Text>
            </View>
          </Scroll>
        }>
          <DiffView
            testID="git-diff"
            class="flex-1 min-h-0"
            ref={(node) => (view = node)}
            patch={p.saved ? undefined : p.patch}
            oldValue={p.saved?.before}
            newValue={p.saved?.after}
            language={p.saved ? p.path : undefined}
            expandAll={!!p.saved && p.full}
            layout={split() ? "split" : "unified"}
            inline="word"
            softWrap={p.wrap ?? true}
            indicators={(p.markers ?? "signs") === "color" ? "none" : "classic"}
            fontFamily={font.code}
            fontSize={fontSizes().code()}
            lineHeight={20}
            onStatsChange={(e) => measured.set(e.stats)}
            onLineSelectionChange={(e) => {
              selected.set(e.range ?? undefined);
              error.set(undefined);
            }}
          />
        </If>
        <View class="flex-row items-center px-2 h-10 gap-1">
          <Label color={muted} flex size={12}>{hint()}</Label>
          <If when={selected()}>
            <Action label="引用位置到草稿" icon="link" onPress={() => void quote(false)} />
            <Action label="添加批注" icon="pen" onPress={() => void quote(true)} />
          </If>
          <Action label="完整上下文" icon="document" disabled={!hasHunks()} pressed={p.full} onPress={p.context} />
          <If when={!p.saved}>
            <Action label="复制补丁" icon="copy" disabled={!p.patch || unresolved()} onPress={() => void Clipboard.writeText(p.patch)} />
          </If>
        </View>
        <If when={excerpt()}>
          {(item) => <CommentDialog excerpt={item()} close={() => excerpt.set(undefined)} add={append} />}
        </If>
      </View>
    );
  }
  return (
    <If when={wide()} else={body()}>
      <Dialog open accessibilityLabel="审查差异" backdropClass="bg-black/60"
        class="m-auto w-[94%] h-[90%] rounded-xl overflow-hidden bg-canvas border border-line-strong"
        onOpenChange={(e) => { if (!e.open) wide.set(false); }}>
        {body()}
      </Dialog>
    </If>
  );
}
