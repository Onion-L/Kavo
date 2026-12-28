import { keymap, Scroll, signal, Text, View } from "nsh";
import { Button, Dialog } from "nsh/base";
import type { ReviewComment } from "../contracts";
import type { Chat } from "../daily";
import { Action, font, foreground, Icon, Label, muted, tones } from "../controls";
import { displayText, fontSizes } from "../themeBridge";
import { Body, Pill, LiteralInput } from "../overlays";
import { commentTooLong } from "./quoteState";

export function ReviewDialog(p: {
  value: ReviewComment;
  save?: (value: ReviewComment) => void;
  close: () => void;
}) {
  const comment = signal(p.value.comment);
  const submit = p.value.comment ? "保存批注" : "加入草稿";
  const tooLong = () => commentTooLong(comment());
  keymap.bind("escape", p.close, { when: "always", overFocused: true });
  return (
    <Dialog open accessibilityLabel="差异批注" onOpenChange={(e) => { if (!e.open) p.close(); }}
      backdropClass="bg-black/60" class="m-auto w-[500px] max-w-[92%] p-4 gap-3 rounded-2xl bg-elevated border border-line-strong">
      <Label literal middle weight={500}>{displayText(p.value.location)}</Label>
      <Scroll class="max-h-[140px] rounded-lg bg-surface">
        <Text class="p-3" style={{ fontFamily: font.mono, fontSize: fontSizes().code(), color: foreground("#CCCCCC") }}>
          {displayText(p.value.code)}
        </Text>
      </Scroll>
      <If when={p.save} else={
        <Scroll class="max-h-[140px]"><Body>{displayText(p.value.comment)}</Body></Scroll>
      }>
        <LiteralInput multiline autoFocus testID="diff-comment" accessibilityLabel="批注内容"
          placeholder="写下反馈，可继续批注其他文件后一起发送"
          class="rounded-lg bg-surface p-3 h-[104px]"
          style={{ fontFamily: font.regular, fontSize: 14, lineHeight: 22, color: foreground("#EEEEEE") }}
          value={comment()} onChange={(e) => comment.set(e.value)} />
        <If when={tooLong()}><Label color={tones().error}>批注超过 16,000 字节，请缩短。</Label></If>
      </If>
      <View class="flex-row justify-end gap-2">
        <Pill label={p.save ? "Cancel" : "Close"} onPress={p.close} />
        <If when={p.save}>
          <Pill label={submit} primary disabled={!comment().trim() || tooLong()}
            onPress={() => p.save?.({ ...p.value, comment: comment() })} />
        </If>
      </View>
    </Dialog>
  );
}

export function ReviewCards(p: { reviews: ReviewComment[]; chat?: Chat }) {
  const editing = signal<string>();
  const close = () => editing.set(undefined);
  function save(value: ReviewComment) {
    p.chat?.reviews.update((list) => list.map((item) => item.id === value.id ? value : item));
    close();
  }
  return (
    <If when={p.reviews.length}>
      <Scroll class="select-none max-h-[96px] mb-1.5">
        <View class="gap-1">
          <Each of={p.reviews} key={(r) => r.id}>
            {(item, index) => (
              <View class="flex-row items-center gap-1 rounded-lg bg-surface px-1">
                <Button class="flex-row items-center gap-2 min-w-0 flex-1 h-11 px-2 rounded-lg hover:bg-hover"
                  testID={(p.chat ? "review-edit-" : "review-view-") + index()}
                  accessibilityLabel={(p.chat ? "编辑批注 " : "查看批注 ") + displayText(item().location)}
                  onPress={() => editing.set(item().id)}>
                  <Icon name="pen" size={13} color={tones().muted} />
                  <View class="flex-1 min-w-0">
                    <Label literal middle size={11.5} color={muted}>{displayText(item().location)}</Label>
                    <Label literal size={13}>{displayText(item().comment.replace(/\s+/g, " "))}</Label>
                  </View>
                </Button>
                <If when={p.chat}>
                  <Action id={"review-remove-" + index()} label="移除批注" icon="close"
                    onPress={() => p.chat?.reviews.update((list) => list.filter((r) => r.id !== item().id))} />
                </If>
              </View>
            )}
          </Each>
        </View>
      </Scroll>
      <If when={p.reviews.find((item) => item.id === editing())}>
        {(item) => <ReviewDialog value={item()} save={p.chat ? save : undefined} close={close} />}
      </If>
    </If>
  );
}
