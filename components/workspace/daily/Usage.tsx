import { Canvas, cleanup, computed, reduceMotion, Scroll, signal, View, type CanvasRenderingContext2D } from "nsh";
import { Button, Dialog, Menu, MenuItem, Tab, Tabs } from "nsh/base";
import { Tooltip } from "../../ui";
import { Action, Icon, Label, muted, row, tc, themePalette } from "../controls";
import { solveContrast } from "../appearanceTheme";
import { pressClass, pressTransition } from "../motion";
import { SegmentedSwitch } from "./AppearanceControls";
import type { Daily } from "../daily";
import {
  PROVIDER_ORDER,
  buildChartModel,
  curveSegments,
  formatInt,
  formatPercent,
  formatPeriodLabel,
  formatTokens,
  formatUsd,
  mergeUsage,
  providerMeta,
  unpriced,
  type ProviderTotals,
  CHART_PLOT_TOP,
  CHART_VIEW_HEIGHT,
  type ChartMetric,
  type MergedUsage,
  type ShareSegment,
  type UsageLimitWindow,
  type UsageMetric,
  type UsageSummary,
} from "./usageData";
import "../../../assets/fonts/Geist-SemiBold.ttf";

const CHART_HEIGHT = 224;
const AXIS_WIDTH = 56;
const TIP_WIDTH = 204;

const windows = [
  { days: 1, label: "过去 24 小时" },
  { days: 7, label: "7 天" },
  { days: 30, label: "30 天" },
  { days: 90, label: "90 天" },
];

function alphaHex(hex: string, alpha: number): string {
  const suffix = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
    .toString(16)
    .padStart(2, "0");
  return hex + suffix;
}

function seriesColor(provider: string) {
  const palette = themePalette();
  return provider === "codex" ? palette.ink : solveContrast(providerMeta(provider).color, palette.sidebarSolid, 3);
}

function costText(amount: Pick<ProviderTotals, "records" | "unpricedRecords" | "costUsd">) {
  return unpriced(amount) ? "未定价" : formatUsd(amount.costUsd);
}

function UsageTabs(p: {
  label: string;
  options: { value: string; label: string; testID: string }[];
  current: () => string;
  choose: (value: string) => void;
}) {
  return (
    <Tabs
      orientation="horizontal"
      accessibilityLabel={p.label}
      class="flex-row items-center h-[30px] px-[3px] rounded-lg bg-hover gap-0.5"
      indicatorClass="inset-y-[3px] rounded-md bg-elevated border border-line"
    >
      <Each of={p.options} key={(o) => o.value}>
        {(opt) => (
          <Tab
            testID={opt().testID}
            accessibilityLabel={opt().label}
            selected={p.current() === opt().value}
            class="h-6 px-2.5 justify-center rounded-md hover:bg-hover focus-visible:ring-2 focus-visible:ring-focus"
            onPress={() => p.choose(opt().value)}
          >
            <Label size={12} weight={500} literal color={p.current() === opt().value ? themePalette().ink : themePalette().muted}>
              {opt().label}
            </Label>
          </Tab>
        )}
      </Each>
    </Tabs>
  );
}

function cacheRateText(rate: number | null): string {
  return rate === null ? "—" : formatPercent(rate);
}

function cacheHitDetail(t: { uncachedInput: number; cachedInput: number; cacheWrite: number }): string {
  const prompt = t.uncachedInput + t.cachedInput + t.cacheWrite;
  if (prompt <= 0) return "没有输入 token，无法计算缓存命中率";
  const missed = t.uncachedInput + t.cacheWrite;
  return `缓存读取 ${formatTokens(t.cachedInput)} / 输入合计 ${formatTokens(prompt)}，未命中 ${formatTokens(missed)}`;
}

function CacheMeterRow(p: {
  rate: number | null;
  color: string;
  detail: string;
  testID: string;
}) {
  const pct = () => p.rate === null ? 0 : Math.max(0, Math.min(100, p.rate * 100));
  return (
    <View
      testID={p.testID}
      class="flex-row items-center gap-2 h-5"
      tooltip={<Tooltip>{p.detail}</Tooltip>}
    >
      <Label size={11.5} color={themePalette().muted} literal>
        缓存命中率
      </Label>
      <View class="flex-1 h-1 rounded-full overflow-hidden bg-hover">
        <View
          class="h-full rounded-full"
          style={{ width: `${pct()}%`, backgroundColor: p.color }}
        />
      </View>
      <View class="w-14 items-end">
        <Label
          size={12}
          color={p.rate === null ? themePalette().muted : themePalette().inkSoft}
          literal
        >
          {cacheRateText(p.rate)}
        </Label>
      </View>
    </View>
  );
}

function MetricCell(p: { label: string; value: string; stacked: boolean; tip?: string }) {
  return (
    <View
      class={p.stacked ? "gap-1.5" : "flex-1 min-w-0 gap-1.5"}
      style={p.stacked ? { width: "44%" } : undefined}
      tooltip={p.tip ? <Tooltip>{p.tip}</Tooltip> : undefined}
    >
      <Label size={12} color={themePalette().muted} literal>
        {p.label}
      </Label>
      <Label size={16} weight={400} literal>
        {p.value}
      </Label>
    </View>
  );
}

function ShareBar(p: { label: string; segments: ShareSegment[]; format: (v: number) => string; testID: string }) {
  const visible = computed(() => p.segments.filter((s) => s.value > 0));
  const total = computed(() => visible().reduce((sum, s) => sum + s.value, 0));
  return (
    <View testID={p.testID} class="gap-2.5">
      <Label size={14} weight={500} literal>
        {p.label}
      </Label>
      <View class="h-2 flex-row gap-[2px] rounded-full overflow-hidden">
        <Each of={visible()} key={(s) => s.label}>
          {(seg) => (
            <View
              class="h-full rounded-[2px]"
              style={{
                flexGrow: total() > 0 ? (seg().value / total()) * 100 : 0,
                flexBasis: 0,
                minWidth: 3,
                backgroundColor: alphaHex(themePalette().ink, seg().intensity),
              }}
              tooltip={
                <Tooltip>
                  {seg().label + " · " + p.format(seg().value) + " · " + formatPercent(seg().value / total())}
                </Tooltip>
              }
            />
          )}
        </Each>
      </View>
      <View class="flex-row flex-wrap gap-x-4 gap-y-1.5">
        <Each of={visible()} key={(s) => s.label}>
          {(seg) => (
            <View class="flex-row items-center gap-1.5">
              <View
                class="size-2 rounded-[2px]"
                style={{ backgroundColor: alphaHex(themePalette().ink, seg().intensity) }}
              />
              <Label size={12} color={themePalette().muted} literal>
                {seg().label}
              </Label>
              <Label size={12} literal>
                {p.format(seg().value)}
              </Label>
            </View>
          )}
        </Each>
      </View>
    </View>
  );
}

function ProviderChart(p: {
  chart: () => ReturnType<typeof buildChartModel>;
  metric: () => ChartMetric;
  hourly: boolean;
}) {
  const hover = signal<{ index: number; x: number; y: number } | null>(null);
  const size = signal({ w: 760, h: CHART_HEIGHT });
  const fmt = (v: number) => (p.metric() === "tokens" ? formatTokens(v) : formatUsd(v));

  function pointsFor(provider: string, width: number, height: number) {
    const c = p.chart();
    const bottom = height - Math.max(1, height * (CHART_PLOT_TOP / CHART_VIEW_HEIGHT));
    const yOf = (v: number) =>
      c.scale.max === 0 ? bottom : bottom - (v / c.scale.max) * (bottom - height * (CHART_PLOT_TOP / CHART_VIEW_HEIGHT));
    const stepX = c.columns.length < 2 ? 0 : width / (c.columns.length - 1);
    return c.columns.map((col, i) => ({
      x: i * stepX,
      y: Math.min(bottom, yOf(col.bands.find((b) => b.provider === provider)?.value ?? 0)),
    }));
  }

  function drawChart(ctx: CanvasRenderingContext2D, s: { width: number; height: number }) {
    const c = p.chart();
    const bottomPad = Math.max(1, s.height * (CHART_PLOT_TOP / CHART_VIEW_HEIGHT));
    const bottom = s.height - bottomPad;
    const yOf = (v: number) =>
      c.scale.max === 0 ? bottom : bottom - (v / c.scale.max) * (bottom - bottomPad);

    ctx.lineWidth = 1;
    ctx.strokeStyle = themePalette().line;
    for (const tick of c.scale.ticks) {
      const y = Math.round(yOf(tick)) + 0.5;
      if (y < 0 || y > s.height) continue;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(s.width, y);
      ctx.stroke();
    }

    for (const series of c.paths) {
      const pts = pointsFor(series.provider, s.width, s.height);
      if (pts.length < 2) continue;
      const segs = curveSegments(pts);
      const color = seriesColor(series.provider);

      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (const seg of segs) ctx.bezierCurveTo(seg.c1x, seg.c1y, seg.c2x, seg.c2y, seg.x, seg.y);
      ctx.lineTo(s.width, s.height);
      ctx.lineTo(0, s.height);
      ctx.closePath();
      ctx.fillStyle = alphaHex(color, series.provider === "codex" ? 0.14 : 0.12);
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (const seg of segs) ctx.bezierCurveTo(seg.c1x, seg.c1y, seg.c2x, seg.c2y, seg.x, seg.y);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.stroke();
    }

    const h = hover();
    if (h && c.columns.length) {
      const x = Math.max(
        0,
        Math.min(s.width, (h.index / Math.max(1, c.columns.length - 1)) * s.width),
      );
      ctx.strokeStyle = themePalette().muted;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, 4);
      ctx.lineTo(x, s.height);
      ctx.stroke();
      for (const series of c.paths) {
        const pts = pointsFor(series.provider, s.width, s.height);
        const pt = pts[h.index];
        if (!pt) continue;
        ctx.fillStyle = seriesColor(series.provider);
        ctx.beginPath();
        ctx.arc(x, pt.y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  const ticks = computed(() => {
    const c = p.chart();
    const bottomPad = CHART_HEIGHT * (CHART_PLOT_TOP / CHART_VIEW_HEIGHT);
    const bottom = CHART_HEIGHT - bottomPad;
    return c.scale.ticks.map((t) => ({
      value: t,
      top: (c.scale.max === 0 ? bottom : bottom - (t / c.scale.max) * (bottom - bottomPad)) - 8,
    }));
  });


  return (
    <View class="gap-1">
      <View class="flex-row gap-2">
        <View class="relative" style={{ width: AXIS_WIDTH, height: CHART_HEIGHT }}>
          <Each of={ticks()} key={(t) => t.value}>
            {(tick) => (
              <View
                class="absolute left-0 right-0 h-4 items-end justify-center"
                style={{ top: tick().top }}
              >
                <Label size={11} color={themePalette().muted} literal>
                  {tick().value === 0 ? "0" : fmt(tick().value)}
                </Label>
              </View>
            )}
          </Each>
        </View>
        <View
          testID="usage-chart-plot"
          class="relative flex-1"
          style={{ height: CHART_HEIGHT }}
          onLayout={(e) => size.set({ w: e.bounds.size.width, h: e.bounds.size.height })}
          onMouseMove={(e) => {
            const c = p.chart();
            if (!c.columns.length) return;
            const w = size().w;
            if (w <= 0) return;
            const x = Math.max(0, Math.min(w, e.position.x));
            const index = Math.round((x / w) * (c.columns.length - 1));
            hover.set({ index, x, y: e.position.y });
          }}
          onMouseLeave={() => hover.set(null)}
        >
          <Canvas class="size-full" draw={drawChart} />
          <If when={hover()}>
            {(h) => {
              const col = () => p.chart().columns[h().index];
              const tipHeight = () => 60 + (col()?.bands.length ?? 0) * 22;
              const left = () => {
                const w = size().w;
                const lx = h().x + 14;
                const preferred = lx + TIP_WIDTH <= w ? lx : h().x - 14 - TIP_WIDTH;
                return Math.max(0, Math.min(Math.max(0, w - TIP_WIDTH), preferred));
              };
              const top = () =>
                Math.max(0, Math.min(CHART_HEIGHT - tipHeight(), h().y - tipHeight() / 2));
              return (
                <View
                  testID="usage-chart-tooltip"
                  class="absolute p-2.5 gap-1 rounded-xl border border-line-strong bg-surface shadow-lg"
                  style={{ width: TIP_WIDTH, left: left(), top: top(), pointerEvents: "none" }}
                >
                  <Label size={11.5} color={muted} literal>
                    {col()
                      ? formatPeriodLabel(col().key, p.hourly, true, true)
                      : ""}
                  </Label>
                  <Each of={col()?.bands ?? []} key={(b) => b.provider}>
                    {(band) => (
                      <View class="flex-row items-center justify-between gap-2 h-5">
                        <View class="flex-row items-center gap-1.5 min-w-0">
                          <Icon name={providerMeta(band().provider).icon} size={13} />
                          <Label size={12} color={themePalette().muted} literal flex>
                            {providerMeta(band().provider).label}
                          </Label>
                        </View>
                        <Label size={12} literal>
                          {p.metric() === "cost" && band().costUnknown ? "未定价" : fmt(band().value)}
                        </Label>
                      </View>
                    )}
                  </Each>
                  <View class="flex-row items-center justify-between border-t border-line pt-1 mt-0.5">
                    <Label size={12} color={themePalette().muted} literal>
                      合计
                    </Label>
                    <Label size={12} weight={500} literal>
                      {p.metric() === "cost" && col()?.costUnknown ? "未定价" : fmt(col()?.total ?? 0)}
                    </Label>
                  </View>
                </View>
              );
            }}
          </If>
        </View>
      </View>
      <View class="flex-row justify-between" style={{ paddingLeft: AXIS_WIDTH + 8 }}>
        <Label size={11} color={themePalette().muted} literal>
          {p.chart().columns[0]
            ? formatPeriodLabel(p.chart().columns[0].key, p.hourly, true)
            : ""}
        </Label>
        <Label size={11} color={themePalette().muted} literal>
          {p.chart().columns.length
            ? formatPeriodLabel(
                p.chart().columns[Math.floor(p.chart().columns.length / 2)].key,
                p.hourly,
                true,
              )
            : ""}
        </Label>
        <Label size={11} color={themePalette().muted} literal>
          {p.chart().columns.length
            ? formatPeriodLabel(
                p.chart().columns[p.chart().columns.length - 1].key,
                p.hourly,
                true,
              )
            : ""}
        </Label>
      </View>
    </View>
  );
}

function windowTitle(minutes: number): string {
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours % 24 === 0 ? `${hours / 24} 天窗口` : `${hours} 小时窗口`;
  }
  return `${minutes} 分钟窗口`;
}

function clockTime(ms: number): string {
  const d = new Date(ms);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

function LimitWindowRow(p: { window: UsageLimitWindow }) {
  const w = p.window;
  const color = () => w.usedPercent >= 90 ? themePalette().waiting : themePalette().accent;
  const reset = w.resetsAtMs ? new Date(w.resetsAtMs) : null;
  const resetText = reset
    ? `${reset.getMonth() + 1}月${reset.getDate()}日 ${clockTime(w.resetsAtMs ?? 0)}`
    : "";
  return (
    <View class="gap-1.5">
      <View class="flex-row items-center justify-between">
        <Label size={13} literal>
          {windowTitle(w.windowMinutes)}
        </Label>
        <Label size={13} weight={500} literal>
          {Number(w.usedPercent.toFixed(1)) + "%"}
        </Label>
      </View>
      <View class="h-1.5 rounded-full overflow-hidden bg-hover">
        <View
          class="h-full rounded-full"
          style={{ width: `${Math.min(100, Math.max(0, w.usedPercent))}%`, backgroundColor: color() }}
        />
      </View>
      <Label size={11.5} color={themePalette().muted} literal>
        {"剩余 " + Number((100 - w.usedPercent).toFixed(1)) + "%" + (resetText ? " · 重置于 " + resetText : "")}
      </Label>
    </View>
  );
}

function LimitsView(p: { summary: UsageSummary; hidden: () => string[] }) {
  const limits = computed(() =>
    p.summary.limits.filter((l) => !p.hidden().includes(l.provider)),
  );
  const showClaude = () => !p.hidden().includes("claude");
  const showOpenCode = () => !p.hidden().includes("opencode");
  return (
    <View testID="usage-limits" class="gap-4">
      <Label size={12} color={themePalette().muted} literal>
        限额来自 Codex 本地会话最近一次记录的额度快照，非实时查询。点击右上角刷新可重读最新本地记录。
      </Label>
      <Each of={limits()} key={(l) => l.provider + ":" + l.id}>
        {(l) => (
          <View
            testID={"usage-limit-card-" + l().id}
            class="p-4 gap-3.5 rounded-xl border border-line bg-hover"
          >
            <View class="flex-row items-center gap-2">
              <Icon name={providerMeta(l().provider).icon} size={17} />
              <Label size={14} weight={500} literal>
                {providerMeta(l().provider).label +
                  (l().name
                    ? " · " + l().name
                    : l().id !== "codex"
                      ? " · " + l().id
                      : "")}
              </Label>
              <If when={l().planType}>
                {(plan) => (
                  <View class="px-2 h-5 rounded-md bg-hover items-center justify-center">
                    <Label size={11} color={tc("#D6D6D6")} literal>
                      {plan()}
                    </Label>
                  </View>
                )}
              </If>
              <View class="flex-1" />
              <Label size={12} color={themePalette().muted} literal>
                {"快照时间 " + clockTime(l().updatedAtMs)}
              </Label>
            </View>
            <If when={l().primary}>
              {(w) => <LimitWindowRow window={w()} />}
            </If>
            <If when={l().secondary}>
              {(w) => <LimitWindowRow window={w()} />}
            </If>
            <If when={l().credits?.unlimited || (l().credits?.hasCredits && l().credits?.balance)}>
              <Label size={12} color={themePalette().muted} literal>
                {l().credits?.unlimited
                  ? "额外额度：不限额"
                  : "额外额度余额：" + (l().credits?.balance ?? "")}
              </Label>
            </If>
          </View>
        )}
      </Each>
      <If when={!limits().length}>
        <View
          testID="usage-limits-empty"
          class="p-5 gap-2 rounded-xl border border-line items-center"
        >
          <Label size={14} literal>
            暂无本地额度快照
          </Label>
          <Label size={12} color={themePalette().muted} literal>
            本地会话记录中没有 Codex 的额度信息；在 Codex 中完成一轮对话后，这里会显示最近一次快照。
          </Label>
        </View>
      </If>
      <If when={showClaude() || showOpenCode()}>
        <Label size={12} color={tc("#8F8F8F")} literal>
          {(showClaude() && showOpenCode()
            ? "Claude Code 与 OpenCode"
            : showClaude()
              ? "Claude Code"
              : "OpenCode") + " 的实时额度窗口未写入本地转录，这里不做估算。"}
        </Label>
      </If>
    </View>
  );
}

export function UsageDialog(p: { app: Daily; limits?: boolean; close: () => void; width: number; height: number }) {
  const windowDays = signal(7);
  const metric = signal<UsageMetric>(p.limits ? "limits" : "tokens");
  const breakdown = signal<"model" | "time">("model");
  const hidden = signal<string[]>([]);
  const summary = signal<UsageSummary>();
  const loading = signal(true);
  const error = signal("");
  const contentWidth = signal(1000);

  let request = 0;
  let disposed = false;
  cleanup(() => {
    disposed = true;
  });

  function load(days: number, force: boolean) {
    const seq = ++request;
    loading.set(true);
    error.set("");
    void p.app.usage
      .load(days, force)
      .then((s) => {
        if (disposed || seq !== request) return;
        summary.set(s);
        loading.set(false);
      })
      .catch((e: unknown) => {
        if (disposed || seq !== request) return;
        error.set(e instanceof Error ? e.message : String(e));
        loading.set(false);
      });
  }
  load(windowDays(), false);

  const chartMetric = computed<ChartMetric>(() => (metric() === "tokens" ? "tokens" : "cost"));
  const merged = computed<MergedUsage | undefined>(() => {
    const s = summary();
    if (!s) return undefined;
    return mergeUsage(s, new Set(hidden()), chartMetric());
  });
  const chart = computed(() => {
    const s = summary();
    const m = merged();
    if (!s || !m) return undefined;
    return buildChartModel(s, m, chartMetric());
  });
  const stacked = () => contentWidth() < 920;

  const rankedProviders = computed(() => {
    const m = merged();
    if (!m) return [];
    const list = m.providers.filter((pr) => pr.totalTokens > 0 || pr.costUsd > 0);
    const key = (pr: (typeof list)[number]) =>
      metric() === "cost" ? pr.costUsd : pr.totalTokens;
    return [...list].sort((a, b) => key(b) - key(a));
  });

  const filters = computed(() => PROVIDER_ORDER.filter((h) =>
    h === "codex" || h === "claude" || h === "opencode" || summary()?.buckets.some((b) => b.provider === h)));
  const providerFilterLabel = computed(() => {
    const h = hidden();
    const visible = filters().filter((pr) => !h.includes(pr));
    if (h.length === 0) return "所有提供方";
    if (visible.length === 0) return "未选提供方";
    if (visible.length === 1) return providerMeta(visible[0]).label;
    return `${visible.length} 个提供方`;
  });

  function toggleProvider(provider: string) {
    hidden.update((list) =>
      list.includes(provider) ? list.filter((x) => x !== provider) : [...list, provider],
    );
  }

  function selectWindow(days: number) {
    if (windowDays() === days) return;
    windowDays.set(days);
    load(days, false);
  }

  function selectMetric(next: UsageMetric) {
    metric.set(next);
    if (next !== "limits" && summary()?.days !== windowDays()) load(windowDays(), false);
  }

  function cacheSavingsText(m: MergedUsage): string {
    if (m.cacheSavingsStatus === "unavailable") return "不可用";
    return formatUsd(m.cacheSavingsUsd) + (m.cacheSavingsStatus === "partial" ? "（部分）" : "");
  }

  function providerSecondary(p: ProviderTotals): string {
    if (metric() === "cost" && unpriced(p)) return formatTokens(p.totalTokens) + " token";
    return metric() === "cost"
      ? `占费用的 ${formatPercent(p.costShare)} · ${formatTokens(p.totalTokens)} token`
      : `占 token 的 ${formatPercent(p.tokenShare)} · ${costText(p)}`;
  }

  const modelRows = computed(() => merged()?.models ?? []);
  const modelPeak = computed(() =>
    modelRows().reduce(
      (max, m) => Math.max(max, metric() === "tokens" ? m.totalTokens : m.costUsd),
      0,
    ),
  );
  const tableRoom = () => Math.min(1200, contentWidth()) - (stacked() ? 40 : 64);
  const tableWidth = () => Math.max(tableRoom(), 284 + 104 * (merged()?.activeProviders.length ?? 0));
  const timeRows = computed(() =>
    (merged()?.periodRows ?? []).filter((r) => r.totalTokens > 0 || r.costUsd > 0),
  );

  return (
    <Dialog
      open
      animation={reduceMotion() ? "none" : "fade"}
      accessibilityLabel="用量"
      backdropClass="bg-black/65"
      closeOnEscape
      closeOnBackdropPress
      onOpenChange={(e) => {
        if (!e.open) p.close();
      }}
      class="m-auto flex-col overflow-hidden rounded-2xl border border-line-strong bg-chrome"
      style={{
        width: Math.min(1280, Math.floor(p.width * (p.width < 1000 ? 0.94 : 0.87))),
        height: Math.min(880, p.height - 88, Math.floor(p.height * 0.91)),
      }}
      testID="usage-dialog"
    >
      <View class="h-12 flex-row items-center gap-2 pl-5 pr-3 border-b border-line">
        <View class="flex-row items-center gap-2 min-w-0">
          <View tooltip={<Tooltip>统计本机各 CLI 的本地会话与数据库记录</Tooltip>}>
            <Label size={14} color={themePalette().muted} literal>本机用量</Label>
          </View>
          <Label size={14} color={themePalette().subtle} literal>/</Label>
          <Menu
            placement="bottom"
            align="start"
            offset={5}
            popupClass="min-w-[180px] rounded-xl border border-line-strong bg-surface p-1.5 shadow-lg"
            trigger={
              <View
                testID="usage-provider-filter"
                accessibilityLabel={providerFilterLabel()}
                class={row + " gap-1 px-1.5 h-7 rounded-md"}
              >
                <Label size={14} weight={500} literal>
                  {providerFilterLabel()}
                </Label>
                <Icon name="down" size={12} color={themePalette().muted} />
              </View>
            }
          >
            <Each of={filters()} key={(pr) => pr}>
              {(pr) => (
                <MenuItem
                  accessibilityLabel={"筛选 " + providerMeta(pr()).label}
                  checked={!hidden().includes(pr())}
                  closeOnSelect={false}
                  class={row + " h-8 gap-2 px-2 rounded-lg focus:bg-hover"}
                  onSelect={() => toggleProvider(pr())}
                >
                  <View class="w-4 items-center">
                    <If when={!hidden().includes(pr())}>
                      <Icon name="check" size={14} color={tc("#EDEDED")} />
                    </If>
                  </View>
                  <Icon name={providerMeta(pr()).icon} size={15} />
                  <Label flex literal>
                    {providerMeta(pr()).label}
                  </Label>
                </MenuItem>
              )}
            </Each>
          </Menu>
        </View>
        <View class="flex-1" />
        <View class="flex-row items-center gap-2">
          <If when={metric() !== "limits"}>
            <SegmentedSwitch
              compact
              testID="usage-window"
              label="用量周期"
              options={windows.map((w) => ({ value: String(w.days), label: w.label }))}
              value={String(windowDays())}
              onChange={(v) => selectWindow(Number(v))}
            />
          </If>
          <UsageTabs
            label="用量指标"
            options={[
              { value: "cost", label: "费用", testID: "usage-metric-cost" },
              { value: "tokens", label: "token", testID: "usage-metric-tokens" },
              { value: "limits", label: "限制", testID: "usage-metric-limits" },
            ]}
            current={() => metric()}
            choose={(v) => selectMetric(v as UsageMetric)}
          />
          <Action
            id="usage-refresh"
            label="刷新用量"
            icon="refresh"
            disabled={loading()}
            onPress={() => load(windowDays(), true)}
          />
          <Action id="usage-close" label="关闭用量" icon="close" onPress={p.close} />
        </View>
      </View>

      <If when={error() && !summary()}>
        <View class="flex-1 items-center justify-center gap-4" testID="usage-error">
          <Label size={14} color={tc("#FF928A")} literal>
            {error() || "读取用量失败"}
          </Label>
          <Button
            testID="usage-retry"
            class={row + " h-8 px-3 rounded-lg bg-hover " + pressClass}
            style={pressTransition}
            onPress={() => load(windowDays(), true)}
          >
            <Label literal>重试</Label>
          </Button>
        </View>
      </If>
      <If when={!summary() && loading()}>
        <View class="flex-1 items-center justify-center gap-3" testID="usage-loading">
          <Label size={14} color={themePalette().muted} literal>
            正在统计本地会话用量…
          </Label>
          <Label size={12} color={themePalette().muted} literal>
            只读取本地记录，不启动 CLI
          </Label>
        </View>
      </If>

      <If when={summary()}>
        {(s) => (
          <>
            <Scroll
              testID="usage-scroll"
              class="flex-1"
              onLayout={(e) => contentWidth.set(e.bounds.size.width)}
            >
              <View
                class="w-full self-center max-w-[1200px] pb-10 pt-6 gap-7"
                style={{ paddingHorizontal: stacked() ? 20 : 32 }}
              >
                <If when={s().sources.some((src) => src.status === "partial")}>
                  <Label size={12} color={tc("#FFBF70")} literal>
                    部分本地会话文件读取失败，统计可能不完整；点刷新可重试。
                  </Label>
                </If>
                <If when={metric() === "limits"}>
                  <LimitsView summary={s()} hidden={hidden} />
                </If>

                <If when={metric() !== "limits" && merged() && chart()}>
                  <View class="gap-7" style={{ opacity: loading() ? 0.6 : 1 }}>
                    <View
                      class={stacked() ? "flex-col gap-6" : "flex-row items-start gap-8"}
                    >
                      <View
                        class="gap-5"
                        style={stacked() ? { width: "100%" } : { width: 288, flexShrink: 0 }}
                      >
                        <View class="gap-1">
                          <View class="h-[46px] justify-center">
                            <Label
                              size={36}
                              weight={600}
                              literal
                            >
                              {metric() === "cost"
                                ? costText(merged()!)
                                : formatTokens(merged()!.totalTokens)}
                            </Label>
                          </View>
                          <View class="flex-row items-center gap-1.5 h-5">
                            <Label size={12} color={themePalette().muted} literal>
                              {formatInt(merged()!.sessions) + " 个会话"}
                            </Label>
                            <If when={metric() === "cost"}>
                              <Label size={12} color={themePalette().muted} literal>
                                · API 估算
                              </Label>
                            </If>
                            <If when={metric() === "cost" && merged()!.unpricedShare > 0}>
                              <View
                                testID="usage-unpriced-note"
                                tooltip={
                                  <Tooltip>
                                    {"费用估算未计入 " + formatPercent(merged()!.unpricedShare) + " 无定价记录"}
                                  </Tooltip>
                                }
                              >
                                <Icon name="info" size={13} color={themePalette().muted} />
                              </View>
                            </If>
                          </View>
                        </View>

                        <If when={!merged()!.totalTokens && !merged()!.costUsd}>
                          <Label size={12} color={tc("#8F8F8F")} literal>
                            此时间范围内没有本地用量记录。
                          </Label>
                        </If>

                        <Each of={rankedProviders()} key={(pr) => pr.provider}>
                          {(pr) => {
                            const meta = () => providerMeta(pr().provider);
                            return (
                              <View
                                testID={"usage-provider-" + pr().provider}
                                class="gap-1"
                              >
                                <View class="flex-row items-center gap-2">
                                  <View
                                    class="size-2 rounded-full"
                                    style={{ backgroundColor: seriesColor(pr().provider) }}
                                  />
                                  <Icon name={meta().icon} size={16} />
                                  <Label size={14} literal>
                                    {meta().label}
                                  </Label>
                                  <Label size={11.5} color={themePalette().muted} literal>
                                    {pr().sessions + " 个会话"}
                                  </Label>
                                  <View class="flex-1" />
                                  <Label size={14} weight={500} literal>
                                    {metric() === "cost"
                                      ? costText(pr())
                                      : formatTokens(pr().totalTokens)}
                                  </Label>
                                </View>
                                <Label size={12} color={themePalette().muted} literal>
                                  {providerSecondary(pr())}
                                </Label>
                                <CacheMeterRow
                                  testID={"usage-cache-meter-" + pr().provider}
                                  rate={pr().cacheHitRate}
                                  color={seriesColor(pr().provider)}
                                  detail={cacheHitDetail(pr())}
                                />
                              </View>
                            );
                          }}
                        </Each>
                      </View>

                      <View class="flex-1 min-w-0 gap-3" style={stacked() ? { width: "100%" } : undefined}>
                        <Label size={14} weight={500} literal>
                          {s().resolution === "hour"
                            ? metric() === "tokens"
                              ? "每小时处理的 token"
                              : "每小时费用"
                            : metric() === "tokens"
                              ? "每天处理的 token"
                              : "每天费用"}
                        </Label>
                        <ProviderChart
                          chart={() => chart()!}
                          metric={chartMetric}
                          hourly={s().resolution === "hour"}
                        />
                      </View>
                    </View>

                    <View class="gap-2.5">
                      <Label size={14} weight={500} literal>
                        总计
                      </Label>
                      <View class="flex-row flex-wrap gap-x-8 gap-y-4 pt-1">
                        <MetricCell
                          label="处理的 token"
                          value={formatTokens(merged()!.totalTokens)}
                          stacked={stacked()}
                        />
                        <MetricCell
                          label="缓存的输入"
                          value={formatTokens(merged()!.cachedInput)}
                          stacked={stacked()}
                        />
                        <MetricCell
                          label="未缓存的输入"
                          value={formatTokens(merged()!.uncachedInput)}
                          stacked={stacked()}
                        />
                        <MetricCell
                          label="输出"
                          value={formatTokens(merged()!.output)}
                          stacked={stacked()}
                        />
                        <MetricCell
                          label="缓存命中率"
                          value={cacheRateText(merged()!.cacheHitRate)}
                          tip={cacheHitDetail(merged()!)}
                          stacked={stacked()}
                        />
                        <MetricCell
                          label="缓存节省"
                          value={cacheSavingsText(merged()!)}
                          stacked={stacked()}
                        />
                      </View>
                    </View>

                    <If when={merged()!.totalTokens > 0}>
                      <If
                        when={metric() === "tokens"}
                        else={
                          <ShareBar
                            testID="usage-cost-share"
                            label="按类型统计的费用"
                            segments={merged()!.costSegments}
                            format={formatUsd}
                          />
                        }
                      >
                        <ShareBar
                          testID="usage-token-share"
                          label="按类型统计的 token"
                          segments={merged()!.tokenSegments}
                          format={formatTokens}
                        />
                      </If>
                    </If>

                    <View class="gap-3">
                      <View class="flex-row items-center justify-between">
                        <View class="flex-row items-center gap-3">
                          <Label size={14} weight={500} literal>明细</Label>
                          <If when={breakdown() === "time" && tableWidth() > tableRoom()}>
                            <Label size={12} color={themePalette().muted}>横向滚动查看更多提供商</Label>
                          </If>
                        </View>
                        <UsageTabs
                          label="明细维度"
                          options={[
                            { value: "model", label: "模型", testID: "usage-breakdown-model" },
                            {
                              value: "time",
                              label: s().resolution === "hour" ? "小时" : "天",
                              testID: "usage-breakdown-time",
                            },
                          ]}
                          current={() => breakdown()}
                          choose={(v) => breakdown.set(v as "model" | "time")}
                        />
                      </View>

                      <If when={breakdown() === "model"} else={
                        <Scroll horizontal testID="usage-time-scroll">
                          <View testID="usage-time-table" style={{ width: tableWidth() }}>
                            <View class="flex-row items-center h-9 border-b border-line">
                              <View class="flex-1 min-w-[100px]">
                                <Label size={12} color={themePalette().muted} literal>
                                  {s().resolution === "hour" ? "小时" : "天"}
                                </Label>
                              </View>
                              <View class="w-[96px] items-end">
                                <Label size={12} color={themePalette().muted} literal>
                                  总费用
                                </Label>
                              </View>
                              <View class="w-[88px] items-end pr-1">
                                <Label size={12} color={themePalette().muted} literal>
                                  token
                                </Label>
                              </View>
                              <Each of={merged()!.activeProviders} key={(pr) => pr}>
                                {(pr) => (
                                  <View class="w-[104px] items-end">
                                    <Label size={12} color={themePalette().muted} literal flex>
                                      {providerMeta(pr()).label}
                                    </Label>
                                  </View>
                                )}
                              </Each>
                            </View>
                            <Each of={timeRows()} key={(r) => r.key}>
                              {(row) => (
                                <View
                                  testID={"usage-time-row-" + row().key}
                                  class="flex-row items-center h-10 border-b border-line"
                                >
                                  <View class="flex-1 min-w-[100px]">
                                    <Label size={12.5} literal>
                                      {formatPeriodLabel(
                                        row().key,
                                        s().resolution === "hour",
                                        true,
                                        true,
                                      )}
                                    </Label>
                                  </View>
                                  <View class="w-[96px] items-end">
                                    <Label size={12.5} literal>
                                      {costText(row())}
                                    </Label>
                                  </View>
                                  <View class="w-[88px] items-end pr-1">
                                    <Label size={12.5} color={tc("#BDBDBD")} literal>
                                      {formatTokens(row().totalTokens)}
                                    </Label>
                                  </View>
                                  <Each of={merged()!.activeProviders} key={(pr) => pr}>
                                    {(pr) => (
                                      <View class="w-[104px] items-end">
                                        <Label size={12.5} color={tc("#BDBDBD")} literal>
                                          {costText(row().byProvider[pr()])}
                                        </Label>
                                      </View>
                                    )}
                                  </Each>
                                </View>
                              )}
                            </Each>
                            <If when={!timeRows().length}>
                              <View class="py-8 items-center">
                                <Label size={13} color={themePalette().muted} literal>
                                  此时间范围内没有活动记录
                                </Label>
                              </View>
                            </If>
                          </View>
                        </Scroll>
                      }>
                        <View testID="usage-model-table">
                          <View class="flex-row items-center h-9 border-b border-line">
                            <View class="w-8 pl-1">
                              <Label size={12} color={themePalette().muted} literal>
                                #
                              </Label>
                            </View>
                            <View class="flex-1">
                              <Label size={12} color={themePalette().muted} literal>
                                模型
                              </Label>
                            </View>
                            <View class="w-[110px] items-end">
                              <Label size={12} color={themePalette().muted} literal>
                                费用
                              </Label>
                            </View>
                            <View class="w-[80px] items-end">
                              <Label size={12} color={themePalette().muted} literal>
                                占比
                              </Label>
                            </View>
                            <View class="w-[92px] items-end pr-1">
                              <Label size={12} color={themePalette().muted} literal>
                                token
                              </Label>
                            </View>
                          </View>
                          <Each of={modelRows()} key={(m) => m.key}>
                            {(m, i) => {
                              const meta = () => providerMeta(m().provider);
                              const value = () =>
                                metric() === "tokens" ? m().totalTokens : m().costUsd;
                              const barWidth = () =>
                                modelPeak() > 0
                                  ? Math.max(6, Math.round((180 * value()) / modelPeak()))
                                  : 0;
                              const share = () =>
                                metric() === "tokens"
                                  ? formatPercent(m().tokenShare)
                                  : m().costUnknown
                                    ? ""
                                    : formatPercent(m().costShare);
                              return (
                                <View
                                  testID={"usage-model-row-" + i()}
                                  class="flex-row items-center min-h-[50px] py-2.5 border-b border-line hover:bg-hover"
                                >
                                  <View class="w-8 pl-1">
                                    <Label size={12} color={themePalette().muted} literal>
                                      {String(i() + 1)}
                                    </Label>
                                  </View>
                                  <View class="flex-1 min-w-0 pr-3 gap-1.5">
                                    <View class="flex-row items-center gap-2 min-w-0">
                                      <Icon name={meta().icon} size={15} />
                                      <Label size={13} literal flex>
                                        {m().model}
                                      </Label>
                                    </View>
                                    <If when={value() > 0 && modelPeak() > 0}>
                                      <View
                                        class="h-[2px] rounded-full"
                                        style={{
                                          width: barWidth(),
                                          backgroundColor: seriesColor(m().provider),
                                        }}
                                      />
                                    </If>
                                  </View>
                                  <View class="w-[110px] items-end">
                                    <If
                                      when={m().costUnknown}
                                      else={
                                        <Label size={13} literal>
                                          {formatUsd(m().costUsd)}
                                        </Label>
                                      }
                                    >
                                      <Label size={12.5} color={themePalette().muted} literal>
                                        未定价
                                      </Label>
                                    </If>
                                  </View>
                                  <View class="w-[80px] items-end">
                                    <Label size={13} color={tc("#BDBDBD")} literal>
                                      {share()}
                                    </Label>
                                  </View>
                                  <View class="w-[92px] items-end pr-1">
                                    <Label size={13} literal>
                                      {formatTokens(m().totalTokens)}
                                    </Label>
                                  </View>
                                </View>
                              );
                            }}
                          </Each>
                          <If when={!modelRows().length}>
                            <View testID="usage-model-empty" class="py-8 items-center">
                              <Label size={13} color={themePalette().muted} literal>
                                此时间范围内没有活动记录
                              </Label>
                            </View>
                          </If>
                        </View>
                      </If>
                    </View>
                  </View>
                </If>
              </View>
            </Scroll>
          </>
        )}
      </If>
    </Dialog>
  );
}
