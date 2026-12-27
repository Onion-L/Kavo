// Only format the label. Keep the catalog's exact ids for selection, history and requests.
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

export function effortLabel(id: string) {
  if (id === "default") return "";
  if (id === "xhigh") return "Extra High";
  return id.replace(/(^|[-_ ])([a-z])/g, (_, gap: string, letter: string) =>
    (gap ? " " : "") + letter.toUpperCase(),
  );
}
