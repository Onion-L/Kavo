import { computed, effect, keymap, linkedSignal, signal, untracked, View, type InputRef, type Point } from "nsh";
import { Action, Icon, Label, muted, tones } from "../controls";
import { LiteralInput } from "../overlays";

export type MessageTarget = { index: number; start: number };
type Scope = "chat" | "panel";
type Request = { scope: Scope; query: string; target?: MessageTarget };

export function createFinder() {
  const request = signal<Request>();
  const focus = signal(0);
  let area: Scope = "chat";
  let panel = false;
  function open(scope: Scope, query = "", target?: MessageTarget) {
    area = scope;
    request.set({ scope, query, target });
  }
  return {
    request, focus, open,
    panel(available: boolean) {
      panel = available;
      if (available) area = "panel";
      else if (untracked(request)?.scope === "panel") request.set(undefined);
    },
    activate(scope: Scope) { area = scope; },
    start(chat: boolean) {
      if (!chat && !panel) return;
      const scope = panel && (area === "panel" || !chat) ? "panel" : "chat";
      if (request()?.scope === scope) focus.update((n) => n + 1);
      else open(scope);
    },
    close() { request.set(undefined); },
  };
}

export type Finder = ReturnType<typeof createFinder>;

export function findIn<T>(owner: () => Finder | undefined, scope: Scope, matches: (query: string) => T[],
  locate?: (item: T, target: MessageTarget) => boolean) {
  const request = computed(() => {
    const value = owner()?.request();
    return value?.scope === scope ? value : undefined;
  });
  const query = computed(() => request()?.query ?? "");
  const hits = computed(() => query() ? matches(query()) : []);
  const index = linkedSignal(() => {
    const target = request()?.target;
    if (!target || !locate) return 0;
    return Math.max(0, untracked(() => hits().findIndex((item) => locate(item, target))));
  });
  const at = () => Math.min(index(), hits().length - 1);
  const current = computed(() => hits()[at()] as T | undefined);
  function move(step: number) {
    const count = hits().length;
    if (count) index.set((at() + count + step) % count);
  }
  return {
    request, query, hits, at, current, move, focus: () => owner()?.focus(),
    set: (value: string) => owner()?.open(scope, value),
    close: () => owner()?.close(),
  };
}

export function panelSearch(finder: Finder | undefined, available: () => boolean, restore: (point: Point) => void) {
  effect(() => {
    if (!finder || !available()) return;
    finder.panel(true);
    return () => finder.panel(false);
  });
  let offset = { x: 0, y: 0 };
  let saved: Point | undefined;
  const active = computed(() => finder?.request()?.scope === "panel");
  effect(() => {
    if (active()) saved = offset;
    else if (saved) {
      const point = saved;
      saved = undefined;
      const frame = requestAnimationFrame(() => restore(point));
      return () => cancelAnimationFrame(frame);
    }
  });
  return (e: { offset: Point }) => { offset = e.offset; };
}

export function FindBar(p: { search: ReturnType<typeof findIn>; label: string }) {
  const search = p.search;
  let input: InputRef;
  const focused = signal(false);
  const count = () => search.hits().length;
  effect(() => {
    if (!focused()) return;
    return keymap.bind("shift+enter", () => search.move(-1), { when: "always", overFocused: true });
  });
  effect(() => {
    search.focus();
    const initial = untracked(search.query);
    const frame = requestAnimationFrame(() => {
      if (initial !== search.query()) return;
      input.focus();
      input.setSelection(0, initial.length);
    });
    return () => cancelAnimationFrame(frame);
  });
  return (
    <View class="flex-row items-center gap-1 h-10 pl-3 pr-2 border-b border-line bg-canvas">
      <Icon name="search" size={14} color={muted} />
      <LiteralInput
        ref={(node) => (input = node)}
        testID="find-input"
        autoFocus
        class="flex-1 min-w-0 h-8 px-1 text-[13px] text-ink placeholder:text-muted-fg"
        accessibilityLabel={p.label}
        placeholder={p.label}
        value={search.query()}
        onFocus={() => focused.set(true)}
        onBlur={() => focused.set(false)}
        onChange={(e) => search.set(e.value)}
        submitBehavior="submit"
        onSubmit={() => search.move(1)}
      />
      <If when={search.query()}>
        <Label literal size={12} color={count() ? muted : tones().error}>
          {count() ? (search.at() + 1) + " / " + count() : "无匹配"}
        </Label>
      </If>
      <Action label="上一处匹配" icon="up" size={24} disabled={!count()} onPress={() => search.move(-1)} />
      <Action label="下一处匹配" icon="bottom" size={24} disabled={!count()} onPress={() => search.move(1)} />
      <Action label="关闭查找" icon="close" size={24} onPress={search.close} />
    </View>
  );
}
