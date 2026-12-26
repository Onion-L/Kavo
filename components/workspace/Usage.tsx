import { cleanup, colorScheme, computed, pixelRatio, Scroll, signal, View } from "nsh";
import { Button } from "nsh/base";
import { Tooltip } from "../ui";
import { appearance, Icon, ink, Label, muted, selectionColor, t } from "./controls";
import { compact, usageStats, year, type UsageStats } from "./usagePreview";
import "../../assets/fonts/Geist-SemiBold.ttf";

const border = " border-[#0000001a] dark:border-[#ffffff1a]";
const card = "rounded-xl border overflow-hidden" + border;
const faint = "#878787";
const accent = () => (colorScheme() === "dark" ? "#60a5fa" : "#2563eb");

function Segments(p: { labels: string[]; current: number; choose: (index: number) => void }) {
  return (
    <View
      class={
        "h-[26px] flex-row items-center gap-0.5 px-0.5 rounded-[7px] border bg-[#00000008] dark:bg-[#ffffff08]" +
        border
      }
    >
      <Each of={p.labels}>
        {(label, i) => (
          <Button
            class="justify-center h-5 px-2 rounded-[5px] hover:bg-[#0000000f] dark:hover:bg-[#ffffff0f]"
            accessibilityLabel={label()}
            selected={p.current === i()}
            selectedStyle={{ backgroundColor: selectionColor("#ffffff18") }}
            onPress={() => p.choose(i())}
          >
            <Label
              size={11.5}
              color={p.current === i() ? ink : muted}
              weight={p.current === i() ? 500 : 400}
            >
              {label()}
            </Label>
          </Button>
        )}
      </Each>
    </View>
  );
}

function Metrics(p: { stats: UsageStats; width: number }) {
  const chinese = appearance().chinese;
  const tiles = computed(() => {
    const {
      totals: { input, output, cache },
      active,
      chart,
    } = p.stats;
    const prompt = input + cache;
    const token = (name: string, n: number) => ({
      name,
      value: compact(n),
      detail: compact(n, 2) + (chinese() ? " 个 token" : " tokens"),
    });
    return [
      token("Input", input),
      token("Output", output),
      token("Cache read", cache),
      {
        name: "Cache hit",
        value: ((cache * 100) / prompt).toFixed(1) + "%",
        detail: chinese()
          ? `提示词 token 中有 ${compact(cache, 2)} 个来自缓存（共 ${compact(prompt, 2)} 个）`
          : `${compact(cache, 2)} of ${compact(prompt, 2)} prompt tokens served from cache`,
      },
      {
        name: "Active days",
        value: String(active),
        detail: chinese()
          ? `范围内 ${chart.length} 天中有 ${active} 天有用量`
          : `${active} of ${chart.length} days in range had usage`,
      },
    ];
  });
  return (
    <View
      testID="usage-hero"
      class={p.width < 620 ? "mt-6 gap-3" : "mt-6 flex-row items-center gap-8"}
    >
      <View class="gap-[5px]">
        <View class="h-[17px] justify-center">
          <Label size={12} color={muted}>
            Total tokens
          </Label>
        </View>
        <View class="h-[48px] justify-center">
          <Label size={32} weight={600}>
            {compact(p.stats.totals.total)}
          </Label>
        </View>
      </View>
      <View
        testID="usage-metrics"
        class={card + " h-20 flex-row" + (p.width < 620 ? "" : " flex-1")}
      >
        <Each of={tiles()}>
          {(tile) => (
            <View
              class="flex-1 justify-center gap-[7px] hover:bg-[#00000008] dark:hover:bg-[#ffffff08]"
              style={{ paddingHorizontal: p.width > 710 ? 20 : p.width < 510 ? 5 : 10 }}
              testID={"usage-metric-" + tile().name}
              tooltip={<Tooltip delay={150}>{tile().detail}</Tooltip>}
            >
              <View class="justify-center h-[17px]">
                <Label size={11} color={muted}>
                  {tile().name}
                </Label>
              </View>
              <View class="justify-center h-6">
                <Label size={16} weight={600}>
                  {tile().value}
                </Label>
              </View>
            </View>
          )}
        </Each>
      </View>
    </View>
  );
}

function Daily(p: {
  stats: UsageStats;
  width: number;
  hover: number;
  setHover: (index: number) => void;
}) {
  const days = () => p.stats.chart;
  const slot = () => (p.width - 36) / days().length;
  const stride = () =>
    Math.max(days().length <= 14 ? 1 : Math.ceil(days().length / 12), Math.ceil(42 / slot()));
  const selected = () => days()[p.hover];
  const barHeight = (total: number) =>
    Math.round(((260 * total) / p.stats.rungs[0]) * pixelRatio()) / pixelRatio();
  const left = () => Math.max(0, Math.min(p.width - 36 - 210, slot() * (p.hover + 0.5) - 105));
  return (
    <View class="mt-8 gap-2.5">
      <View class="h-[22.5px] justify-center">
        <Label size={14} weight={600}>
          Daily usage
        </Label>
      </View>
      <View class="gap-1">
        <View class="flex-row gap-1.5 h-[260px]">
          <View class="w-[30px] justify-between items-end">
            <Each of={p.stats.rungs}>
              {(n) => (
                <View class="h-[15px] justify-center">
                  <Label size={10} color={faint}>
                    {compact(n())}
                  </Label>
                </View>
              )}
            </Each>
          </View>
          <View testID="usage-chart" class="flex-1 flex-row">
            <Each of={p.stats.rungs}>
              {(n) => (
                <View
                  class="absolute h-px w-full bg-[#00000014] dark:bg-[#ffffff14]"
                  style={{ top: 260 * (1 - n() / p.stats.rungs[0]) - 0.5 }}
                />
              )}
            </Each>
            <Each of={days()}>
              {(day, i) => (
                <View
                  testID={"usage-day-" + i()}
                  class="flex-1 justify-end items-center"
                  accessibilityLabel={day().date + " · " + compact(day().total)}
                  onMouseEnter={() => p.setHover(i())}
                  onMouseLeave={() => {
                    if (p.hover === i()) p.setHover(-1);
                  }}
                >
                  <View
                    class="w-[75%] rounded-t-[3px]"
                    style={{
                      height: barHeight(day().total),
                      backgroundColor: accent(),
                    }}
                  />
                  <If when={p.hover === i()}>
                    <View
                      class="absolute inset-0 bg-[#0000000d] dark:bg-[#ffffff0d]"
                      style={{ pointerEvents: "none" }}
                    />
                  </If>
                </View>
              )}
            </Each>
            <If when={selected()}>
              {(day) => (
                <View
                  testID="usage-day-readout"
                  class="absolute top-0 w-[210px] p-2 gap-1 border border-[#dedede] dark:border-[#303030] bg-[#ffffff] dark:bg-[#1b1b1b] rounded-xl shadow-lg"
                  style={{ left: left(), pointerEvents: "none" }}
                >
                  <Label size={11.5} weight={500}>
                    {day().date}
                  </Label>
                  <Each of={day().rows}>
                    {(row) => (
                      <View class="flex-row gap-1.5">
                        <Label size={11.5} color={muted} flex>
                          {row().name}
                        </Label>
                        <Label size={11.5}>{compact(row().tokens)}</Label>
                      </View>
                    )}
                  </Each>
                  <If
                    when={day().total > 0}
                    else={
                      <Label size={11.5} color={faint}>
                        No usage
                      </Label>
                    }
                  >
                    <View class="flex-row justify-between border-t border-[#00000014] dark:border-[#ffffff14] pt-1">
                      <Label size={11.5} weight={500}>
                        Total
                      </Label>
                      <Label size={11.5} weight={500}>
                        {compact(day().total)}
                      </Label>
                    </View>
                  </If>
                </View>
              )}
            </If>
          </View>
        </View>
        <View class="ml-[36px] flex-row h-[16.5px]">
          <Each of={days()}>
            {(day, i) => (
              <View class="flex-1 items-center justify-center">
                <If when={(days().length - 1 - i()) % stride() === 0}>
                  <View class="absolute w-[56px] items-center">
                    <Label size={10} color={p.hover === i() ? ink : faint}>
                      {day().date.toUpperCase()}
                    </Label>
                  </View>
                </If>
              </View>
            )}
          </Each>
        </View>
      </View>
    </View>
  );
}

// Sunday starts a new column. Leave the first and last partial weeks unfilled.
const offset = year[0].weekday;
const peak = Math.max(...year.map((d) => d.total));
const weeks = Array.from({ length: Math.ceil((year.length + offset) / 7) }, (_, i) => {
  const start = i * 7 - offset;
  const days = Array.from({ length: 7 }, (_, row) => year[start + row]);
  const month = days.find((d, row) => d && d.month !== year[start + row - 1]?.month)?.month;
  return { days, month };
});

function Activity(p: { width: number }) {
  const chinese = appearance().chinese;
  const pitch = () => Math.min(16, (p.width - 36) / weeks.length);
  const size = () => (pitch() * 13) / 16;
  const gap = () => pitch() - size();
  function shade(level: number) {
    if (level === 0) return colorScheme() === "dark" ? "#ffffff0f" : "#0000000f";
    return accent() + ["", "47", "8c", "cc", "ff"][level];
  }
  function tooltip(day: (typeof year)[number]) {
    const date = day.date + ", " + day.year;
    return chinese()
      ? `${date} · ${compact(day.total)} 个 token`
      : `${compact(day.total)} tokens on ${date}`;
  }
  return (
    <View testID="usage-heatmap" class="mt-8 gap-1.5">
      <View class="h-[22px] justify-center">
        <Label size={14} weight={600}>
          Activity
        </Label>
      </View>
      <View class="ml-[36px] h-4 flex-row items-center">
        <Each of={weeks}>
          {(week, i) => (
            <View style={{ width: pitch() }} class="justify-center">
              <If when={week().month && (i() > 0 || pitch() >= 16)}>
                <View class="absolute w-8">
                  <Label size={10} color={faint}>
                    {week().month}
                  </Label>
                </View>
              </If>
            </View>
          )}
        </Each>
      </View>
      <View class="flex-row gap-1.5">
        <View class="w-[30px]" style={{ gap: gap() }}>
          <Each of={["", "Mon", "", "Wed", "", "Fri", ""]}>
            {(label) => (
              <View class="justify-center" style={{ height: size() }}>
                <If when={label()}>
                  <Label size={10} color={faint}>
                    {label()}
                  </Label>
                </If>
              </View>
            )}
          </Each>
        </View>
        <View testID="usage-heatmap-grid" class="flex-row" style={{ gap: gap() }}>
          <Each of={weeks}>
            {(week, col) => (
              <View style={{ gap: gap() }}>
                <Each of={week().days}>
                  {(day, row) => (
                    <If when={day()} else={<View style={{ width: size(), height: size() }} />}>
                      {(cell) => (
                        <View
                          testID={`usage-heat-${col()}-${row()}`}
                          style={{
                            width: size(),
                            height: size(),
                            borderRadius: 2,
                            backgroundColor: shade(Math.ceil((4 * cell().total) / peak)),
                          }}
                          tooltip={<Tooltip delay={150}>{tooltip(cell())}</Tooltip>}
                        />
                      )}
                    </If>
                  )}
                </Each>
              </View>
            )}
          </Each>
        </View>
      </View>
      <View class="h-4 flex-row justify-end items-center gap-1">
        <Label size={10} color={faint}>
          Less
        </Label>
        <Each of={[0, 1, 2, 3, 4]}>
          {(level) => (
            <View class="size-[13px] rounded-[2px]" style={{ backgroundColor: shade(level()) }} />
          )}
        </Each>
        <Label size={10} color={faint}>
          More
        </Label>
      </View>
    </View>
  );
}

function Breakdown(p: { stats: UsageStats; width: number }) {
  const tab = signal(0);
  const entries = () => (tab() ? p.stats.projects : p.stats.models);
  const narrow = () => p.width < 620;
  const numericWidth = () => (narrow() ? Math.min(82, Math.floor(p.width * 0.16)) : 92);
  const columns = computed(() => [
    [tab() ? "Project" : "Model", "Input", "Cache read", "Output", "Total", "Share"].map((name) =>
      t(name).toUpperCase(),
    ),
    ...entries().map((row) => [
      row.name,
      compact(row.input),
      compact(row.cache),
      compact(row.output),
      compact(row.total),
      Math.round((row.total * 100) / p.stats.totals.total) + "%",
    ]),
  ]);
  return (
    <View class="mt-8 gap-2.5">
      <View class="flex-row items-center">
        <Label size={14} weight={600} flex>
          Breakdown
        </Label>
        <Segments labels={["By model", "By project"]} current={tab()} choose={tab.set} />
      </View>
      <View class={card} testID="usage-breakdown-table">
        <Each of={columns()}>
          {(row, i) => (
            <View
              class={"flex-row items-center" + border}
              testID={"usage-breakdown-row-" + i()}
              style={{
                height: i() === 0 ? 36 : 52,
                paddingHorizontal: narrow() ? 8 : 20,
                borderBottomWidth: i() === entries().length ? 0 : 1,
              }}
            >
              <Each of={row()}>
                {(cell, j) => (
                  <View
                    tooltip={
                      narrow() && i() > 0 && j() === 0 ? <Tooltip>{cell()}</Tooltip> : undefined
                    }
                    style={
                      j() === 0
                        ? { flex: 1, minWidth: 0 }
                        : {
                            width: j() === 5 ? (narrow() ? 46 : 72) : numericWidth(),
                            alignItems: "flex-end",
                          }
                    }
                  >
                    <Label
                      literal
                      size={i() === 0 ? (narrow() ? 9 : 10.5) : j() === 0 ? 12.5 : 12}
                      weight={i() === 0 ? 500 : j() === 4 ? 600 : 400}
                      color={i() === 0 ? faint : j() === 0 || j() === 4 ? ink : muted}
                    >
                      {cell()}
                    </Label>
                  </View>
                )}
              </Each>
            </View>
          )}
        </Each>
      </View>
    </View>
  );
}

const ranges = [7, 30, 90];

export function Usage() {
  const chinese = appearance().chinese;
  const width = signal(912),
    hover = signal(-1),
    range = signal(1);
  const stats = signal(usageStats(30));
  const reloading = signal(false);
  const headerHover = signal(false);
  let request: number;
  cleanup(() => clearTimeout(request));
  function load(index: number) {
    clearTimeout(request);
    range.set(index);
    hover.set(-1);
    reloading.set(true);
    request = setTimeout(() => {
      stats.set(usageStats(ranges[index]));
      hover.set(-1);
      reloading.set(false);
    }, 240);
  }
  const count = () =>
    chinese()
      ? `${stats().chats} 个会话 · 最近 ${stats().chart.length} 天`
      : `${stats().chats} chats · last ${stats().chart.length} days`;
  return (
    <Scroll testID="usage-page" class="flex-1">
      <View class="w-full max-w-[960px] self-center px-6 pt-3 pb-8">
        <View class="h-[26px] flex-row items-center gap-2">
          <Label size={16} weight={600}>
            Usage
          </Label>
          <Label size={12} color={muted}>
            Sample data
          </Label>
        </View>
        <View
          onLayout={(e) => width.set(e.bounds.size.width)}
          style={{ opacity: reloading() ? 0.6 : 1 }}
        >
          <View
            class="mt-5 flex-row items-center gap-2"
            onMouseEnter={() => headerHover.set(true)}
            onMouseLeave={() => headerHover.set(false)}
          >
            <Label color={muted} flex>
              {count()}
            </Label>
            <Segments
              labels={ranges.map((n) => n + (chinese() ? " 天" : "d"))}
              current={range()}
              choose={(i) => {
                if (range() !== i) load(i);
              }}
            />
            <Button
              accessibilityLabel="Refresh usage stats"
              class={
                "items-center justify-center h-6 w-[30px] rounded-md hover:bg-[#0000000f] dark:hover:bg-[#ffffff0f]" +
                (headerHover() || reloading() ? "" : " opacity-0 focus-visible:opacity-100")
              }
              tooltip={<Tooltip>{t("Refresh usage stats")}</Tooltip>}
              onPress={() => load(range())}
            >
              <View
                style={{
                  animationName: reloading() ? "spin" : "none",
                  animationDuration: 600,
                  animationTimingFunction: "linear",
                  animationIterationCount: "infinite",
                }}
              >
                <Icon name="refresh" size={14} />
              </View>
            </Button>
          </View>
          <Metrics stats={stats()} width={width()} />
          <Daily stats={stats()} width={width()} hover={hover()} setHover={hover.set} />
          <Activity width={width()} />
          <Breakdown stats={stats()} width={width()} />
        </View>
      </View>
    </Scroll>
  );
}
