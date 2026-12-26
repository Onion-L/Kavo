import { Action, Icon, Label, appearance, font, foreground, ink, muted, row, t } from "./controls";
import { ApprovalBar } from "./ApprovalBar";
import { Images } from "./Images";
import {
  cleanup,
  computed,
  effect,
  Picker,
  keymap,
  Scroll,
  signal,
  Text,
  View,
  type InputRef,
} from "nsh";
import { Button, Input } from "nsh/base";
import { Body, Caption, field, Item, Pill, returnToComposer } from "./overlays";
import { Footer, ModelPicker, ProjectSelect } from "./Pickers";
import type { Preview } from "./preview";

function Actions(p: { app: Preview; expanded: boolean }) {
  const { chat, send, stop } = p.app;
  const running = () => chat().running();
  async function attach() {
    const target = chat();
    try {
      const files = await Picker.pickFiles({ multiple: true, maxSize: 25 * 1024 * 1024 });
      p.app.attachFiles(target, files);
    } catch {
      p.app.notify("File picker unavailable");
    }
  }

  return (
    <View
      class="flex-row items-center justify-end gap-[8px]"
      style={{ paddingRight: p.expanded ? 13 : 9 }}
    >
      <View class="flex-row items-center gap-0.5">
        <If when={chat().live() && running()} else={<ModelPicker app={p.app} />}>
          <View class="flex-row items-center gap-1.5 px-2">
            <Icon name="codex" size={14} />
            <Label size={12} color={muted}>
              {chat().codex.model() || "Codex"}
            </Label>
          </View>
        </If>
        <If when={!chat().live()}>
          <Action label="Attach files" icon="clip" size={28} onPress={attach} />
        </If>
      </View>
      <Button
        accessibilityLabel={running() ? "Stop" : "Send"}
        testID="send"
        class="size-7 items-center justify-center bg-[#ededed] rounded-full hover:bg-white active:opacity-75"
        style={{ backgroundColor: appearance().accent() }}
        disabled={
          chat().codex.needsReview() ||
          chat().codex.stopping() ||
          (!running() && !chat().draft().trim() && !chat().images().length)
        }
        onPress={() => (running() ? stop(chat()) : send())}
      >
        <Icon name={running() ? "stop" : "up"} size={running() ? 12 : 15} color="#111111" />
      </Button>
    </View>
  );
}

function Pending(p: { app: Preview; short?: boolean }) {
  const { chat, approve } = p.app;
  const note = () => chat().denialNote() !== undefined;
  const deny = () => approve(chat(), false);
  return (
    <View class="gap-2 mb-2">
      <If when={chat().queue().length}>
        <Scroll style={{ maxHeight: p.short ? 44 : 120 }}>
          <Each of={chat().queue()}>
            {(msg, i) => (
              <View class="bg-[#fcfcfc] dark:bg-[#161616] rounded-xl flex-row px-3 py-1 items-center gap-1">
                <Icon name="clock" size={14} />
                <Label flex color={muted}>
                  {[msg().text, ...msg().files, ...msg().images.map((f) => f.name)].join(" ")}
                </Label>
                <Action
                  label="Edit queued message"
                  icon="pen"
                  onPress={() => p.app.editQueued(chat(), i())}
                />
                <Action
                  label="Delete queued message"
                  icon="close"
                  onPress={() => chat().queue.update((q) => q.filter((_, j) => i() !== j))}
                />
              </View>
            )}
          </Each>
        </Scroll>
      </If>
      <If when={chat().timer() === undefined && !chat().approval() && chat().queue().length}>
        <Button
          class={row + " px-2 gap-2 h-7"}
          onPress={() => p.app.resumeQueue(chat())}
        >
          <Icon name="play" size={13} />
          <Label>Resume the message queue</Label>
        </Button>
      </If>
      <If when={chat().approval()}>
        <View class="p-4 bg-[#fcfcfc] dark:bg-[#161616] rounded-2xl border border-[#dedede] dark:border-[#343434] gap-3">
          <View class="flex-row gap-2 items-center">
            <Icon name="shield" />
            <Label weight={500}>Run this command?</Label>
          </View>
          <View class="p-3 rounded-lg bg-[#f4f4f4] dark:bg-[#0a0a0a]">
            <Text style={{ fontFamily: font.mono, color: foreground(ink), fontSize: 13 }}>
              bun test
            </Text>
          </View>
          <Body>Simulated permissions only. No commands will run.</Body>
          <If when={note()}>
            <Input
              autoFocus
              class={field}
              testID="denial-note"
              value={chat().denialNote() ?? ""}
              onChange={(e) => chat().denialNote.set(e.value)}
              placeholder={t("Enter feedback…")}
              onSubmit={deny}
            />
          </If>
          <View class="flex-row justify-end gap-2">
            <Pill
              label={note() ? "Cancel" : "Deny with a note…"}
              onPress={() => chat().denialNote.set(note() ? undefined : "")}
            />
            <Pill label="Deny" onPress={deny} />
            <Pill primary label="Allow once" onPress={() => approve(chat(), true)} />
          </View>
        </View>
      </If>
      <If when={chat().plan()}>
        <View class={row + " h-8 px-2 gap-2"}>
          <Icon name="list" />
          <Label flex>Plan Mode</Label>
          <Action label="Leave Plan Mode" icon="close" onPress={() => chat().plan.set(false)} />
        </View>
      </If>
    </View>
  );
}

export function Composer(p: {
  app: Preview;
  short?: boolean;
  onHeight?: (height: number) => void;
}) {
  const app = p.app;
  const { chat } = app;
  let editor: InputRef;
  const width = signal(736);
  const height = signal(23);
  const actionsWidth = signal(235);
  const wraps = signal(false);
  // Measure against the single-line space even when the buttons are on their own row.
  const compactWidth = () => width() - actionsWidth() - 34;
  const expanded = computed(
    () =>
      !chat().title() ||
      chat().files().length > 0 ||
      chat().images().length > 0 ||
      compactWidth() < 156 ||
      chat().draft().includes("\n") ||
      wraps(),
  );

  // AppKit restores a popover's trigger at dismissal. Return the caret after that restore.
  let frame = 0;
  const focus = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (
        !app.settings() &&
        !app.picker() &&
        !app.prompt() &&
        !app.gallery() &&
        app.page() === "Chat"
      )
        editor?.focus();
    });
  };
  cleanup(() => cancelAnimationFrame(frame));
  effect(() => {
    const target = chat();
    if (!target.panel.terminal() && !target.panel.dock()) editor?.focus();
  });

  const active = signal(0);
  const hidden = signal(false);
  const token = computed(
    () =>
      chat()
        .draft()
        .match(/(?:^|\s)(@[^\s]*|^\/[^\s]*)$/)?.[1] ?? "",
  );
  const options = computed(() =>
    chat().live() || !token() || hidden()
      ? []
      : (token().startsWith("@")
          ? Object.keys(chat().panel.entries())
          : ["/plan", "/compact", "/new", "/model", "/help", "/review", "/init"]
        )
          .filter((n) => n.toLowerCase().includes(token().slice(1).toLowerCase()))
          .slice(0, 6),
  );
  function pick(name: string) {
    chat().draft.set(chat().draft().slice(0, -token().length));
    if (name === "/plan") chat().plan.update((v) => !v);
    else if (name === "/new") app.picker.set("projects");
    else if (name === "/model") app.settings.set("Providers");
    else if (name.startsWith("/")) chat().draft.set(name + " ");
    else app.attach(chat(), [name]);
    active.set(0);
    editor?.focus();
  }
  effect(() => {
    if (app.settings() || app.picker() || app.prompt() || app.gallery()) return;
    if (options().length) return keymap.bind("escape", () => hidden.set(true));
    if (chat().running())
      return keymap.bind("escape", () => app.stop(chat()), { when: "always", overFocused: true });
  });
  return (
    <returnToComposer.Provider value={focus}>
      <View
        testID="composer"
        class="w-full max-w-[768px] self-center px-4 pb-[14px]"
        onLayout={(e) => p.onHeight?.(e.bounds.size.height)}
      >
        <If when={chat().approval() || chat().plan() || chat().queue().length}>
          <Pending app={app} short={p.short} />
        </If>
        <If when={!chat().title()}>
          <ProjectSelect app={p.app} />
        </If>
        <If when={chat().codex.needsReview()}>
          <View class="gap-2 mb-2">
            <Body>
              Result unknown. Check the original thread and project files before sending again.
            </Body>
            <Pill
              label="Review previous turn"
              onPress={() => {
                const target = chat();
                const { codex } = target;
                const thread = (app.chinese() ? "线程 " : "Thread ") + codex.threadId();
                app.prompt.set({
                  title: "Review previous turn",
                  body: [
                    thread,
                    codex.turnId(),
                    app.path(target.project()),
                    t("Confirm only after checking the thread and files. Nothing will be resent."),
                  ].filter(Boolean).join("\n"),
                  action: "I checked",
                  accept: () => codex.acknowledgeReview(),
                });
              }}
            />
          </View>
        </If>
        <Each of={chat().codex.approvals().slice(0, 1)}>
          {(a) => <ApprovalBar app={app} chat={chat()} request={a()} />}
        </Each>
        <If when={!chat().codex.approvals().length}>
          <View
            class="rounded-[26px] bg-[#f2f2f2] dark:bg-[#282828]"
            testID="pill"
            style={
              expanded()
                ? { minHeight: 124, paddingTop: 17, paddingBottom: 11, gap: 8 }
                : { height: 49, flexDirection: "row", alignItems: "center" }
            }
            onLayout={(e) => width.set(e.bounds.size.width)}
          >
            <If when={chat().images().length}>
              <View class="px-4">
                <Images
                  files={chat().images()}
                  app={app}
                  remove={(f) => chat().images.update((fs) => fs.filter((image) => image !== f))}
                />
              </View>
            </If>
            <If when={chat().files().length}>
              <View class="flex-row flex-wrap gap-1 px-4">
                <Each of={chat().files()}>
                  {(file) => (
                    <Button
                      class={row + " gap-1 bg-[#e1e1e1] dark:bg-[#383838] px-2 py-1"}
                      onPress={() =>
                        chat().files.update((list) => list.filter((f) => f !== file()))
                      }
                    >
                      <Icon name="document" size={12} />
                      <Label size={12}>{file()}</Label>
                      <Icon name="close" size={12} />
                    </Button>
                  )}
                </Each>
              </View>
            </If>
            <Input
              ref={(node) => (editor = node)}
              autoFocus
              accessibilityLabel="Message"
              testID="message"
              multiline
              class="mx-[17px]"
              placeholder={t("Do anything…")}
              value={chat().draft()}
              submitBehavior="submit"
              style={{
                fontFamily: font.regular,
                fontSize: 14,
                fontWeight: 400,
                lineHeight: 23,
                color: foreground(ink),
                placeholderColor: "#868686",
                flex: expanded() ? undefined : 1,
                height: expanded()
                  ? Math.min(Math.max(height(), 56), p.short && chat().approval() ? 56 : 240)
                  : 23,
              }}
              onContentSizeChange={(e) => height.set(e.size.height)}
              onChange={(e) => {
                hidden.set(false);
                active.set(0);
                chat().draft.set(e.value);
              }}
              captureKeys={options().length ? ["ArrowUp", "ArrowDown", "Tab"] : []}
              onKeyDown={(e) => {
                if (!options().length) return;
                if (e.key === "Tab") pick(options()[active()]);
                if (e.key === "ArrowDown" || e.key === "ArrowUp")
                  active.update(
                    (i) =>
                      (i + (e.key === "ArrowUp" ? -1 : 1) + options().length) % options().length,
                  );
              }}
              onSubmit={() => (options()[active()] ? pick(options()[active()]) : app.send())}
            />
            <View
              class={expanded() ? "h-8 self-end justify-center" : "justify-center"}
              onLayout={(e) => actionsWidth.set(e.bounds.size.width - (expanded() ? 4 : 0))}
            >
              <Actions app={app} expanded={expanded()} />
            </View>
            <Text
              class="absolute opacity-0"
              accessibilityElementsHidden
              style={{
                pointerEvents: "none",
                width: Math.max(1, compactWidth()),
                fontFamily: font.regular,
                fontSize: 14,
                lineHeight: 23,
                numberOfLines: 2,
              }}
              onLayout={(e) => wraps.set(e.bounds.size.height > 26)}
            >
              {chat().draft()}
            </Text>
          </View>
        </If>
        <Footer app={app} width={width()} />
        <If when={options().length}>
          <View class="absolute left-[18px] right-[18px] bottom-full bg-[#ffffff] dark:bg-[#181818] border border-[#dedede] dark:border-[#343434] shadow-xl p-1.5 rounded-xl mb-1">
            <Caption>{token().startsWith("@") ? "Files" : "Commands"}</Caption>
            <Each of={options()}>
              {(name, i) => (
                <Item
                  name={name()}
                  icon={name().startsWith("/") ? "terminal" : "document"}
                  active={active() === i()}
                  onPress={() => pick(name())}
                />
              )}
            </Each>
          </View>
        </If>
      </View>
    </returnToComposer.Provider>
  );
}
