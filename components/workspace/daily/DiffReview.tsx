import { Clipboard, linkedSignal, Scroll, signal, Text, View } from "nsh";
import { Dialog, DiffView, type DiffLine, type DiffViewRef } from "nsh/base";
import { Action, font, Label, muted, tc, tones, foreground } from "../controls";
import { fontSizes } from "../themeBridge";
import type { Chat } from "../daily";
import { Body } from "../overlays";

export function DiffReview(p: {
  chat: Chat;
  wrap?: boolean;
  markers?: string;
  path: string;
  patch: string;
  full: boolean;
  context: () => void;
  stage: string;
}) {
  const split = signal(false);
  const wide = signal(false);
  const selected = linkedSignal<DiffLine | undefined>(() => {
    void p.patch;
    return undefined;
  });
  const jumped = linkedSignal<number | null>(() => {
    void p.patch;
    void wide();
    return null;
  });
  const empty = { added: 0, deleted: 0, hunks: 0 };
  const measured = signal(empty);
  const hasHunks = () => /^@@ /m.test(p.patch);
  const unresolved = () => p.patch.startsWith("* Unmerged path ") && !p.patch.includes("\ndiff --git ");
  const stats = () => hasHunks() ? measured() : empty;
  let view: DiffViewRef;
  async function jump(forward: boolean) {
    const screen = view;
    const patch = p.patch;
    const index = await (forward ? screen.nextHunk() : screen.previousHunk());
    if (index === null || screen !== view || patch !== p.patch) return;
    selected.set(undefined);
    jumped.set(index + 1);
  }
  function hint() {
    if (!hasHunks()) return "";
    if (selected()) return "第 " + selected()?.number + " 行";
    if (jumped()) return "已跳至 " + jumped() + " / " + stats().hunks;
    return "点击行号可引用到草稿";
  }
  function quote() {
    const line = selected();
    if (!line) return;
    const location = p.path + ":" + line.number + "（" + p.stage + " · " + (line.side === "old" ? "旧" : "新") + "）";
    p.chat.draft.update((text) => (text ? text + "\n" : "") + location + " ");
    selected.set(undefined);
    wide.set(false);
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
            patch={p.patch}
            layout={split() ? "split" : "unified"}
            inline="word"
            softWrap={p.wrap ?? true}
            indicators={(p.markers ?? "signs") === "color" ? "none" : "classic"}
            fontFamily={font.code}
            fontSize={fontSizes().code()}
            lineHeight={20}
            onStatsChange={(e) => measured.set(e.stats)}
            onLineNumberPress={(e) => selected.set(e.line)}
          />
        </If>
        <View class="flex-row items-center px-2 h-10 gap-1">
          <Label color={muted} flex size={12}>{hint()}</Label>
          <If when={selected()}>
            <Action label="引用位置到草稿" icon="pen" onPress={quote} />
          </If>
          <Action label="完整上下文" icon="document" disabled={!hasHunks()} pressed={p.full} onPress={p.context} />
          <Action label="复制补丁" icon="copy" disabled={!p.patch || unresolved()} onPress={() => void Clipboard.writeText(p.patch)} />
        </View>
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
