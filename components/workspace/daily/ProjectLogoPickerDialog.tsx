import { cleanup, computed, effect, Image, keymap, linkedSignal, List, platform, signal, View, type ListRef } from "nsh";
import { Button } from "nsh/base";
import type { Project } from "../contracts";
import { Action, Icon, Label, muted, row, selectionColor, tc, tones } from "../controls";
import type { Daily } from "../daily";
import { menuKeys, ranked, step } from "../menu";
import { Body, Find, NoResults } from "../overlays";
import { KeyHint, PickerDialog, pickerFooter, pickerHeader } from "./Folders";

function fileName(path: string) {
  return path.slice(path.lastIndexOf("/") + 1);
}

function LogoRow(p: {
  path: string;
  active: boolean;
  cached: (path: string) => string | undefined;
  hasFailed: (path: string) => boolean;
  request: (path: string, done: (src?: string) => void) => () => void;
  onHover: () => void;
  onSelect: () => void;
}) {
  const src = linkedSignal(() => p.cached(p.path));
  const failed = linkedSignal(() => p.hasFailed(p.path));
  effect(() => {
    const path = p.path;
    if (p.cached(path) || p.hasFailed(path)) return;
    let current = true;
    const cancel = p.request(path, (value) => {
      if (!current) return;
      if (value) src.set(value);
      else failed.set(true);
    });
    return () => {
      current = false;
      cancel();
    };
  });
  return (
    <Button
      testID={"logo-file-" + p.path}
      accessibilityLabel={p.path}
      selected={p.active}
      class={row + " h-[44px] px-2.5 gap-3"}
      style={{ backgroundColor: p.active ? selectionColor(tc("#ffffff16")) : undefined }}
      onMouseEnter={p.onHover}
      onPress={p.onSelect}
    >
      <View
        class="size-8 rounded-[6px] overflow-hidden items-center justify-center shrink-0"
        style={{ backgroundColor: src() ? undefined : tc("#FFFFFF10") }}
      >
        <If
          when={src()}
          else={<Icon name={failed() ? "info" : "document"} size={15} color={muted} />}
        >
          {(url) => (
            <Image
              src={url()}
              testID={"logo-thumb-" + p.path}
              class="size-8"
              style={{ objectFit: "contain", pointerEvents: "none" }}
              onError={() => failed.set(true)}
            />
          )}
        </If>
      </View>
      <View class="flex-1 min-w-0 flex-row items-center gap-2">
        <View class="shrink-0 max-w-[48%]">
          <Label literal weight={500} size={13}>
            {fileName(p.path)}
          </Label>
        </View>
        <Label literal middle flex size={12} color={muted}>
          {p.path}
        </Label>
      </View>
    </Button>
  );
}

export function ProjectLogoPickerDialog(p: {
  app: Daily;
  project: Project;
  height: number;
  pickExternal: () => Promise<"saved" | "cancelled" | "failed">;
  close: () => void;
}) {
  const query = signal("");
  const files = signal<string[]>([]);
  const truncated = signal(false);
  const loading = signal(true);
  const saving = signal(false);
  const error = signal("");
  const active = signal(0);
  const cache = new Map<string, string>();
  const failed = new Set<string>();
  const pending: { path: string; done: (src?: string) => void }[] = [];
  let activeLoads = 0;
  let alive = true;
  let searchGeneration = 0;
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let list: ListRef | undefined;
  let top = 0;
  const rowHeight = 44;
  const listHeight = () => Math.min(340, Math.max(176, p.height - 268));

  cleanup(() => {
    alive = false;
    searchGeneration++;
    if (searchTimer !== undefined) clearTimeout(searchTimer);
    pending.length = 0;
  });

  function pump() {
    while (alive && activeLoads < 4 && pending.length) {
      const job = pending.shift()!;
      if (cache.has(job.path)) {
        job.done(cache.get(job.path));
        continue;
      }
      if (failed.has(job.path)) {
        job.done(undefined);
        continue;
      }
      activeLoads++;
      void p.app.previewProjectImage(p.project, job.path).then(
        (src) => {
          cache.set(job.path, src);
          if (alive) job.done(src);
        },
        () => {
          failed.add(job.path);
          if (alive) job.done(undefined);
        },
      ).finally(() => {
        activeLoads--;
        pump();
      });
    }
  }

  function requestThumb(path: string, done: (src?: string) => void) {
    const job = { path, done };
    pending.push(job);
    pump();
    return () => {
      const idx = pending.indexOf(job);
      if (idx >= 0) pending.splice(idx, 1);
    };
  }

  function runSearch(term: string) {
    const ticket = ++searchGeneration;
    loading.set(true);
    void p.app.listProjectImages(p.project, term).then(
      (result) => {
        if (!alive || ticket !== searchGeneration) return;
        files.set(result.files);
        truncated.set(result.truncated);
        top = 0;
        list?.scrollToOffset({ offset: 0, animated: false });
        active.set(result.files.length ? 0 : -1);
      },
      (e: unknown) => {
        if (!alive || ticket !== searchGeneration) return;
        error.set(e instanceof Error ? e.message : String(e));
      },
    ).finally(() => {
      if (alive && ticket === searchGeneration) loading.set(false);
    });
  }

  function scheduleSearch(term: string) {
    if (searchTimer !== undefined) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchTimer = undefined;
      runSearch(term);
    }, 100);
  }

  runSearch("");

  const matches = computed(() =>
    ranked(files(), query(), (path) => fileName(path) + "\n" + path),
  );

  function close() {
    if (!saving()) p.close();
  }

  function move(delta: number) {
    const index = step(active(), matches().length, delta);
    active.set(index);
    if (index < 0 || !list) return;
    const y = index * rowHeight;
    if (y < top || y + rowHeight > top + listHeight()) {
      list.scrollToIndex({ index, viewPosition: y < top ? 0 : 1, animated: false });
    }
  }

  async function choose(path?: string) {
    if (!path || saving() || loading()) return;
    saving.set(true);
    error.set("");
    try {
      const ok = await p.app.setProjectLogoFromFile(p.project, path);
      if (!alive) return;
      if (ok) p.close();
      else error.set(p.app.error() || "无法保存项目图标。");
    } finally {
      if (alive) saving.set(false);
    }
  }

  async function browseExternal() {
    if (saving()) return;
    saving.set(true);
    error.set("");
    try {
      const result = await p.pickExternal();
      if (!alive) return;
      if (result === "saved") p.close();
      else if (result === "failed") error.set(p.app.error() || "无法保存项目图标。");
    } finally {
      if (alive) saving.set(false);
    }
  }

  menuKeys(() => true, move, { escape: close });
  keymap.bind("escape", close, { when: "always", overFocused: true });

  const externalLabel = platform.os === "macos" ? "在 Finder 中打开" : "选择本地文件…";
  const emptyText = () =>
    loading()
      ? (query().trim() ? "正在搜索项目图片…" : "正在索引项目图片…")
      : query().trim()
        ? "没有匹配的图片文件。"
        : "项目中未找到 PNG、JPEG、WebP、SVG 或 ICNS 图片。";

  return (
    <PickerDialog title="选择项目图标" height={p.height} close={close}>
      <View testID="project-logo-picker">
        <View class={pickerHeader}>
          <View class="flex-1">
            <Find
              id="logo-file-search"
              placeholder="搜索图片文件…"
              value={query()}
              set={(v) => {
                error.set("");
                top = 0;
                list?.scrollToOffset({ offset: 0, animated: false });
                query.set(v);
                active.set(ranked(files(), v, (path) => fileName(path) + "\n" + path).length ? 0 : -1);
                scheduleSearch(v);
              }}
              submit={() => void choose(matches()[active()])}
            />
          </View>
          <Action label="关闭图标选择" icon="close" disabled={saving()} onPress={close} />
        </View>
        <View class="px-3.5 pt-2.5 pb-1">
          <Label literal size={12} color={muted}>
            {p.project.name}
          </Label>
        </View>
        <If when={error()}>
          <View class="px-3.5 pb-1.5" testID="logo-picker-error">
            <Body color={tones().error}>{error()}</Body>
          </View>
        </If>
        <If
          when={matches().length > 0}
          else={
            <View style={{ height: 140 }} class="items-center justify-center px-4">
              <NoResults>{emptyText()}</NoResults>
            </View>
          }
        >
          <List
            testID="logo-file-list"
            ref={(node) => { list = node; }}
            each={matches()}
            keyExtractor={(path) => path}
            estimatedItemSize={rowHeight}
            style={{ height: Math.min(listHeight(), Math.max(rowHeight, matches().length * rowHeight) + 12) }}
            contentClass="p-1.5"
            onScroll={({ offset }) => { top = offset.y; }}
          >
            {(path, i) => (
              <LogoRow
                path={path()}
                active={active() === i()}
                cached={(key) => cache.get(key)}
                hasFailed={(key) => failed.has(key)}
                request={requestThumb}
                onHover={() => active.set(i())}
                onSelect={() => void choose(path())}
              />
            )}
          </List>
        </If>
        <If when={truncated()}>
          <View class="px-3.5 pb-2">
            <Label size={11.5} color={muted}>
              仅显示前 200 项结果，请输入更具体的关键词缩小范围，或从本地文件选择。
            </Label>
          </View>
        </If>
        <View class={pickerFooter + " h-10 justify-between"}>
          <View class="flex-row items-center gap-3">
            <KeyHint keys="↑ ↓" action="移动" />
            <KeyHint keys="Enter" action="选择图标" />
            <KeyHint keys="Esc" action="关闭" />
          </View>
          <Button
            testID="logo-pick-external"
            accessibilityLabel={externalLabel}
            disabled={saving()}
            class={row + " h-7 px-2 disabled:opacity-40"}
            onPress={() => void browseExternal()}
          >
            <Label size={12} color={tc("#D6D6D6")}>
              {externalLabel}
            </Label>
          </Button>
        </View>
      </View>
    </PickerDialog>
  );
}
