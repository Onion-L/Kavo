import { cleanup, effect, keymap, Scroll, signal, View, type InputRef, type ViewRef } from "nsh";
import { Button, Input } from "nsh/base";
import { Tooltip } from "../../ui";
import { Action, font, Icon, Label, muted, t, tones } from "../controls";
import { isStandalone, type Chat, type Daily } from "../daily";
import { pressStyle, pressTransition } from "../motion";
import { menuCursor } from "../menu";
import { Body, Item, Pill, Popup, returnToComposer } from "../overlays";
import type { Harness } from "../contracts";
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
      animate
      label="permissions"
      above
      end
      width={304}
      class="px-1.5 h-7 gap-1.5"
      open={p.active}
      change={p.change}
      trigger={
        <>
          <Icon name={chat.codex.mode() === "confirm" ? "shield" : "eye"} size={14} />
          <Label color={muted} size={12}>
            {title(chat.codex.mode())}
          </Label>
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
              chat.codex.harness() === "opencode"
                ? mode() === "confirm" ? "逐次确认项目内单文件修改，禁用命令。" : "允许读取项目，禁止编辑和执行命令。"
                : mode() === "confirm"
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
  onProject: () => void;
  configure: (h: Harness) => void;
  blocked: boolean;
  capture: (active: boolean) => void;
}) {
  const { app, chat } = p;
  const { codex } = chat;
  const solo = isStandalone(chat.project);
  const projectLabel = () => {
    if (solo) return "独立工作区";
    return chat.messages().length ? t("Local working copy") : chat.project.name;
  };
  const width = signal(736);
  const hint = () => {
    const base = t("Ask anything. Type @ to reference a file");
    if (width() < 548) return base;
    return base + t(", {model} to choose a model, {newline} for a new line")
      .replace("{model}", keymap.label("alt+m"))
      .replace("{newline}", keymap.label("shift+enter"));
  };
  const content = signal(24);
  const focused = signal(false);
  const refreshing = signal<Harness>();
  const loading = () => refreshing() === codex.harness() || codex.loading();
  const menu = signal<"model" | "permissions">();
  const modelByButton = signal(false);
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
  function setMenu(name: "model" | "permissions", open: boolean, byButton = false) {
    if (open) {
      files.close();
      modelByButton.set(byButton);
      menu.set(name);
      if (name === "model" && !codex.options().length && !chat.modelError()) void discover(false);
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
    if (p.blocked || menu() || composing() || files.active()) return;
    return keymap.bind("alt+m", () => setMenu("model", true), { when: "always" });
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
    !menu() &&
    !files.active() &&
    !!(chat.draft().trim() || chat.files().length);
  function send() {
    if (!canSend() || app.chat() !== chat) return;
    void app.send(chat);
    focus();
  }
  function submit() {
    // A single Enter can commit a marked character and also reach onSubmit.
    if (composing() || Date.now() - committed < 120) return;
    if (files.active()) return files.cursor.submit();
    send();
  }
  const retry = () => discover(true);
  async function discover(refresh: boolean) {
    if (loading()) return;
    // The directory check runs before the native catalog starts loading.
    const source = codex.harness();
    refreshing.set(source);
    try {
      await app.loadModels(chat, refresh);
    } finally {
      if (source === refreshing()) refreshing.set(undefined);
    }
  }
  const compact = () => !!codex.approvals().length && p.height < 680;
  const textHeight = () =>
    Math.min(Math.max(content(), compact() ? 26 : 42), compact() ? 48 : Math.floor(p.height / 4));
  const conflict = () => chat.error() || chat.modelError() ? undefined : app.writerConflict(chat);
  const notice = () => chat.error() || chat.modelError() || conflict()?.message;
  function openWriter() {
    const owner = conflict()?.owner;
    if (owner && app.chat() === chat && !p.blocked) {
      chat.writerId.set("");
      app.select(owner);
    }
  }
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
          <If when={conflict()?.owner}>
            <Pill id="open-writer" label="查看占用会话" onPress={openWriter} />
          </If>
          <If when={chat.error() || conflict()}>
            <Action label="Close" icon="close" onPress={() => {
              chat.error.set("");
              chat.writerId.set("");
            }} />
          </If>
        </View>
      </If>
      <View
        class="bg-[#242424] border rounded-2xl px-[7px]"
        testID="composer"
        ref={(node) => (composer = node)}
        style={{
          borderColor: "#373737",
          borderTopColor: focused() || menu() || files.active() ? "#464646" : "#373737",
          borderBottomColor: "#343434",
          boxShadow: "0 2px 4px #00000055, 0 1px 2px #00000040",
          paddingTop: compact() ? 8 : 15,
          paddingBottom: 8,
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
          placeholder={hint()}
          value={chat.draft()}
          submitBehavior="submit"
          class="mx-2"
          style={{
            height: textHeight(),
            fontFamily: font.regular,
            fontSize: 14,
            lineHeight: 24,
            color: "#FAFAFA",
            placeholderColor: "#808080",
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
          onFocus={() => {
            focused.set(true);
            menu.set(undefined);
          }}
          onBlur={() => focused.set(false)}
          onSubmit={submit}
        />
        <View class="flex-row items-center gap-2 h-8" style={{ marginTop: compact() ? 4 : 13 }}>
          <Button
            testID="attachment"
            style={pressTransition}
            activeStyle={pressStyle()}
            accessibilityLabel={t("Reference a project file")}
            tooltip={<Tooltip>{t("Reference a project file")}</Tooltip>}
            class="size-8 items-center justify-center rounded-lg hover:bg-[#FFFFFF12]"
            onPress={() => {
              menu.set(undefined);
              files.browse();
            }}
          >
            <Icon name="clip" size={16} color="#808080" />
          </Button>
          <View class="flex-1" />
          <ModelPicker
            app={app}
            chat={chat}
            animate={modelByButton()}
            active={menu() === "model"}
            compact={width() < 548}
            anchor={composer}
            loading={loading()}
            change={(v) => setMenu("model", v, true)}
            focus={focus}
            configure={p.configure}
          />
          <If
            when={chat.busy()}
            else={
              <Button
                testID="send"
                activeStyle={pressStyle()}
                accessibilityLabel={t("Send")}
                disabled={!canSend()}
                class="size-8 items-center justify-center rounded-full bg-[#EEEEEE] hover:bg-white active:opacity-80 disabled:bg-[#808080]"
                style={{
                  ...pressTransition,
                  backgroundImage: canSend() ? undefined : "linear-gradient(to bottom, #909090, #6E6E6E)",
                }}
                onPress={send}
              >
                <Icon name="up" size={16} color={canSend() ? "#171717" : "#1F1F1F"} />
              </Button>
            }
          >
            <Button
              testID="stop"
              style={pressTransition}
              activeStyle={pressStyle()}
              accessibilityLabel={t("Stop")}
              disabled={codex.stopping()}
              class="size-8 items-center justify-center rounded-full bg-[#EEEEEE] active:opacity-80 disabled:opacity-40"
              onPress={() => app.cancel(chat)}
            >
              <View class="size-3 rounded-[2px] bg-[#171717]" />
            </Button>
          </If>
        </View>
      </View>
      <View class="flex-row items-center pt-2 h-[35px] px-2 gap-2.5">
        <If when={!solo || chat.messages().length}>
          <Button
            testID="composer-project"
            onPress={p.onProject}
            accessibilityLabel={chat.project.path}
            class="flex-row items-center gap-1.5 shrink max-w-[45%] px-1.5 h-[26px] rounded-[7px] hover:bg-[#FFFFFF0C]"
            tooltip={<Tooltip>{chat.project.path}</Tooltip>}
          >
            <Icon name="folder" size={13} />
            <View class="shrink">
              <Label literal middle size={12} color={muted}>
                {projectLabel()}
              </Label>
            </View>
          </Button>
        </If>
        <View class="flex-1" />
        <If when={!solo && p.branch}>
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
