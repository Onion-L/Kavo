// Fixed preview ending Dec 26, 2026. Values in millions, in chronological order.
// [daily total, kimi-coding/k3.1-pro, chats]
const recent = [
  [111.3, 102.2, 3],
  [121.2, 110.4, 5],
  [17.9, 17.9, 1],
  [0, 0, 0],
  [34.6, 0, 1],
  [65.2, 5.9, 2],
  [10.4, 0, 1],
  [141.9, 91.2, 4],
  [0, 0, 0],
  [21.3, 0, 2],
  [215.2, 145.3, 6],
  [10.4, 10.4, 1],
  [139.6, 52.1, 5],
  [215.8, 115.4, 7],
  [0.02, 0, 1],
  [0, 0, 0],
  [13.8, 13.8, 1],
  [154, 69.2, 4],
  [152.3, 67.9, 4],
  [9.8, 0, 1],
  [20.2, 0, 1],
  [0, 0, 0],
  [0, 0, 0],
  [0, 0, 0],
  [0, 0, 0],
  [16.2, 0, 1],
  [74.4, 49.2, 3],
  [13.8, 11.3, 1],
  [0, 0, 0],
  [0, 0, 0],
];
const earlier = [
  12, 43, 185, 320, 106, 108, 211, 120, 40, 55, 12, 32, 45, 71, 13, 57, 37, 61, 14, 8, 51, 64, 22,
  68, 95, 101, 4, 11, 15, 134, 120, 3, 35, 64, 15, 76, 101, 11, 197, 137, 31, 24, 12, 75, 17, 64,
  11, 170, 44, 196, 89, 305, 289, 8, 0, 5, 90, 44, 39, 0, 0, 0, 0, 4, 44, 67, 10, 49, 31, 109, 74,
  0, 63,
];
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const start = Date.UTC(2025, 11, 27);
const history = [...earlier.map((total) => [total, 0, Math.ceil(total / 50)]), ...recent];

export const year = Array.from({ length: 365 }, (_, i) => {
  const date = new Date(start + i * 86400000);
  const month = months[date.getUTCMonth()];
  const [total, kimi, chats] = history[i - (365 - history.length)] ?? [0, 0, 0];
  return {
    month,
    monthNumber: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    date: month + " " + date.getUTCDate(),
    year: date.getUTCFullYear(),
    weekday: date.getUTCDay(),
    chats,
    total: Math.round(total * 1e6),
    kimi: Math.round(kimi * 1e6),
  };
});

export function compact(n: number, digits = 1) {
  let unit = 0;
  while (unit < 3 && Number(n.toFixed(digits)) >= 1000) {
    n /= 1000;
    unit++;
  }
  return Number(n.toFixed(digits)) + ["", "k", "M", "B"][unit];
}

type UsageRow = { name: string; input: number; cache: number; output: number; total: number };

export function usageStats(range: number) {
  const days = year.slice(-range);
  const models = new Map<string, UsageRow>(),
    projects = new Map<string, UsageRow>();
  const totals = { name: "Total", input: 0, output: 0, cache: 0, total: 0 };
  function record(
    model: string,
    project: string,
    count: number,
    inputRate: number,
    outputRate: number,
  ) {
    if (!count) return;
    const input = Math.round(count * inputRate),
      output = Math.round(count * outputRate);
    function add(row: UsageRow) {
      row.total += count;
      row.input += input;
      row.output += output;
      row.cache += count - input - output;
    }
    function group(rows: Map<string, UsageRow>, name: string) {
      const row = rows.get(name) ?? { name, input: 0, output: 0, cache: 0, total: 0 };
      add(row);
      rows.set(name, row);
    }
    add(totals);
    group(models, model);
    group(projects, project);
  }
  // Generate one shared set of sample records for the chart, tooltips and both tables.
  const chart = days.map((day) => {
    const rest = day.total - day.kimi;
    const secondary = day.weekday % 2 ? "openai/gpt-5" : "kimi-coding/k3.2-flash";
    record("kimi-coding/k3.1-pro", day.weekday === 1 ? "Kavo" : "holt", day.kimi, 0.03472, 0.00315);
    record(secondary, ["Kavo", "docs", "holt"][day.weekday % 3], rest, 0.01852, 0.00385);
    return {
      ...day,
      rows: [
        { name: "kimi-coding/k3.1-pro", tokens: day.kimi },
        { name: secondary, tokens: rest },
      ]
        .filter((r) => r.tokens)
        .sort((a, b) => b.tokens - a.tokens),
    };
  });
  const sort = (rows: Map<string, UsageRow>) =>
    Array.from(rows.values()).sort((a, b) => b.total - a.total);
  const target = Math.max(1, Math.max(...days.map((d) => d.total)) / 4);
  const base = 10 ** Math.floor(Math.log10(target));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * base).find((n) => n >= target) ?? base * 10;
  const rungs = Array.from(
    { length: Math.ceil((target * 4) / step) + 1 },
    (_, i) => i * step,
  ).reverse();
  return {
    chart,
    rungs,
    models: sort(models),
    projects: sort(projects),
    totals,
    active: days.filter((d) => d.total > 0).length,
    chats: days.reduce((sum, d) => sum + d.chats, 0),
  };
}
export type UsageStats = ReturnType<typeof usageStats>;
