import { effect, keymap, Scroll, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { Approval } from "./codex";
import { Action, font, foreground, ink, Label, muted, t, tones } from "./controls";
import { step } from "./menu";
import type { Preview, Session } from "./preview";

const labels: Record<string, string> = {
  allow: "Allow once",
  session: "Allow for this session",
  turn: "Allow for this turn",
  deny: "Deny",
  cancel: "Deny and stop",
};

export function ApprovalBar(p: { app: Preview; chat: Session; request: Approval }) {
  const { app, chat, request } = p;
  const active = signal(-1);
  function choose(index: number) {
    if (
      index >= 0 &&
      !chat.codex.answering() &&
      app.chat() === chat &&
      chat.codex.approvals()[0] === request
    ) {
      try {
        chat.codex.answer(request.id, request.choices[index]);
      } catch {
        app.notify("The approval could not be queued.");
      }
    }
  }
  effect(() => {
    if (
      app.settings() ||
      app.picker() ||
      app.prompt() ||
      app.gallery() ||
      app.page() !== "Chat" ||
      chat.codex.answering()
    )
      return;
    const move = (delta: number) => active.update((i) => step(i, request.choices.length, delta));
    const keys: Record<string, () => void> = {
      up: () => move(-1),
      down: () => move(1),
      enter: () => choose(active()),
    };
    request.choices.forEach((_, i) => (keys[String(i + 1)] = () => active.set(i)));
    return keymap.bind(keys);
  });
  return (
    <View
      testID="approval-bar"
      class="rounded-[26px] border border-[#dedede] dark:border-[#343434] bg-[#fcfcfc] dark:bg-[#1b1b1b] shadow-lg px-4 pt-4 pb-3"
    >
      <View class="flex-row items-center h-5 gap-2">
        <Label flex size={15} weight={500}>
          {request.title}
        </Label>
        <Label size={11} color={muted}>
          Codex
        </Label>
        <If when={chat.codex.approvals().length > 1}>
          <Label size={11} color={muted}>
            {"1/" + chat.codex.approvals().length}
          </Label>
        </If>
        <Action icon="stop" label="Stop" size={22} glyphSize={12} onPress={() => app.stop(chat)} />
      </View>
      <Scroll class="max-h-[150px] mt-2">
        <View selectable class="gap-1">
          <Text
            style={{
              fontFamily: font.mono,
              color: foreground(ink),
              fontSize: 12.5,
              lineHeight: 18,
            }}
          >
            {request.target}
          </Text>
          <If when={request.reason}>
            <Text
              style={{
                fontFamily: font.regular,
                color: foreground(muted),
                fontSize: 12,
                lineHeight: 17,
              }}
            >
              {request.reason}
            </Text>
          </If>
          <Text
            style={{
              fontFamily: font.regular,
              color: foreground(muted),
              fontSize: 11,
              lineHeight: 15,
            }}
          >
            {"cwd: " + request.cwd}
          </Text>
        </View>
      </Scroll>
      <View class="mt-3 gap-1">
        <Label size={12} color={muted}>
          {chat.codex.answering()
            ? "Submitting decision…"
            : "↑ ↓ or number to select · Enter to confirm"}
        </Label>
        <Each of={request.choices}>
          {(choice, i) => (
            <Button
              accessibilityLabel={t(labels[choice()])}
              selected={active() === i()}
              disabled={!!chat.codex.answering()}
              class={
                "flex-row gap-3 px-3 h-[38px] rounded-xl border items-center " +
                (active() === i()
                  ? "border-[#00000029] dark:border-[#ffffff29] bg-[#00000017] dark:bg-[#ffffff17]"
                  : "border-transparent hover:bg-[#0000000f] dark:hover:bg-[#ffffff0f]")
              }
              onPress={() => choose(i())}
            >
              <View
                class={
                  "size-[22px] rounded-[6px] items-center justify-center " +
                  (active() === i()
                    ? "bg-[#00000029] dark:bg-[#ffffff29]"
                    : "bg-[#0000000d] dark:bg-[#ffffff0d]")
                }
              >
                <Label size={11} color={active() === i() ? ink : muted}>
                  {String(i() + 1)}
                </Label>
              </View>
              <Label
                weight={500}
                color={choice() === "deny" || choice() === "cancel" ? tones().error : ink}
              >
                {labels[choice()]}
              </Label>
            </Button>
          )}
        </Each>
      </View>
    </View>
  );
}
