import { keymap, signal, View } from "nsh";
import { Dialog, Input } from "nsh/base";
import { font, foreground, Label, muted, tones } from "../controls";
import type { Chat } from "../daily";
import { contextLimit, handoffOptions, harnessLabel } from "../handoff";
import { Pill } from "../overlays";
import { displayText } from "../themeBridge";

export function HandoffEditor(p: { chat: Chat; close: () => void }) {
  const staged = p.chat.handoff()!;
  const value = signal(staged.context);
  const options = handoffOptions(p.chat.log, staged.target, true, p.chat.project.path)
    .sort((a, b) => b.turn - a.turn);
  const groups = [
    { key: "all", name: "全部", entries: options },
    { key: "request", name: "要求", entries: options.filter((e) => e.kind === "request" || e.kind === "comment") },
    { key: "evidence", name: "回执", entries: options.filter((e) => e.kind === "evidence") },
    { key: "reply", name: "回复", entries: options.filter((e) => e.kind === "reply" || e.kind === "partial") },
    { key: "source", name: "原文与路径", entries: options.filter((e) => e.kind === "source") },
  ].filter((group) => group.entries.length > 0);
  const entries = signal(options);
  const page = signal(0);
  const pageSize = 4;
  const pin = (text: string) => "固定要求 · " + text;
  const contains = (text: string) => ("\n\n" + value() + "\n\n").includes("\n\n" + text + "\n\n");
  const included = (text: string) => contains(text) || contains(pin(text));
  function change(text: string, fixed = false) {
    // Edit only an exact, unmodified block. Never regenerate a hand-edited transfer.
    const block = contains(pin(text)) ? pin(text) : text;
    const rest = ("\n\n" + value() + "\n\n")
      .replace("\n\n" + block + "\n\n", "\n\n").replace(/^\n\n|\n\n$/g, "");
    if (fixed) value.set([pin(text), rest].filter(Boolean).join("\n\n"));
    else value.set(included(text) ? rest : [value(), text].filter(Boolean).join("\n\n"));
  }
  keymap.bind("escape", p.close, { when: "always", overFocused: true });
  return (
    <Dialog
      open
      accessibilityLabel="交接内容"
      onOpenChange={(e) => { if (!e.open) p.close(); }}
      backdropClass="bg-black/60"
      class="m-auto w-[570px] max-w-[92%] p-4 gap-3 rounded-2xl bg-elevated border border-line-strong"
    >
      <Label size={15} weight={500}>{"随下条消息发给 " + harnessLabel(staged.target)}</Label>
      <Input
        multiline
        autoFocus
        testID="handoff-context"
        accessibilityLabel="交接内容"
        placeholder="留空则不附带历史摘录"
        class="rounded-lg bg-surface p-3 h-[140px]"
        style={{ fontFamily: font.regular, fontSize: 14, lineHeight: 22, color: foreground("#EEEEEE") }}
        value={value()}
        onChange={(e) => value.set(e.value)}
      />
      <If when={options.length > 0}>
        <View class="gap-1">
          <View class="flex-row gap-1 items-center">
            <Each of={groups} key={(group) => group.key}>
              {(group) => (
                <Pill id={"handoff-filter-" + group().key} label={group().name + " " + group().entries.length}
                  primary={entries() === group().entries} onPress={() => {
                    page.set(0);
                    entries.set(group().entries);
                  }} />
              )}
            </Each>
          </View>
          <View class="flex-row gap-1 items-center h-[30px]">
            <Label flex size={12} color={muted}>只发送上框摘录 · 未完成回复、原文和路径需手动加入</Label>
            <If when={entries().length > pageSize}>
              <Pill label="较新" disabled={!page()} onPress={() => page.update((v) => v - 1)} />
              <Label size={12}>{(page() + 1) + "/" + Math.ceil(entries().length / pageSize)}</Label>
              <Pill label="较早" disabled={(page() + 1) * pageSize >= entries().length} onPress={() => page.update((v) => v + 1)} />
            </If>
          </View>
          <Each of={entries().slice(page() * pageSize, (page() + 1) * pageSize)} key={(entry) => entry.id}>
            {(entry) => (
              <View class="flex-row gap-1 items-center">
                <Label literal flex size={12.5}>{(entry().kind === "retry" ? "上次交接 · " : "") +
                  displayText(entry().text.replace(/\s+/g, " "))}</Label>
                <If when={entry().kind === "request" || entry().kind === "comment"}>
                  <Pill label={contains(pin(entry().text)) ? "已固定" : "固定"} id={"pin-" + entry().id}
                    disabled={contains(pin(entry().text))} onPress={() => change(entry().text, true)} />
                </If>
                <Pill id={"excerpt-" + entry().id} label={included(entry().text) ? "移除" : "加入"}
                  onPress={() => change(entry().text)} />
              </View>
            )}
          </Each>
        </View>
      </If>
      <View class="flex-row gap-2 items-center">
        <Pill label="清空" onPress={() => value.set("")} />
        <View class="flex-1" />
        <Label size={12} color={muted}>{value().length + " / " + contextLimit}</Label>
        <If when={value().length > contextLimit}>
          <Label size={12} color={tones().error}>请缩短至 16000 字以内</Label>
        </If>
        <Pill label="Cancel" onPress={p.close} />
        <Pill label="完成" primary id="handoff-save" disabled={value().length > contextLimit} onPress={() => {
          if (p.chat.handoff() === staged && !p.chat.busy()) p.chat.handoff.set({ ...staged, context: value() });
          p.close();
        }} />
      </View>
    </Dialog>
  );
}
