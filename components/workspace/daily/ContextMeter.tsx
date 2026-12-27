import { Canvas, cleanup, reduceMotion, signal, View } from "nsh";
import { Button, Popover } from "nsh/base";
import type { Chat } from "../daily";
import { Label, muted } from "../controls";
import { motion, popupMotion, popupStart, pressClass, pressTransition } from "../motion";

function tokens(n: number) {
  return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function elapsed(time: number) {
  const minutes = Math.floor((Date.now() - time) / 60000);
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return minutes + " 分钟前";
  if (minutes < 1440) return Math.floor(minutes / 60) + " 小时前";
  return Math.floor(minutes / 1440) + " 天前";
}

export function ContextMeter(p: {
  chat: Chat;
  active: boolean;
  blocked: boolean;
  change: (open: boolean) => void;
  compact: () => void;
}) {
  const { codex } = p.chat;
  const usage = () => codex.usage()?.model === codex.selected() ? codex.usage() : undefined;
  const percent = () => {
    const u = usage();
    return u ? Math.min(100, Math.round(100 * u.used / u.size)) : undefined;
  };
  const color = () => (percent() ?? 0) >= 90 ? "#E6B878" : "#B2C7E7";
  const disabled = () => p.blocked || p.chat.busy() || !!p.chat.handoff() || codex.needsReview() ||
    codex.loading() || !!p.chat.modelError();
  function usageHint() {
    if (codex.harness() !== "opencode") return "暂无当前模型的用量数据";
    if (codex.model() !== codex.selected()) return "切换模型后，需等待新模型报告用量";
    if (!codex.connection()) return "重新打开会话后，需等待新的用量报告";
    return p.chat.busy() ? "等待 OpenCode 返回用量" : "OpenCode 未返回当前模型的用量";
  }
  const popup = popupMotion("right", true);
  // A click pins the panel. Leave time to cross the gap from the ring to the action.
  const pinned = signal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  function clear() {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  }
  cleanup(clear);
  function enter() {
    clear();
    if (!p.active && !p.blocked) {
      timer = setTimeout(() => {
        if (!p.blocked && !p.active) {
          pinned.set(false);
          p.change(true);
        }
      }, 250);
    }
  }
  function leave() {
    clear();
    if (p.active && !pinned()) timer = setTimeout(() => p.change(false), 180);
  }
  return (
    <Popover
      open={p.active}
      placement="top"
      align="end"
      offset={5}
      onOpenChange={(e) => {
        clear();
        const open = e.open || (e.reason === "triggerPress" && !pinned());
        if (open && p.blocked) return;
        pinned.set(open);
        p.change(open);
      }}
      popupClass="rounded-xl border border-[#383838] bg-[#1E1E1E] shadow-xl"
      popupStyle={[{ width: 238 }, popup.style()]}
      popupStartingStyle={popupStart()}
      onPosition={popup.position}
      trigger={
        <View
          testID="context-meter"
          accessibilityLabel={usage() ? "上下文使用量 " + percent() + "%" : "上下文使用量"}
          class={"size-7 items-center justify-center rounded-[7px] hover:bg-[#FFFFFF0C] " + pressClass}
          style={{ ...pressTransition, backgroundColor: p.active ? "#FFFFFF12" : undefined }}
          onMouseEnter={enter}
          onMouseLeave={leave}
        >
          <Canvas class="size-4" draw={(ctx) => {
            const start = -Math.PI / 2;
            ctx.lineWidth = 2;
            ctx.strokeStyle = usage() ? "#555555" : "#858585";
            ctx.beginPath();
            ctx.arc(8, 8, 6, 0, 2 * Math.PI);
            ctx.stroke();
            const u = usage();
            if (u && u.used > 0) {
              ctx.strokeStyle = color();
              ctx.lineCap = "round";
              ctx.beginPath();
              ctx.arc(8, 8, 6, start, start + Math.PI * 2 * Math.min(1, u.used / u.size));
              ctx.stroke();
            }
          }} />
        </View>
      }
    >
      <View testID="context-panel" onMouseEnter={clear} onMouseLeave={leave}>
        <View class="p-3 gap-2">
          <View class="flex-row items-center justify-between">
            <Label weight={500}>上下文使用量</Label>
            <If when={usage()}><Label color={color()}>{percent() + "%"}</Label></If>
          </View>
          <If when={usage()} else={
            <>
              <Label size={12} color={muted}>{usageHint()}</Label>
              <If when={codex.harness() === "opencode" && !disabled()}>
                <Label size={12} color={muted}>手动压缩需要可用的模型</Label>
              </If>
            </>
          }>
            {(u) => (
              <>
                <View class="h-1 rounded-full overflow-hidden bg-[#414141]">
                  <View
                    class="h-full"
                    style={{
                      backgroundColor: color(),
                      width: `${percent() ?? 0}%`,
                      transitionProperty: reduceMotion() ? "none" : "width",
                      transitionDuration: motion.panel,
                      transitionTimingFunction: motion.out,
                    }}
                  />
                </View>
                <Label size={12} color={muted}>{"已用 " + tokens(u().used) + " / " + tokens(u().size) + " tokens"}</Label>
                <Label size={12} color={muted}>{"剩余 " + tokens(Math.max(0, u().size - u().used)) + " tokens"}</Label>
              </>
            )}
          </If>
          <If when={codex.lastCompact() !== undefined}>
            <Label size={12} color={muted}>{"上次压缩 · " + elapsed(codex.lastCompact()!)}</Label>
          </If>
        </View>
        <View class="border-t border-[#FFFFFF14] p-1">
          <Button
            testID="compact-context"
            disabled={disabled()}
            class="h-8 px-2 rounded-lg justify-center hover:bg-[#FFFFFF0F] disabled:opacity-50"
            onPress={() => { if (!disabled()) p.compact(); }}
          >
            <Label>{codex.compacting() ? "正在压缩上下文…" : "手动压缩上下文"}</Label>
          </Button>
        </View>
      </View>
    </Popover>
  );
}
