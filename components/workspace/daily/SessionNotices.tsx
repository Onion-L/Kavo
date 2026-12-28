import { cleanup, effect, Notifications, reduceMotion, signal, View } from "nsh";
import { Button } from "nsh/base";
import { currentWindow } from "nsh/desktop";
import { Action, Icon, Label, muted, tc } from "../controls";
import type { Chat } from "../daily";
import { motion, pressClass, pressTransition } from "../motion";
import type { Navigation } from "./Navigation";

function NoticeCard(p: {
  item: { chat: Chat; text: string };
  open: () => void;
  close: () => void;
}) {
  const shown = signal(false);
  const frame = requestAnimationFrame(() => shown.set(true));
  cleanup(() => cancelAnimationFrame(frame));
  const reduced = () => reduceMotion();
  return (
    <View
      class="absolute top-14 right-5 w-[280px] pl-3 pr-1.5 py-2 gap-2 flex-row items-center rounded-xl bg-elevated border border-line-strong shadow-lg"
      style={{
        transitionProperty: reduced() ? "opacity" : "opacity, transform",
        transitionDuration: motion.popup,
        transitionTimingFunction: motion.out,
        opacity: shown() ? 1 : 0,
        transform: shown() || reduced() ? "none" : "translateY(-6px)",
      }}
    >
      <Button
        class={"flex-1 flex-row gap-2 items-center rounded-md " + pressClass}
        style={pressTransition}
        testID="session-notice"
        onPress={p.open}
      >
        <Icon name="chat" color={tc("#ACC3FC")} />
        <View class="flex-1 gap-1">
          <Label weight={500}>{p.item.text}</Label>
          <Label literal size={12} color={muted}>{p.item.chat.title()}</Label>
        </View>
      </Button>
      <Action label="关闭通知" icon="close" onPress={p.close} />
    </View>
  );
}

export function SessionNotices(p: { nav: Navigation }) {
  const { nav } = p;
  const { app } = nav;
  const window = currentWindow();
  const notice = signal<{ chat: Chat; text: string }>();
  const previous = new WeakMap<Chat, { approval?: string; question?: string; turn?: string }>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(timer));

  function show(chat: Chat, text: string) {
    const prefs = app.device.values();
    if (!window.state()?.focused) {
      // Never put the project name, prompt or model output on the lock screen.
      if (!prefs.notifications) return;
      void Notifications.show({ id: "chat:" + chat.id, title: "Kavo", body: text })
        .catch(() => false)
        .then((sent) => {
          if (!sent && app.device.values().notifications)
            app.device.error.set("系统通知发送失败，请检查系统权限。");
        });
    } else if (prefs.inApp && app.chat() !== chat) {
      clearTimeout(timer);
      // Show only the latest event when several chats finish in the same frame.
      timer = setTimeout(() => {
        notice.set({ chat, text });
        timer = setTimeout(() => notice.set(undefined), 5500);
      }, 0);
    }
  }
  effect(() => {
    if (!app.device.values().notifications) return;
    try {
      return Notifications.on("press", ({ id }) => {
        const chat = app.sessions().find((c) => "chat:" + c.id === id);
        if (chat && !nav.modal()) nav.select(chat);
      });
    } catch {
      app.device.error.set("当前版本无法接收系统通知。");
    }
  });
  effect(() => {
    for (const chat of app.sessions()) {
      const last = chat.log.turns.at(-1);
      const before = previous.get(chat);
      const approval = chat.codex.approvals()[0]?.id;
      const question = approval ? undefined : chat.codex.questions()[0]?.id;
      const turn = chat.busy() ? before?.turn : last?.key;
      previous.set(chat, { approval, question, turn });
      if (!before) continue;
      if (approval && approval !== before.approval) show(chat, "有会话等待审批");
      if (question && question !== before.question) show(chat, "有会话等待回答");
      if (!last || !turn || turn === before.turn) continue;
      if (last.status === "completed") show(chat, "会话已完成");
      if (last.status === "failed" || last.status === "unknown") show(chat, "会话出错，请查看详情");
    }
  });
  return (
    <If when={app.device.values().inApp && !nav.modal() && notice()?.chat !== app.chat() ? notice() : undefined}>
      {(item) => (
        <NoticeCard
          item={item()}
          open={() => {
            nav.select(item().chat);
            notice.set(undefined);
          }}
          close={() => notice.set(undefined)}
        />
      )}
    </If>
  );
}
