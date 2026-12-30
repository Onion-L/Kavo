import { batch, cleanup, computed, effect, keymap, linkedSignal, Overlay, Scroll, signal, untracked, View, type ViewRef } from "nsh";
import { Button } from "nsh/base";
import { Tooltip } from "../../ui";
import { Icon, Label, muted, tones, type Glyph, tc } from "../controls";
import type { Chat, Daily } from "../daily";
import { menuCursor, ranked } from "../menu";
import { editedEnd, tokenWithBoundary } from "./mention";
import { composerMenuRoom } from "./layout";

type Entry = Awaited<ReturnType<Daily["prompts"]>>[number] & { icon?: Glyph; color?: string };

function builtin(name: string, icon: Glyph, color: string, description: string): Entry {
  return { name, icon, color, description, key: "", skill: false };
}

const builtins = [
  builtin("model", "layers", "#9CB8DC", "选择提供商、模型和推理强度"),
  builtin("permissions", "shieldKeyhole", "#89B7A5", "查看或更改当前权限"),
  builtin("compact", "compact", "#A9A1CD", "压缩当前线程的上下文"),
  builtin("review", "review", "#95B8CE", "审查当前改动，按严重程度列出问题、文件位置和缺失的测试。"),
  builtin("plan", "map", "#CCB18A", "先阅读相关代码，列出实施步骤、风险和验证方法，暂不修改文件。"),
  builtin("test", "flask", "#88B8B4", "检查相关测试，说明覆盖缺口并给出可复现的验证步骤。"),
];

export function commands(app: Daily, chat: Chat, composing: () => boolean,
  focus: (caret?: number) => void, open: (name: "model" | "permissions") => void) {
  const token = signal<{ skill: boolean; query: string; args: string; prefix: string; suffix: string }>();
  const loading = signal(false), error = signal(""), catalog = signal<Entry[]>([]);
  const details = linkedSignal<Entry[]>(() => { void chat.nextHarness(); return []; });
  const skills = computed(() => chat.skills().map((ref) =>
    details().find((entry) => entry.key === ref.key && entry.name === ref.name) ??
      { ...ref, description: "", skill: true }));
  const rich = () => !!chat.skills().length;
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
    if (!text.startsWith("/") && !text.includes("$")) return close();
    const end = editedEnd(before, text, selection);
    const match = text.match(/^(\/)([^\s/]*)(?: +([^\n]*))?$/) ??
      tokenWithBoundary(text, end, "$").match(/(?:^|\s)(\$)([^\s/$]*)$/);
    if (!match) return close();
    const first = !token();
    const skill = match[1] === "$";
    const prefix = skill ? text.slice(0, end - match[2].length - 1) : "";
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

const commandRowHeight = 34;

export function CommandPicker(p: { picker: ReturnType<typeof commands>; anchor: ViewRef; width: number }) {
  const c = p.picker;
  const room = composerMenuRoom(p.anchor);
  const maxHeight = () => {
    const visible = Math.max(1, Math.min(10, Math.floor((room.height() - 12) / commandRowHeight)));
    return visible * commandRowHeight + 12;
  };
  return (
    <Overlay
      anchor={p.anchor}
      align="start"
      placement="top"
      offset={6}
      margin={10}
      testID="command-picker"
      class="rounded-[14px] border border-line bg-elevated shadow-xl overflow-hidden"
      onPosition={() => void room.measure()}
      style={[{ width: p.width }, room.pending()]}
      onPressOutside={c.close}
      onCancel={c.close}
    >
      <Scroll style={{ maxHeight: maxHeight() }} onLayout={c.cursor.revealActive}>
        <View class="p-1.5">
          <If when={c.error() || !c.matches().length}>
            <View class="px-2.5 h-[34px] justify-center">
              <Label color={c.error() ? tones().error : muted} size={13}>
                {c.error() || (c.loading() ? "加载中…" : "没有匹配的指令")}
              </Label>
            </View>
          </If>
          <Each of={c.matches()} key="index">
            {(entry, i) => (
              <Button
                ref={(node) => c.cursor.row(i(), node)}
                class="flex-row items-center h-[34px] px-2.5 gap-2.5 rounded-[8px] active:bg-active"
                selected={c.cursor.active() === i()}
                selectedStyle={{ backgroundColor: tc("#FFFFFF12") }}
                onMouseEnter={() => c.cursor.active.set(i())}
                onPress={() => c.choose(entry())}
                testID={"command-" + entry().name}
                tooltip={<Tooltip>{entry().key || entry().description}</Tooltip>}
              >
                <Icon
                  name={entry().icon ?? (entry().skill ? "skill" : "template")}
                  color={c.cursor.active() === i() ? "#F5F5F5" : entry().color ?? "#99999F"}
                />
                <View class="flex-1 min-w-0 flex-row items-center gap-2">
                  <View class="max-w-[42%] shrink-0">
                    <Label
                      literal
                      size={13}
                      weight={500}
                      color={c.cursor.active() === i() ? "#F5F5F5" : "#E5E5E5"}
                    >
                      {entry().name}
                    </Label>
                  </View>
                  <Label literal flex size={12.5} color={tc("#8A8A8A")}>
                    {entry().description}
                  </Label>
                </View>
                <View class="shrink-0 pl-2">
                  <Label size={12} color={tc("#828282")}>
                    {!entry().key ? "内置" : entry().key.startsWith("~/") ? "个人" : "项目"}
                  </Label>
                </View>
              </Button>
            )}
          </Each>
        </View>
      </Scroll>
    </Overlay>
  );
}
