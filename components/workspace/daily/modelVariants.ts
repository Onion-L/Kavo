export type VariantDimension = {
  key: string;
  kind: "context" | "effort" | "toggle" | "choice";
  label: string;
  values: string[];
};

const effortKeys = new Set(["reasoningeffort", "effort", "reasoning"]);
const effortRanks: Record<string, number> = { none: 0, minimal: 1, low: 2, medium: 3, high: 4, xhigh: 5, "extra-high": 5, max: 6 };

export function isVariantEffortKey(key: string) {
  return effortKeys.has(key);
}

function parsePart(part: string): { key: string; raw: string; value: string } | undefined {
  const eq = part.indexOf("=");
  if (eq <= 0) return undefined;
  try {
    const raw = decodeURIComponent(part.slice(0, eq));
    const key = raw.replace(/[-_]/g, "").toLowerCase();
    if (!key) return undefined;
    return { key, raw, value: decodeURIComponent(part.slice(eq + 1)) };
  } catch {
    return undefined;
  }
}

export function variantEntries(id: string): [string, string][] | undefined {
  if (!id.includes("=")) return undefined;
  const out: [string, string][] = [];
  for (const part of id.split("&")) {
    const parsed = parsePart(part);
    if (!parsed) return undefined;
    out.push([parsed.key, parsed.value]);
  }
  return out.length ? out : undefined;
}

export function variantMap(id: string | undefined): Record<string, string> {
  return Object.fromEntries(variantEntries(id ?? "") ?? []);
}

function sizeRank(value: string) {
  const match = /^(\d+(?:\.\d+)?)(k|m)?$/i.exec(value);
  if (!match) return Number.POSITIVE_INFINITY;
  return Number(match[1]) * (match[2]?.toLowerCase() === "m" ? 1000 : 1);
}

function ordered(values: string[], rank: (value: string) => number) {
  return values
    .map((value, index) => ({ value, index, score: rank(value) }))
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((item) => item.value);
}

function titleLabel(raw: string) {
  return raw
    .replace(/[-_]/g, " ")
    .replace(/(^| )([a-z])/g, (_, gap: string, letter: string) => gap + letter.toUpperCase());
}

export function variantDimensions(efforts: { id: string }[]): VariantDimension[] | undefined {
  const ids = efforts.map((e) => e.id).filter((id) => id !== "default");
  if (!ids.length) return undefined;
  const groups = new Map<string, { raw: string; values: string[] }>();
  for (const id of ids) {
    for (const part of id.split("&")) {
      const parsed = parsePart(part);
      if (!parsed) return undefined;
      const group = groups.get(parsed.key) ?? { raw: parsed.raw, values: [] };
      if (!group.values.includes(parsed.value)) group.values.push(parsed.value);
      groups.set(parsed.key, group);
    }
  }
  if (!groups.size) return undefined;
  const dims: VariantDimension[] = [];
  for (const [key, group] of groups) {
    const boolean = group.values.every((v) => v === "true" || v === "false");
    if (key === "context") {
      dims.push({ key, kind: "context", label: "Context", values: ordered(group.values, sizeRank) });
    } else if (effortKeys.has(key)) {
      dims.push({ key, kind: "effort", label: "Effort", values: ordered(group.values, (v) => effortRanks[v] ?? 7) });
    } else if (boolean) {
      const label = key === "fast" ? "Fast" : key === "thinking" ? "Thinking" : titleLabel(group.raw);
      dims.push({ key, kind: "toggle", label, values: ["false", "true"] });
    } else {
      dims.push({ key, kind: "choice", label: titleLabel(group.raw), values: group.values });
    }
  }
  const priority = { context: 0, effort: 1, choice: 2, toggle: 3 };
  return dims.sort((a, b) => priority[a.kind] - priority[b.kind]);
}

export function matchVariantIndex(
  efforts: { id: string }[],
  currentId: string,
  changes: Record<string, string>,
) {
  const maps = efforts.map((e) => variantMap(e.id));
  const base = { ...variantMap(currentId), ...changes };
  const matchesChange = (map: Record<string, string>) =>
    Object.entries(changes).every(([k, v]) => map[k] === v);
  const exact = maps.findIndex((map) =>
    matchesChange(map) && Object.entries(base).every(([k, v]) => map[k] === v));
  if (exact >= 0) return exact;
  let best = -1;
  let score = -1;
  maps.forEach((map, index) => {
    if (!matchesChange(map)) return;
    const next = Object.entries(base).filter(([k, v]) => map[k] === v).length;
    if (next > score) {
      score = next;
      best = index;
    }
  });
  return best;
}
