import { colorScheme, computed, pixelRatio, Scroll, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { Tooltip } from "../ui";
import { appearance, font, Icon, ink, Label, muted, row, t, tones } from "./controls";
import { compact, usageStats, year, type UsageStats } from "./usagePreview";
import "../../assets/fonts/Geist-SemiBold.ttf";

const border = " border-[#0000001a] dark:border-[#ffffff1a]";
const card = "rounded-xl border overflow-hidden" + border;
type Day = (typeof year)[number];

function dateLabel(day: Day, full = false) {
  if (appearance().chinese()) {
    return (full ? day.year + "年" : "") + day.monthNumber + "月" + day.day + "日";
  }
  return day.date + (full ? ", " + day.year : "");
}

function interval(days: Day[], full = false) {
  return dateLabel(days[0], full) + " – " + dateLabel(days[days.length - 1], full);
}

function Segments(p: { labels: string[]; current: number; choose: (index: number) => void }) {
  return (
    <View
      class={
        "h-[30px] flex-row items-center gap-0.5 px-0.5 rounded-lg border bg-[#00000009] dark:bg-[#ffffff0a]" +
        border
      }
    >
      <Each of={p.labels}>
        {(label, i) => (
          <Button
            class={row + " justify-center min-w-[42px] h-6 px-2"}
            accessibilityLabel={label()}
            selected={p.current === i()}
            selectedStyle={{ backgroundColor: colorScheme() === "dark" ? "#373737" : "#ffffff" }}
            onPress={() => p.choose(i())}
          >
            <Label size={12} color={p.current === i() ? ink : muted} weight={500}>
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
      class={p.width < 624 ? "mt-1 gap-2" : "mt-2 flex-row items-center gap-7"}
    >
      <View class={p.width < 624 ? "flex-row items-center gap-3" : "w-[124px] gap-[5px]"}>
        <View class="h-[17px] justify-center">
          <Label size={12} color={muted}>
            Total tokens
          </Label>
        </View>
        <View class="h-10 justify-center">
          <Label size={p.width < 624 ? 24 : 30} weight={600}>
            {compact(p.stats.totals.total)}
          </Label>
        </View>
      </View>
      <View
        testID="usage-metrics"
        class={card + " h-20 flex-row" + (p.width < 624 ? "" : " flex-1")}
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
                <Label size={12} color={muted}>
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
  const chartWidth = () => p.width - 36;
  const height = () => (p.width < 624 ? 184 : 260);
  const slot = () => chartWidth() / days().length;
  // Edge labels shift inwards, so reserve that space when deciding which days to label.
  const tickWidth = 46;
  const tickLeft = (i: number) =>
    Math.max(0, Math.min(chartWidth() - tickWidth, slot() * (i + 0.5) - tickWidth / 2));
  const ticks = computed(() => {
    const result = [];
    let edge = chartWidth();
    for (let i = days().length - 1; i >= 0; i--) {
      const left = tickLeft(i);
      if (left + tickWidth <= edge) {
        result.push({ index: i, left, day: days()[i] });
        edge = left - Math.max(5, chartWidth() / 12 - tickWidth);
      }
    }
    return result.reverse();
  });
  const selected = () => days()[p.hover];
  const barHeight = (total: number) =>
    Math.round(((height() * total) / p.stats.rungs[0]) * pixelRatio()) / pixelRatio();
  const left = () => Math.max(0, Math.min(chartWidth() - 210, slot() * (p.hover + 0.5) - 105));
  return (
    <View class="mt-6 gap-3">
      <View class="flex-row items-center h-[22px]">
        <Label flex size={14} weight={600}>
          Daily usage
        </Label>
        <Label color={muted} size={12}>
          {interval(days())}
        </Label>
      </View>
      <View class="gap-1">
        <View class="flex-row gap-1.5" style={{ height: height() }}>
          <View class="w-10 -ml-2.5 justify-between items-end -my-[7.5px]">
            <Each of={p.stats.rungs}>
              {(n) => (
                <View class="h-[15px] justify-center">
                  <Label size={11} color={muted}>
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
                  style={{ top: height() * (1 - n() / p.stats.rungs[0]) - 0.5 }}
                />
              )}
            </Each>
            <Each of={days()}>
              {(day, i) => (
                <View
                  testID={"usage-day-" + i()}
                  class="flex-1 justify-end items-center"
                  accessibilityLabel={dateLabel(day()) + " · " + compact(day().total)}
                  onMouseEnter={() => p.setHover(i())}
                  onMouseLeave={() => {
                    if (p.hover === i()) p.setHover(-1);
                  }}
                >
                  <View
                    class="w-[72%] max-w-[44px] rounded-t-[3px]"
                    style={{
                      height: barHeight(day().total),
                      backgroundColor: tones().running,
                      opacity: p.hover < 0 || p.hover === i() ? 1 : 0.8,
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
                  <Label size={12} weight={500}>
                    {dateLabel(day())}
                  </Label>
                  <Each of={day().rows}>
                    {(row) => (
                      <View class="flex-row gap-1.5">
                        <Label size={12} color={muted} flex>
                          {row().name}
                        </Label>
                        <Label size={12}>{compact(row().tokens)}</Label>
                      </View>
                    )}
                  </Each>
                  <If
                    when={day().total > 0}
                    else={
                      <Label size={12} color={muted}>
                        No usage
                      </Label>
                    }
                  >
                    <View class="flex-row justify-between border-t border-[#00000014] dark:border-[#ffffff14] pt-1">
                      <Label size={12} weight={500}>
                        Total
                      </Label>
                      <Label size={12} weight={500}>
                        {compact(day().total)}
                      </Label>
                    </View>
                  </If>
                </View>
              )}
            </If>
          </View>
        </View>
        <View class="ml-[36px] h-5">
          <Each of={ticks()}>
            {(tick) => (
              <View
                class="absolute items-center top-1"
                testID={"usage-tick-" + tick().index}
                style={{ left: tick().left, width: tickWidth }}
              >
                <Label size={11} color={p.hover === tick().index ? ink : muted}>
                  {appearance().chinese()
                    ? tick().day.monthNumber + "/" + tick().day.day
                    : tick().day.date}
                </Label>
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
  // Only label a month at its first day, not at the partial week starting the data.
  const month = days.find((d) => d?.day === 1);
  return { days, month };
});

function Activity(p: { width: number }) {
  const chinese = appearance().chinese;
  // Each column occupies one pitch except the last, which has no trailing gap.
  const pitch = () => (p.width - 36) / (weeks.length - 3 / 16);
  const size = () => (pitch() * 13) / 16;
  const gap = () => pitch() - size();
  function shade(level: number) {
    if (level === 0) return colorScheme() === "dark" ? "#ffffff0f" : "#0000000f";
    return tones().running + ["", "47", "8c", "cc", "ff"][level];
  }
  function tooltip(day: (typeof year)[number]) {
    const date = dateLabel(day, true);
    return chinese()
      ? `${date} · ${compact(day.total)} 个 token`
      : `${compact(day.total)} tokens on ${date}`;
  }
  return (
    <View testID="usage-heatmap" class="mt-7 gap-2">
      <View class="h-[22px] flex-row items-center gap-2">
        <Label size={14} weight={600}>
          Annual activity
        </Label>
        <Label size={12} color={muted} flex>
          Last 365 days
        </Label>
        <Label size={12} color={muted}>
          {interval(year, true)}
        </Label>
      </View>
      <View class="ml-[36px] h-4 flex-row items-center">
        <Each of={weeks}>
          {(week) => (
            <View style={{ width: pitch() }} class="justify-center">
              <If when={week().month}>
                {(month) => (
                  <View class="absolute w-[30px]" testID={"usage-month-" + month().monthNumber}>
                    <Label size={11} color={muted}>
                      {chinese() ? month().monthNumber + "月" : month().month}
                    </Label>
                  </View>
                )}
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
                  <Label size={11} color={muted}>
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
        <Label size={11} color={muted}>
          Less
        </Label>
        <Each of={[0, 1, 2, 3, 4]}>
          {(level) => (
            <View
              class="rounded-[2px]"
              style={{ width: size(), height: size(), backgroundColor: shade(level()) }}
            />
          )}
        </Each>
        <Label size={11} color={muted}>
          More
        </Label>
      </View>
    </View>
  );
}

function Breakdown(p: { stats: UsageStats; width: number }) {
  const tab = signal(0);
  const entries = () => (tab() ? p.stats.projects : p.stats.models);
  const narrow = () => p.width < 670;
  function columnWidth(index: number) {
    if (!narrow()) return index === 5 ? 72 : 92;
    if (index === 5) return 46;
    if (index === 2) return 84;
    return Math.min(76, Math.floor(p.width * 0.132));
  }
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
    <View class="mt-7 gap-2.5">
      <View class="flex-row items-center">
        <Label size={14} weight={600}>
          Breakdown
        </Label>
        <View class="flex-1 pl-2">
          <Label size={12} color={muted}>
            {appearance().chinese()
              ? "最近 " + p.stats.chart.length + " 天"
              : "Last " + p.stats.chart.length + " days"}
          </Label>
        </View>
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
                            width: columnWidth(j()),
                            alignItems: "flex-end",
                          }
                    }
                  >
                    <Text
                      style={{
                        fontFamily: font.regular,
                        fontSize: i() === 0 ? 11 : 12,
                        fontWeight: i() === 0 ? 500 : j() === 4 ? 600 : 400,
                        color: i() > 0 && (j() === 0 || j() === 4) ? tones().ink : tones().muted,
                        numberOfLines: j() === 0 ? 2 : 1,
                        textOverflow: "ellipsis",
                      }}
                    >
                      {cell()}
                    </Text>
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
    hover = signal(-1);
  const stats = signal(usageStats(30));
  const range = () => ranges.indexOf(stats().chart.length);
  const scrolled = signal(false);
  function load(index: number) {
    hover.set(-1);
    stats.set(usageStats(ranges[index]));
  }
  const count = () =>
    chinese()
      ? `${stats().chats} 个会话 · 最近 ${stats().chart.length} 天`
      : `${stats().chats} chats · last ${stats().chart.length} days`;
  return (
    <View class="flex-1 min-h-0">
      <View
        class={
          "w-full max-w-[960px] self-center px-6 pt-3 pb-3 border-b" +
          (scrolled() ? border : " border-transparent")
        }
      >
        <View class="flex-row items-center gap-2">
          <Label size={17} weight={600}>
            Usage
          </Label>
          <View
            tooltip={<Tooltip>{t("Local example only. No account data is read.")}</Tooltip>}
            class="flex-row items-center gap-1 rounded-md bg-[#00000009] dark:bg-[#ffffff12] px-2 h-[22px]"
          >
            <Icon name="info" size={13} />
            <Label size={12} color={muted}>
              Sample data
            </Label>
          </View>
          <View class="flex-1" />
          <Segments
            labels={ranges.map((n) => n + (chinese() ? " 天" : "d"))}
            current={range()}
            choose={load}
          />
          <Button
            accessibilityLabel="Refresh usage stats"
            class={row + " justify-center size-7"}
            tooltip={<Tooltip>{t("Refresh usage stats")}</Tooltip>}
            onPress={() => load(range())}
          >
            <Icon name="refresh" size={15} />
          </Button>
        </View>
        <View class="mt-1">
          <Label color={muted} size={12}>
            {count()}
          </Label>
        </View>
      </View>
      <Scroll
        testID="usage-page"
        class="flex-1"
        onScroll={({ offset }) => scrolled.set(offset.y > 0)}
      >
        <View class="w-full max-w-[960px] self-center px-6 pb-8">
          <View onLayout={(e) => width.set(e.bounds.size.width)}>
            <Metrics stats={stats()} width={width()} />
            <Daily stats={stats()} width={width()} hover={hover()} setHover={hover.set} />
            <Activity width={width()} />
            <Breakdown stats={stats()} width={width()} />
          </View>
        </View>
      </Scroll>
    </View>
  );
}
