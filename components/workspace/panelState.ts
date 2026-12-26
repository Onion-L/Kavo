import { signal } from "nsh";

const samples: Record<string, string> = {
  "README.md":
    "# Development\n\nOpen a local project and start a conversation.\n\n## Tests\n\n    bun test\n    cargo test\n",
  "Cargo.toml": '[workspace]\nresolver = "2"\nmembers = ["crates/*"]\n',
  "src/api/client.ts":
    'export function endpoint(base: string) {\n  return base.replace(/\\/+$/, "");\n}\n',
  "src/api/models.ts":
    'import { endpoint } from "./client";\n\nexport async function models(base: string) {\n  const url = endpoint(base) + "/models";\n  return (await fetch(url)).json();\n}\n',
  "src/main.rs": 'fn main() {\n    println!("Ready");\n}\n',
  "src/lib.rs": "pub mod api;\n",
  "tests/models.test.ts":
    'import { expect, test } from "bun:test";\nimport { endpoint } from "../src/api/client";\n\ntest("trailing slash", () => {\n  expect(endpoint("/v1/")).toBe("/v1");\n});\n',
  "package.json": '{\n  "private": true,\n  "scripts": { "test": "bun test" }\n}\n',
  ".gitignore": "node_modules/\ntarget/\n.DS_Store\n",
};
export const filenames = Object.keys(samples);
function shell(id: number) {
  return { id, lines: signal<string[]>([]), input: signal("") };
}
export function createPanel() {
  const dock = signal(false),
    terminal = signal(false),
    expanded = signal(false),
    tree = signal(true);
  const entries = signal({ ...samples });
  const drafts = signal<Record<string, string>>({});
  const tabs = signal<string[]>([]),
    current = signal("");
  const shells = signal([shell(1)]),
    selected = signal(1);
  const directories = signal<string[]>(["src", "src/api", "tests"]);
  let next = 2;
  function open(name: string) {
    dock.set(true);
    current.set(name);
    tree.set(false);
    if (!tabs().includes(name)) tabs.update((ns) => [...ns, name]);
  }
  function close(name: string) {
    tabs.update((ns) => ns.filter((n) => n !== name));
    if (current() === name) current.set(tabs().at(-1) ?? "");
    if (!tabs().length) tree.set(true);
  }
  function discard(name: string) {
    const all = { ...drafts() };
    delete all[name];
    drafts.set(all);
  }
  function save(name: string) {
    if (drafts()[name] === undefined) return;
    entries.update((files) => ({ ...files, [name]: drafts()[name] }));
    discard(name);
  }
  function addTerminal() {
    const item = shell(next++);
    shells.update((ss) => [...ss, item]);
    selected.set(item.id);
  }
  function closeTerminal(id: number) {
    shells.update((ss) => ss.filter((s) => s.id !== id));
    if (!shells().length) {
      terminal.set(false);
      close("Terminal");
      addTerminal();
    } else if (selected() === id) selected.set(shells()[0].id);
  }
  return {
    dock,
    controls: signal<boolean | undefined>(),
    terminal,
    expanded,
    tree,
    entries,
    drafts,
    tabs,
    current,
    shells,
    selected,
    directories,
    open,
    close,
    discard,
    save,
    addTerminal,
    closeTerminal,
    original: samples,
    changes: () =>
      [...new Set([...filenames, ...Object.keys(entries())])].filter(
        (n) => entries()[n] !== samples[n],
      ),
  };
}
export type Panel = ReturnType<typeof createPanel>;
