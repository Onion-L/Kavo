import { cleanup, effect, keymap, Scroll, signal, View, type InputRef, type ViewRef } from "nsh";
import { Button, Input } from "nsh/base";
import { Tooltip } from "../../ui";
import { Action, font, Icon, Label, muted, t, tones } from "../controls";
import type { Chat, Daily } from "../daily";
import { menuCursor } from "../menu";
import { Body, Item, Pill, Popup, returnToComposer } from "../overlays";
import { ModelPicker } from "./ModelPicker";
import { ReferencePicker, References, references } from "./References";

function Permissions(p: {
  app: Daily;
  chat: Chat;
  active: boolean;
  change: (open: boolean) => void;
}) {
  const { app, chat } = p;
  const focus = returnToComposer();
  const options = () =>
    app.canConfirm() ? (["readOnly", "confirm"] as const) : (["readOnly"] as const);
  function choose(index: number) {
    const mode = options()[index];
    if (!mode || app.chat() !== chat) return;
    chat.codex.mode.set(mode);
    p.change(false);
    focus();
  }
  const cursor = menuCursor(
    () => p.active,
    () => options().length,
    () => options().findIndex((mode) => mode === chat.codex.mode()),
    choose,
    false,
  );
  const title = (mode: string) => (mode === "confirm" ? "Confirm each request" : "Read only");
  return (
    <Popup
      label="permissions"
      above
      end
      width={304}
      class="px-1.5 h-7 gap-1.5"
      open={p.active}
      change={p.change}
      trigger={
        <>
          <Icon name="shield" size={14} />
          <Label color={muted} size={12}>
            {title(chat.codex.mode())}
          </Label>
          <Icon name="down" size={12} />
        </>
      }
    >
      <Each of={options()}>
        {(mode, i) => (
          <Item
            id={"mode-" + mode()}
            name={title(mode())}
            icon="shield"
            active={cursor.active() === i()}
            selected={chat.codex.mode() === mode()}
            onHover={() => cursor.active.set(i())}
            onPress={() => choose(i())}
            detail={
              mode() === "confirm"
                ? "Confirm requested operations one at a time."
                : "Run in a read-only sandbox without escalation."
            }
          />
        )}
      </Each>
      <View class="px-2 py-1">
        <Body>This chat only · applies from the next turn</Body>
      </View>
    </Popup>
  );
}

export function Composer(p: {
  app: Daily;
  chat: Chat;
  editor: (ref: InputRef) => void;
  height: number;
  branch: string;
  blocked: boolean;
  capture: (active: boolean) => void;
}) {
  const { app, chat } = p;
  const { codex } = chat;
  const width = signal(736);
  const content = signal(24);
  const focused = signal(false);
  const refreshing = signal(false);
  const loading = () => refreshing() || codex.loading();
  const menu = signal<"model" | "permissions">();
  const composing = signal(false);
  let committed = -Infinity;
  let input: InputRef;
  let selection: { start: number; end: number } | undefined;
  let composer!: ViewRef;
  const files = references(app, chat, composing, focus);
  let frame = 0;
  function focus(caret?: number) {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (!p.blocked && !menu() && app.chat() === chat) {
        input.focus();
        if (caret !== undefined) input.setSelection(caret);
      }
    });
  }
  cleanup(() => {
    cancelAnimationFrame(frame);
    p.capture(false);
  });
  function setMenu(name: "model" | "permissions", open: boolean) {
    if (open) {
      files.close();
      menu.set(name);
    } else if (menu() === name) menu.set(undefined);
  }
  effect(() => {
    if (p.blocked) {
      files.close();
      menu.set(undefined);
    }
    p.capture(!!menu() || composing() || files.active());
  });
  effect(() => {
    if (p.blocked || menu() || composing() || files.active() || app.right() || !chat.busy()) return;
    return keymap.bind("escape", () => app.cancel(chat), { when: "always" });
  });
  const canSend = () =>
    !p.blocked &&
    !chat.busy() &&
    !codex.needsReview() &&
    !loading() &&
    !chat.modelError() &&
    !composing() &&
    !files.active() &&
    !!(chat.draft().trim() || chat.files().length);
  function send() {
    if (!canSend() || app.chat() !== chat || menu()) return;
    void app.send(chat);
    focus();
  }
  function submit() {
    // A single Enter can commit a marked character and also reach onSubmit.
    if (composing() || Date.now() - committed < 120) return;
    if (files.active()) return files.cursor.submit();
    send();
  }
  async function retry() {
    if (loading()) return;
    // The directory check runs before the native catalog starts loading.
    refreshing.set(true);
    try {
      await app.loadModels(chat);
    } finally {
      refreshing.set(false);
    }
  }
  const compact = () => !!codex.approvals().length && p.height < 680;
  const textHeight = () =>
    Math.min(Math.max(content(), compact() ? 26 : 46), compact() ? 48 : Math.floor(p.height / 4));
  const notice = () => chat.error() || chat.modelError();
  return (
    <returnToComposer.Provider value={focus}>
      <If when={notice() && menu() !== "model"}>
        <View class="flex-row gap-2 items-center px-2 mb-2">
          <Icon name="info" color={tones().error} />
          <Scroll class="flex-1 max-h-[56px]">
            <View selectable>
              <Body color={tones().error} size={13}>
                {notice()}
              </Body>
            </View>
          </Scroll>
          <If when={chat.modelError()}>
            <Pill
              label="Retry"
              id="model-retry"
              icon="refresh"
              disabled={loading()}
              onPress={retry}
            />
          </If>
          <If when={chat.error()}>
            <Action label="Close" icon="close" onPress={() => chat.error.set("")} />
          </If>
        </View>
      </If>
      <View
        class="bg-[#222426] border rounded-2xl px-3"
        testID="composer"
        ref={(node) => (composer = node)}
        style={{
          borderColor: focused() ? "#555B60" : "#34373A",
          paddingVertical: compact() ? 8 : 12,
        }}
        onLayout={(e) => width.set(e.bounds.size.width)}
      >
        <References chat={chat} focus={focus} />
        <If when={files.active()}>
          <ReferencePicker picker={files} anchor={composer} height={p.height} />
        </If>
        <Input
          multiline
          autoFocus
          testID="message"
          accessibilityLabel="Message"
          ref={(node) => {
            input = node;
            p.editor(node);
          }}
          placeholder={t("Do anything…")}
          value={chat.draft()}
          submitBehavior="submit"
          class="mx-1"
          style={{
            height: textHeight(),
            fontFamily: font.regular,
            fontSize: 15,
            lineHeight: 24,
            color: "#E9EAEC",
            placeholderColor: "#A2A7AD",
          }}
          onContentSizeChange={(e) => content.set(e.size.height)}
          onSelectionChange={(range) => (selection = range)}
          onChange={(e) => {
            files.edit(e.value, selection);
            selection = undefined;
          }}
          onCompositionChange={(e) => {
            if (composing() && !e.composing) committed = Date.now();
            composing.set(e.composing);
          }}
          onFocus={() => focused.set(true)}
          onBlur={() => focused.set(false)}
          onSubmit={submit}
        />
        <View class="flex-row items-center gap-1.5 h-8" style={{ marginTop: compact() ? 4 : 8 }}>
          <Button
            testID="attachment"
            accessibilityLabel={t("Reference a project file")}
            tooltip={<Tooltip>{t("Reference a project file")}</Tooltip>}
            class="size-8 items-center justify-center rounded-lg hover:bg-[#FFFFFF12]"
            onPress={files.browse}
          >
            <Icon name="clip" size={17} />
          </Button>
          <View class="flex-1" />
          <If when={chat.messages().length || chat.busy()}>
            <Label size={11} color={muted}>
              Next turn
            </Label>
          </If>
          <ModelPicker
            app={app}
            chat={chat}
            active={menu() === "model"}
            compact={width() < 548}
            height={p.height}
            loading={loading()}
            change={(v) => setMenu("model", v)}
            focus={focus}
            retry={retry}
          />
          <If
            when={chat.busy()}
            else={
              <Button
                testID="send"
                accessibilityLabel={t("Send")}
                disabled={!canSend()}
                class="size-8 items-center justify-center rounded-full bg-[#7ADBC3] hover:bg-[#92E5CF] active:opacity-80 disabled:bg-[#3B3E42]"
                onPress={send}
              >
                <Icon name="up" size={19} color={canSend() ? "#142421" : "#A2A7AD"} />
              </Button>
            }
          >
            <Button
              testID="stop"
              accessibilityLabel={t("Stop")}
              disabled={codex.stopping()}
              class="size-8 items-center justify-center rounded-full bg-[#E9EAEC] active:opacity-80 disabled:opacity-40"
              onPress={() => app.cancel(chat)}
            >
              <View class="size-3 rounded-[2px] bg-[#0E0F10]" />
            </Button>
          </If>
        </View>
      </View>
      <View class="flex-row items-center mt-1 h-7 px-1 gap-3">
        <View
          class="flex-row items-center gap-1.5 shrink"
          tooltip={<Tooltip>{chat.project.path}</Tooltip>}
        >
          <Icon name="folder" size={14} />
          <View class="shrink">
            <Label literal middle size={12} color={muted}>
              {chat.project.path}
            </Label>
          </View>
        </View>
        <If when={p.branch}>
          <View class="flex-row gap-1 items-center max-w-[30%]">
            <Icon name="branch" size={13} />
            <View class="shrink">
              <Label literal middle color={muted} size={12}>
                {p.branch}
              </Label>
            </View>
          </View>
        </If>
        <Permissions
          app={app}
          chat={chat}
          active={menu() === "permissions"}
          change={(v) => setMenu("permissions", v)}
        />
      </View>
    </returnToComposer.Provider>
  );
}
