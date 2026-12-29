import { type JSX, Clipboard, computed, effect, linkedSignal, Scroll, signal, Text, View } from "nsh";
import { Button, Dialog, DiffView, type DiffHunk, type DiffLineRange, type DiffVisibleRange, type DiffViewRef } from "nsh/base";
import { Action, font, Label, muted, tc, tones, foreground } from "../controls";
import { displayText, fontSizes } from "../themeBridge";
import type { Chat } from "../daily";
import { Body } from "../overlays";
import type { ReviewComment } from "../contracts";
import { reviewAnchors, reviewVersion } from "./reviewAnchors";
import { diffColors } from "./ChangeTree";
import type { Change, Collection } from "./changeSet";
import { ReviewDialog } from "./ReviewCards";
import { FindBar, findIn, panelSearch, type Finder } from "./FindBar";
import { literal, matchStyle } from "./findText";
import { patchHits, savedHits, type DiffHit } from "./findDiff";

export function DiffReview(p: {
  finder?: Finder;
  chat: Chat;
  wrap?: boolean;
  markers?: string;
  path: string;
  patch: string;
  full: boolean;
  context: () => void;
  stage: string;
  staged?: boolean;
  source?: ReviewComment["source"];
  revision?: string;
  collection?: Collection;
  navigate?: { id: string };
  visible?: (id: string) => void;
  header?: (file: Change, collapsed: boolean, toggle: () => void) => JSX.Element;
  toolbar?: () => JSX.Element;
  saved?: { key: string; before: string; after: string };
}) {
  const split = signal(false);
  const colors = computed(() => p.saved ? tones() : diffColors());
  const wide = signal(false);
  function reset() {
    if (p.collection) void p.collection.patch;
    else {
      void p.path;
      void p.patch;
      void p.stage;
      void p.staged;
      void p.revision;
    }
    void p.saved?.key;
    void wide();
    return undefined;
  }
  const selected = linkedSignal<DiffLineRange | undefined>(reset);
  const excerpt = linkedSignal<ReviewComment | undefined>(reset);
  const source = (): ReviewComment["source"] => p.source ?? (p.saved ? "turn" : p.staged ? "index" : "worktree");
  const file = () => ({ source: source(), path: p.path, saved: p.saved, patch: p.patch, revision: p.revision });
  const anchors = computed(() => {
    const notes = p.chat.reviews();
    if (!notes.length) return [];
    if (!p.collection) return reviewAnchors(notes, file());
    return p.collection.files.flatMap((item) => reviewAnchors(notes, item).map((anchor) => {
      const range = anchor.range;
      if (!range) return anchor;
      const offset = item.offset[range.side];
      return { ...anchor, range: { ...range, start: range.start + offset, end: range.end + offset } };
    }));
  });
  const annotations = computed(() => anchors().flatMap(({ range, review }) =>
    range ? [{ id: review.id, side: range.side, line: range.end }] : []));
  const jumped = linkedSignal<number | undefined>(reset);
  const error = linkedSignal<string | undefined>(reset);
  const empty = { added: 0, deleted: 0, hunks: 0 };
  const measured = signal(empty);
  const hasHunks = () => !!p.collection || !!p.saved || /^@@ /m.test(p.patch);
  const unresolved = () => p.patch.startsWith("* Unmerged path ") && !p.patch.includes("\ndiff --git ");
  const stats = () => hasHunks() ? measured() : empty;
  let view: DiffViewRef;
  let requested: string | undefined;
  const track = panelSearch(p.finder, computed(hasHunks), (point) => view?.setScrollOffset(point));
  const hunks = signal<DiffHunk[]>([]);
  const searchingSaved = computed(() => p.finder?.request()?.scope === "panel" && p.saved?.key);
  effect(() => {
    if (!searchingSaved()) return;
    void p.path;
    void wide();
    let current = true;
    const frame = requestAnimationFrame(async () => {
      const data = await view.hunks();
      if (current) hunks.set(data);
    });
    return () => { current = false; cancelAnimationFrame(frame); };
  });
  const search = findIn(() => p.finder, "panel", (query) => {
    const pattern = literal(query);
    if (p.saved) return savedHits(p.saved, hunks(), pattern);
    const hits: DiffHit[] = [];
    if (p.collection) {
      for (const file of p.collection.files) patchHits(file.patch, file.key, pattern, hits);
    } else patchHits(p.patch, p.path, pattern, hits);
    return hits;
  });
  const decorations = computed(() => {
    const hits = search.hits();
    const at = search.at();
    return hits.slice(Math.max(0, at - 500), at + 501).map((hit) => ({
      ...hit, style: matchStyle(hit === hits[at]),
    }));
  });
  effect(() => {
    const hit = search.current();
    if (!hit) return;
    void wide();
    void split();
    const frame = requestAnimationFrame(() => {
      requested = hit.path;
      view.revealLine(hit.side, hit.range.start.line, { path: hit.path, vertical: "center", animated: false });
    });
    return () => cancelAnimationFrame(frame);
  });
  const height = signal(0);
  const marks = signal<{ top: number; height: number; added: boolean; deleted: boolean }[]>([]);
  effect(() => {
    const id = p.navigate?.id;
    const target = p.collection?.files.find((item) => item.id === id);
    if (!target) return;
    const frame = requestAnimationFrame(() => {
      requested = target.key;
      view?.expandFile(target.key);
      view?.scrollToFile(target.key);
    });
    return () => cancelAnimationFrame(frame);
  });
  function visible(range: DiffVisibleRange) {
    const files = p.collection?.files;
    if (!files) return;
    if (requested && (range.old.some((line) => line.path === requested) || range.new.some((line) => line.path === requested))) {
      const target = files.find((item) => item.key === requested);
      requested = undefined;
      if (target) p.visible?.(target.id);
      return;
    }
    const first = range.old[0]?.path;
    const second = range.new[0]?.path;
    const row = files.find((item) => item.key === first || item.key === second);
    if (row) p.visible?.(row.id);
  }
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
      const item = p.collection?.files[from.file ?? 0];
      if (p.collection && !item) {
        error.set("无法确定选中文件，请重新选择");
        return;
      }
      const origin = item ?? file();
      const version = reviewVersion(origin, side);
      const label = [item?.label || p.stage || "未暂存", side === "old" ? "旧" : "新", version].filter(Boolean).join(" · ");
      const path = origin.path.replaceAll("\n", "\\n").replaceAll("\r", "\\r");
      const location = path + ":" + lines + "（" + label + "）";
      if (comment) {
        excerpt.set({
          id: replace?.id ?? "", path: origin.path, source: origin.source, version, side, start: from.number, end: to.number,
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
          <If when={p.toolbar && !wide()}>
            {() => p.toolbar!()}
          </If>
          <If when={!p.toolbar || wide()}>
            <Label literal flex middle size={12} color={muted}>{wide() ? p.path : p.stage}</Label>
            <Label color={colors().added} size={12}>{"+" + stats().added}</Label>
            <Label color={colors().removed} size={12}>{"−" + stats().deleted}</Label>
          </If>
          <Action label="上一处变更" icon="up" disabled={!stats().hunks} onPress={() => void jump(false)} />
          <Action label="下一处变更" icon="bottom" disabled={!stats().hunks} onPress={() => void jump(true)} />
          <If when={p.collection}>
            <Action label="完整上下文" icon="document" pressed={p.full} onPress={p.context} />
            <View class="h-4 w-px bg-line mx-1" />
            <Action label="统一对比" icon="splitHorizontal" pressed={!split()} onPress={() => split.set(false)} />
          </If>
          <Action label="并排对比" icon="split" disabled={!hasHunks()} pressed={split()} onPress={() => split.update((v) => !v)} />
          <Action label={wide() ? "退出大图" : "放大差异"} icon={wide() ? "close" : "expand"}
            onPress={() => wide.update((v) => !v)} />
        </View>
        <If when={search.request()}>
          <FindBar search={search} label="查找已加载的差异" />
        </If>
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
                          const entry = p.collection?.files.find((f) => f.path === review().path && f.source === review().source);
                          view.revealLine(range.side, review().start - 1, { path: entry?.key ?? review().path, vertical: "center" });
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
          <View class="flex-1 min-h-0">
            <DiffView
              testID="git-diff"
              decorations={decorations()}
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
              patch={p.saved ? undefined : p.collection?.patch ?? p.patch}
              renderFileHeader={p.collection ? (f) => (
                <If when={p.collection?.files[f.index]}>{(item) => p.header?.(item(), f.collapsed, () => view.toggleFile(f.path))}</If>
              ) : undefined}
              onVisibleRangeChange={({ visibleRange }) => visible(visibleRange)}
              onScroll={(e) => {
                track(e);
                if (p.collection) height.set(e.contentSize.height);
              }}
              onHunkBoundsChange={p.collection ? async ({ hunkBounds }) => {
                const screen = view;
                const data = p.collection;
                const hunks = await screen.hunks();
                if (screen !== view || data !== p.collection) return;
                const step = Math.max(1, Math.ceil(hunkBounds.length / 180));
                marks.set(hunkBounds.filter((_, i) => i % step === 0).map(({ bounds, index }) => ({
                  top: bounds.origin.y, height: bounds.size.height,
                  added: !!hunks[index]?.newLines, deleted: !!hunks[index]?.oldLines,
                })));
              } : undefined}
              styles={{
                fileHeader: { backgroundColor: tones().inlineBg },
                lineNumberAdded: { color: colors().added },
                lineNumberDeleted: { color: colors().removed },
                lineAdded: { backgroundColor: colors().addedBg },
                lineDeleted: { backgroundColor: colors().removedBg },
                wordAdded: { backgroundColor: colors().addedWord },
                wordDeleted: { backgroundColor: colors().removedWord },
                indicatorAdded: { color: colors().added },
                indicatorDeleted: { color: colors().removed },
              }}
              oldValue={p.saved?.before}
              newValue={p.saved?.after}
              language={p.saved ? p.path : undefined}
              expandAll={!!p.saved && p.full}
              layout={split() ? "split" : "unified"}
              inline="word"
              softWrap={p.wrap ?? true}
              indicators={(p.markers ?? "signs") === "color" ? "bars" : "classic"}
              fontFamily={font.code}
              fontSize={fontSizes().code()}
              lineHeight={p.collection ? 24 : 20}
              onStatsChange={(e) => measured.set(e.stats)}
              onLineSelectionChange={(e) => {
                selected.set(e.range ?? undefined);
                error.set(undefined);
              }}
            />
            <If when={p.collection && height() > 0}>
              <View class="absolute top-0 bottom-0 right-0 w-[3px] overflow-hidden" style={{ pointerEvents: "none" }}>
                <Each of={marks()} key="index">
                  {(mark) => (
                    <View class="absolute w-full min-h-[2px] opacity-60"
                      style={{ top: `${mark().top / height() * 100}%`, height: `${mark().height / height() * 100}%` }}>
                      <If when={mark().deleted}><View class="flex-1" style={{ backgroundColor: colors().removed }} /></If>
                      <If when={mark().added}><View class="flex-1" style={{ backgroundColor: colors().added }} /></If>
                    </View>
                  )}
                </Each>
              </View>
            </If>
          </View>
        </If>
        <View class="flex-row items-center px-2 h-10 gap-1">
          <Label color={muted} flex size={12}>{search.request() && !selected() ? "仅查找已加载的差异" : hint()}</Label>
          <If when={p.finder && hasHunks()}>
            <Action label="查找差异内容" icon="search" onPress={() => p.finder?.open("panel")} />
          </If>
          <If when={selected()}>
            <Action label="引用位置到草稿" icon="link" onPress={() => void quote(false)} />
            <Action label="添加批注" icon="pen" onPress={() => void quote(true)} />
          </If>
          <If when={!p.collection}>
            <Action label="完整上下文" icon="document" disabled={!hasHunks()} pressed={p.full} onPress={p.context} />
          </If>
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
