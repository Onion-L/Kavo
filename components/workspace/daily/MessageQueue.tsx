import { Scroll, signal, View, type ViewRef } from "nsh";
import { Button } from "nsh/base";
import { Tooltip } from "../../ui";
import { Icon, Label, tones, type Glyph } from "../controls";
import type { Draft } from "../contracts";
import type { Chat, Daily } from "../daily";
import { harnessLabel } from "../handoff";
import { displayText } from "../themeBridge";
import { canPromote, destinationOf, type QueueAction } from "./followUp";

function filesIn(d: Draft) {
  return [...d.files, ...(d.attachments ?? []).map((a) => a.name)];
}

function titleOf(d: Draft) {
  const text = d.text.trim().replace(/\s+/g, " ");
  if (text) return displayText(text);
  const files = filesIn(d);
  if (files.length) return displayText(files.join("、"));
  if (d.reviews?.length) return displayText(d.reviews[0].comment.replace(/\s+/g, " "));
  if (d.quotes?.length) return d.quotes.length + " 条引用";
  return "待发消息";
}

function IconButton(p: {
  id: string;
  label: string;
  icon: Glyph;
  glyphSize?: number;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Button
      testID={p.id}
      accessibilityLabel={p.label}
      tooltip={<Tooltip>{p.label}</Tooltip>}
      disabled={p.disabled}
      class="size-7 items-center justify-center rounded-md hover:bg-hover active:bg-active disabled:opacity-35"
      onPress={p.onPress}
    >
      <Icon name={p.icon} size={p.glyphSize ?? 13.5} color={tones().muted} />
    </Button>
  );
}

function MetaBadge(p: { icon: Glyph; count: number; hint: string }) {
  return (
    <View class="flex-row items-center gap-0.5 shrink-0" tooltip={<Tooltip>{p.hint}</Tooltip>}>
      <Icon name={p.icon} size={12} color={tones().muted} />
      <Label size={10.5} color={tones().muted}>{String(p.count)}</Label>
    </View>
  );
}

export function MessageQueue(p: { app: Daily; chat: Chat; height: number; focus: () => void; choose: (key: string, anchor: ViewRef) => void }) {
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
  const statusId = () => editing() ? "queue-editing" : active() ? "queue-active" : "queue-paused";
  const statusText = () => editing() ? "正在编辑" : chat.dequeueing() ? "正在发送" : active() ? "按顺序发送" : "已暂停";
  const statusColor = () => editing() ? tones().waiting : active() ? tones().running : tones().muted;
  const visible = () => {
    const list = chat.queued();
    if (editing()) return list.filter((q) => q.key === editing());
    return collapsible() && !expanded() ? list.slice(0, limit()) : list;
  };
  return (
    <View testID="queue-list" class="select-none px-2">
      <View class="flex-row items-center gap-1.5 h-8 pl-1 pr-0.5">
        <Icon name="list" size={14} color={tones().muted} />
        <Label size={12.5} weight={500}>队列</Label>
        <View class="min-w-[18px] h-[18px] px-1 rounded-full bg-hover items-center justify-center">
          <Label size={10.5} color={tones().muted}>{String(count())}</Label>
        </View>
        <View testID={statusId()} class="flex-row items-center gap-1.5 ml-1 min-w-0">
          <View class="size-1.5 rounded-full shrink-0" style={{ backgroundColor: statusColor() }} />
          <Label size={11.5} color={tones().muted}>{statusText()}</Label>
        </View>
        <View class="flex-1" />
        <If when={!editing()}>
          <If when={collapsible()}>
            <Button
              testID="queue-toggle"
              accessibilityLabel={expanded() ? "收起队列" : "展开其余 " + (count() - limit()) + " 条"}
              class="h-7 px-2 rounded-md flex-row items-center justify-center hover:bg-hover"
              onPress={() => expanded.set(!expanded())}
            >
              <Label size={11.5} color={tones().muted}>{expanded() ? "收起" : "展开 " + (count() - limit()) + " 条"}</Label>
            </Button>
          </If>
          <If when={active()} else={
            <Button
              testID="queue-resume"
              accessibilityLabel="继续队列"
              disabled={blocked() || (chat.busy() && chat.codex.steerUnconfirmed())}
              class="h-7 px-2 rounded-md flex-row items-center gap-1 hover:bg-hover disabled:opacity-40"
              onPress={() => void app.resumeQueue(chat)}
            >
              <Icon name="play" size={11.5} color={tones().ink} />
              <Label size={12} color={tones().ink}>继续队列</Label>
            </Button>
          }>
            <Button
              testID="queue-pause"
              accessibilityLabel="暂停队列"
              disabled={chat.dequeueing()}
              class="h-7 px-2 rounded-md flex-row items-center gap-1 hover:bg-hover disabled:opacity-40"
              onPress={() => chat.queueAfter.set(undefined)}
            >
              <Icon name="pause" size={11.5} color={tones().muted} />
              <Label size={12} color={tones().muted}>暂停队列</Label>
            </Button>
          </If>
        </If>
      </View>
      <Scroll style={{ maxHeight: compact() ? 34 : Math.min(164, Math.floor(p.height * 0.2)) }}>
        <View>
          <Each of={visible()} key={(q) => q.key}>
            {(entry, i) => {
              const id = (name: string) => "queue-" + name + (i() ? "-" + i() : "");
              const change = (action: QueueAction) => {
                app.manageQueue(chat, entry(), action);
                if (action === "edit" || action === "cancel") p.focus();
              };
              const draft = () => entry().draft;
              const dest = () => destinationOf(entry());
              const caption = () => [harnessLabel(dest().harness), dest().model, dest().effort,
                entry().target?.history ? "切换时交接摘要" : "切换时不带摘要"].filter(Boolean).join(" · ");
              const position = () => chat.queued().indexOf(entry());
              const title = () => (entry().fresh ? "新上下文 · " : "") + titleOf(draft());
              const attachments = () => draft().attachments?.length ?? 0;
              const reviews = () => draft().reviews?.length ?? 0;
              const quotes = () => draft().quotes?.length ?? 0;
              const skills = () => draft().skills?.length ?? 0;
              const editingThis = () => !!editing();
              let modelButton: ViewRef | undefined;
              return (
                <View
                  class={"flex-row items-center gap-1.5 px-1.5 rounded-lg " + (editingThis() ? "bg-hover" : "hover:bg-hover")}
                  style={{ height: compact() ? 32 : 34 }}
                >
                  <View class="w-[18px] items-center shrink-0">
                    <Label size={11} color={tones().muted}>{String(position() + 1)}</Label>
                  </View>
                  <View
                    class="flex-1 min-w-0"
                    tooltip={title().length > 48 ? <Tooltip>{title()}</Tooltip> : undefined}
                  >
                    <Label literal flex size={13} color={tones().ink}>{title()}</Label>
                  </View>
                  <If when={!editingThis()}>
                    <Button testID={id("model")} ref={(node) => { modelButton = node; }}
                      accessibilityLabel={"设置待发模型 · " + caption()}
                      tooltip={<Tooltip>{caption()}</Tooltip>} hasPopup disabled={locked() || entry().fresh}
                      class="h-7 px-1 rounded-md flex-row items-center gap-1 shrink-0 hover:bg-hover disabled:opacity-40"
                      onPress={() => { if (modelButton) p.choose(entry().key, modelButton); }}>
                      <Icon name={dest().harness} size={14} color={tones().muted} />
                      <If when={!!entry().target && !compact()}>
                        <View class="max-w-[80px]"><Label literal flex size={11} color={tones().muted}>{dest().model}</Label></View>
                      </If>
                      <Icon name="down" size={10} color={tones().muted} />
                    </Button>
                  </If>
                  <If when={chat.codex.mode() !== draft().settings.mode}>
                    <View
                      class="flex-row items-center gap-1 px-1.5 py-0.5 rounded-md bg-hover shrink-0"
                      tooltip={<Tooltip>{"权限与当前不同，编辑并保存以更新"}</Tooltip>}
                    >
                      <Icon name="info" size={11} color={tones().waiting} />
                      <Label size={10.5} color={tones().waiting}>设置已变化</Label>
                    </View>
                  </If>
                  <View class="flex-row items-center gap-2 shrink-0 pr-0.5">
                    <If when={draft().files.length > 0}>
                      <MetaBadge icon="document" count={draft().files.length} hint={displayText(draft().files.join("\n"))} />
                    </If>
                    <If when={attachments() > 0}>
                      <MetaBadge icon="clip" count={attachments()} hint={attachments() + " 个附件"} />
                    </If>
                    <If when={reviews() > 0}>
                      <MetaBadge icon="pen" count={reviews()} hint={reviews() + " 条差异批注"} />
                    </If>
                    <If when={quotes() > 0}>
                      <MetaBadge icon="reply" count={quotes()} hint={quotes() + " 条引用"} />
                    </If>
                    <If when={skills() > 0}>
                      <MetaBadge icon="skill" count={skills()} hint={skills() + " 个技能"} />
                    </If>
                  </View>
                  <If when={editingThis()} else={
                    <View class="flex-row items-center gap-0 shrink-0">
                      <If when={count() > 1}>
                        <IconButton id={id("up")} icon="up" glyphSize={13} label="上移" disabled={locked() || position() === 0}
                          onPress={() => change("up")} />
                        <IconButton id={id("down")} icon="bottom" glyphSize={13} label="下移" disabled={locked() || position() + 1 === count()}
                          onPress={() => change("down")} />
                        <View class="w-px h-3 bg-line mx-0.5" />
                      </If>
                      <If when={!chat.busy() || canPromote(chat, entry())}>
                        <IconButton id={id("now")} icon="forward" label={chat.busy() ? "立即补充到当前轮" : "只发送这一条"}
                          disabled={blocked()} onPress={() => void app.resumeQueue(chat, entry())} />
                      </If>
                      <IconButton id={id("edit")} icon="pen" glyphSize={13} label="编辑待发消息" disabled={locked()} onPress={() => change("edit")} />
                      <IconButton id={id("remove")} icon="close" glyphSize={14} label="移除待发消息" disabled={chat.dequeueing()} onPress={() => change("remove")} />
                    </View>
                  }>
                    <Button
                      testID="queue-cancel"
                      accessibilityLabel="取消编辑"
                      tooltip={<Tooltip>取消编辑（Esc）</Tooltip>}
                      disabled={chat.importing()}
                      class="h-7 px-2 rounded-md flex-row items-center hover:bg-hover disabled:opacity-40"
                      onPress={() => change("cancel")}
                    >
                      <Label size={12} color={tones().muted}>取消编辑</Label>
                    </Button>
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
