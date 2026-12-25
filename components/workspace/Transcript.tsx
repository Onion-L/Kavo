import { Action, Icon, Label, font, foreground, ink, muted, row } from "./controls";
import { Tools } from "./Tools";
import { Images } from "./Images";
import {
  Clipboard,
  colorScheme,
  computed,
  effect,
  Scroll,
  signal,
  Text,
  untracked,
  View,
  type ScrollRef,
} from "nsh";
import { Button } from "nsh/base";
import { Tooltip } from "../ui";
import type { Message, Preview, Session } from "./preview";

function Thought(p: { text: string; details: string }) {
  const open = signal(false);
  return (
    <View>
      <Button
        class={row + " h-6 gap-[10px] px-2 self-start"}
        expanded={open()}
        onPress={() => open.update((v) => !v)}
      >
        <Icon name={open() ? "expanded" : "caret"} size={12} color="#767676" />
        <Label size={12} color={muted}>
          {p.text}
        </Label>
      </Button>
      <If when={open()}>
        <View class="flex-row p-3 mt-1 gap-2 rounded-xl bg-[#f6f6f6] dark:bg-[#111111]">
          <Text
            class="flex-1"
            style={{ fontFamily: font.mono, color: muted, fontSize: 12, lineHeight: 20 }}
          >
            {p.details}
          </Text>
          <Action
            label="Copy"
            icon="copy"
            glyphSize={14}
            size={22}
            onPress={() => void Clipboard.writeText(p.details)}
          />
        </View>
      </If>
    </View>
  );
}

function MessageBody(p: { message: Message; app: Preview }) {
  const message = p.message;
  if (message.kind === "error" || message.kind === "status")
    return (
      <Text
        style={{
          fontFamily: font.regular,
          fontSize: 13,
          lineHeight: 20,
          color: message.kind === "error" ? "#dc6965" : foreground(muted),
        }}
      >
        {message.text}
      </Text>
    );
  if (message.kind === "tools")
    return <Tools group={message} approvals={p.app.chat().codex.approvals()} />;
  if (message.kind === "tool") return <Thought text={message.text} details={message.details} />;
  if (message.kind === "user") {
    return (
      <View class="self-end max-w-[85%] bg-[#f4f4f4] dark:bg-[#131313] rounded-[16px] px-4 py-[10px] gap-2">
        <If when={message.images?.length}>
          <Images files={message.images ?? []} app={p.app} />
        </If>
        <Text
          style={{ color: foreground(ink), fontSize: 14, fontFamily: font.regular, lineHeight: 22 }}
        >
          {message.text}
        </Text>
      </View>
    );
  }
  return (
    <View class="flex-row">
      <If when={message.kind === "bullet"}>
        <View class="w-[26px] pl-px pt-[9px]">
          <View class="size-[5px] rounded-full bg-[#5da7ff]" />
        </View>
      </If>
      <Text
        class="flex-1"
        style={{
          color: foreground(ink),
          fontFamily: font.regular,
          fontWeight: 400,
          fontSize: 14,
          lineHeight: 22,
        }}
      >
        <Each of={message.text.split("`")} key="index">
          {(part, i) => (
            <Text
              style={
                i() % 2
                  ? {
                      color: foreground("#5da7ff"),
                      fontFamily: font.mono,
                      backgroundColor: colorScheme() === "dark" ? "#0f0f0f" : "#edf3fb",
                    }
                  : {}
              }
            >
              {part()}
            </Text>
          )}
        </Each>
      </Text>
    </View>
  );
}

function spacing(prev: Message | undefined, next: Message) {
  if (!prev) return 0;
  if (next.kind === "user") return 44;
  if (prev.kind === "user") return 46;
  if (prev.kind === "bullet" && next.kind === "bullet") return 4;
  return prev.kind.startsWith("tool") || next.kind.startsWith("tool") ? 14 : 12;
}

export function Transcript(p: { chat: Session; app: Preview }) {
  let scroll: ScrollRef;
  const offsets = new WeakMap<Message, number>();
  const hover = signal<Message | null>(null);
  const turns = computed(() => p.chat.messages().filter((m) => m.kind === "user"));
  const distance = signal(0);
  const scrolled = signal(false);
  const current = signal(0);
  const wide = signal(true);
  const end = () => scroll?.scrollToEnd({ animated: false });
  const length = computed(() => p.chat.messages().length);
  effect(() => {
    // New conversations and newly sent messages jump down. Streaming text leaves the reader in place.
    if (!p.chat.title() || !length()) return;
    distance.set(0);
    scrolled.set(false);
    current.set(untracked(turns).length - 1);
    const frame = requestAnimationFrame(end);
    return () => cancelAnimationFrame(frame);
  });

  return (
    <View class="flex-1 min-h-0" onLayout={(e) => wide.set(e.bounds.size.width >= 820)}>
      <Scroll
        ref={(node) => (scroll = node)}
        class="flex-1"
        testID="transcript"
        scrollbar={false}
        onScroll={({ offset, size, contentSize }) => {
          scrolled.set(offset.y > 0);
          distance.set(contentSize.height - offset.y - size.height);
          current.set(
            Math.max(
              0,
              turns().findLastIndex((m) => (offsets.get(m) ?? 0) <= offset.y + 24),
            ),
          );
        }}
      >
        <View
          class="w-full max-w-[768px] self-center px-4 pt-3 pb-[58px]"
          selectable
          onLayout={() => {
            if (distance() < 45) end();
          }}
        >
          <Each of={p.chat.messages()}>
            {(m, i) => (
              <View
                onLayout={(e) => {
                  if (m().kind === "user") offsets.set(m(), e.bounds.origin.y);
                }}
                testID={"message-" + i()}
                onMouseEnter={() => hover.set(m())}
                onMouseLeave={() => {
                  if (hover() === m()) hover.set(null);
                }}
                style={{ marginTop: spacing(p.chat.messages()[i() - 1], m()) }}
              >
                <MessageBody message={m()} app={p.app} />
                <If when={hover() === m() && !m().kind.startsWith("tool")}>
                  <View
                    class="absolute flex-row rounded-lg bg-[#f5f5f5] dark:bg-[#121212] border border-[#dedede] dark:border-[#272727] p-0.5"
                    style={m().kind === "user" ? { left: 0, bottom: 0 } : { right: 0, top: 0 }}
                    onMouseEnter={() => hover.set(m())}
                  >
                    <If when={!p.chat.live() && m().kind === "user"}>
                      <Action
                        icon="undo"
                        label="Rewind to this message"
                        size={22}
                        glyphSize={13}
                        onPress={() => p.app.rewind(p.chat, m())}
                      />
                    </If>
                    <Action
                      icon="copy"
                      label="Copy message"
                      size={22}
                      glyphSize={13}
                      onPress={() => {
                        Clipboard.writeText(m().text);
                        p.app.notify("Copied");
                      }}
                    />
                  </View>
                </If>
              </View>
            )}
          </Each>
        </View>
      </Scroll>
      <If when={scrolled()}>
        <View
          class="absolute top-0 left-0 right-0 h-10"
          style={{
            pointerEvents: "none",
            backgroundImage:
              colorScheme() === "dark"
                ? "linear-gradient(to bottom, #000, #00000000)"
                : "linear-gradient(to bottom, #fff, #ffffff00)",
          }}
        />
      </If>
      <If when={turns().length > 1 && wide()}>
        <View
          class="absolute left-[10px] top-[77px] bottom-0 justify-center"
          style={{ pointerEvents: "box-none" }}
        >
          <Each of={turns()}>
            {(m, i) => (
              <Button
                class="w-6 h-[13px] items-center justify-center hover:opacity-75"
                accessibilityLabel={"Go to message " + (i() + 1)}
                tooltip={<Tooltip>{m().text.slice(0, 100)}</Tooltip>}
                onPress={() => scroll.scrollTo({ y: offsets.get(m()) ?? 0, animated: true })}
              >
                <View
                  class="w-3 h-0.5 rounded-full"
                  style={{ backgroundColor: current() === i() ? "#bdbdbd" : "#292929" }}
                />
              </Button>
            )}
          </Each>
        </View>
      </If>
      <If when={distance() > 320}>
        <Button
          class={
            row +
            " absolute bottom-1 self-center px-3 gap-2 h-8 bg-[#ffffff] dark:bg-[#1b1b1b] border border-[#dedede] dark:border-[#333333] rounded-full"
          }
          onPress={end}
        >
          <Icon name="bottom" size={14} />
          <Label>Scroll to bottom</Label>
        </Button>
      </If>
    </View>
  );
}
