import { batch, cleanup, computed, effect, keymap, linkedSignal, Overlay, Scroll, signal, untracked, View, type ViewRef } from "nsh";
import { Button } from "nsh/base";
import { Tooltip } from "../../ui";
import { Icon, Label, muted, row, tones } from "../controls";
import type { Chat, Daily } from "../daily";
import { menuCursor, ranked } from "../menu";
import { editedEnd } from "./mention";
import { composerMenuRoom } from "./layout";

type Entry = Awaited<ReturnType<Daily["prompts"]>>[number];
const builtins = [
  ["model", "选择提供商、模型和推理强度"],
  ["permissions", "查看或更改当前权限"],
  ["compact", "压缩当前线程的上下文"],
  ["review", "审查当前改动，按严重程度列出问题、文件位置和缺失的测试。"],
  ["plan", "先阅读相关代码，列出实施步骤、风险和验证方法，暂不修改文件。"],
  ["test", "检查相关测试，说明覆盖缺口并给出可复现的验证步骤。"],
].map(([name, description]): Entry => ({ name, description, key: "", skill: false }));

export function commands(app: Daily, chat: Chat, composing: () => boolean,
  focus: (caret?: number) => void, open: (name: "model" | "permissions") => void) {
  const token = signal<{ skill: boolean; query: string; args: string; prefix: string; suffix: string }>();
  const loading = signal(false), error = signal(""), catalog = signal<Entry[]>([]);
  const details = linkedSignal<Entry[]>(() => { void chat.nextHarness(); return []; });
  const skills = computed(() => chat.skills().map((ref) =>
    details().find((entry) => entry.key === ref.key && entry.name === ref.name) ??
      { ...ref, description: "", skill: true }));
  const rich = () => !!chat.skills().length;
  // Restore tooltip metadata only. A matching name alone cannot select a file.
  effect(() => {
    const harness = chat.nextHarness();
    if (!untracked(chat.skills).length) return;
    let current = true;
    void app.prompts(chat).then((entries) => {
      if (current && harness === chat.nextHarness()) details.set(entries);
    }).catch(() => {});
    return () => { current = false; };
  });
  const active = () => !!token() && !composing();
  const matches = computed(() => {
    const t = token();
    if (!t) return [];
    const local = catalog().filter((entry) => !t.skill || entry.skill);
    const items = t.skill ? local : [...builtins.filter((b) =>
      b.name !== "compact" || chat.nextHarness() === "codex" || chat.nextHarness() === "opencode"), ...local];
    if (t.args) return items.filter((entry) => entry.name === t.query);
    return ranked(items, t.query, (entry) => entry.name + "\n" + entry.description);
  });
  let generation = 0;
  cleanup(() => { generation++; });
  const cursor = menuCursor(active, () => matches().length, () => 0, (i) => void choose(matches()[i]));
  function close() {
    if (!token()) return;
    generation++;
    token.set(undefined);
  }
  async function load(id: number) {
    catalog.set([]);
    loading.set(true);
    error.set("");
    try {
      const list = await app.prompts(chat);
      if (id === generation) catalog.set(list);
    } catch (e) {
      if (id === generation) error.set(e instanceof Error ? e.message : String(e));
    } finally {
      if (id === generation) loading.set(false);
    }
  }
  function edit(before: string, text: string, wasRich: boolean, selection?: { start: number; end: number }) {
    if (!token() && text.length < before.length) {
      if (wasRich && !rich()) focus(editedEnd(before, text, selection));
      return;
    }
    const end = editedEnd(before, text, selection);
    const head = text.slice(0, end);
    const match = text.match(/^(\/)([^\s/]*)(?: +([^\n]*))?$/) ??
      head.match(/(?:^|\s)(\$)([^\s/$]*)$/);
    if (!match) return close();
    const first = !token();
    const skill = match[1] === "$";
    const prefix = skill ? head.slice(0, -match[2].length - 1) : "";
    token.set({ skill, query: match[2], args: match[3] ?? "", prefix, suffix: skill ? text.slice(end) : "" });
    if (first) void load(++generation);
    cursor.reset(match[2]);
  }
  async function choose(entry?: Entry) {
    const t = token();
    if (!t || !entry || app.chat() !== chat) return;
    if (entry.skill) {
      const prefix = t.prefix + "$" + entry.name + " ";
      const draft = prefix + (t.args || t.suffix.replace(/^ /, ""));
      batch(() => {
        close();
        details.set(catalog());
        const other = chat.skills().filter((s) => s.name !== entry.name);
        chat.editDraft(draft, [{ name: entry.name, key: entry.key }, ...other]);
      });
      focus(t.args ? draft.length : prefix.length);
      return;
    }
    let body = entry.description;
    if (entry.key) {
      const id = ++generation;
      const before = chat.draft();
      const harness = chat.nextHarness();
      try {
        body = await app.expand(chat, entry.key);
      } catch (e) {
        if (id === generation) error.set(e instanceof Error ? e.message : String(e));
        return;
      }
      if (generation !== id || token() !== t || app.chat() !== chat || before !== chat.draft() ||
          chat.nextHarness() !== harness) return;
    } else if (entry.name === "model" || entry.name === "permissions") {
      close();
      chat.editDraft(t.args);
      open(entry.name);
      return;
    } else if (entry.name === "compact") body = "/compact";
    close();
    const expanded = body.includes("$ARGUMENTS") ? body.replaceAll("$ARGUMENTS", () => t.args)
      : body + (t.args ? "\n" + t.args : "");
    chat.editDraft(expanded);
    focus(expanded.length);
  }
  effect(() => {
    if (!active()) return;
    return keymap.bind({ escape: close, tab: cursor.submit }, { when: "always", overFocused: true });
  });
  return { active, token, skills, rich, cursor, matches, edit, close, loading, error, choose };
}

export function CommandPicker(p: { picker: ReturnType<typeof commands>; anchor: ViewRef }) {
  const c = p.picker;
  const room = composerMenuRoom(p.anchor);
  return (
    <Overlay anchor={p.anchor} align="start" placement="top" offset={8} margin={10} testID="command-picker"
      class="w-[390px] rounded-xl border border-[#FFFFFF1A] bg-[#202020] shadow-xl overflow-hidden"
      onPosition={() => void room.measure()} style={room.pending()} onPressOutside={c.close} onCancel={c.close}>
      <View class="h-8 px-3 flex-row items-center">
        <Label flex color={muted} size={12}>{c.token()?.skill ? "技能" : "指令与技能"}</Label>
        <Label size={12} color={muted}>{"↑↓ 选择   ↵ 应用   esc 关闭"}</Label>
      </View>
      <Scroll style={{ maxHeight: Math.min(268, room.height() - 36) }} onLayout={c.cursor.revealActive}>
        <View class="px-1.5 pb-1.5">
          <If when={c.error() || !c.matches().length}>
            <View class="p-2">
              <Label color={c.error() ? tones().error : muted}>{c.error() || (c.loading() ? "加载中…" : "没有匹配的指令")}</Label>
            </View>
          </If>
          <Each of={c.matches()} key="index">
            {(entry, i) => (
              <Button ref={(node) => c.cursor.row(i(), node)} class={row + " h-12 px-2 gap-2"}
                selected={c.cursor.active() === i()} selectedStyle={{ backgroundColor: "#FFFFFF14" }}
                onMouseEnter={() => c.cursor.active.set(i())} onPress={() => c.choose(entry())}
                testID={"command-" + entry().name} tooltip={<Tooltip>{entry().key || entry().description}</Tooltip>}>
                <Icon name={entry().skill ? "prompt" : "terminal"} size={15} />
                <View class="flex-1 min-w-0 gap-0.5">
                  <Label literal middle>{(entry().skill ? "$" : "/") + entry().name}</Label>
                  <Label literal middle color={muted} size={12}>{entry().description}</Label>
                </View>
                <Label color={muted} size={12}>{!entry().key ? "内置" : entry().key.startsWith("~/") ? "个人" : "项目"}</Label>
              </Button>
            )}
          </Each>
        </View>
      </Scroll>
    </Overlay>
  );
}
