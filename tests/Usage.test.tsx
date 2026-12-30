import { expect, open, test } from "nsh/test";
import { contrastRatio, defaultPalette } from "../components/workspace/appearanceTheme";
import {
  buildChartModel,
  createUsageLoader,
  curveSegments,
  formatPercent,
  formatTokens,
  formatUsd,
  mergeUsage,
  type UsageBucket,
  type UsageSummary,
} from "../components/workspace/daily/usageData";

const LITELLM_URL =
  "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json";

function localDayKey(d: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

function makeSummary(days: number): UsageSummary {
  const now = Date.now();
  const count = days === 1 ? 24 : days;
  const resolution: "day" | "hour" = days === 1 ? "hour" : "day";
  const periods = Array.from({ length: count }, (_, i) => {
    const d = new Date(now - (count - 1 - i) * (resolution === "hour" ? 3_600_000 : 86_400_000));
    const key = resolution === "hour"
      ? `${localDayKey(d)}T${String(d.getHours()).padStart(2, "0")}`
      : localDayKey(d);
    return { key, startMs: d.getTime() };
  });
  const buckets: UsageBucket[] = [];
  const add = (
    period: string,
    provider: string,
    model: string,
    t: { u: number; c: number; w?: number; o: number; r?: number },
    costUsd: number,
    opts: { unpriced?: boolean; sessions: number[]; records?: number },
  ) => {
    const cw = t.w ?? 0;
    const r = t.r ?? 0;
    const total = t.u + t.c + cw + t.o;
    buckets.push({
      period,
      provider,
      model,
      uncachedInput: t.u,
      cachedInput: t.c,
      cacheWrite: cw,
      output: t.o,
      reasoning: r,
      total,
      costUsd,
      catInput: costUsd * 0.1,
      catCacheRead: costUsd * 0.7,
      catCacheWrite: costUsd * 0.02,
      catOutput: costUsd * 0.18,
      cacheSavingsUsd: t.c * 0.000001,
      pricedCachedInput: t.c,
      records: opts.records ?? 1,
      unpricedRecords: opts.unpriced ? 1 : 0,
      unpricedTokens: opts.unpriced ? total : 0,
      sessions: opts.sessions,
    });
  };

  for (let i = 0; i < count; i += 1) {
    const key = periods[i].key;
    if (resolution === "day" || i % 6 === 0) {
      add(key, "codex", "gpt-6.3-astra", { u: 10_000_000, c: 90_000_000, w: 1_000_000, o: 5_000_000, r: 1_000_000 }, 100, {
        sessions: [i, i + 1],
      });
    }
  }
  const p1 = periods[count - 2];
  const p2 = periods[count - 1];
  add(p1.key, "claude", "claude-sonnet-5-5", { u: 1_000_000, c: 4_000_000, o: 1_000_000 }, 0, {
    unpriced: true,
    sessions: [100],
  });
  add(p2.key, "claude", "claude-sonnet-5-5", { u: 1_000_000, c: 4_000_000, o: 1_000_000 }, 0, {
    unpriced: true,
    sessions: [100],
  });
  add(p2.key, "opencode", "free-model", { u: 1_000_000, c: 3_000_000, o: 1_000_000, r: 500_000 }, 0, {
    sessions: [200],
  });

  return {
    nowMs: now,
    days,
    resolution,
    periods,
    buckets,
    sources: [
      { provider: "codex", status: "ok", scannedFiles: 5 },
      { provider: "claude", status: "ok", scannedFiles: 4 },
      { provider: "opencode", status: "ok", scannedFiles: 1 },
    ],
    limits: [
      {
        provider: "codex",
        id: "codex",
        name: null,
        planType: "pro",
        primary: { usedPercent: 12.5, windowMinutes: 300, resetsAtMs: now + 3_600_000 },
        secondary: { usedPercent: 41, windowMinutes: 10_080, resetsAtMs: now + 86_400_000 },
        credits: { hasCredits: true, unlimited: false, balance: "12.50" },
        updatedAtMs: now - 60_000,
      },
    ],
    pricing: { knownModels: 3, source: "litellm" },
  };
}

function emptySummary(days: number): UsageSummary {
  const base = makeSummary(days);
  return { ...base, buckets: [], limits: [] };
}

async function workspace(options: {
  summary?: (days: number) => UsageSummary;
  width?: number;
  height?: number;
  failSummary?: boolean;
} = {}) {
  const summaryCalls: { days: number; pricing: string }[] = [];
  const savedPricing: string[] = [];
  let cacheWrites = 0;
  const pricingDoc = { "gpt-6.3-astra": { input_cost_per_token: 1e-6, output_cost_per_token: 2e-6 } };
  const app = await open("../App.tsx", {
    platform: "macos",
    width: options.width ?? 1512,
    height: options.height ?? 949,
    clock: {},
    network: {
      [`GET ${LITELLM_URL}`]: { body: pricingDoc },
    },
    modules: {
      "kavo-native": {
        "LocalStore.load": () => JSON.stringify({ snapshot: null, receipts: [] }),
        "LocalStore.save": () => {},
        "LocalStore.select": () => {},
        "Projects.standalone": () => ({ path: "/isolated/1", identity: "solo:3:1" }),
        "Projects.folders": (path: string) => ({ path, entries: [] }),
        "Projects.inspect": (path: string) => ({ path, identity: "3:1" }),
        "Projects.validate": () => {},
        "CodexModels.cached": () => "",
        "CodexModels.list": () => JSON.stringify([{ id: "test", name: "Test", isDefault: true, efforts: [], defaultEffort: "" }]),
        "Usage.pricingCache": () => "",
        "Usage.savePricing": (doc: string) => {
          cacheWrites += 1;
          savedPricing.push(doc);
        },
        "Usage.summary": (days: number, pricing: string) => {
          summaryCalls.push({ days, pricing });
          if (options.failSummary) throw new Error("扫描中断");
          return JSON.stringify((options.summary ?? makeSummary)(days));
        },
      },
    },
  });
  return {
    app,
    summaryCalls,
    savedPricing,
    cacheWrites: () => cacheWrites,
  };
}

test("Usage formatting matches compact tokens, USD and bounded percents", () => {
  expect(formatTokens(2_380_000_000)).toBe("2.38B");
  expect(formatTokens(1_500_000_000)).toBe("1.50B");
  expect(formatTokens(143_000_000)).toBe("143M");
  expect(formatTokens(279_000)).toBe("279K");
  expect(formatTokens(999_999)).toBe("1M");
  expect(formatTokens(842)).toBe("842");
  expect(formatUsd(2080.88)).toBe("US$2,080.88");
  expect(formatUsd(27178.39)).toBe("US$27,178.39");
  expect(formatPercent(0.94)).toBe("94.0%");
  expect(formatPercent(0.0004)).toBe("<0.1%");
  expect(formatPercent(0.9996)).toBe(">99.9%");
});

test("Usage merge filters providers, unions sessions and marks unpriced models", () => {
  const s = makeSummary(7);
  const all = mergeUsage(s, new Set(), "tokens");
  expect(all.totalTokens).toBe(759_000_000);
  expect(all.sessions).toBe(10);
  expect(all.cachedInput).toBe(641_000_000);
  expect(all.uncachedInput).toBe(73_000_000);
  expect(all.output).toBe(38_000_000);
  expect(all.thinking + all.otherOutput).toBe(all.output);
  expect(all.costUsd).toBeCloseTo(700, 6);
  expect(all.activeProviders).toEqual(["codex", "claude", "opencode"]);

  const gem = all.models.find((m) => m.model === "claude-sonnet-5-5")!;
  expect(gem.costUnknown).toBe(true);
  expect(gem.sessions).toBe(1);
  const free = all.models.find((m) => m.model === "free-model")!;
  expect(free.costUnknown).toBe(false);

  const byProv = (id: string) => all.providers.find((x) => x.provider === id)!;
  expect(byProv("codex").cacheHitRate).toBeCloseTo(630 / 707, 8);
  expect(byProv("claude").cacheHitRate).toBeCloseTo(0.8, 8);
  expect(byProv("opencode").cacheHitRate).toBeCloseTo(0.75, 8);
  expect(all.cacheHitRate).toBeCloseTo(641 / 721, 8);

  const noPrompt: UsageSummary = {
    ...s,
    buckets: [{
      ...s.buckets[0],
      uncachedInput: 0, cachedInput: 0, cacheWrite: 0, output: 50, total: 50,
    }],
  };
  const nullHit = mergeUsage(noPrompt, new Set(), "tokens");
  expect(nullHit.cacheHitRate).toBeNull();
  expect(nullHit.providers[0].cacheHitRate).toBeNull();

  const withoutCodex = mergeUsage(s, new Set(["codex"]), "cost");
  expect(withoutCodex.totalTokens).toBe(17_000_000);
  expect(withoutCodex.models.some((m) => m.model === "free-model")).toBe(true);
  expect(withoutCodex.models.some((m) => m.provider === "codex")).toBe(false);
  expect(withoutCodex.activeProviders).not.toContain("codex");

  const costs = buildChartModel(s, withoutCodex, "cost");
  expect(costs.columns.at(-1)!.bands.map((band) => [band.provider, band.costUnknown])).toEqual([
    ["claude", true], ["opencode", false],
  ]);
  expect(costs.columns.at(-2)!.costUnknown).toBe(true);
  expect(costs.columns.at(-1)!.costUnknown).toBe(false);
  const chart = buildChartModel(s, all, "tokens");
  expect(chart.columns.length).toBe(7);
  expect(chart.scale.max).toBeGreaterThanOrEqual(106_000_000);
  expect(chart.paths[0].provider).toBe("codex");
  const segs = curveSegments([{ x: 0, y: 100 }, { x: 50, y: 0 }, { x: 100, y: 50 }]);
  expect(segs.length).toBe(2);
});

test("Usage starts a local scan when rates stall and uses late prices on the next scan", async () => {
  const seen: string[] = [];
  let finish!: (value: Response) => void;
  const pending = new Promise<Response>((resolve) => { finish = resolve; });
  const doc = '{"model-a":{"input_cost_per_token":1}}';
  const loader = createUsageLoader({
    pricingCache: async () => "",
    summary: async (days, prices) => {
      seen.push(prices);
      finish({ ok: true, text: async () => doc } as Response);
      return JSON.stringify(emptySummary(days));
    },
    savePricing: async () => {},
  }, (() => pending) as typeof fetch);
  await loader.load(7);
  await loader.load(7);
  expect(seen).toEqual(["", doc]);
});

test("Usage loader caches pricing and summaries and survives offline rates", async () => {
  let fetches = 0;
  const saved: string[] = [];
  let summaries = 0;
  const doc = JSON.stringify({ "model-a": { input_cost_per_token: 1, output_cost_per_token: 1 } });
  const fakeFetch = (async () => {
    fetches += 1;
    return { ok: true, text: async () => doc } as unknown as Response;
  }) as typeof fetch;
  const loader = createUsageLoader(
    {
      summary: async (days, pricing) => {
        summaries += 1;
        expect(pricing).toBe(doc);
        return JSON.stringify(makeSummary(days));
      },
      pricingCache: async () => "",
      savePricing: async (text) => {
        saved.push(text);
      },
    },
    fakeFetch,
  );
  await Promise.all([loader.load(7), loader.load(7)]);
  expect(fetches).toBe(1);
  expect(summaries).toBe(1);
  expect(saved.length).toBe(1);

  await loader.load(7);
  expect(summaries).toBe(1);
  await loader.load(30);
  expect(summaries).toBe(2);
  await loader.load(7, true);
  expect(summaries).toBe(3);
  expect(fetches).toBe(1);

  const offline = createUsageLoader(
    {
      summary: async (days, pricing) => {
        expect(pricing).toBe("");
        return JSON.stringify(emptySummary(days));
      },
      pricingCache: async () => "",
      savePricing: async () => {},
    },
    (async () => {
      throw new Error("offline");
    }) as typeof fetch,
  );
  const s = await offline.load(7);
  expect(s.buckets).toEqual([]);
});

test("Usage entry sits right of Settings and renders overview, cost and time breakdowns", async () => {
  const { app, summaryCalls, savedPricing } = await workspace();
  const settingsBox = app.layout("Settings")!;
  const usageBox = app.layout("Usage")!;
  expect(usageBox.x).toBeGreaterThanOrEqual(settingsBox.x + settingsBox.width);
  expect(Math.abs(usageBox.y - settingsBox.y)).toBeLessThan(4);
  expect(app.layout("Settings")?.clipped).toBe(false);

  await app.press("Usage");
  await app.waitFor("id:usage-model-table");
  expect(app.shows("id:usage-dialog")).toBe(true);
  expect(app.texts()).toContain("759M");
  expect(app.texts()).toContain("10 个会话");
  expect(app.texts()).toContain("按类型统计的 token");
  expect(app.texts()).toContain("未定价");
  expect(app.texts("id:usage-provider-codex").join(" ")).toContain("89.1%");
  expect(app.texts("id:usage-provider-codex").join(" ")).not.toContain("80.0%");
  expect(app.texts("id:usage-provider-claude").join(" ")).toContain("80.0%");
  expect(app.texts("id:usage-provider-opencode").join(" ")).toContain("75.0%");
  expect(app.texts()).toContain("缓存命中率");
  expect(app.texts()).toContain("88.9%");
  expect(app.shows("id:usage-unpriced-note")).toBe(false);
  expect(savedPricing.length).toBe(1);
  expect(summaryCalls[0].pricing).toContain("gpt-6.3-astra");

  await app.press("usage-metric-cost");
  expect(app.texts()).toContain("US$700.00");
  expect(app.texts()).toContain("· API 估算");
  expect(app.shows("id:usage-unpriced-note")).toBe(true);
  expect(app.texts()).toContain("按类型统计的费用");
  expect(app.shows("usage-cache-meter-claude")).toBe(true);

  await app.press("usage-breakdown-time");
  expect(app.shows("id:usage-time-table")).toBe(true);
  expect(app.shows("id:usage-model-table")).toBe(false);
  await app.press("usage-breakdown-model");

  await app.press("usage-window-30");
  await app.waitUntil(() => summaryCalls.some((c) => c.days === 30));
  await app.waitFor("id:usage-model-table");
  await app.press("usage-window-7");
  await app.waitUntil(() => app.shows("id:usage-model-table"));
  expect(summaryCalls.filter((c) => c.days === 7).length).toBe(1);

  await app.hover("id:usage-chart-plot");
  expect(app.shows("id:usage-chart-tooltip")).toBe(true);
  expect(app.texts("id:usage-chart-tooltip")[0]).toContain("合计");
  expect(app.texts("id:usage-chart-tooltip")[0]).toContain("US$100.00");

  await app.press("usage-close");
  expect(app.shows("id:usage-dialog")).toBe(false);
});

test("Usage provider filter keeps menu state separate from Esc and limits tab renders snapshots", async () => {
  const { app } = await workspace();
  await app.press("Usage");
  await app.waitFor("id:usage-provider-codex");

  await app.press("usage-provider-filter");
  await app.press("筛选 Claude Code");
  expect(app.shows("usage-provider-claude")).toBe(false);
  expect(app.shows("usage-provider-codex")).toBe(true);
  await app.keyboard.press("escape");
  expect(app.shows("id:usage-dialog")).toBe(true);
  expect(app.shows("usage-provider-claude")).toBe(false);

  await app.press("usage-metric-limits");
  expect(app.shows("id:usage-limits")).toBe(true);
  expect(app.shows("id:usage-limit-card-codex")).toBe(true);
  expect(app.shows("usage-window-7")).toBe(false);
  expect(app.texts()).toContain("12.5%");
  expect(app.texts()).toContain("41%");

  await app.press("usage-metric-tokens");
  expect(app.shows("usage-window-7")).toBe(true);
  await app.keyboard.press("escape");
  expect(app.shows("id:usage-dialog")).toBe(false);
});

test("Usage empty, error and narrow layouts stay inside the window", async () => {
  const { app } = await workspace({ summary: emptySummary, width: 800, height: 600 });
  await app.press("Toggle left sidebar");
  expect(app.layout("Settings")?.clipped).toBe(false);
  await app.press("Usage");
  await app.waitFor("id:usage-dialog");
  await app.waitUntil(() => app.shows("id:usage-model-empty"));
  const box = app.layout("usage-dialog")!;
  expect(box.width).toBeLessThanOrEqual(800);
  expect(box.height).toBeLessThanOrEqual(600);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(app.shows("id:usage-limits")).toBe(false);
  expect(app.layout("usage-metric-limits")?.clipped).toBe(false);
  expect(app.layout("usage-close")?.clipped).toBe(false);

  const { app: failed } = await workspace({ failSummary: true });
  await failed.press("Usage");
  await failed.waitFor("id:usage-error");
  expect(failed.shows("id:usage-retry")).toBe(true);
});

test("Usage controls expose the active tab, period and independent provider checks", async () => {
  const { app } = await workspace();
  await app.press("Usage");
  await app.waitFor("usage-model-table");
  expect(app.accessibility("usage-metric-tokens")?.role).toBe("tab");
  expect(app.accessibility("usage-metric-tokens")?.selected).toBe(true);
  expect(app.accessibility("usage-breakdown-model")?.role).toBe("tab");
  expect(app.accessibility("usage-window-7")?.role).toBe("radio");
  expect(app.accessibility("usage-window-7")?.checked).toBe("true");
  await app.press("usage-window-30");
  expect(app.accessibility("usage-window-7")?.checked).toBe("false");
  expect(app.accessibility("usage-window-30")?.checked).toBe("true");
  await app.press("usage-window-7");
  await app.press("usage-metric-cost");
  await app.press("usage-metric-tokens");
  expect(app.accessibility("usage-window-7")?.checked).toBe("true");
  expect(app.accessibility("usage-metric-tokens")?.selected).toBe(true);
  await app.press("usage-provider-filter");
  expect(app.accessibility("筛选 Claude Code")?.checked).toBe("true");
  await app.press("筛选 Claude Code");
  expect(app.accessibility("筛选 Claude Code")?.checked).toBe("false");
  expect(app.accessibility("筛选 Codex")?.checked).toBe("true");
});

test("Usage distinguishes unpriced activity from a known zero in both metrics and periods", async () => {
  const { app } = await workspace();
  await app.press("Usage");
  await app.waitFor("usage-model-table");
  expect(app.texts("usage-provider-claude")[0]).toContain("未定价");
  expect(app.texts("usage-provider-opencode")[0]).toContain("US$0.00");
  await app.press("usage-metric-cost");
  expect(app.texts("usage-provider-claude")[0]).not.toContain("US$0.00");
  await app.press("usage-breakdown-time");
  expect(app.texts("usage-time-table")[0]).toContain("未定价");
  expect(app.texts("usage-time-table")[0]).toContain("US$0.00");
});

test("Usage fits the title bar and keeps all eight provider columns reachable", async () => {
  const { app } = await workspace({ width: 800, height: 540, summary: (days) => {
    const data = makeSummary(days);
    for (const provider of ["glm", "kimi", "antigravity", "grok", "pi"])
      data.buckets.push({ ...data.buckets[0], provider });
    return data;
  } });
  await app.press("Toggle left sidebar");
  await app.press("Usage");
  await app.waitFor("usage-model-table");
  const close = app.layout("usage-close")!;
  expect(close.y).toBeGreaterThanOrEqual(44);
  await app.press("usage-metric-limits");
  expect(app.layout("usage-close")).toEqual(close);
  await app.press("usage-metric-tokens");
  await app.press("usage-breakdown-time");
  await app.scroll("usage-scroll", 2600);
  const table = app.layout("usage-time-table")!;
  const viewport = app.layout("usage-time-scroll")!;
  expect(table.width).toBeGreaterThan(viewport.width);
  expect(app.shows("横向滚动查看更多提供商")).toBe(true);
  await app.wheel("usage-time-scroll", { x: 700 });
  expect(app.layout("usage-time-table")!.x).toBeLessThan(table.x);
});

test("Usage keeps light mode totals and cache percentages readable", async () => {
  const { app } = await workspace();
  await app.press("Settings");
  await app.press("settings-Appearance");
  await app.press("appearance-mode-light");
  await app.press("Close settings");
  await app.press("Usage");
  await app.waitFor("usage-model-table");
  const bg = defaultPalette("light").sidebarSolid;
  for (const label of ["10 个会话", "89.1%"]) {
    const fg = app.spanStyle("text:" + label).color;
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
  }
});
