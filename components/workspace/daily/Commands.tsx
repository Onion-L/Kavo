import { batch, cleanup, computed, effect, keymap, linkedSignal, Overlay, Scroll, signal, untracked, View, type ViewRef } from "nsh";
import { Button } from "nsh/base";
import { Tooltip } from "../../ui";
import { Icon, Label, muted, tones, type Glyph, tc } from "../controls";
import type { Chat, Daily } from "../daily";
import { projectTurns } from "../turns";
import { menuCursor, ranked } from "../menu";
import { editedEnd, tokenWithBoundary } from "./mention";
import { composerMenuRoom } from "./layout";

type Entry = Awaited<ReturnType<Daily["prompts"]>>[number] & { icon?: Glyph; color?: string };

function builtin(name: string, icon: Glyph, color: string, description: string): Entry {
  return { name, icon, color, description, key: "", skill: false };
}

const builtins = [
  builtin("compact", "compact", "#A9A1CD", "压缩当前线程的上下文"),
  builtin("goal", "goal", "#CCB18A", "设置或管理当前线程的目标"),
  builtin("fork", "fork", "#95B8CE", "从最近一次完成的回复分叉"),
  builtin("side", "chat", "#A3BFAE", "从主会话开启旁支，共享工作目录"),
  builtin("usage-limits", "usage", "#88B8B4", "查看套餐用量限额"),
  builtin("clear", "refresh", "#B4ABCE", "下一条消息使用新上下文，保留历史记录"),
  builtin("model", "layers", "#9CB8DC", "选择提供商、模型和推理强度"),
  builtin("permissions", "shieldKeyhole", "#89B7A5", "查看或更改当前权限"),
];

export function commands(app: Daily, chat: Chat, composing: () => boolean,
  focus: (caret?: number) => void, open: (name: "model" | "permissions" | "usage-limits") => void,
  canChangePermissions: () => boolean) {
  const turns = projectTurns();
  function latest(side = false) {
    const list = turns(chat.messages());
    for (let i = list.length - 1; i >= 0; i--) {
      const candidate = list[i];
      if (app.canFork(chat, candidate) && (!side || candidate.user?.turn?.bindingId === chat.bindingId)) return candidate;
      if (candidate.user?.fresh) break;
    }
    const active = list.at(-1);
    if (side && active?.user?.turn?.status === "pending") return active;
  }
  const plain = () => !chat.importing() && !chat.files().length && !chat.quotes().length &&
    !chat.reviews().length && !chat.attachments().length && !chat.skills().length;
  function available(entry: Entry) {
    const h = chat.nextHarness();
    const thread = chat.codex;
    const idle = !chat.busy() && !thread.needsReview() && !chat.handoff() && !chat.queueEdit();
    switch (entry.name) {
      case "compact": return idle && !chat.fresh() && plain() && !!thread.threadId() && (h === "codex" || h === "opencode");
      case "goal": return h === "codex" && idle && plain();
      case "fork": return plain() && !chat.queueEdit() && !chat.handoff() && !!latest();
      case "side": return plain() && app.canSide(chat, latest(true));
      case "usage-limits": return h === "codex" || (h === "claude" && !chat.handoff() && !!thread.quota().length);
      case "clear": return !chat.fresh() && !chat.queueEdit() && !chat.handoff() && !thread.needsReview() &&
        !thread.blocking() && !thread.inbox().length && !thread.stopping() && !!chat.messages().length;
      case "permissions": return canChangePermissions();
      default: return true;
    }
  }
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
    const items = t.skill ? local : [...builtins.filter(available), ...local];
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
    if (!match || (match[1] === "/" && match[3] !== undefined &&
        (match[2] === "side" || (match[2] === "goal" && chat.nextHarness() === "codex")))) return close();
    const first = !token();
    const skill = match[1] === "$";
    const prefix = skill ? text.slice(0, end - match[2].length - 1) : "";
    token.set({ skill, query: match[2], args: match[3] ?? "", prefix, suffix: skill ? text.slice(end) : "" });
    if (first) void load(++generation);
    cursor.reset(match[2]);
  }
  const side = () => /^\/side(?:\s|$)/.test(chat.draft().trimStart());
  function submitSide() {
    if (!side() || app.chat() !== chat) return false;
    close();
    const turn = latest(true);
    const draft = chat.draft();
    const prompt = draft.trimStart().slice(5).trim();
    if (chat.log.fork?.side || /^\/side(?:\s|$)/.test(prompt)) {
      chat.error.set("旁支中不能再创建旁支，请返回主会话。");
      return true;
    }
    if (!turn || !plain() || !app.canSide(chat, turn)) {
      chat.error.set("请在主会话开始执行后，单独使用 /side 和问题正文。");
      return true;
    }
    void app.fork(chat, turn, { draft, side: prompt });
    return true;
  }
  function runLocal(name = chat.draft().trim().slice(1), args = "") {
    if (!chat.draft().trim().startsWith("/") || app.chat() !== chat) return false;
    const entry = builtins.find((b) => b.name === name);
    if (!entry || name === "goal" || name === "side" || name === "compact") return false;
    close();
    if (!available(entry) || (name === "fork" && args)) {
      chat.error.set("当前无法使用 /" + name + "，请检查会话状态和输入内容。");
      return true;
    }
    if (name === "fork") {
      const turn = latest();
      if (turn) void app.fork(chat, turn, { draft: chat.draft() });
      return true;
    }
    chat.editDraft(args);
    if (name === "clear") {
      chat.fresh.set(true);
      focus(args.length);
    } else if (name === "model" || name === "permissions" || name === "usage-limits") open(name);
    return true;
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
    if (!entry.key) {
      if (runLocal(entry.name, t.args) || !available(entry)) return;
      close();
      const draft = entry.name === "compact" ? "/compact" : "/" + entry.name + " " + t.args;
      chat.editDraft(draft);
      focus(draft.length);
      return;
    }
    let body: string;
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
  return { active, token, skills, rich, cursor, matches, edit, close, loading, error, choose, runLocal, side, submitSide };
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
