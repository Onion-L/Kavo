import { batch, computed, keymap, Scroll, signal, View } from "nsh";
import { Button, Tab, Tabs } from "nsh/base";
import { Tooltip } from "../../ui";
import { Action, Icon, Label, muted, row, t, tc, tones } from "../controls";
import { isStandalone, type Chat, type Daily } from "../daily";
import { NoResults } from "../overlays";
import { displayText } from "../themeBridge";
import { PickerDialog, pickerFooter, pickerHeader } from "./Folders";
import type { Navigation } from "./Navigation";

const tasks = {
  approval: { rank: 0, icon: "shield", label: "待审批", tone: "waiting" },
  question: { rank: 1, icon: "chat", label: "待回答", tone: "waiting" },
  unknown: { rank: 2, icon: "review", label: "结果待核对", tone: "waiting" },
  failure: { rank: 3, icon: "info", label: "失败", tone: "error" },
  unread: { rank: 4, icon: "inbox", label: "未读", tone: "running" },
} as const;

export function taskOf(c: Chat) {
  if (c.codex.approvals().length) return tasks.approval;
  if (c.codex.questions().length) return tasks.question;
  if (c.codex.needsReview()) return tasks.unknown;
  if (!c.busy() && c.log.turns.at(-1)?.status === "failed" && !c.dismissedFailure()) return tasks.failure;
  if (c.unread()) return tasks.unread;
}

export function sessionTitle(c: Chat) {
  if (c.title() !== "新建会话" || c.messages().length) return displayText(c.title());
  const draft = c.draft().trim().replace(/\s+/g, " ") || c.files()[0] || c.attachments()[0]?.name || c.quotes()[0]?.text || c.reviews()[0]?.comment;
  return draft ? Array.from(displayText(draft)).slice(0, 36).join("") : c.title();
}

export function sessionInbox(app: Daily) {
  const pending = computed(() => app.sessions().flatMap((chat) => {
    const task = taskOf(chat);
    return task ? [{ chat, task }] : [];
  }).sort((a, b) => a.task.rank - b.task.rank || Number(b.chat.pinned()) - Number(a.chat.pinned())));
  const next = computed(() => {
    const items = pending();
    const current = items.findIndex((item) => item.chat === app.chat());
    if (current === -1) return items[0]?.chat;
    if (items.length > 1) return items[(current + 1) % items.length].chat;
  });
  return { pending, next };
}

const sections = ["Pending", "Unread", "Pinned"] as const;

export function SessionInbox(p: { nav: Navigation; height: number }) {
  const { nav } = p;
  const { app, inbox } = nav;
  const tab = signal<(typeof sections)[number]>("Pending");
  const lists = {
    Pending: computed(() => inbox.pending().map((item) => item.chat)),
    Unread: computed(() => app.sessions().filter((c) => c.unread())),
    Pinned: computed(() => app.sessions().filter((c) => c.pinned())),
  };
  const visible = () => lists[tab()]();
  const empty = { Pending: "没有待处理任务", Unread: "没有未读会话", Pinned: "还没有置顶会话" };
  return (
    <PickerDialog title="待处理任务" height={p.height} close={nav.close}>
      <View class={pickerHeader}>
        <Tabs class="flex-row bg-canvas p-1 rounded-[10px]" orientation="horizontal"
          accessibilityLabel="会话分类" indicatorClass="bg-elevated rounded-[7px]">
          <Each of={sections}>
            {(name) => (
              <Tab class="flex-row items-center h-7 px-3 gap-1.5" accessibilityLabel={t(name())}
                selected={tab() === name()} onPress={() => tab.set(name())}>
                <Label weight={500} color={tab() === name() ? tones().ink : muted}>{t(name())}</Label>
                <Label size={12} color={muted}>{String(lists[name()]().length)}</Label>
              </Tab>
            )}
          </Each>
        </Tabs>
        <View class="flex-1" />
        <Action label="关闭待处理任务" icon="close" onPress={nav.close} />
      </View>
      <Scroll testID="inbox-list" style={{ maxHeight: Math.min(408, p.height - 180) }}>
        <View class="p-1.5">
          <Each of={visible()} key={(c) => c.id}>
            {(item) => {
              const c = item();
              const task = () => taskOf(c);
              const title = computed(() => sessionTitle(c));
              const path = isStandalone(c.project) ? "No project" : displayText(c.project.path);
              const color = () => tones()[task()?.tone ?? "running"];
              return (
                <View class="flex-row items-center rounded-[9px] hover:bg-hover pr-1"
                  style={{ backgroundColor: c === app.chat() ? tc("#ffffff0d") : undefined }}>
                  <Button class={row + " flex-1 min-w-0 h-[52px] px-2 gap-2.5"} testID={"inbox-session-" + c.id}
                    accessibilityLabel={title()} accessibilityDescription={path + " · " + (task()?.label ?? "置顶")}
                    tooltip={<Tooltip>{title() + "\n" + path}</Tooltip>} onPress={() => nav.select(c)}>
                    <Icon name={task()?.icon ?? "chat"} color={task() ? color() : muted} size={16} />
                    <View class="flex-1 min-w-0 gap-1">
                      <View class="flex-row items-center gap-1.5">
                        <Label literal middle flex weight={c.unread() ? 600 : 500}>{title()}</Label>
                        <If when={c.unread()}><UnreadDot /></If>
                      </View>
                      <Label literal middle color={muted} size={12}>{path}</Label>
                    </View>
                    <If when={task()}>
                      {(state) => <Label size={12} color={color()}>{state().label}</Label>}
                    </If>
                  </Button>
                  <If when={tab() === "Pending" && task() === tasks.failure} else={
                    <If when={c.unread()}>
                      <Action id={"inbox-read-" + c.id} label="标为已读" icon="check" onPress={() => c.unread.set(false)} />
                    </If>
                  }>
                    <Action id={"inbox-dismiss-" + c.id} label="移出待处理，保留失败记录" icon="circleCheck"
                      onPress={() => batch(() => {
                        if (task() !== tasks.failure) return;
                        c.dismissedFailure.set(true);
                        c.unread.set(false);
                      })} />
                  </If>
                  <Action id={"inbox-pin-" + c.id} label={c.pinned() ? "取消置顶" : "置顶会话"}
                    icon="pin" selected={c.pinned()} onPress={() => c.pinned.update((value) => !value)} />
                </View>
              );
            }}
          </Each>
          <If when={!visible().length}><NoResults>{empty[tab()]}</NoResults></If>
        </View>
      </Scroll>
      <View class={pickerFooter + " h-10"}>
        <Label flex size={12} color={muted}>{keymap.label("mod+shift+i") + "  待处理任务"}</Label>
        <If when={tab() === "Unread" && lists.Unread().length > 0}>
          <Button class={row + " h-7 px-2"} testID="inbox-read-all"
            onPress={() => batch(() => lists.Unread().forEach((c) => c.unread.set(false)))}>
            <Label size={12}>全部标为已读</Label>
          </Button>
        </If>
        <If when={tab() === "Pending" && inbox.next()}>
          <Button class={row + " h-7 px-2 gap-1"} testID="inbox-next"
            onPress={nav.nextTask}>
            <Label size={12}>下一条</Label>
            <Icon name="right" size={13} />
          </Button>
        </If>
      </View>
    </PickerDialog>
  );
}

export function UnreadDot() {
  return <View class="size-1.5 rounded-full" style={{ backgroundColor: tones().running }} />;
}
