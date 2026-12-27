import { t } from "../controls";

// Only format the label. Keep the catalog's exact ids for selection, history and requests.
export function modelLabel(id: string, name?: string) {
  const label = name || id;
  if (!/^gpt-\d/i.test(label)) return label;
  return label
    .replace(/^gpt-/i, "GPT-")
    .replace(/-mini$/i, " mini")
    .replace(/-([a-z])/g, (_, letter: string) => "-" + letter.toUpperCase());
}

export function effortLabel(id: string) {
  if (id === "default") return t("Default");
  if (id === "xhigh") return "Extra High";
  return id.replace(/(^|[-_ ])([a-z])/g, (_, gap: string, letter: string) =>
    (gap ? " " : "") + letter.toUpperCase(),
  );
}
