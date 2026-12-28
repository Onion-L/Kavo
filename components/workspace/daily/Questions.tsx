import { Scroll, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type { Chat, Daily } from "../daily";
import type { QuestionRequest } from "../codex";
import { Action, font, foreground, Icon, Label, muted, tones } from "../controls";
import { Pill } from "../overlays";
import { displayText } from "../themeBridge";

export function Questions(p: { app: Daily; chat: Chat; form: QuestionRequest; height?: number }) {
  const { chat, form } = p;
  const compact = () => (p.height ?? 900) < 680;
  const field = () => form.fields[form.index()];
  const prompt = () => field().prompt;
  const options = () => prompt().options ?? [];
  const last = () => form.index() === form.fields.length - 1;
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
          {"Codex · " + (form.index() + 1) + " / " + form.fields.length}
        </Label>
        <Action label="停止" icon="stop" onPress={() => p.app.cancel(chat)} />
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
                disabled={form.pending()}
                onPress={() => {
                  field().choice.set(true);
                  field().value.set(choice().label);
                }}
              >
                <View class="size-4 items-center justify-center rounded-full border border-line-strong">
                  <If when={field().choice() && field().value() === choice().label}>
                    <Icon name="check" size={12} />
                  </If>
                </View>
                <View class="flex-1">
                  <Text style={body}>{displayText(choice().label)}</Text>
                  <If when={choice().description}>
                    {(detail) => <Text style={{ ...body, fontSize: 12, color: muted }}>{displayText(detail())}</Text>}
                  </If>
                </View>
              </Button>
            )}
          </Each>
        </View>
      </Scroll>
      <If when={!options().length || prompt().isOther}>
        <Input
          testID="question-free"
          accessibilityLabel="自填答案"
          placeholder={options().length ? "或填写其他答案" : "填写答案"}
          class="h-8 px-2 rounded-lg bg-surface"
          style={body}
          disabled={form.pending()}
          value={field().choice() ? "" : field().value()}
          onChange={(e) => {
            field().choice.set(false);
            field().value.set(e.value);
          }}
        />
      </If>
      <View class="flex-row items-center gap-2">
        <Label flex size={12} color={tones().error}>
          {field().value().length > 4096 ? "请缩短至 4096 字以内" : form.error()}
        </Label>
        <If when={form.index() > 0}>
          <Pill id="question-previous" label="上一题" disabled={form.pending()} onPress={() => form.index.update((n) => n - 1)} />
        </If>
        <If when={last()} else={
          <Pill id="question-next" label="下一题" primary disabled={!field().valid()} onPress={() => form.index.update((n) => n + 1)} />
        }>
          <Pill
            id="question-submit"
            label={form.pending() ? "正在提交…" : "提交答案"}
            primary
            disabled={form.pending() || !field().valid()}
            onPress={() => chat.codex.answerQuestion(form)}
          />
        </If>
      </View>
    </View>
  );
}
