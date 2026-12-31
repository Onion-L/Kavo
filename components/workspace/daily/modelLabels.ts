import { isVariantEffortKey, variantEntries } from "./modelVariants";

export function effortValue(id: string) {
  const params = variantEntries(id);
  if (!params) return id;
  return params.find(([key]) => isVariantEffortKey(key))?.[1] ?? "";
}

export function modelLabel(id: string, name?: string) {
  const label = name || id;
  if (!/^gpt-\d/i.test(label)) return label;
  return label
    .replace(/^gpt-/i, "GPT-")
    .replace(/-mini$/i, " mini")
    .replace(/-([a-z])/g, (_, letter: string) => "-" + letter.toUpperCase());
}

export function shortModelLabel(id: string, name?: string) {
  const label = modelLabel(id, name);
  const slash = id.indexOf("/");
  if (slash <= 0 || slash + 1 >= id.length) return label;
  const prefix = id.slice(0, slash);
  if (label.startsWith(prefix + " / ")) return label.slice(prefix.length + 3);
  if (label === id) return id.slice(slash + 1);
  return label;
}

function levelLabel(id: string) {
  if (id === "xhigh") return "Extra High";
  return id.replace(/(^|[-_ ])([a-z])/g, (_, gap: string, letter: string) =>
    (gap ? " " : "") + letter.toUpperCase(),
  );
}

export function effortLabel(id: string) {
  if (id === "default") return "";
  const params = variantEntries(id);
  if (!params) return levelLabel(id);
  const value = effortValue(id);
  const parts: string[] = [];
  if (value && value !== "default") parts.push(levelLabel(value));
  const fast = params.find(([key]) => key === "fast")?.[1];
  if (fast === "true") parts.push("Fast");
  else if (fast !== undefined && !parts.length) parts.push("Standard");
  const thinking = params.find(([key]) => key === "thinking")?.[1];
  if (thinking === "true") parts.push("Thinking");
  else if (thinking !== undefined && !parts.length) parts.push("Standard");
  if (parts.length) return parts.join(" · ");
  const context = params.find(([key]) => key === "context")?.[1];
  return context ? context.toUpperCase() : params.map(([, v]) => v).join(" · ");
}

export function contextLabel(id: string) {
  const value = variantEntries(id)?.find(([key]) => key === "context")?.[1];
  return value ? value.toUpperCase() : "";
}

export function effortDetail(description: string, label: string, modelName: string) {
  const clean = description.replace(/[\u200b-\u200d\ufeff]/g, "").replace(/\s+/g, " ").trim();
  return clean && clean !== modelName ? clean : label;
}
