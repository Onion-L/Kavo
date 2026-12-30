import { cleanup, Clipboard, computed, Scroll, signal, Text, View } from "nsh";
import { Button, Checkbox, Dialog, DiffView } from "nsh/base";
import { Tooltip } from "../../ui";
import { Action, font, Icon, Label, muted, row, tones } from "../controls";
import type { Chat, Daily } from "../daily";
import { Body, field, LiteralInput, Pill } from "../overlays";
import { fontSizes } from "../themeBridge";
import { ChangeIcon, Counts, diffColors } from "./ChangeTree";
import { changeRows, patchCounts, type Change } from "./changeSet";

type Preview = Awaited<ReturnType<Daily["previewCommit"]>>;
type Confirmation = { preview: Preview; data: string; message: string };

function blocks(file?: Change) {
  if (!file || file.status !== "M" || file.patch.includes("\nold mode ")) return [];
  const [header, ...parts] = file.patch.split("\n@@ ");
  if (parts.length < 2) return [];
  return parts.map((part, index) => {
    const range = /^-\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(part);
    const start = Number(range?.[1]);
    const size = Number(range?.[2] ?? 1);
    const label = "L" + start + (size > 1 ? "–" + (start + size - 1) : "");
    const patch = header + "\n@@ " + part + (part.endsWith("\n") ? "" : "\n");
    return { index, label, patch, ...patchCounts(patch) };
  });
}

function Check(p: { id: string; label: string; checked: boolean; partial?: boolean; disabled: boolean; toggle: () => void }) {
  return (
    <Checkbox testID={p.id} checked={p.checked} indeterminate={p.partial} accessibilityLabel={p.label} disabled={p.disabled}
      class={row + " size-7 justify-center focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-40"} onChange={p.toggle}>
      <View class={"size-[15px] rounded border items-center justify-center " +
        (p.checked || p.partial ? "bg-selected border-focus" : "border-line-strong")}>
        <If when={p.partial}><View class="w-2 h-0.5 bg-ink" /></If>
        <If when={p.checked}><Icon name="check" size={11} /></If>
      </View>
    </Checkbox>
  );
}

function Patch(p: { text: string; raw: boolean }) {
  const colors = computed(diffColors);
  return (
    <If when={!p.raw && p.text.includes("\n@@ ") && !/^Binary files |^(?:old|new) mode |^rename (?:from|to) /m.test(p.text)}
      else={
        <Scroll class="flex-1 min-h-0">
          <View class="p-3" selectable>
            <Text style={{ fontFamily: font.mono, color: tones().ink, fontSize: fontSizes().code() }}>{p.text}</Text>
          </View>
        </Scroll>
      }>
      <DiffView testID="commit-diff" class="flex-1 min-h-0" patch={p.text} layout="unified"
        softWrap inline="word" fontFamily={font.code} fontSize={fontSizes().code()} lineHeight={21}
        styles={{
          lineNumberAdded: { color: colors().added }, lineNumberDeleted: { color: colors().removed },
          lineAdded: { backgroundColor: colors().addedBg }, lineDeleted: { backgroundColor: colors().removedBg },
          wordAdded: { backgroundColor: colors().addedWord }, wordDeleted: { backgroundColor: colors().removedWord },
        }} />
    </If>
  );
}

export function CommitDialog(p: { app: Daily; chat: Chat; close: () => void; refresh: () => void }) {
  const { app, chat } = p;
  const files = signal<Change[]>([]);
  const current = signal("");
  const block = signal<number>();
  const active = computed(() => files().find((f) => f.id === current()));
  const parts = computed(() => blocks(active()));
  const selected = signal(new Map<string, number[]>());
  const picks = computed(() => files().filter((f) => selected().has(f.id)));
  const count = computed(() => new Set(picks().map((f) => f.path)).size);
  const branch = signal("");
  const message = signal("");
  const raw = signal(false);
  const busy = signal(false);
  const error = signal("");
  const approval = signal<Confirmation>();
  const summary = () => {
    const preview = approval()?.preview;
    if (!preview) return active()?.path ?? chat.project.path;
    const files = preview.files.length === 1 ? preview.files[0] : preview.files.length + " 个文件";
    return (preview.head.slice(0, 8) || "首次提交") + " → " + files + " · " + preview.repository;
  };
  const receipt = chat.commitResult;
  const copied = signal(false);
  const invalid = () => !count() || !message().trim() || new TextEncoder().encode(message()).length > 16384;
  const source = computed(() => {
    const index = block();
    return approval()?.preview.patch ?? (index === undefined ? active()?.patch : parts()[index]?.patch) ?? "";
  });
  let closed = false;
  cleanup(() => { closed = true; });

  async function perform(action: () => Promise<void>) {
    if (busy() || closed) return;
    error.set("");
    busy.set(true);
    try {
      await action();
    } catch (e) {
      if (!closed) error.set(e instanceof Error ? e.message : String(e));
    } finally {
      if (!closed) busy.set(false);
    }
  }

  function load() {
    void perform(async () => {
      selected.set(new Map());
      block.set(undefined);
      files.set([]);
      const list = await app.changes(chat);
      if (closed) return;
      branch.set(list.branch);
      const rows = changeRows(list, "");
      files.set(rows);
      current.set(rows.find((f) => f.patch)?.id ?? rows[0]?.id ?? "");
    });
  }
  if (!receipt()) load();

  function show(file: Change, index?: number) {
    current.set(file.id);
    block.set(index);
    if (file.patch || file.status === "U") return;
    void perform(async () => {
      const patch = await app.patch(chat, file.path, file.staged, false);
      if (!patch) throw new Error("无法读取补丁，请刷新后重新检查。");
      if (!closed) files.update((rows) => rows.map((f) => f.id === file.id ? { ...file, patch, counts: patchCounts(patch) } : f));
    });
  }
  function toggle(file: Change, index?: number) {
    if (busy() || !file.patch || file.status === "U" || approval()) return;
    const next = new Map(selected());
    const value = next.get(file.id);
    if (index === undefined) {
      if (value && !value.length) next.delete(file.id);
      else next.set(file.id, []);
    } else {
      const all = parts().map((part) => part.index);
      const chosen = new Set(value && !value.length ? all : value);
      if (chosen.has(index)) chosen.delete(index);
      else chosen.add(index);
      if (!chosen.size) next.delete(file.id);
      else next.set(file.id, chosen.size === all.length ? [] : all.filter((i) => chosen.has(i)));
    }
    selected.set(next);
    show(file, index);
  }
  function preview() {
    if (invalid() || approval()) return;
    const data = JSON.stringify(picks().map(({ path, staged, patch, id }) => ({ path, staged, patch, hunks: selected().get(id) })));
    const text = message().trim();
    void perform(async () => {
      const result = await app.previewCommit(chat, data, text);
      if (!closed) approval.set({ preview: result, data, message: text });
    });
  }
  function submit() {
    const value = approval();
    if (!value || receipt()) return;
    void perform(async () => {
      try {
        await app.commitSelected(chat, value.data, value.message, value.preview);
      } finally {
        if (!closed) approval.set(undefined);
      }
      if (!closed) p.refresh();
    });
  }
  function close() {
    if (busy()) return;
    receipt.set(undefined);
    p.close();
  }
  function fileList() {
    return (
      <Scroll class="w-[32%] min-w-[176px] max-w-[300px] border-r border-line">
        <View class="py-1 px-1.5">
          <Each of={files()} key={(f) => f.id}>
            {(item) => {
              const file = () => item();
              const checked = () => selected().get(file().id);
              const focused = () => current() === file().id;
              const disabled = () => busy() || !file().patch || file().status === "U";
              return (
                <>
                  <View class={"flex-row items-center rounded-lg " + (focused() ? "bg-hover" : "")}>
                    <Check id={"commit-pick-" + file().id} label={"选择 " + file().label + " " + file().path}
                      checked={checked()?.length === 0} partial={!!checked()?.length} disabled={disabled()} toggle={() => toggle(file())} />
                    <Button class={row + " flex-1 min-w-0 py-1.5 pr-2 gap-1.5"} disabled={busy()}
                      testID={"commit-file-" + file().id} onPress={() => show(file())} tooltip={<Tooltip>{file().path}</Tooltip>}>
                      <ChangeIcon file={file()} active={focused()} />
                      <View class="flex-1 min-w-0">
                        <Label literal middle size={12.5} weight={500}>{file().name}</Label>
                        <Label literal middle size={11} color={muted}>{file().label + (file().dir ? " · " + file().dir : "")}</Label>
                      </View>
                      <If when={!file().patch}><Icon name="right" size={12} /></If>
                    </Button>
                  </View>
                  <If when={focused() && parts().length}>
                    <View class="pl-4 py-1">
                      <Each of={parts()} key="index">
                        {(part) => (
                          <View class={"flex-row items-center rounded-md " + (block() === part().index ? "bg-hover" : "")}>
                            <Check id={"commit-hunk-" + part().index} label={"选择差异块 " + part().label}
                              checked={checked()?.length === 0 || !!checked()?.includes(part().index)}
                              disabled={disabled()} toggle={() => toggle(file(), part().index)} />
                            <Button class={row + " flex-1 pr-2 h-7 gap-1"} onPress={() => show(file(), part().index)}>
                              <Label literal flex size={12}>{part().label}</Label>
                              <Counts added={part().added} deleted={part().deleted} />
                            </Button>
                          </View>
                        )}
                      </Each>
                    </View>
                  </If>
                </>
              );
            }}
          </Each>
          <If when={!files().length && !busy()}><View class="p-3"><Body>没有可提交的变更</Body></View></If>
        </View>
      </Scroll>
    );
  }

  return (
    <Dialog open accessibilityLabel="提交变更" closeOnEscape={!busy()} closeOnBackdropPress={!busy() && !message()}
      onOpenChange={({ open }) => { if (!open) close(); }} backdropClass="bg-black/50"
      class={"m-auto max-w-[94%] max-h-[90%] bg-elevated rounded-[16px] border border-line-strong shadow-xl overflow-hidden " +
        (receipt() ? "w-[470px]" : "w-[920px] h-[650px]")}>
      <View class="h-12 border-b border-line flex-row items-center gap-2 pl-4 pr-2">
        <Label weight={600} size={14}>{receipt() ? "提交结果" : approval() ? "确认本次提交" : "选择提交内容"}</Label>
        <Icon name="branch" size={14} />
        <Label literal middle flex color={muted} size={12}>{approval()?.preview.branch ?? branch()}</Label>
        <If when={!receipt() && !approval()}>
          <Action label="刷新并清空选择" id="commit-refresh" icon="refresh" disabled={busy()} onPress={load} />
        </If>
        <Action label="关闭提交窗口" icon="close" disabled={busy()} onPress={close} />
      </View>
      <If when={receipt()}>
        {(result) => (
          <View class="gap-3 p-4" testID="commit-result">
            <If when={result().commit}>
              <View class="flex-row gap-2 items-center" selectable>
                <Icon name="circleCheck" color={result().warning ? tones().waiting : tones().added} size={16} />
                <Label weight={500}>{result().warning ? "当前提交" : "已提交到本地"}</Label>
                <Label literal flex middle>{result().commit}</Label>
                <Action icon={copied() ? "check" : "copy"} label="复制提交号" onPress={() => {
                  void Clipboard.writeText(result().commit).then(() => copied.set(true)).catch(() => {});
                }} />
              </View>
            </If>
            <If when={result().warning}><Body color={tones().waiting}>{result().warning}</Body></If>
            <View class="flex-row justify-end"><Pill primary id="commit-done" label="完成" onPress={close} /></View>
          </View>
        )}
      </If>
      <If when={!receipt()}>
        <View class="flex-1 min-h-0 flex-row">
          <If when={!approval()}>{fileList()}</If>
          <View class="flex-1 min-w-0 min-h-0">
            <View class="flex-row items-center h-9 border-b border-line gap-2 pl-3 pr-2">
              <View class="flex-1 min-w-0" tooltip={<Tooltip>{summary()}</Tooltip>}>
                <Label literal middle color={muted} size={12}>{summary()}</Label>
              </View>
              <If when={!!source()}>
                <Button class={row + " h-6 px-2"} testID="commit-raw" onPress={() => raw.update((v) => !v)}>
                  <Label size={12}>{raw() ? "差异视图" : "原始补丁"}</Label>
                </Button>
              </If>
            </View>
            <If when={source()} else={
              <View class="p-4"><Body>{busy() ? "正在读取变更…" : active() ? "点击文件名加载补丁" : "选择文件查看差异"}</Body></View>
            }>
              <Patch text={source()} raw={raw()} />
            </If>
          </View>
        </View>
        <View class="border-t border-line px-4 py-3 gap-2">
          <If when={approval()} else={
            <LiteralInput multiline submitBehavior="newline" class={field + " py-2 border border-line"} style={{ height: 58 }}
              testID="commit-message" accessibilityLabel="提交说明"
              placeholder="填写提交说明" value={message()} readonly={busy()} onChange={(e) => message.set(e.value)} />
          }>
            {(value) => (
              <Scroll class="max-h-[68px]"><View selectable><Body color={tones().ink} size={13}>{value().message}</Body></View></Scroll>
            )}
          </If>
          <If when={error()}>
            <Scroll class="max-h-[68px]"><View selectable testID="commit-error"><Body color={tones().error}>{error()}</Body></View></Scroll>
          </If>
          <If when={new TextEncoder().encode(message()).length > 16384}><Body color={tones().error}>提交说明不能超过 16 KiB。</Body></If>
          <View class="flex-row gap-2 items-center">
            <Label flex color={muted} size={12}>{approval() ? "仅提交到本地，将运行仓库配置的 Git 钩子。" :
              "已选 " + count() + " 个文件 · 未选内容保留原状"}</Label>
            <If when={approval()} else={
              <Pill id="commit-preview" primary label={busy() ? "读取中…" : "预览提交"} disabled={busy() || invalid()} onPress={preview} />
            }>
              <Pill id="commit-back" label="返回修改" disabled={busy()} onPress={() => approval.set(undefined)} />
              <Pill id="commit-confirm" primary label={busy() ? "提交中…" : "确认提交"} disabled={busy()} onPress={submit} />
            </If>
          </View>
        </View>
      </If>
    </Dialog>
  );
}
