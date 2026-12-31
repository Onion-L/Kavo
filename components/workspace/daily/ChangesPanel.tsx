import { cleanup, Clipboard, computed, effect, type JSX, Scroll, signal, Storage, untracked, View } from "nsh";
import { Button, Dialog } from "nsh/base";
import { currentWindow } from "nsh/desktop";
import { Tooltip } from "../../ui";
import { Action, Choices, Icon, Label, muted, row, tones, type Choice } from "../controls";
import type { Chat, Daily } from "../daily";
import { Body, Find, Pill } from "../overlays";
import { ChangeIcon, ChangeTree, Counts } from "./ChangeTree";
import { CommitDialog } from "./CommitDialog";
import { changeRows, combine, patchCounts, refName, workspaceHint, type Change } from "./changeSet";
import { DiffReview } from "./DiffReview";
import type { Finder } from "./FindBar";
import { Resize } from "./Resize";

function message(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}

function version(file: Change) {
  const index = /^index (.+)$/m.exec(file.patch)?.[1];
  return file.patch ? JSON.stringify([file.original, file.status, index, file.patch.length]) : "";
}

export function ChangesPanel(p: {
  finder?: Finder;
  app: Daily;
  chat: Chat;
  width: number;
  revision: number;
  requested?: { path: string; workspace?: boolean };
  onBranch: (name: string) => void;
  header: (extra: () => JSX.Element) => JSX.Element;
  turns: () => void;
}) {
  const { app, chat } = p;
  const submitting = signal(false);
  const branch = signal("");
  const target = signal("");
  const workspace = () => target() === "workspace";
  const commit = () => !!target() && !workspace() && !target().startsWith("refs/");
  const totals = signal<{ base: string; added: number; deleted: number }>();
  const stage = signal<"all" | "work" | "index">("all");
  function scope() {
    if (workspace()) return "工作区总览";
    if (target()) return commit() ? target().slice(0, 8) : refName(target());
    return stage() === "index" ? "已暂存" : stage() === "work" ? "未暂存" : "Git 变更";
  }
  function range() {
    if (workspace()) {
      const base = totals()?.base;
      return base ? base + " → " + branch() + "（含未提交）" : branch() + " · 未提交净变更";
    }
    if (commit()) return "提交 " + scope();
    return target() ? scope() + " → " + branch() : branch();
  }
  const rows = signal<Change[]>([]);
  const active = signal("");
  const navigate = signal<{ id: string }>();
  const query = signal("");
  const unread = signal(false);
  const loading = signal(false);
  const error = signal("");
  const focus = signal<Change>();
  const pins = signal<string[]>([]);
  const patch = signal<string>();
  const full = signal(false);
  const detailError = signal("");
  const hidden = signal(false);
  const treeWidth = signal(234);
  const dual = () => p.width >= 520;
  const maxTree = () => Math.min(360, p.width - 334);
  const treeSize = () => Math.min(maxTree(), treeWidth());
  const storage = "kavo.review.seen." + chat.project.identity;
  const marks = signal(new Map<string, string>());
  const markKey = (f: Change) => JSON.stringify(workspace() ? [target(), totals()?.base, branch(), f.revision, f.id] : [target() || branch(), f.id]);
  const seen = (f: Change) => !!f.patch && marks().get(markKey(f)) === version(f);
  let disposed = false;
  let generation = 0, detail = 0;
  cleanup(() => { disposed = true; generation++; detail++; });
  void Storage.getItem(storage).then((value) => {
    if (value && !disposed) marks.set(new Map([...JSON.parse(value), ...marks()]));
  }).catch(() => {});
  const scoped = computed(() => rows().filter((f) => stage() === "all" || f.staged === (stage() === "index")));
  const filtered = computed(() => {
    const text = query().trim().toLowerCase();
    return scoped().filter((f) => (!unread() || !seen(f)) && (!text || f.path.toLowerCase().includes(text)));
  });
  const counts = computed(() => scoped().reduce((acc, f) => ({
    added: acc.added + f.counts.added, deleted: acc.deleted + f.counts.deleted, partial: acc.partial || !f.patch,
  }), { added: 0, deleted: 0, partial: false }));
  const collection = computed(() => combine(filtered()));
  const current = computed(() => {
    const focused = focus();
    if (focused) return focused;
    const files = collection().files;
    const id = active();
    return files.find((f) => f.id === id) ?? files[0];
  });
  const selected = () => focus()?.id ?? (dual() ? current()?.id : active()) ?? "";
  const showTree = () => dual() ? !hidden() || !current() : !focus();
  const index = computed(() => {
    const id = selected();
    return filtered().findIndex((f) => f.id === id);
  });
  const count = computed(() => new Set(scoped().map((f) => f.path)).size);

  function back() {
    detail++;
    focus.set(undefined);
    patch.set(undefined);
    detailError.set("");
    full.set(false);
    navigate.set({ id: active() });
  }

  async function single(f: Change, expand = false) {
    const id = ++detail;
    if (focus()?.id !== f.id) patch.set(undefined);
    focus.set(f);
    active.set(f.id);
    full.set(expand);
    detailError.set("");
    try {
      const result = target() ? await app.comparison(chat, target(), f.path, f.original, expand) : undefined;
      if (result && result.revision !== f.revision) throw new Error("比较基准已变化，请刷新变更列表。");
      const text = result ? changeRows(result, target()).find((row) => row.id === f.id)?.patch
        : await app.patch(chat, f.path, f.staged, expand);
      if (id !== detail || disposed) return;
      if (text === undefined) throw new Error("文件状态已变化，请刷新列表。");
      patch.set(text);
      if (!expand && f.patch !== text) {
        const updated = { ...f, patch: text, counts: patchCounts(text) };
        rows.update((list) => list.map((item) => item.id === f.id ? updated : item));
        focus.set(updated);
      }
    } catch (e) {
      if (id !== detail || disposed) return;
      patch.set(undefined);
      detailError.set(message(e));
    }
  }

  function pin(f: Change) {
    if (!pins().includes(f.id)) pins.update((ids) => [f.id, ...ids]);
    query.set("");
    unread.set(false);
    void single(f);
  }
  function open(f: Change) {
    if (!dual() || !collection().files.some((item) => item.id === f.id)) {
      void single(f);
      return;
    }
    if (focus()) back();
    active.set(f.id);
    navigate.set({ id: f.id });
  }
  function step(offset: number) {
    const next = filtered()[index() + offset];
    if (next) open(next);
  }
  function nextUnread() {
    const list = filtered();
    const start = index() + 1;
    const next = [...list.slice(start), ...list.slice(0, start)].find((f) => !seen(f));
    if (next) open(next);
  }
  function mark(f: Change) {
    if (!f.patch) return;
    const next = new Map(marks());
    const key = markKey(f);
    if (seen(f)) next.delete(key);
    else next.set(key, version(f));
    const recent = [...next].slice(-2000);
    marks.set(new Map(recent));
    void Storage.setItem(storage, JSON.stringify(recent)).catch(() => {});
    if (unread() && selected() === f.id) back();
  }
  async function load(path?: string) {
    const id = ++generation;
    const saved = focus();
    detail++;
    loading.set(true);
    error.set("");
    try {
      const result = target() ? await app.comparison(chat, target()) : await app.changes(chat);
      if (generation !== id) return;
      if (result.branch) {
        branch.set(result.branch);
        p.onBranch(result.branch);
      }
      if (workspace() && result.added != null && result.removed != null) {
        const { branch, base, added, removed } = result;
        totals.set({ base, added, deleted: removed });
        chat.workspaceInfo.update((info) => info && { ...info, branch, base, added, removed });
      } else totals.set(undefined);
      const list = changeRows(result, target());
      rows.set(list);
      pins.update((ids) => ids.filter((key) => list.some((f) => f.id === key)));
      const requested = path ? list.find((item) => item.path === path) : undefined;
      if (requested) open(requested);
      else if (saved && focus() === saved) {
        const next = list.find((item) => item.id === saved.id);
        if (next) void single(next, full());
        else back();
      }
    } catch (e) {
      if (generation !== id) return;
      rows.set([]);
      totals.set(undefined);
      back();
      if (!target()) p.onBranch("");
      error.set(message(e));
    } finally {
      if (generation === id) loading.set(false);
    }
  }
  function choose(value: string, mode: ReturnType<typeof stage> = "all", request?: { path: string }) {
    back();
    active.set("");
    pins.set([]);
    hidden.set(false);
    stage.set(mode);
    query.set("");
    unread.set(false);
    if (value === target() && !request) return;
    rows.set([]);
    totals.set(undefined);
    target.set(value);
    void load(request?.path);
  }
  effect(() => {
    const request = p.requested;
    untracked(() => {
      if (request) choose(request.workspace ? "workspace" : "", "all", request);
      else void load();
    });
  });
  function refreshWorkspace() {
    if (workspace() && app.right() && app.chat() === chat) void load();
  }
  cleanup(currentWindow().on("focusChange", ({ focused }) => { if (focused) refreshWorkspace(); }));
  let busy = chat.busy();
  effect(() => {
    const next = chat.busy();
    if (busy && !next) untracked(refreshWorkspace);
    busy = next;
  });
  let revision = p.revision;
  effect(() => {
    if (revision === p.revision) return;
    revision = p.revision;
    untracked(() => void load());
  });

  const picker = signal<"分支对比" | "单次提交" | "打开文件标签页">();
  const options = signal<string[]>([]);
  const search = signal("");
  const note = signal("");
  async function pick(type: ReturnType<typeof picker>) {
    picker.set(type);
    search.set("");
    if (type === "打开文件标签页") {
      options.set(scoped().map((f) => f.id));
      note.set("没有匹配的文件");
      return;
    }
    options.set([]);
    note.set("读取 Git 记录…");
    try {
      const list = await app.reviewTargets(chat);
      if (disposed || picker() !== type) return;
      options.set(list.filter((s) => type === "分支对比" ? s.startsWith("refs/") && refName(s) !== branch() : !s.startsWith("refs/")));
      note.set(options().length ? "没有匹配项" : "没有可比较的记录");
    } catch (e) {
      if (!disposed && picker() === type) note.set(message(e));
    }
  }
  const byId = computed(() => new Map(scoped().map((f) => [f.id, f])));
  const matches = computed(() => options().filter((s) => s.toLowerCase().includes(search().trim().toLowerCase())));
  const choices = (): Choice[] => [
    { title: "Git 变更", icon: "diff", selected: !target() && stage() === "all", run: () => choose("") },
    { title: "工作区总览", icon: "branch", selected: workspace(), run: () => choose("workspace") },
    { title: "未暂存与未跟踪", selected: stage() === "work", run: () => choose("", "work") },
    { title: "已暂存", selected: stage() === "index", run: () => choose("", "index") },
    { title: "逐轮差异", icon: "chat", run: p.turns },
    { title: "分支对比", icon: "branch", selected: target().startsWith("refs/"), run: () => void pick("分支对比") },
    { title: "单次提交", icon: "clock", selected: commit(), run: () => void pick("单次提交") },
    { title: "仅显示未阅文件", icon: "eye", selected: unread(), run: () => { back(); unread.update((v) => !v); } },
  ];
  function toggleTree() {
    return <Action label={hidden() ? "显示文件树" : "隐藏文件树"} icon="tree" selected={!hidden()}
      onPress={() => hidden.update((v) => !v)} />;
  }
  function arrows() {
    return (
      <>
        <Action label="上一个文件" icon="back" disabled={index() <= 0} onPress={() => step(-1)} />
        <Action label="下一个文件" icon="forward" disabled={index() + 1 >= filtered().length} onPress={() => step(1)} />
      </>
    );
  }
  function readControl(f: Change) {
    return (
      <Action id={"seen-" + f.id} label={seen(f) ? "取消已阅" : "标为已阅"} size={22} disabled={!f.patch}
        onPress={() => mark(f)}>
        <If when={seen(f)} else={<View class="size-[11px] border border-muted-fg rounded-full" />}>
          <Icon name="circleCheck" size={14} color={tones().added} />
        </If>
      </Action>
    );
  }
  function toolbar() {
    return (
      <>
        <If when={hidden()}>{toggleTree()}</If>
        {arrows()}
        <View class="flex-1" />
        <Choices label="文件操作" end class="gap-1 px-2 h-7 border border-line" options={[
          { title: "在新标签页中打开", icon: "plus", run: () => pin(current()) },
          { title: "复制文件路径", icon: "copy", run: () => void Clipboard.writeText(current().path) },
          { title: seen(current()) ? "取消已阅" : "标为已阅", icon: "check", run: () => mark(current()) },
          { title: "下一个未阅文件", icon: "forward", run: nextUnread },
        ]}>
          <ChangeIcon file={current()} active />
          <Icon name="down" size={12} />
        </Choices>
      </>
    );
  }
  function header(f: Change, collapsed: boolean, toggle: () => void) {
    return (
      <View class="flex-row items-center gap-[6px] px-2 h-6 border-y border-line" testID={"diff-header-" + f.id}
        tooltip={<Tooltip delay={700}>{f.original ? f.original + " → " + f.path : f.path + " · " + f.label}</Tooltip>}>
        <Action id={"fold-" + f.id} label={collapsed ? "展开文件" : "折叠文件"} icon={collapsed ? "right" : "down"}
          size={18} glyphSize={12} onPress={toggle} />
        <Label size={11} weight={600} color={f.status === "D" ? tones().removed : f.status === "A" ? tones().added : tones().running}>
          {f.status}
        </Label>
        <ChangeIcon file={f} active />
        <View style={{ maxWidth: "47%" }}><Label literal middle size={12.5} weight={600}>{f.name}</Label></View>
        <Label literal flex middle size={12} color={muted}>{f.dir}</Label>
        <If when={f.staged}><Label size={11} color={muted}>已暂存</Label></If>
        {readControl(f)}
        <Counts added={f.counts.added} deleted={f.counts.deleted} />
      </View>
    );
  }

  function tabs() {
    return (
      <View class="flex-1 min-w-0 flex-row items-center gap-1">
        <If when={p.width >= 384 && count()}>
          <View class="h-4 w-px bg-line mx-1" />
          <Scroll horizontal class="flex-1 min-w-0 h-7">
            <View class="flex-row items-center gap-1">
              <Button class={row + " h-7 px-2 gap-1"} selected={!focus()} selectedStyle={{ backgroundColor: tones().inlineBg }}
                accessibilityLabel="全部变更" onPress={back}>
                <Icon name="diff" size={13} />
                <Label size={12} color={focus() ? muted : tones().ink}>{count() + " 个文件已更改"}</Label>
              </Button>
              <Each of={pins()} key="index">
                {(id) => (
                  <If when={byId().get(id())}>
                    {(f) => (
                      <View class="h-7 flex-row items-center rounded-md pr-1"
                        style={{ backgroundColor: focus()?.id === id() ? tones().inlineBg : undefined }}>
                        <Button class={row + " h-7 pl-2 pr-1 gap-1"} testID={"pin-" + id()} onPress={() => pin(f())}
                          tooltip={<Tooltip>{f().path + " · " + f().label}</Tooltip>}>
                          <ChangeIcon file={f()} active={focus()?.id === id()} />
                          <View style={{ maxWidth: 125 }}>
                            <Label literal middle size={12}>{f().name}</Label>
                          </View>
                        </Button>
                        <Action label={"关闭 " + f().name} icon="close" size={18} glyphSize={12}
                          onPress={() => {
                            const remove = id();
                            if (focus()?.id === remove) back();
                            pins.update((ids) => ids.filter((key) => key !== remove));
                          }} />
                      </View>
                    )}
                  </If>
                )}
              </Each>
            </View>
          </Scroll>
          <Action label="打开文件标签页" icon="plus" onPress={() => void pick("打开文件标签页")} />
        </If>
        <If when={!target() || workspace()}>
          <Button testID="changes-commit" accessibilityLabel="提交变更" class={row + " h-7 gap-1 px-2 bg-hover disabled:opacity-40"}
            disabled={app.managing()} onPress={() => submitting.set(true)}>
            <Icon name="check" size={14} />
            <If when={p.width >= 330}><Label size={12}>提交</Label></If>
          </Button>
        </If>
      </View>
    );
  }
  return (
    <>
      {p.header(tabs)}
      <If when={submitting() || chat.commitResult()}>
        <CommitDialog app={app} chat={chat} close={() => submitting.set(false)} refresh={() => void load()} />
      </If>
      <View class="flex-1 min-h-0 flex-row">
        <If when={showTree()}>
          <View class="min-h-0" style={{ width: dual() && current() ? treeSize() : "100%" }}>
            <View class="flex-row items-center h-10 gap-1 pl-2 pr-3">
              <If when={dual() && current()}>{toggleTree()}</If>
              <View class="flex-1 min-w-0">
                <Choices label="审查范围" class="h-7 px-1 gap-1" options={choices()} hint={workspace() ? workspaceHint(totals()?.base) : undefined}>
                  <View style={{ flexShrink: 1 }}><Label literal middle size={12.5} weight={600}>{scope()}</Label></View>
                  <Icon name="down" size={11} />
                </Choices>
              </View>
              <If when={!loading() && !error() && scoped().length}>
                <Counts added={totals()?.added ?? counts().added} deleted={totals()?.deleted ?? counts().deleted} />
              </If>
            </View>
            <Find id="change-filter" placeholder="筛选文件" value={query()} set={query.set} focus={false}
              submit={() => { const f = filtered()[0]; if (f) open(f); }} />
            <If when={error()}>
              <View class="p-3"><Body color={tones().error}>{error()}</Body></View>
            </If>
            <If when={!error()}>
              <ChangeTree rows={filtered()} active={selected()} open={open} seen={seen}
                empty={loading() ? "Loading…" : query() ? "没有匹配的文件" : unread() ? "没有未阅文件"
                  : target() || stage() !== "all" ? "此范围没有变更" : "No uncommitted changes"} />
            </If>
            <If when={counts().partial}>
              <View class="px-3 py-1"><Body>{totals() ? "部分文件按需加载，行数为工作区统计" : "部分文件按需加载，行数仅统计已加载的差异"}</Body></View>
            </If>
            <View class="border-t border-line flex-row items-center h-9 pl-3 pr-1 gap-1">
              <Icon name={commit() ? "clock" : "branch"} size={13} />
              <Label literal flex middle color={muted} size={11.5}>{range()}</Label>
              <Label color={muted} size={11}>{scoped().filter(seen).length + "/" + scoped().length}</Label>
              <Action label="仅显示未阅文件" icon="filter" size={24} pressed={unread()} onPress={() => { back(); unread.update((v) => !v); }} />
            </View>
            <If when={dual() && current()}>
              <Resize id="resize-change-tree" value={treeWidth} size={treeSize()} edge="right" min={180} max={maxTree()} />
            </If>
          </View>
          <If when={dual() && current()}><View class="w-px bg-line" /></If>
        </If>
        <If when={focus()}>
          {(file) => (
            <View class="flex-1 min-w-0 min-h-0">
              <View class="flex-row items-center gap-1 px-2 h-10 border-b border-line">
                <Action label="Back" icon="back" onPress={back} />
                <ChangeIcon file={file()} active />
                <View class="flex-1" tooltip={<Tooltip>{file().original ? file().original + " → " + file().path : file().path}</Tooltip>}>
                  <Label literal middle size={12.5}>{file().path}</Label>
                </View>
                {readControl(file())}
                {arrows()}
              </View>
              <If when={patch() !== undefined}>
                <DiffReview chat={chat} markers={app.device.values().diffMarkers} wrap={app.device.values().wordWrap}
                  finder={p.finder} patch={patch() ?? ""} path={file().path} staged={file().staged} stage={file().label}
                  source={file().source} revision={file().revision} full={full()} context={() => void single(file(), !full())} />
              </If>
              <If when={patch() === undefined}>
                <View class="p-3 gap-2">
                  <Body color={detailError() ? tones().error : muted}>{detailError() || "Loading…"}</Body>
                  <If when={full() && detailError()}>
                    <Pill label="仅查看变更附近" onPress={() => void single(file())} />
                  </If>
                </View>
              </If>
            </View>
          )}
        </If>
        <If when={dual() && !focus() && current()}>
          <View class="flex-1 min-h-0 min-w-0">
            <DiffReview chat={chat} markers={app.device.values().diffMarkers} wrap={app.device.values().wordWrap}
              finder={p.finder} collection={collection()} navigate={navigate()} visible={active.set} header={header} toolbar={toolbar}
              patch={current().patch} path={current().path} stage={current().label} staged={current().staged}
              full={false} context={() => void single(current(), true)} />
          </View>
        </If>
        <If when={picker()}>
          <Dialog open accessibilityLabel="选择审查范围" class="w-[410px] h-[410px] m-auto bg-canvas rounded-xl p-3 border border-line"
            backdropClass="bg-black/40" onOpenChange={(e) => { if (!e.open) picker.set(undefined); }}>
            <View class="flex-row items-center pl-2">
              <Label flex weight={600}>{picker() === "分支对比" ? "从共同祖先对比到 " + branch() : picker() === "单次提交" ? "单次提交 · 最近 60 条" : picker()}</Label>
              <Action label="关闭选择" icon="close" onPress={() => picker.set(undefined)} />
            </View>
            <Find id="review-target-filter" placeholder={picker() === "打开文件标签页" ? "筛选文件" : "搜索分支或提交"} value={search()} set={search.set} />
            <Scroll class="flex-1">
              <Each of={matches()} key="index">
                {(item) => {
                  if (picker() === "打开文件标签页") {
                    return (
                      <If when={byId().get(item())}>
                        {(file) => (
                          <Button class={row + " h-8 px-2 gap-2"} testID={"open-tab-" + item()}
                            onPress={() => { picker.set(undefined); pin(file()); }}>
                            <ChangeIcon file={file()} active={false} />
                            <Label literal middle flex>{file().path}</Label>
                            <Label literal size={11} color={muted}>{file().label}</Label>
                          </Button>
                        )}
                      </If>
                    );
                  }
                  const id = () => item().split(" ")[0];
                  const ref = () => id().startsWith("refs/");
                  return (
                    <Button class={row + " h-8 px-2 gap-2"} testID={"compare-" + id()}
                      accessibilityLabel={item()} onPress={() => { picker.set(undefined); choose(id()); }}>
                      <Icon name={ref() ? "branch" : "clock"} size={14} />
                      <If when={!ref()}><Label literal color={muted} size={12}>{id().slice(0, 8)}</Label></If>
                      <Label literal flex>{ref() ? refName(id()) : item().slice(id().length + 1)}</Label>
                    </Button>
                  );
                }}
              </Each>
              <If when={!matches().length}><View class="p-2"><Body>{note()}</Body></View></If>
            </Scroll>
          </Dialog>
        </If>
      </View>
    </>
  );
}
