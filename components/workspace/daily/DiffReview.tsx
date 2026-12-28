import { Clipboard, computed, linkedSignal, Scroll, signal, Text, View } from "nsh";
import { Button, Dialog, DiffView, type DiffLineRange, type DiffViewRef } from "nsh/base";
import { Action, font, Label, muted, tc, tones, foreground } from "../controls";
import { displayText, fontSizes } from "../themeBridge";
import type { Chat } from "../daily";
import { Body } from "../overlays";
import type { ReviewComment } from "../contracts";
import { reviewAnchors, reviewVersion } from "./reviewAnchors";
import { ReviewDialog } from "./ReviewCards";

export function DiffReview(p: {
  chat: Chat;
  wrap?: boolean;
  markers?: string;
  path: string;
  patch: string;
  full: boolean;
  context: () => void;
  stage: string;
  staged?: boolean;
  saved?: { key: string; before: string; after: string };
}) {
  const split = signal(false);
  const wide = signal(false);
  function reset() {
    void p.path;
    void p.patch;
    void p.stage;
    void p.staged;
    void p.saved?.key;
    void wide();
    return undefined;
  }
  const selected = linkedSignal<DiffLineRange | undefined>(reset);
  const excerpt = linkedSignal<ReviewComment | undefined>(reset);
  const source = (): ReviewComment["source"] => p.saved ? "turn" : p.staged ? "index" : "worktree";
  const file = () => ({ source: source(), path: p.path, saved: p.saved, patch: p.patch });
  const anchors = computed(() => reviewAnchors(p.chat.reviews(), file()));
  const annotations = computed(() => anchors().flatMap(({ range, review }) =>
    range ? [{ id: review.id, side: range.side, line: range.end }] : []));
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
  function finish() {
    selected.set(undefined);
    excerpt.set(undefined);
    if (hasHunks()) view.setSelectedLines(null);
    wide.set(false);
  }
  function save(note: ReviewComment) {
    const list = p.chat.reviews();
    if (note.id && !list.some((r) => r.id === note.id)) return finish();
    if (note.id) p.chat.reviews.set(list.map((r) => r.id === note.id ? note : r));
    else if (list.length < 64) {
      const id = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
      p.chat.reviews.set([...list, { ...note, id }]);
    } else error.set("每份草稿最多 64 条差异批注");
    finish();
  }
  async function quote(comment: boolean, replace?: ReviewComment) {
    const range = selected();
    if (!range) return;
    if (comment && !replace && p.chat.reviews().length >= 64) {
      error.set("每份草稿最多 64 条差异批注");
      return;
    }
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
      if (comment && code.split("\n").length !== end - start + 1) {
        error.set("无法核对选区行号，请重新选择");
        return;
      }
      if (code.length > 4096) {
        error.set("摘录超过 4096 字");
        return;
      }
      const lines = from.number + (end === start ? "" : "-" + to.number);
      const version = reviewVersion(file(), side);
      const label = [p.stage || "未暂存", side === "old" ? "旧" : "新", version].filter(Boolean).join(" · ");
      const path = p.path.replaceAll("\n", "\\n").replaceAll("\r", "\\r");
      const location = path + ":" + lines + "（" + label + "）";
      if (comment) {
        excerpt.set({
          id: replace?.id ?? "", path: p.path, source: source(), version, side, start: from.number, end: to.number,
          location, code, comment: replace?.comment ?? "",
        });
      } else {
        p.chat.draft.update((text) => (text ? text + "\n\n" : "") + location + " ");
        finish();
      }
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
        <If when={anchors().length}>
          <Scroll class="max-h-[72px]">
            <View class="px-2">
              <Each of={anchors()} key={(a) => a.review.id}>
                {(a, i) => {
                  const status = () => !a().range ? "无法定位" : a().changed ? "版本已变" : "批注";
                  const review = () => a().review;
                  return (
                    <View class="flex-row items-center gap-1">
                      <Button testID={"review-anchor-" + i()} class="flex-1 min-w-0 h-8 px-1 flex-row items-center gap-1 rounded-md hover:bg-hover"
                        accessibilityLabel={status() + " " + displayText(review().location)}
                        onPress={() => {
                          const range = a().range;
                          if (!range) return excerpt.set(review());
                          view.revealLine(range.side, review().start - 1, { path: review().path, vertical: "center" });
                          view.setSelectedLines(range);
                          error.set(undefined);
                          selected.set(range);
                        }}>
                        <Label size={12} color={a().range && !a().changed ? muted : tones().waiting}>
                          {status() + " · " + (review().side === "old" ? "旧 " : "新 ") + review().start}
                        </Label>
                        <Label literal flex size={12}>{displayText(review().comment)}</Label>
                      </Button>
                      <If when={selected()}>
                        <Action label="用选区更新批注" icon="link" onPress={() => void quote(true, review())} />
                      </If>
                      <Action label="编辑已有批注" icon="pen" onPress={() => excerpt.set(review())} />
                    </View>
                  );
                }}
              </Each>
            </View>
          </Scroll>
        </If>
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
            annotations={annotations()}
            renderAnnotation={(a) => (
              <If when={p.chat.reviews().find((r) => r.id === a.id)}>
                {(item) => (
                  <Button class="bg-elevated p-2 rounded-lg mx-2 my-1 hover:bg-hover"
                    accessibilityLabel="编辑行内批注" onPress={() => excerpt.set(item())}>
                    <Label literal size={12}>{displayText(item().comment)}</Label>
                  </Button>
                )}
              </If>
            )}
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
          {(item) => <ReviewDialog value={item()} close={() => excerpt.set(undefined)} save={save} />}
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
