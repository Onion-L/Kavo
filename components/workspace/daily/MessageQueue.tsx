import { Scroll, signal, View } from "nsh";
import { Action, Label, muted } from "../controls";
import type { Draft } from "../contracts";
import type { Chat, Daily } from "../daily";
import { harnessLabel } from "../handoff";
import { Pill } from "../overlays";
import { displayText } from "../themeBridge";
import { canPromote, sameSettings, type QueueAction } from "./followUp";

function preview(d: Draft) {
  const text = d.text.trim().replace(/\s+/g, " ");
  const files = [...d.files, ...(d.attachments ?? []).map((a) => a.name)];
  const parts = [text, files.length ? files.join("、") : "", d.quotes?.length ? d.quotes.length + " 条引用" : ""];
  return displayText(parts.filter(Boolean).join(" · "));
}

export function MessageQueue(p: { app: Daily; chat: Chat; height: number; focus: () => void }) {
  const { app, chat } = p;
  const expanded = signal(false);
  const count = () => chat.queued().length;
  const editing = () => chat.queueEdit()?.key;
  const locked = () => chat.dequeueing() || chat.importing() || !!chat.handoff();
  const blocked = () => locked() || !!app.unsaved() || chat.codex.needsReview() || chat.codex.stopping();
  const active = () => !!chat.queueAfter() || chat.dequeueing();
  const compact = () => chat.codex.waiting() && p.height < 680;
  const limit = () => compact() ? 1 : 2;
  const collapsible = () => count() > (compact() ? 1 : 3);
  const visible = () => {
    const list = chat.queued();
    if (editing()) return list.filter((q) => q.key === editing());
    return collapsible() && !expanded() ? list.slice(0, limit()) : list;
  };
  return (
    <View class="mb-1 px-2">
      <View class="flex-row items-center gap-2 h-8">
        <View testID={editing() ? "queue-editing" : active() ? "queue-active" : "queue-paused"} class="flex-1">
          <Label size={12} color={muted}>{editing() ? "正在编辑待发消息" :
            count() + " 条待发 · " + (chat.dequeueing() ? "准备发送" : active() ? "按顺序发送" : "已暂停")}</Label>
        </View>
        <If when={!editing()}>
          <If when={collapsible()}>
            <Pill id="queue-toggle" label={expanded() ? "收起" : "展开其余 " + (count() - limit()) + " 条"}
              onPress={() => expanded.set(!expanded())} />
          </If>
          <If when={active()} else={
            <Pill id="queue-resume" icon="play" label="继续队列" disabled={blocked() || (chat.busy() && chat.codex.steerUnconfirmed())}
              onPress={() => void app.resumeQueue(chat)} />
          }>
            <Pill id="queue-pause" icon="pause" label="暂停队列" disabled={chat.dequeueing()}
              onPress={() => chat.queueAfter.set(undefined)} />
          </If>
        </If>
      </View>
      <Scroll style={{ maxHeight: compact() ? 32 : Math.min(160, Math.floor(p.height * 0.18)) }}>
        <View>
          <Each of={visible()} key={(q) => q.key}>
            {(entry, i) => {
              const id = (name: string) => "queue-" + name + (i() ? "-" + i() : "");
              const change = (action: QueueAction) => {
                app.manageQueue(chat, entry(), action);
                if (action === "edit" || action === "cancel") p.focus();
              };
              const draft = () => entry().draft;
              return (
                <View class="flex-row items-center gap-1 h-8">
                  <Label color={muted} size={12}>{(editing() ? chat.queued().indexOf(entry()) : i()) + 1 + "."}</Label>
                  <Label literal flex>{(sameSettings(chat, draft()) ? "" :
                    harnessLabel(draft().harness ?? "codex") + " · 设置已变化 · ") + preview(draft())}</Label>
                  <If when={editing()} else={
                    <>
                      <If when={count() > 1}>
                        <Action id={id("up")} icon="up" label="上移" disabled={locked() || i() === 0}
                          onPress={() => change("up")} />
                        <Action id={id("down")} icon="bottom" label="下移" disabled={locked() || i() + 1 === count()}
                          onPress={() => change("down")} />
                      </If>
                      <If when={!chat.busy() || canPromote(chat, entry())}>
                        <Action id={id("now")} icon="forward" label={chat.busy() ? "立即补充到当前轮" : "只发送这一条"}
                          disabled={blocked()} onPress={() => void app.resumeQueue(chat, entry())} />
                      </If>
                      <Action id={id("edit")} icon="pen" label="编辑待发消息" disabled={locked()} onPress={() => change("edit")} />
                      <Action id={id("remove")} icon="close" label="移除待发消息" disabled={chat.dequeueing()} onPress={() => change("remove")} />
                    </>
                  }>
                    <Pill id="queue-cancel" label="取消编辑" disabled={chat.importing()} onPress={() => change("cancel")} />
                  </If>
                </View>
              );
            }}
          </Each>
        </View>
      </Scroll>
    </View>
  );
}
