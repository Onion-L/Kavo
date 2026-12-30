import type { Glyph } from "../controls";

import { extraHarnesses, type Harness } from "../contracts";

export type UsageProvider = Harness;
export type UsageMetric = "cost" | "tokens" | "limits";
export type ChartMetric = "cost" | "tokens";

export interface UsageBucket {
  period: string;
  provider: string;
  model: string;
  uncachedInput: number;
  cachedInput: number;
  cacheWrite: number;
  output: number;
  reasoning: number;
  total: number;
  costUsd: number;
  catInput: number;
  catCacheRead: number;
  catCacheWrite: number;
  catOutput: number;
  cacheSavingsUsd: number;
  pricedCachedInput: number;
  records: number;
  unpricedRecords: number;
  unpricedTokens: number;
  sessions: number[];
}

export interface UsageLimitWindow {
  usedPercent: number;
  windowMinutes: number;
  resetsAtMs: number | null;
}

export interface UsageLimit {
  provider: string;
  id: string;
  name: string | null;
  planType: string | null;
  primary: UsageLimitWindow | null;
  secondary: UsageLimitWindow | null;
  credits: { hasCredits: boolean; unlimited: boolean; balance: string | null } | null;
  updatedAtMs: number;
}

export interface UsageSource {
  provider: string;
  status: "ok" | "missing" | "partial";
  scannedFiles: number;
}

export interface UsagePeriod {
  key: string;
  startMs: number;
}

export interface UsageSummary {
  nowMs: number;
  days: number;
  resolution: "day" | "hour";
  periods: UsagePeriod[];
  buckets: UsageBucket[];
  sources: UsageSource[];
  limits: UsageLimit[];
  pricing: { knownModels: number; source: string };
}

export const PROVIDER_ORDER: readonly UsageProvider[] = ["codex", "claude", "opencode", ...extraHarnesses];

const PROVIDER_META: Record<string, { label: string; color: string; icon: Glyph }> = {
  codex: { label: "Codex", color: "#EDEDED", icon: "codex" },
  claude: { label: "Claude Code", color: "#D97757", icon: "claude" },
  glm: { label: "GLM Agent", color: "#6E8FF0", icon: "glm" },
  kimi: { label: "Kimi Code", color: "#97AAFD", icon: "kimi" },
  antigravity: { label: "Antigravity", color: "#70BF82", icon: "antigravity" },
  grok: { label: "Grok Build", color: "#B4AB99", icon: "grok" },
  pi: { label: "Pi", color: "#CC80A7", icon: "pi" },
  opencode: { label: "OpenCode", color: "#5B9BBD", icon: "opencode" },
};

export function providerMeta(provider: string): { label: string; color: string; icon: Glyph } {
  return PROVIDER_META[provider] ?? { label: provider, color: "#A1A1A1", icon: "chart" };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const TOKEN_SUFFIXES = ["K", "M", "B", "T"] as const;

export function formatInt(value: number): string {
  return Math.round(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function formatUsd(value: number): string {
  return "US$" + value.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function formatTokens(value: number): string {
  if (Math.abs(Math.round(value)) < 1e3) return formatInt(value);
  let unit = 0;
  while (Math.abs(value) / 1e3 ** (unit + 1) >= 999.5 && unit < TOKEN_SUFFIXES.length - 1) unit += 1;
  const scale = 1e3 ** (unit + 1);
  const abs = Math.abs(value) / scale;
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  const factor = 10 ** digits;
  const rounded = (Math.sign(value) * Math.round(Math.abs(value) / 10 ** (3 * (unit + 1) - digits))) / factor;
  return rounded.toFixed(digits).replace(/\.0+$/, "") + TOKEN_SUFFIXES[unit];
}

export function formatPercent(share: number, digits = 1): string {
  const percent = share * 100;
  const smallest = 10 ** -digits;
  if (percent > 0 && percent < smallest) return `<${smallest.toFixed(digits)}%`;
  const largest = 100 - smallest;
  if (percent < 100 && percent > largest) return `>${largest.toFixed(digits)}%`;
  return percent.toFixed(digits) + "%";
}

export function formatDayShort(day: string, chinese: boolean): string {
  const parts = day.split("-").map(Number);
  const [y, m, d] = parts;
  if (!y || !m || !d) return day;
  return chinese ? `${m}月${d}日` : `${MONTHS[m - 1] ?? ""} ${d}`;
}

export function formatPeriodLabel(key: string, hourly: boolean, chinese: boolean, full = false): string {
  if (!hourly) return formatDayShort(key, chinese);
  const [day, hour] = key.split("T");
  const hh = (hour ?? "0") + ":00";
  return full ? `${formatDayShort(day, chinese)} ${hh}` : hh;
}

export function windowLabel(summary: UsageSummary, chinese: boolean): string {
  if (!summary.periods.length) return "";
  const hourly = summary.resolution === "hour";
  const first = summary.periods[0].key;
  const last = summary.periods[summary.periods.length - 1].key;
  if (hourly) {
    const start = formatPeriodLabel(first, true, chinese, true);
    const end = formatPeriodLabel(last, true, chinese, true);
    return `${start} – ${end}`;
  }
  return `${formatDayShort(first, chinese)} – ${formatDayShort(last, chinese)}`;
}

export interface ProviderTotals {
  provider: string;
  totalTokens: number;
  costUsd: number;
  uncachedInput: number;
  cachedInput: number;
  cacheWrite: number;
  cacheHitRate: number | null;
  sessions: number;
  records: number;
  unpricedRecords: number;
  tokenShare: number;
  costShare: number;
}

export function cacheHitRateOf(t: {
  uncachedInput: number;
  cachedInput: number;
  cacheWrite: number;
}): number | null {
  const prompt = t.uncachedInput + t.cachedInput + t.cacheWrite;
  return prompt > 0 ? t.cachedInput / prompt : null;
}

export interface ModelTotals {
  key: string;
  provider: string;
  model: string;
  totalTokens: number;
  costUsd: number;
  uncachedInput: number;
  cachedInput: number;
  cacheWrite: number;
  output: number;
  reasoning: number;
  records: number;
  unpricedRecords: number;
  costUnknown: boolean;
  tokenShare: number;
  costShare: number;
  sessions: number;
}

export interface PeriodTotals {
  key: string;
  startMs: number;
  totalTokens: number;
  costUsd: number;
  byProvider: Record<string, { totalTokens: number; costUsd: number }>;
}

export interface ShareSegment {
  label: string;
  value: number;
  color: string;
}

export interface MergedUsage {
  totalTokens: number;
  uncachedInput: number;
  cachedInput: number;
  cacheWrite: number;
  output: number;
  reasoning: number;
  thinking: number;
  otherOutput: number;
  costUsd: number;
  catInput: number;
  catCacheRead: number;
  catCacheWrite: number;
  catOutput: number;
  unsplitCost: number;
  records: number;
  unpricedRecords: number;
  unpricedShare: number;
  sessions: number;
  cacheSavingsUsd: number;
  cacheSavingsStatus: "complete" | "partial" | "unavailable";
  cacheHitRate: number | null;
  providers: ProviderTotals[];
  activeProviders: string[];
  models: ModelTotals[];
  periodRows: PeriodTotals[];
  tokenSegments: ShareSegment[];
  costSegments: ShareSegment[];
}

export function tokenTypeSegments(m: {
  uncachedInput: number;
  cachedInput: number;
  cacheWrite: number;
  thinking: number;
  otherOutput: number;
}): ShareSegment[] {
  return [
    { label: "输入", value: m.uncachedInput, color: "rgba(235,235,235,0.62)" },
    { label: "缓存读取", value: m.cachedInput, color: "rgba(235,235,235,0.34)" },
    { label: "缓存写入", value: m.cacheWrite, color: "rgba(235,235,235,0.76)" },
    ...(m.thinking > 0
      ? [{ label: "正在思考", value: m.thinking, color: "rgba(235,235,235,0.46)" }]
      : []),
    {
      label: m.thinking > 0 ? "其他输出" : "输出",
      value: m.otherOutput,
      color: "rgba(255,255,255,0.96)",
    },
  ];
}

export function costTypeSegments(m: {
  catInput: number;
  catCacheRead: number;
  catCacheWrite: number;
  catOutput: number;
  unsplitCost: number;
}): ShareSegment[] {
  return [
    { label: "输入", value: m.catInput, color: "rgba(235,235,235,0.62)" },
    { label: "缓存读取", value: m.catCacheRead, color: "rgba(235,235,235,0.34)" },
    { label: "缓存写入", value: m.catCacheWrite, color: "rgba(235,235,235,0.76)" },
    { label: "输出", value: m.catOutput, color: "rgba(255,255,255,0.96)" },
    ...(m.unsplitCost >= 0.005
      ? [{ label: "其他", value: m.unsplitCost, color: "rgba(235,235,235,0.46)" }]
      : []),
  ];
}

export function mergeUsage(
  summary: UsageSummary,
  hiddenProviders: ReadonlySet<string>,
  metric: ChartMetric,
): MergedUsage {
  const buckets = summary.buckets.filter((b) => !hiddenProviders.has(b.provider));
  const sessions = new Set<number>();
  let totalTokens = 0;
  let uncachedInput = 0;
  let cachedInput = 0;
  let cacheWrite = 0;
  let output = 0;
  let reasoning = 0;
  let costUsd = 0;
  let catInput = 0;
  let catCacheRead = 0;
  let catCacheWrite = 0;
  let catOutput = 0;
  let records = 0;
  let unpricedRecords = 0;
  let cacheSavingsUsd = 0;
  let hasUnknownSavings = false;
  let hasPricedSavings = false;

  const pMap = new Map<string, ProviderTotals & { sessionSet: Set<number> }>();
  const mMap = new Map<string, ModelTotals & { sessionSet: Set<number> }>();

  for (const b of buckets) {
    totalTokens += b.total;
    uncachedInput += b.uncachedInput;
    cachedInput += b.cachedInput;
    cacheWrite += b.cacheWrite;
    output += b.output;
    reasoning += b.reasoning;
    costUsd += b.costUsd;
    catInput += b.catInput;
    catCacheRead += b.catCacheRead;
    catCacheWrite += b.catCacheWrite;
    catOutput += b.catOutput;
    records += b.records;
    unpricedRecords += b.unpricedRecords;
    for (const s of b.sessions) {
      sessions.add(s);
    }
    if (b.cachedInput > 0) {
      cacheSavingsUsd += b.cacheSavingsUsd;
      hasPricedSavings ||= b.pricedCachedInput > 0 || b.cacheSavingsUsd !== 0;
      hasUnknownSavings ||= b.pricedCachedInput < b.cachedInput;
    }

    let p = pMap.get(b.provider);
    if (!p) {
      p = {
        provider: b.provider,
        totalTokens: 0,
        costUsd: 0,
        uncachedInput: 0,
        cachedInput: 0,
        cacheWrite: 0,
        cacheHitRate: null,
        sessions: 0,
        records: 0,
        unpricedRecords: 0,
        tokenShare: 0,
        costShare: 0,
        sessionSet: new Set<number>(),
      };
      pMap.set(b.provider, p);
    }
    p.totalTokens += b.total;
    p.costUsd += b.costUsd;
    p.uncachedInput += b.uncachedInput;
    p.cachedInput += b.cachedInput;
    p.cacheWrite += b.cacheWrite;
    p.records += b.records;
    p.unpricedRecords += b.unpricedRecords;
    for (const s of b.sessions) p.sessionSet.add(s);

    const key = b.provider + "\n" + b.model;
    let m = mMap.get(key);
    if (!m) {
      m = {
        key,
        provider: b.provider,
        model: b.model,
        totalTokens: 0,
        costUsd: 0,
        uncachedInput: 0,
        cachedInput: 0,
        cacheWrite: 0,
        output: 0,
        reasoning: 0,
        records: 0,
        unpricedRecords: 0,
        costUnknown: false,
        tokenShare: 0,
        costShare: 0,
        sessions: 0,
        sessionSet: new Set<number>(),
      };
      mMap.set(key, m);
    }
    m.totalTokens += b.total;
    m.costUsd += b.costUsd;
    m.uncachedInput += b.uncachedInput;
    m.cachedInput += b.cachedInput;
    m.cacheWrite += b.cacheWrite;
    m.output += b.output;
    m.reasoning += b.reasoning;
    m.records += b.records;
    m.unpricedRecords += b.unpricedRecords;
    for (const s of b.sessions) m.sessionSet.add(s);
  }

  const providers = Array.from(pMap.values()).map((p) => ({
    provider: p.provider,
    totalTokens: p.totalTokens,
    costUsd: p.costUsd,
    uncachedInput: p.uncachedInput,
    cachedInput: p.cachedInput,
    cacheWrite: p.cacheWrite,
    cacheHitRate: cacheHitRateOf(p),
    sessions: p.sessionSet.size,
    records: p.records,
    unpricedRecords: p.unpricedRecords,
    tokenShare: totalTokens > 0 ? p.totalTokens / totalTokens : 0,
    costShare: costUsd > 0 ? p.costUsd / costUsd : 0,
  }));
  const activeProviders = providers
    .filter((p) => p.totalTokens > 0 || p.costUsd > 0)
    .map((p) => p.provider)
    .sort((a, b) => {
      const ia = PROVIDER_ORDER.indexOf(a as UsageProvider);
      const ib = PROVIDER_ORDER.indexOf(b as UsageProvider);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });

  const models: ModelTotals[] = Array.from(mMap.values()).map((m) => {
    const { sessionSet, ...rest } = m;
    return {
      ...rest,
      costUnknown: m.records > 0 && m.unpricedRecords >= m.records,
      tokenShare: totalTokens > 0 ? m.totalTokens / totalTokens : 0,
      costShare: costUsd > 0 ? m.costUsd / costUsd : 0,
      sessions: sessionSet.size,
    };
  });
  models.sort((a, b) =>
    metric === "tokens"
      ? b.totalTokens - a.totalTokens || b.costUsd - a.costUsd
      : b.costUsd - a.costUsd || b.totalTokens - a.totalTokens,
  );

  const periodRows: PeriodTotals[] = summary.periods
    .map((p) => {
      const byProvider: PeriodTotals["byProvider"] = {};
      for (const prov of activeProviders) byProvider[prov] = { totalTokens: 0, costUsd: 0 };
      return { key: p.key, startMs: p.startMs, totalTokens: 0, costUsd: 0, byProvider };
    })
    .reverse();
  const rowByKey = new Map(periodRows.map((r) => [r.key, r]));
  for (const b of buckets) {
    const row = rowByKey.get(b.period);
    if (!row) continue;
    row.totalTokens += b.total;
    row.costUsd += b.costUsd;
    const entry = row.byProvider[b.provider] ?? { totalTokens: 0, costUsd: 0 };
    entry.totalTokens += b.total;
    entry.costUsd += b.costUsd;
    row.byProvider[b.provider] = entry;
  }

  const thinking = Math.min(output, reasoning);
  const unsplitRaw = costUsd - (catInput + catCacheRead + catCacheWrite + catOutput);
  return {
    totalTokens,
    uncachedInput,
    cachedInput,
    cacheWrite,
    output,
    reasoning,
    thinking,
    otherOutput: output - thinking,
    costUsd,
    catInput,
    catCacheRead,
    catCacheWrite,
    catOutput,
    unsplitCost: unsplitRaw > 0.005 ? unsplitRaw : 0,
    records,
    unpricedRecords,
    unpricedShare: records > 0 ? unpricedRecords / records : 0,
    sessions: sessions.size,
    cacheSavingsUsd,
    cacheSavingsStatus:
      records === 0
        ? "unavailable"
        : !hasUnknownSavings
          ? "complete"
          : hasPricedSavings
            ? "partial"
            : "unavailable",
    cacheHitRate: cacheHitRateOf({ uncachedInput, cachedInput, cacheWrite }),
    providers,
    activeProviders,
    models,
    periodRows,
    tokenSegments: tokenTypeSegments({
      uncachedInput,
      cachedInput,
      cacheWrite,
      thinking,
      otherOutput: output - thinking,
    }),
    costSegments: costTypeSegments({ catInput, catCacheRead, catCacheWrite, catOutput, unsplitCost: unsplitRaw > 0.005 ? unsplitRaw : 0 }),
  };
}

export const CHART_VIEW_WIDTH = 960;
export const CHART_VIEW_HEIGHT = 260;
export const CHART_PLOT_TOP = 8;
const TICK_COUNT = 4;

interface Point {
  x: number;
  y: number;
}

function monotoneTangents(points: Point[]): number[] {
  const count = points.length;
  if (count < 2) return [0];
  const slopes: number[] = [];
  for (let i = 0; i < count - 1; i += 1) {
    const dx = points[i + 1].x - points[i].x;
    const dy = points[i + 1].y - points[i].y;
    slopes.push(dx === 0 ? 0 : dy / dx);
  }
  const tangents = Array.from({ length: count }, () => 0);
  tangents[0] = slopes[0];
  tangents[count - 1] = slopes[count - 2];
  for (let i = 1; i < count - 1; i += 1) {
    const prev = slopes[i - 1];
    const next = slopes[i];
    tangents[i] = prev * next <= 0 ? 0 : (prev + next) / 2;
  }
  for (let i = 0; i < count - 1; i += 1) {
    const slope = slopes[i];
    if (slope === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
      continue;
    }
    const a = tangents[i] / slope;
    const b = tangents[i + 1] / slope;
    const magnitude = a * a + b * b;
    if (magnitude > 9) {
      const scale = (3 / Math.sqrt(magnitude)) * slope;
      tangents[i] = scale * a;
      tangents[i + 1] = scale * b;
    }
  }
  return tangents;
}

export function valueToY(value: number, max: number): number {
  return max === 0
    ? CHART_VIEW_HEIGHT
    : CHART_VIEW_HEIGHT - (value / max) * (CHART_VIEW_HEIGHT - CHART_PLOT_TOP);
}

export function niceScale(peak: number, minStep: number): { max: number; ticks: number[] } {
  if (peak <= 0) return { max: 0, ticks: [0] };
  const rawStep = peak / TICK_COUNT;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const normalized = rawStep / magnitude;
  const step = Math.max(
    (normalized > 5 ? 10 : normalized > 2 ? 5 : normalized > 1 ? 2 : 1) * magnitude,
    minStep,
  );
  const max = Math.ceil(peak / step) * step;
  const ticks: number[] = [];
  for (let value = 0; value <= max + step * 1e-6; value += step) ticks.push(value);
  return { max, ticks };
}

export interface ChartBand {
  provider: string;
  value: number;
}

export interface ChartColumn {
  key: string;
  startMs: number;
  bands: ChartBand[];
  total: number;
}

export function buildChartModel(
  summary: UsageSummary,
  merged: MergedUsage,
  metric: ChartMetric,
) {
  const active = merged.activeProviders;
  const byPeriod = new Map<string, Map<string, { total: number; cost: number }>>();
  for (const b of summary.buckets) {
    let byProvider = byPeriod.get(b.period);
    if (!byProvider) {
      byProvider = new Map();
      byPeriod.set(b.period, byProvider);
    }
    const entry = byProvider.get(b.provider) ?? { total: 0, cost: 0 };
    entry.total += b.total;
    entry.cost += b.costUsd;
    byProvider.set(b.provider, entry);
  }
  const columns: ChartColumn[] = summary.periods.map((p) => {
    const byProvider = byPeriod.get(p.key);
    const bands = active.map((prov) => ({
      provider: prov,
      value: byProvider?.get(prov)?.[metric === "tokens" ? "total" : "cost"] ?? 0,
    }));
    return {
      key: p.key,
      startMs: p.startMs,
      bands,
      total: bands.reduce((sum, band) => sum + band.value, 0),
    };
  });
  const peak = columns.reduce(
    (max, col) => col.bands.reduce((inner, band) => Math.max(inner, band.value), max),
    0,
  );
  const scale = niceScale(peak, metric === "tokens" ? 1 : 0.01);
  const stepX = columns.length < 2 ? 0 : CHART_VIEW_WIDTH / (columns.length - 1);
  const paths = active.map((provider) => {
    const slot = active.indexOf(provider);
    const points = columns.map((col, i) => ({
      x: i * stepX,
      y: valueToY(col.bands[slot]?.value ?? 0, scale.max),
    }));
    const tangents = monotoneTangents(points);
    let line = "";
    if (points.length) line = `M${points[0].x.toFixed(2)},${points[0].y.toFixed(2)}`;
    for (let i = 0; i < points.length - 1; i += 1) {
      const from = points[i];
      const to = points[i + 1];
      const dx = to.x - from.x;
      const c1x = from.x + dx / 3;
      const c1y = from.y + (tangents[i] * dx) / 3;
      const c2x = to.x - dx / 3;
      const c2y = to.y - (tangents[i + 1] * dx) / 3;
      line += ` C${c1x.toFixed(2)},${c1y.toFixed(2)} ${c2x.toFixed(2)},${c2y.toFixed(2)} ${to.x.toFixed(2)},${to.y.toFixed(2)}`;
    }
    return {
      provider,
      total: columns.reduce((sum, col) => sum + (col.bands[slot]?.value ?? 0), 0),
      line,
      area: line === "" ? "" : `${line} L${CHART_VIEW_WIDTH},${CHART_VIEW_HEIGHT} L0,${CHART_VIEW_HEIGHT} Z`,
    };
  });
  paths.sort((a, b) => b.total - a.total);
  return { columns, scale, stepX, paths };
}

export const LITELLM_RATES_URL =
  "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json";
export const RATES_TTL_MS = 24 * 60 * 60 * 1_000;
const RATES_REFRESH_FLOOR_MS = 60_000;
const SUMMARY_TTL_MS = 15_000;

export interface UsageNativeBridge {
  summary: (days: number, pricing: string) => Promise<string>;
  pricingCache: () => Promise<string>;
  savePricing: (document: string) => Promise<void>;
}

export function createUsageLoader(native: UsageNativeBridge, fetcher: typeof fetch = fetch) {
  let pricingDoc = "";
  let pricingFetchedAt = 0;
  let initialPricing: Promise<void> | undefined;
  let pricingInflight: Promise<void> | null = null;
  const summaryCache = new Map<number, { value: UsageSummary; at: number }>();
  const summaryInflight = new Map<number, Promise<UsageSummary>>();

  function refreshPricing(force: boolean): Promise<void> {
    const age = Date.now() - pricingFetchedAt;
    if (
      pricingDoc &&
      (force ? age < RATES_REFRESH_FLOOR_MS : age < RATES_TTL_MS)
    ) {
      return Promise.resolve();
    }
    if (pricingInflight) return pricingInflight;
    pricingInflight = (async () => {
      try {
        const res = await fetcher(LITELLM_RATES_URL, { signal: AbortSignal.timeout(15_000) });
        if (!res.ok) return;
        const text = await res.text();
        const parsed: unknown = JSON.parse(text);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
        pricingDoc = text;
        pricingFetchedAt = Date.now();
        void native.savePricing(text).catch(() => {});
        summaryCache.clear();
      } catch {
      } finally {
        pricingInflight = null;
      }
    })();
    return pricingInflight;
  }

  async function readPricing() {
    try {
      const raw = await native.pricingCache();
      if (raw) {
        const cached = JSON.parse(raw) as { fetchedAt?: unknown; document?: unknown };
        if (
          typeof cached.fetchedAt === "number" &&
          typeof cached.document === "string" &&
          cached.document
        ) {
          pricingDoc = cached.document;
          pricingFetchedAt = cached.fetchedAt;
        }
      }
    } catch {
    }
  }

  async function load(days: number, force = false): Promise<UsageSummary> {
    await (initialPricing ??= readPricing());
    const now = Date.now();
    const cached = summaryCache.get(days);
    if (!force && cached && now - cached.at < SUMMARY_TTL_MS) return cached.value;

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        refreshPricing(force),
        new Promise<void>((resolve) => { timer = setTimeout(resolve, 150); }),
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
    const pending = summaryInflight.get(days);
    if (pending) return pending;
    const task = (async () => {
      const rates = pricingDoc;
      const raw = await native.summary(days, rates);
      const parsed = JSON.parse(raw) as UsageSummary;
      if (!parsed || !Array.isArray(parsed.buckets) || !Array.isArray(parsed.periods)) {
        throw new Error("用量数据格式无效");
      }
      if (rates === pricingDoc) summaryCache.set(days, { value: parsed, at: Date.now() });
      return parsed;
    })();
    summaryInflight.set(days, task);
    try {
      return await task;
    } finally {
      summaryInflight.delete(days);
    }
  }

  return { load };
}

export interface CurveSegment {
  c1x: number;
  c1y: number;
  c2x: number;
  c2y: number;
  x: number;
  y: number;
}

export function curveSegments(points: readonly Point[]): CurveSegment[] {
  if (points.length < 2) return [];
  const tangents = monotoneTangents(points as Point[]);
  const segments: CurveSegment[] = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const from = points[i];
    const to = points[i + 1];
    const dx = to.x - from.x;
    segments.push({
      c1x: from.x + dx / 3,
      c1y: from.y + (tangents[i] * dx) / 3,
      c2x: to.x - dx / 3,
      c2y: to.y - (tangents[i + 1] * dx) / 3,
      x: to.x,
      y: to.y,
    });
  }
  return segments;
}
