import { effect, keymap, Scroll, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { Chat, Daily } from "../daily";
import type { QuestionRequest } from "../codex";
import { Action, font, foreground, Icon, Label, muted, tones } from "../controls";
import { harnessLabel } from "../handoff";
import { Pill, LiteralInput } from "../overlays";
import { displayText } from "../themeBridge";

export function Questions(p: { app: Daily; chat: Chat; form: QuestionRequest; height?: number; blocked?: boolean }) {
  const { chat, form } = p;
  const compact = () => (p.height ?? 900) < 680;
  const field = () => form.fields[form.index()];
  const prompt = () => field().prompt;
  const options = () => prompt().options ?? [];
  const last = () => form.index() === form.fields.length - 1;
  const unavailable = () => !!(form.message && (chat.busy() || chat.handoff() || chat.queueEdit() || chat.importing()));
  const disabled = () => form.pending() || unavailable();
  const next = () => {
    if (disabled() || !field().valid()) return;
    if (last()) void p.app.answerPrompt(chat, form);
    else form.index.update((n) => n + 1);
  };
  effect(() => {
    if (disabled() || p.blocked || p.app.chat() !== chat) return;
    const shortcuts: Record<string, () => void> = { "alt+enter": next };
    options().slice(0, 9).forEach((option, i) => {
      shortcuts["alt+" + (i + 1)] = () => field().toggle(option.label);
    });
    if (form.index()) shortcuts["alt+left"] = () => form.index.update((n) => n - 1);
    return keymap.bind(shortcuts, { when: "always", overFocused: true });
  });
  function error() {
    if (unavailable()) return "请先完成当前操作";
    if (field().value().length > 4096) return "请缩短至 4096 字以内";
    const n = field().answers().length;
    const min = prompt().minSelections ?? 0;
    const max = prompt().maxSelections ?? 21;
    if (n > max) return "最多选择 " + max + " 项";
    if (n < min && (n || prompt().required)) return "至少选择 " + min + " 项";
    return form.error();
  }
  const body = { fontFamily: font.regular, fontSize: 13, lineHeight: 19, color: foreground("#EEEEEE") };
  return (
    <View
      testID="codex-question"
      class="bg-selected border border-line-strong rounded-xl mb-2 gap-1.5"
      style={{ padding: compact() ? 8 : 12 }}
    >
      <View class="flex-row items-center gap-2">
        <Label size={13} weight={500} flex literal>
          {displayText(prompt().header || "回答问题")}
        </Label>
        <Label size={12} color={muted}>
          {harnessLabel(chat.codex.harness()) + (prompt().multiSelect ? " · 多选" : "") + (prompt().required === false ? " · 选答" : "") + " · " + (form.index() + 1) + " / " + form.fields.length}
        </Label>
        <If when={!form.message}>
          <Action label="停止" icon="stop" onPress={() => p.app.cancel(chat)} />
        </If>
      </View>
      <Scroll style={{ maxHeight: compact() ? 90 : 168 }}>
        <View class="gap-1">
          <Text style={body}>{displayText(prompt().question)}</Text>
          <Each of={options()}>
            {(choice, index) => (
              <Button
                testID={"question-choice-" + index()}
                accessibilityLabel={choice().label}
                class="flex-row items-center gap-2 py-1.5 px-2 rounded-lg hover:bg-hover"
                disabled={disabled()}
                onPress={() => field().toggle(choice().label)}
              >
                <View class={"size-4 items-center justify-center border border-line-strong " + (prompt().multiSelect ? "rounded" : "rounded-full")}>
                  <If when={field().selected().includes(choice().label)}>
                    <Icon name="check" size={12} />
                  </If>
                </View>
                <View class="flex-1">
                  <Text style={body}>{displayText(choice().label)}</Text>
                  <If when={choice().description}>
                    {(detail) => <Text style={{ ...body, fontSize: 12, color: muted }}>{displayText(detail())}</Text>}
                  </If>
                </View>
                <If when={index() < 9}>
                  <Label size={11} color={muted}>{"⌥" + (index() + 1)}</Label>
                </If>
              </Button>
            )}
          </Each>
        </View>
      </Scroll>
      <If when={!options().length || prompt().isOther}>
        <LiteralInput
          testID="question-free"
          accessibilityLabel="自填答案"
          placeholder={options().length ? (prompt().multiSelect ? "添加其他答案" : "或填写其他答案") : "填写答案"}
          class="h-8 px-2 rounded-lg bg-surface"
          style={body}
          disabled={disabled()}
          value={field().value()}
          onChange={(e) => field().edit(e.value)}
          onSubmit={next}
        />
      </If>
      <View class="flex-row items-center gap-2">
        <Pill id="question-dismiss" label={form.message ? "关闭" : "跳过"} disabled={disabled()}
          onPress={() => p.app.answerPrompt(chat, form, true)} />
        <Label flex size={12} color={tones().error}>
          {error()}
        </Label>
        <If when={form.index() > 0}>
          <Pill id="question-previous" label="上一题" disabled={disabled()} onPress={() => form.index.update((n) => n - 1)} />
        </If>
        <If when={last()} else={
          <Pill id="question-next" label="下一题" primary disabled={disabled() || !field().valid()} onPress={next} />
        }>
          <Pill
            id="question-submit"
            label={form.pending() ? "正在提交…" : form.message ? "发送为消息" : "提交答案"}
            primary
            disabled={disabled() || !field().valid()}
            onPress={next}
          />
        </If>
      </View>
    </View>
  );
}
