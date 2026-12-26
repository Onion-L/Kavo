import { effect, keymap, signal, untracked, type ScrollRef } from "nsh";

// Prefixes outrank substrings. Preserve the source order within each group.
export function ranked<T>(items: readonly T[], query: string, label: (item: T) => string = String) {
  const text = query.toLowerCase().trim();
  if (!text) return [...items];
  const first: T[] = [],
    rest: T[] = [];
  for (const item of items) {
    const index = label(item).toLowerCase().indexOf(text);
    if (index === 0) first.push(item);
    else if (index > 0) rest.push(item);
  }
  return first.concat(rest);
}

export function step(current: number, count: number, delta: number) {
  if (!count) return -1;
  if (current < 0) return delta > 0 ? 0 : count - 1;
  return (current + delta + count) % count;
}

export function rankedProjects(
  names: string[],
  query: string,
  path: (name: string) => string,
  noProject = "No project",
) {
  return ranked(names, query, (name) =>
    name === "No project" ? noProject : name + "\n" + path(name),
  );
}

// Bind only while the popup is visible so arrows and Return never leak into the composer.
export function menuKeys(
  open: () => boolean,
  move: (delta: number) => void,
  actions: Record<string, () => void> = {},
) {
  effect(() => {
    if (!open()) return;
    const up = () => move(-1),
      down = () => move(1);
    const arrows = keymap.bind(
      { up, down, "ctrl+n": down, "ctrl+p": up },
      { when: "always", repeat: true, overFocused: true },
    );
    const select = keymap.bind(actions, { when: "always", overFocused: true });
    return () => {
      arrows();
      select();
    };
  });
}

export function menuCursor(
  open: () => boolean,
  count: () => number,
  initial: () => number,
  select: (i: number) => void,
  searchable = true,
  rowHeight = 33,
) {
  const active = signal(-1);
  let list: ScrollRef | undefined;
  function set(i: number) {
    active.set(i);
    if (list) list.scrollTo({ y: Math.max(0, i * rowHeight - 94) });
  }
  function reset(query: string) {
    set(!count() ? -1 : query.trim() ? 0 : initial());
  }
  function submit() {
    const i = active();
    if (i >= 0 && i < count()) select(i);
  }
  effect(() => {
    if (!open()) return;
    const index = untracked(initial);
    active.set(index);
    const frame = requestAnimationFrame(() => {
      if (active() === index) set(index);
    });
    return () => cancelAnimationFrame(frame);
  });
  menuKeys(
    open,
    (delta) => set(step(active(), count(), delta)),
    searchable ? {} : { enter: submit, space: submit },
  );
  return {
    active,
    submit,
    reset,
    ref: (node: ScrollRef) => {
      list = node;
    },
  };
}
