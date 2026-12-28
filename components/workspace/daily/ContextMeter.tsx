import { Canvas, cleanup, signal, Text, View } from "nsh";
import { Popover } from "nsh/base";
import type { Chat } from "../daily";
import { font, Label, muted, tc } from "../controls";
import { popupMotion, popupStart, pressClass, pressTransition } from "../motion";

const barTrack = "#3A3A3A";
const barFill = "#3B82F6";
const barWarn = "#E6B878";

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

export function formatReset(resetsAt: number, now = Date.now()) {
  const diffMs = resetsAt * 1000 - now;
  if (diffMs <= 0) return "即将重置";
  if (diffMs < 24 * 3600 * 1000) {
    const hours = Math.floor(diffMs / 3600000);
    const minutes = Math.floor((diffMs % 3600000) / 60000);
    if (hours > 0 && minutes > 0) return hours + " 小时 " + minutes + " 分钟后重置";
    if (hours > 0) return hours + " 小时后重置";
    return Math.max(1, minutes) + " 分钟后重置";
  }
  const d = new Date(resetsAt * 1000);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return "将于 " + (d.getMonth() + 1) + "月" + d.getDate() + "日 " + hh + ":" + mm + " 重置";
}

function ThinBar(p: { percent: number; color: string }) {
  return (
    <View class="h-[3px] w-full rounded-full overflow-hidden" style={{ backgroundColor: tc(barTrack) }}>
      <View
        class="h-full rounded-full"
        style={{
          backgroundColor: p.color,
          width: `${Math.min(100, Math.max(0, p.percent))}%`,
          minWidth: p.percent > 0 ? 2 : 0,
        }}
      />
    </View>
  );
}

export function ContextMeter(p: {
  chat: Chat;
  active: boolean;
  blocked: boolean;
  change: (open: boolean) => void;
}) {
  const { codex } = p.chat;
  const usage = () => codex.usage()?.model === codex.selected() ? codex.usage() : undefined;
  const percent = () => {
    const u = usage();
    return u && u.size > 0 ? Math.min(100, Math.round((100 * u.used) / u.size)) : undefined;
  };
  const ringColor = () => (percent() ?? 0) >= 90 ? barWarn : barFill;

  function usageHint() {
    if (codex.harness() === "claude") return "Claude Code 未返回上下文用量";
    if (codex.harness() !== "opencode") return "暂无当前模型的用量数据";
    if (codex.model() !== codex.selected()) return "切换模型后，需等待新模型报告用量";
    if (!codex.connection()) return "重新打开会话后，需等待新的用量报告";
    return p.chat.busy() ? "等待 OpenCode 返回用量" : "OpenCode 未返回当前模型的用量";
  }

  function quotaHint() {
    if (codex.harness() === "opencode") return "OpenCode 暂未上报套餐限额";
    if (codex.harness() === "claude") return "等待 Claude Code 返回套餐限额";
    return "等待 Codex 返回套餐限额";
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
  const ringPercent = () => {
    const pctx = percent();
    if (pctx !== undefined) return pctx;
    const list = codex.quota();
    if (!list.length) return undefined;
    return Math.max(...list.map((q) => q.percent));
  };

  return (
    <Popover
      open={p.active}
      placement="top"
      align="end"
      offset={8}
      onOpenChange={(e) => {
        clear();
        const open = e.open || (e.reason === "triggerPress" && !pinned());
        if (open && p.blocked) return;
        pinned.set(open);
        p.change(open);
      }}
      popupClass="rounded-xl border border-line-strong bg-elevated shadow-xl"
      popupStyle={[{ width: 296 }, popup.style()]}
      popupStartingStyle={popupStart()}
      onPosition={popup.position}
      trigger={
        <View
          testID="context-meter"
          accessibilityLabel={usage() ? "上下文窗口 " + percent() + "%" : "上下文窗口与套餐用量"}
          class={"size-8 items-center justify-center rounded-lg hover:bg-hover " + pressClass}
          style={{ ...pressTransition, backgroundColor: p.active ? tc("#FFFFFF12") : undefined }}
          onMouseEnter={enter}
          onMouseLeave={leave}
        >
          <Canvas class="size-4" draw={(ctx) => {
            const start = -Math.PI / 2;
            ctx.lineWidth = 2;
            ctx.strokeStyle = usage() || codex.quota().length ? "#555555" : "#858585";
            ctx.beginPath();
            ctx.arc(8, 8, 6, 0, 2 * Math.PI);
            ctx.stroke();
            const frac = ringPercent();
            if (frac !== undefined && frac > 0) {
              ctx.strokeStyle = frac >= 90 ? barWarn : ringColor();
              ctx.lineCap = "round";
              ctx.beginPath();
              ctx.arc(8, 8, 6, start, start + Math.PI * 2 * Math.min(1, frac / 100));
              ctx.stroke();
            }
          }} />
        </View>
      }
    >
      <View testID="context-panel" onMouseEnter={clear} onMouseLeave={leave}>
        <View class="p-3.5 gap-3">
          <View class="gap-2">
            <View class="flex-row items-center justify-between gap-2">
              <Label size={12.5} weight={500}>上下文窗口</Label>
              <Text style={{ fontFamily: font.mono, fontSize: 12.5, color: tc(usage() ? "#EDEDED" : "#8E8E8E") }}>
                {usage() ? percent() + "%" : "—"}
              </Text>
            </View>
            <ThinBar percent={percent() ?? 0} color={ringColor()} />
            <If when={usage()} else={
              <Label size={11.5} color={muted}>{usageHint()}</Label>
            }>
              {(u) => (
                <Label size={11.5} color="#8E8E8E">
                  {"已用 " + tokens(u().used) + " / " + tokens(u().size) + " tokens · 剩余 " + tokens(Math.max(0, u().size - u().used))}
                </Label>
              )}
            </If>
            <If when={codex.lastCompact() !== undefined}>
              <Label size={11.5} color={muted}>{"上次压缩 · " + elapsed(codex.lastCompact()!)}</Label>
            </If>
          </View>

          <View class="gap-2.5 pt-1" testID="quota-section">
            <Label size={12} color="#8E8E8E">
              {codex.quotaPlan() ? "套餐用量限额 · " + codex.quotaPlan() : "套餐用量限额"}
            </Label>
            <If when={codex.quota().length > 0} else={
              <Label size={11.5} color={muted}>{quotaHint()}</Label>
            }>
              <Each of={codex.quota()} key={(b) => b.id}>
                {(bucket) => (
                  <View class="gap-1.5" testID={"quota-" + bucket().id}>
                    <View class="flex-row items-center gap-2">
                      <Label flex literal size={12.5} weight={500}>{bucket().label}</Label>
                      <If when={bucket().resetsAt !== undefined}>
                        <Text style={{ fontFamily: font.regular, fontSize: 11.5, color: tc("#8E8E8E") }}>
                          {formatReset(bucket().resetsAt!)}
                        </Text>
                      </If>
                      <Text style={{ fontFamily: font.mono, fontSize: 12.5, color: tc("#EDEDED"), minWidth: 34, textAlign: "right" }}>
                        {bucket().percent + "%"}
                      </Text>
                    </View>
                    <ThinBar percent={bucket().percent} color={bucket().percent >= 90 ? barWarn : barFill} />
                  </View>
                )}
              </Each>
            </If>
          </View>
        </View>
      </View>
    </Popover>
  );
}
