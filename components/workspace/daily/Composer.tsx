import { cleanup, computed, effect, keymap, linkedSignal, Picker, platform, Scroll, signal, Text, untracked, View, type Bounds, type ViewRef } from "nsh";
import { Button, Dialog, Input } from "nsh/base";
import { Tooltip } from "../../ui";
import { Action, font, Icon, Label, muted, t, tc, tones, foreground, themePalette } from "../controls";
import { fontSizes } from "../themeBridge";
import { isStandalone, type Chat, type Daily } from "../daily";
import { pressClass, pressTransition } from "../motion";
import { menuCursor } from "../menu";
import { ActionMenu, Body, Item, Pill, returnToComposer } from "../overlays";
import { cliPermissions, type Harness, type Settings } from "../contracts";
import { HandoffEditor } from "./HandoffEditor";
import { harnessLabel } from "../handoff";
import { ModelPicker } from "./ModelPicker";
import { cliPermissionNotice } from "./providerStatus";
import { SkillEditor, type ComposerRef } from "./SkillEditor";
import { commands, CommandPicker } from "./Commands";
import { ContextMeter } from "./ContextMeter";
import { ComposerMascot } from "./ComposerMascot";
import { Attachments } from "./Attachments";
import { ReviewCards } from "./ReviewCards";
import { QuoteChips, ReplyBanner } from "./Quotes";
import { TaskChips } from "./BackgroundTasks";
import { MessageQueue } from "./MessageQueue";
import { canQueue, composerKeys } from "./followUp";
import { GoalCard } from "./GoalCard";
import { backgroundRecords, taskState } from "./tasks";
import { linkedPrompt } from "./timeline";
import { ReferencePicker, References, references } from "./References";

const fileLimit = 12 * 1024 * 1024;
const modes = ["confirm", "autoEdit", "fullAccess", "readOnly"] as const;
type SelectableMode = (typeof modes)[number];
const permissions = {
  readOnly: { label: "只读", icon: "eye", tint: undefined },
  confirm: { label: "逐次确认", icon: "shield", tint: undefined },
  autoEdit: { label: "自动编辑", icon: "pen", tint: "#5DA7FF" },
  fullAccess: { label: "完全访问", icon: "lock", tint: "#F59E0B" },
} as const;

function permissionHint(mode: SelectableMode, source: Harness) {
  if (cliPermissions(source)) return mode === "fullAccess" ? "按本机配置直接执行命令和修改文件" : "确认本机 CLI 权限前暂停发送";
  if (source === "pi" && mode === "readOnly") return "仅开放读取工具，不执行命令或写入";
  switch (mode) {
    case "readOnly":
      return "仅允许只读操作，可与同目录的写入任务并行";
    case "confirm":
      return source !== "codex" ? "修改文件和执行命令前询问" : "修改文件和执行非可信命令前询问";
    case "autoEdit":
      return source === "opencode" || source === "pi" ? "自动编辑项目文件，执行命令前询问。新会话沿用" : "可自动编辑项目文件并在沙箱内执行命令";
    case "fullAccess":
      return "可修改项目外文件、执行命令，无需确认";
  }
}

type ElevatedMode = "autoEdit" | "fullAccess";

function PermissionDialog(p: {
  mode: ElevatedMode;
  source: Harness;
  close: () => void;
  allow: () => void;
}) {
  const full = p.mode === "fullAccess";
  const action = cliPermissions(p.source) ? "使用本机 CLI 权限" : "允许" + permissions[p.mode].label;
  const message = (cliPermissions(p.source)
    ? harnessLabel(p.source) + " 将按本机配置运行，可能无需审批即可执行命令、联网和修改项目外文件。"
    : p.source === "pi" && !full
    ? "Pi 可直接编辑已核对的工作区文件，执行命令仍需逐次确认。"
    : full
    ? "从下一轮起，" + harnessLabel(p.source) + " 可直接修改项目外的文件、执行命令和联网，无需再次确认。"
    : "从下一轮起，Codex 可直接修改项目文件，并在沙箱内执行命令。")
    + "从这里新建的会话会沿用此权限，包括其他项目。";
  return (
    <Dialog
      open
      role="alertdialog"
      testID="permission-dialog"
      backdropTestID="permission-backdrop"
      animation="fade"
      accessibilityLabel={action + "？"}
      accessibilityDescription={message}
      onOpenChange={(e) => { if (!e.open) p.close(); }}
      backdropClass="bg-black/60"
      class="m-auto w-[420px] max-w-[92%] p-5 gap-3 rounded-2xl bg-surface border border-line shadow-xl"
    >
      <Label size={16} weight={500}>{action + "？"}</Label>
      <Body size={13}>{message}</Body>
      <View class="flex-row gap-2 justify-end mt-2">
        <Pill id="cancel-permission" label="取消" onPress={p.close} />
        <Button
          testID="allow-permission"
          accessibilityLabel={action}
          class={"h-[30px] px-3 rounded-lg justify-center hover:opacity-90 " + pressClass}
          style={{ ...pressTransition, backgroundColor: full ? themePalette().danger : themePalette().primary }}
          onPress={p.allow}
        >
          <Label size={12.5} weight={500} color={full ? themePalette().onDanger : themePalette().onPrimary}>
            {action}
          </Label>
        </Button>
      </View>
    </Dialog>
  );
}

function permissionModes(app: Daily, chat: Chat) {
  const h = chat.nextHarness();
  if (cliPermissions(h)) return ["confirm", "fullAccess"] as SelectableMode[];
  if (h === "pi") return ["readOnly", "confirm", "autoEdit", "fullAccess"] as SelectableMode[];
  if (h === "glm") return ["confirm", "fullAccess", "readOnly"] as SelectableMode[];
  const list = modes.slice(0, h === "claude" ? 1 : 3);
  if ((chat.handoff()?.settings.mode ?? chat.codex.mode()) === "readOnly" || app.concurrent(chat)) list.push("readOnly");
  return list;
}

function Permissions(p: {
  app: Daily;
  chat: Chat;
  active: boolean;
  change: (open: boolean) => void;
}) {
  const { app, chat } = p;
  const focus = returnToComposer();
  const warning = signal<{ mode: ElevatedMode; source: Harness; handoff: ReturnType<Chat["handoff"]> }>();
  effect(() => { if (!p.active) warning.set(undefined); });
  const selected = (): SelectableMode => chat.handoff()?.settings.mode ?? chat.codex.mode();
  const available = () => permissionModes(app, chat);
  const label = (mode: SelectableMode) => cliPermissions(chat.nextHarness())
    ? mode === "fullAccess" ? "CLI 权限" : "权限未确认"
    : permissions[mode].label;
  const current = () => permissions[selected()];
  function close() {
    p.change(false);
    focus();
  }
  function apply(mode: Settings["mode"]) {
    if (!p.active || app.chat() !== chat) return;
    const staged = chat.handoff();
    if (staged) chat.handoff.set({ ...staged, settings: { ...staged.settings, mode } });
    else {
      if (mode !== chat.codex.mode()) chat.queueAfter.set(undefined);
      chat.codex.mode.set(mode);
    }
    if (mode === "readOnly") chat.writerId.set("");
    if (mode === "fullAccess" && chat.error() === cliPermissionNotice(chat.nextHarness())) chat.error.set("");
    close();
  }
  function choose(index: number) {
    const mode = available()[index];
    if (!mode || warning()) return;
    const currentMode = selected();
    if (
      currentMode !== mode && currentMode !== "fullAccess" &&
      (mode === "fullAccess" || (mode === "autoEdit" && (chat.nextHarness() === "codex" || chat.nextHarness() === "pi")))
    ) {
      warning.set({ mode, source: chat.nextHarness(), handoff: chat.handoff() });
      return;
    }
    apply(mode);
  }
  const menuOpen = () => p.active && !warning();
  const cursor = menuCursor(menuOpen, () => available().length, () => available().indexOf(selected()), choose, false);
  return (
    <>
      <ActionMenu
        hint={"权限  " + keymap.label("alt+p")}
        label="permissions"
        above
        width={292}
        class="px-2 h-8 gap-1.5 rounded-lg shrink-0"
        open={menuOpen()}
        change={p.change}
        trigger={
          <>
            <Icon name={current().icon} size={14} color={current().tint ?? "#9A9A9A"} />
            <Label color={current().tint ?? muted} size={12.5}>{label(selected())}</Label>
          </>
        }
      >
        <View class="px-2 pt-1 pb-0.5">
          <Label size={11.5} color={muted}>权限</Label>
        </View>
        <Each of={available()}>
          {(mode, i) => (
            <Item
              id={"mode-" + mode()}
              name={label(mode())}
              icon={permissions[mode()].icon}
              tint={permissions[mode()].tint}
              detail={permissionHint(mode(), chat.nextHarness())}
              active={cursor.active() === i()}
              selected={selected() === mode()}
              onHover={() => cursor.active.set(i())}
              onPress={() => choose(i())}
            />
          )}
        </Each>
      </ActionMenu>
      <If when={p.active ? warning() : undefined}>
        {(request) => (
          <PermissionDialog
            mode={request().mode}
            source={request().source}
            close={close}
            allow={() => {
              const pending = request();
              if (pending.source !== chat.nextHarness() || pending.handoff !== chat.handoff()) {
                close();
                return;
              }
              apply(pending.mode);
            }}
          />
        )}
      </If>
    </>
  );
}

export function Composer(p: {
  app: Daily;
  chat: Chat;
  editor: (ref: ComposerRef) => void;
  discardOnSwitch: () => void;
  height: number;
  branch: string;
  configure: (h: Harness) => void;
  openLimits: () => void;
  worktrees: () => void;
  onEditQuote?: (id: string, anchor: Bounds) => void;
  onJumpToReply?: (start: number) => void;
  finding?: boolean;
  blocked: boolean;
  capture: (active: boolean) => void;
}) {
  const { app, chat } = p;
  const { codex } = chat;
  const goal = () => (!chat.fresh() && codex.harness() === "codex" ? codex.goal() : undefined);
  function goalCommand(text: string) {
    if (!chat.busy() || chat.queueEdit()) {
      void app.sendControl(chat, text);
      return;
    }
    app.cancel(chat);
    let done = false;
    effect(() => {
      if (done || chat.busy()) return;
      done = true;
      if (chat.log.turns.at(-1)?.status === "interrupted") {
        void app.sendControl(chat, text);
      }
    });
  }
  function editGoal() {
    const current = goal();
    if (!current) return;
    void app.sendControl(chat, "/goal " + current.objective, true);
    focus();
  }
  const solo = isStandalone(chat.project);
  const keys = computed(() => composerKeys(app.device.values().commandEnter));
  const width = signal(736);
  const hint = () => {
    if (!app.device.values().hints) return "想问什么都可以。";
    const base = t("Ask anything. Type @ to reference a file") + "，/ 指令，$ 技能";
    if (width() < 548) return base;
    if (app.device.values().commandEnter) return base + "，" + keymap.label("mod+enter") + " 发送";
    return base + t(", {model} to choose a model, {newline} for a new line")
      .replace("{model}", keymap.label("alt+m"))
      .replace("{newline}", keymap.label("shift+enter"));
  };
  const drawHint = platform.os === "macos";
  const promptStyle = () => ({
    fontFamily: platform.os === "macos" && font.prompt === "Geist" ? "Geist, system-ui" : font.prompt,
    fontSize: fontSizes().prompt(),
    lineHeight: fontSizes().promptLine(),
  });
  const content = signal(24);
  const focused = signal(false);
  const refreshing = signal<Harness>();
  const models = () => codex.models(chat.nextHarness());
  const loading = () => refreshing() === chat.nextHarness() || models().loading();
  type Menu = "model" | "permissions" | "context" | "handoff";
  const menu = signal<Menu>();
  const modelByButton = signal(false);
  const queueModelAnchor = signal<ViewRef>();
  const composing = signal(false);
  let committed = -Infinity;
  const isCurrent = () => app.chat() === chat;
  let input: ComposerRef;
  let editorHandle: ComposerRef | undefined;
  let awaitingFocus = untracked(isCurrent);
  let selection: { start: number; end: number } | undefined;
  let composer!: ViewRef;
  let attachmentButton: ViewRef | undefined;
  const files = references(app, chat, composing, focus);
  const slash = commands(app, chat, composing, focus, (name) => {
    if (name !== "usage-limits") setMenu(name, true);
    else if (!chat.handoff() && codex.quota().length) setMenu("context", true);
    else p.openLimits();
  }, () => permissionModes(app, chat).length > 1);
  let resetOnSwitch = false;
  const showInput = linkedSignal(() => isCurrent() || !resetOnSwitch);
  effect(() => {
    if (isCurrent() || !resetOnSwitch || platform.os !== "macos") return;
    const frame = requestAnimationFrame(() => showInput.set(true));
    return () => cancelAnimationFrame(frame);
  });
  function requestInputFocus() {
    if (!focused()) awaitingFocus = true;
    input.focus();
  }
  function onEditorFocus(active: boolean) {
    focused.set(active);
    if (!active) return;
    if (awaitingFocus) {
      awaitingFocus = false;
      return;
    }
    menu.set(undefined);
  }
  function register(node: ComposerRef) {
    resetOnSwitch = false;
    selection = undefined;
    input = node;
    editorHandle = { focus: requestInputFocus, setSelection: (offset) => node.setSelection(offset) };
    if (isCurrent()) p.editor(editorHandle);
  }
  effect(() => {
    if (isCurrent() && editorHandle && !resetOnSwitch) p.editor(editorHandle);
  });
  function edit(value: string) {
    if (!isCurrent()) {
      chat.editDraft(value);
      return;
    }
    if (menu()) menu.set(undefined);
    resetOnSwitch = true;
    const before = chat.draft();
    const linked = !before && !composing() ? linkedPrompt(value) : undefined;
    if (linked) {
      files.close();
      slash.close();
      selection = undefined;
      chat.editDraft(linked, []);
      focus(linked.length);
      return;
    }
    const wasRich = slash.rich();
    files.edit(value, selection);
    if (files.trigger()) slash.close();
    else slash.edit(before, value, wasRich, selection);
    selection = undefined;
  }
  function compose(active: boolean) {
    if (active) p.discardOnSwitch();
    if (composing() && !active) committed = Date.now();
    composing.set(active);
  }
  function paste(files: File[], tooLarge: number, uris: number) {
    if (tooLarge) chat.error.set("单个附件不能超过 12 MiB。");
    else if (files.length) void app.attachFiles(chat, files);
    else if (uris) chat.error.set("请用回形针中的「添加本机附件」选择本机文件。");
  }
  let mounted = true;
  async function pick() {
    try {
      const picked = await Picker.pickFiles({ multiple: true, maxSize: fileLimit });
      if (mounted && app.chat() === chat) await app.attachFiles(chat, picked.map((f) => f.file));
    } catch {
      if (mounted) chat.error.set("无法打开所选附件。");
    } finally {
      if (mounted) focus();
    }
  }
  let frame = 0;
  function focus(caret?: number) {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (!p.blocked && !menu() && app.chat() === chat) {
        requestInputFocus();
        if (caret !== undefined) input.setSelection(caret);
      }
    });
  }
  cleanup(() => {
    chat.queueChoosing.set(undefined);
    mounted = false;
    cancelAnimationFrame(frame);
    p.capture(false);
  });
  function setMenu(name: Menu, open: boolean, byButton = false) {
    if (!open || name !== "model") {
      chat.queueChoosing.set(undefined);
      queueModelAnchor.set(undefined);
    }
    if (open) {
      cancelAnimationFrame(frame);
      files.close();
      slash.close();
      modelByButton.set(byButton);
      menu.set(name);
      if (name === "model" && !chat.queueChoosing() && !models().choices().length && !chat.modelError()) void discover(false);
    } else if (menu() === name) menu.set(undefined);
  }
  effect(() => {
    if (p.blocked) {
      files.close();
      slash.close();
      chat.queueChoosing.set(undefined);
      menu.set(undefined);
    }
    p.capture(!!menu() || composing() || files.active() || slash.active());
  });
  effect(() => {
    if (p.blocked || menu() || composing() || files.active()) return;
    return keymap.bind({
      "alt+m": () => setMenu("model", true),
      "alt+p": () => setMenu("permissions", true),
      "mod+shift+o": () => { if (!slash.active()) void pick(); },
    }, { when: "always" });
  });
  effect(() => {
    if (p.blocked || p.finding || menu() || composing() || files.active() || slash.active() || app.right()) return;
    if (chat.busy() && !chat.queueEdit()) return keymap.bind("escape", () => app.cancel(chat), { when: "always" });
  });
  effect(() => {
    if (!focused() || p.blocked || menu() || composing() || files.active() || slash.active() ||
        !chat.queued().length || chat.queueEdit()) return;
    function sendFirst() {
      const item = chat.queued()[0];
      if (item) void app.resumeQueue(chat, item);
    }
    return keymap.bind({
      "alt+up": () => {
        const last = chat.queued().at(-1);
        if (last) app.manageQueue(chat, last, "edit");
      },
      [keys().first]: sendFirst,
      ...(platform.os === "macos" ? { "ctrl+enter": sendFirst } : {}),
    }, { when: "always", overFocused: true });
  });
  const readyInput = () =>
    !p.blocked &&
    !codex.needsReview() &&
    !loading() &&
    !chat.modelError() &&
    !composing() &&
    !menu() &&
    !files.active() && !slash.active() &&
    !chat.importing() &&
    !!(chat.draft().trim() || chat.files().length || chat.quotes().some((q) => !q.reply) || chat.reviews().length || chat.attachments().length);
  const canFollow = () => readyInput() && !app.unsaved() && canQueue(chat);
  const narrowBar = () => width() < 560;
  const queueActionLabel = () => !chat.busy() && !chat.queueEdit() ? (narrowBar() ? "加入" : "加入队列") :
    chat.queueEdit() ? (narrowBar() ? "保存" : "保存修改") : (narrowBar() ? "下一轮" : "下一轮发送");
  const queueActionFullLabel = () => !chat.busy() && !chat.queueEdit() ? "加入队列" :
    chat.queueEdit() ? "保存修改" : "下一轮发送";
  const queueActionHint = () => keymap.label(chat.queueEdit() ? keys().send : keys().queue);
  const canSend = () => !chat.busy() && (chat.queueEdit() ? canFollow() :
    !chat.log.loading() && (!chat.log.before() || !!chat.log.turns.length) && readyInput());
  const canSteer = () => !chat.fresh() && !chat.queueEdit() && !chat.dequeueing() && readyInput() && codex.canSteer() && !!chat.draft().trim() &&
    !chat.draft().trimStart().startsWith("/") && !chat.handoff() && !chat.files().length &&
    !chat.attachments().length && !chat.skills().length && !chat.quotes().length && !chat.reviews().length;
  const queueTooltip = () => chat.busy() && !chat.queueEdit() && !canSteer()
    ? "当前轮无法补充，按 " + keymap.label(keys().send) + " 或 " + queueActionHint() + " 加入队列"
    : queueActionFullLabel() + "  " + queueActionHint();
  const sendTooltip = () => (chat.queueEdit() ? "保存修改" : t("Send")) + "  " + keymap.label(keys().send) +
    (!chat.queueEdit() && canFollow() ? "    加入队列  " + keymap.label(keys().queue) : "");
  function steer() {
    if (!canSteer() || app.chat() !== chat || app.unsaved()) return;
    app.steer(chat);
    focus();
  }
  function queue() {
    if (!canFollow() || app.chat() !== chat) return;
    app.queue(chat);
    focus();
  }
  function send() {
    if (!canSend() || app.chat() !== chat) return;
    if (chat.queueEdit()) return queue();
    if (slash.submitSide() || slash.runLocal()) return;
    void app.send(chat);
    focus();
  }
  function submit() {
    if (!isCurrent() || composing() || Date.now() - committed < 120) return;
    if (files.active()) return files.cursor.submit();
    if (!p.blocked && slash.submitSide()) return;
    if (slash.active()) {
      if (chat.draft() !== "/compact" && chat.draft() !== "/goal") return slash.cursor.submit();
      slash.close();
    }
    if (chat.queueEdit()) return queue();
    if (!chat.busy()) return send();
    if (canSteer()) return steer();
    queue();
  }
  effect(() => {
    if (!focused() || p.blocked || menu() || composing() || files.active()) return;
    return keymap.bind({
      [keys().queue]: () => {
        if (!slash.active() && Date.now() - committed >= 120) queue();
      },
      ...(app.device.values().commandEnter ? { "mod+enter": submit } : {}),
    }, { when: "always", overFocused: true });
  });
  const retry = () => discover(true);
  async function discover(refresh: boolean) {
    if (loading()) return;
    const source = chat.nextHarness();
    refreshing.set(source);
    try {
      await app.loadModels(chat, refresh);
    } finally {
      if (source === refreshing()) refreshing.set(undefined);
    }
  }
  const compact = () => codex.waiting() && p.height < 680;
  const minHeight = () => compact() ? 26 : 42;
  const maxHeight = () => compact() ? 48 : Math.floor(p.height / 4);
  const textHeight = () => Math.min(Math.max(content(), minHeight()), maxHeight());
  const overflow = signal<{ prefix: string; width: number; family: string | undefined; font: number; limit: number }>();
  const maxLines = () => Math.max(1, Math.ceil(maxHeight() / fontSizes().promptLine()));
  function measuredOverflow(text: string, height: number) {
    const lineHeight = fontSizes().promptLine();
    const full = { prefix: text, limit: height - lineHeight };
    if (font.prompt !== "Geist" || width() <= 0) return full;
    const minAdvance = fontSizes().prompt() / 8;
    const maxGlyphs = Math.ceil(width() * maxLines() / minAdvance);
    if (text.length <= 2 * maxGlyphs) return full;
    const prefix = text.slice(0, 2 * maxGlyphs);
    const glyphs = prefix.replace(/[^A-Za-z0-9\u4e00-\u9fff]+/g, "").length;
    if (glyphs <= maxGlyphs) return full;
    const lines = Math.floor((glyphs - 1) * minAdvance / width());
    return { prefix, limit: Math.min(full.limit, lines * lineHeight) };
  }
  const capped = computed(() => {
    if (platform.os !== "macos" || composing()) return false;
    const text = chat.draft();
    const last = overflow();
    if (last && last.width === width() && last.limit >= maxHeight() &&
      last.family === font.prompt && last.font === fontSizes().prompt() && text.startsWith(last.prefix)) return true;
    const lines = maxLines();
    let start = 0;
    for (let i = 0; i < lines; i++) {
      const next = text.indexOf("\n", start);
      if (next < 0) return false;
      start = next + 1;
    }
    return true;
  });
  function measurePrompt(height: number) {
    content.set(height);
    if (platform.os !== "macos") return;
    const text = chat.draft();
    overflow.set(!composing() && text && height > maxHeight() + fontSizes().promptLine()
      ? { ...measuredOverflow(text, height), width: width(), family: font.prompt, font: fontSizes().prompt() }
      : undefined);
  }
  const conflict = () => chat.error() || chat.modelError() ? undefined : app.writerConflict(chat);
  const notice = () => chat.error() || chat.modelError() || conflict()?.message;
  const showMascot = () => app.device.values().showMascot && isCurrent() && width() >= 360 && !chat.busy() && !chat.messages().length &&
    !chat.log.before() && !chat.log.fork?.side && !chat.handoff() && !goal() && !notice();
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
          <If when={chat.error() === cliPermissionNotice(chat.nextHarness())}>
            <Pill id="review-cli-permission" label="查看权限" disabled={p.blocked} onPress={() => setMenu("permissions", true)} />
          </If>
          <If when={chat.modelError() && !chat.error()}>
            <If when={!app.device.values().streamerMode}>
              <Pill id="provider-settings" icon="settings" label="设置" disabled={p.blocked} onPress={() => p.configure(chat.nextHarness())} />
            </If>
            <Pill
              label="Retry"
              id="model-retry"
              icon="refresh"
              disabled={loading()}
              onPress={retry}
            />
          </If>
          <If when={conflict() && !solo}>
            <Pill id="conflict-worktree" label="新建工作树" disabled={p.blocked} onPress={p.worktrees} />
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
      <If when={chat.handoff()}>
        <View class="flex-row items-center gap-2 px-2 mb-1">
          <Label flex size={13} color={muted}>{harnessLabel(codex.harness()) + " → " + harnessLabel(chat.nextHarness())}</Label>
          <Button
            testID="handoff-preview"
            class={"h-7 px-2 justify-center rounded-md hover:bg-hover " + pressClass}
            style={pressTransition}
            disabled={chat.busy()}
            onPress={() => setMenu("handoff", true)}
          >
            <Label size={13} color={tc("#CBCBCB")}>{chat.handoff()?.context.trim() ? "查看交接内容" : "添加交接内容"}</Label>
          </Button>
          <Action label="取消交接" icon="close" disabled={chat.busy()} onPress={() => {
            app.cancelHandoff(chat);
            focus();
          }} />
        </View>
        <If when={menu() === "handoff"}>
          <HandoffEditor chat={chat} close={() => { setMenu("handoff", false); focus(); }} />
        </If>
      </If>
      <If when={chat.fresh()}>
        <View class="flex-row items-center gap-2 px-2 mb-1">
          <Icon name="refresh" size={14} color={muted} />
          <Label flex size={13} color={muted}>下一条消息使用新上下文，保留历史记录</Label>
          <Pill id="cancel-clear" label="撤销" disabled={chat.preparing()} onPress={() => {
            chat.fresh.set(false);
            focus();
          }} />
        </View>
      </If>
      <GoalCard goal={goal} busy={chat.busy} onCommand={goalCommand} onEdit={editGoal} />
      <TaskChips
        goal={goal}
        running={() => backgroundRecords(chat.toolGroups()).filter((record) => taskState(record.value()) === "running").length}
      />
      <View
        class="bg-elevated border rounded-2xl px-[7px]"
        testID="composer"
        ref={(node) => (composer = node)}
        style={{
          borderColor: tc("#373737"),
          borderTopColor: focused() || menu() || files.active() ? tc("#464646") : tc("#373737"),
          borderBottomColor: tc("#343434"),
          boxShadow: "0 2px 4px #00000055, 0 1px 2px #00000040",
          paddingTop: chat.queued().length > 0 ? (compact() ? 5 : 7) : (compact() ? 8 : 15),
          paddingBottom: 8,
        }}
        onLayout={(e) => width.set(e.bounds.size.width)}
      >
        <If when={showMascot()}>
          <ComposerMascot idle={app.visibility.reading() && !p.blocked && !p.finding && !menu() && !composing() && !chat.draft()} />
        </If>
        <If when={chat.queued().length > 0}>
          <View
            class="border-b border-line mb-2"
            style={{
              marginHorizontal: -7,
              paddingBottom: compact() ? 3 : 5,
              marginBottom: compact() ? 6 : 10,
            }}
          >
            <MessageQueue app={app} chat={chat} height={p.height} focus={focus}
              choose={(key, anchor) => {
                queueModelAnchor.set(anchor);
                chat.queueChoosing.set(key);
                setMenu("model", true, true);
              }} />
          </View>
        </If>
        <If when={chat.importing()}>
          <View class="px-2 mb-2"><Label color={muted} size={12}>正在处理附件…</Label></View>
        </If>
        <ReplyBanner chat={chat} focus={focus} onJump={p.onJumpToReply} />
        <ReviewCards reviews={chat.reviews()} chat={chat} />
        <QuoteChips
          chat={chat}
          blocked={p.blocked}
          onEdit={(id, anchor) => p.onEditQuote?.(id, anchor)}
          focus={focus}
        />
        <Attachments app={app} files={chat.attachments()} remove={(file) => {
          chat.attachments.update((list) => list.filter((f) => f !== file));
          chat.error.set("");
          focus();
        }} />
        <References chat={chat} focus={focus} />
        <If when={slash.active()}>
          <CommandPicker picker={slash} anchor={composer} width={width()} />
        </If>
        <If when={files.active()}>
          <ReferencePicker pick={pick} picker={files} anchor={composer} buttonAnchor={attachmentButton} height={p.height} />
        </If>
        <If when={slash.rich()} else={
          <View class="mx-2">
            <If when={drawHint && !chat.draft() && !composing()}>
              <Text
                testID={isCurrent() ? "composer-hint" : undefined}
                accessibilityElementsHidden
                class="absolute left-0 right-0 top-0 select-none"
                style={{ ...promptStyle(), numberOfLines: 1, color: foreground(tc("#929292")), pointerEvents: "none" }}
              >
                {hint()}
              </Text>
            </If>
            <If when={showInput()}>
              <Input
                multiline
                autoCapitalize="none"
                autoCorrect={app.device.values().composerAutoCorrect}
                autoFocus={untracked(isCurrent)}
                testID={isCurrent() ? "message" : undefined}
                accessibilityLabel="Message"
                ref={register}
                placeholder={drawHint ? undefined : hint()}
                accessibilityHint={drawHint ? hint() : undefined}
                value={chat.draft()}
                submitBehavior={app.device.values().commandEnter && !files.active() && !slash.active() ? "newline" : "submit"}
                style={{
                  minHeight: minHeight(),
                  maxHeight: maxHeight(),
                  height: platform.os === "macos" ? (capped() ? maxHeight() : undefined) : textHeight(),
                  ...promptStyle(),
                  color: foreground(tc("#FAFAFA")),
                  placeholderColor: foreground(tc("#929292")),
                }}
                pasteMaxSize={fileLimit}
                onPaste={(e) => paste(e.files, e.tooLarge.length, e.uris.length)}
                onContentSizeChange={capped() ? undefined : (e) => measurePrompt(e.size.height)}
                onSelectionChange={(range) => {
                  selection = range;
                  if (isCurrent() && (range.start !== range.end || range.end < chat.draft().length)) resetOnSwitch = true;
                }}
                onChange={(e) => edit(e.value)}
                onCompositionChange={(e) => compose(e.composing)}
                onFocus={() => onEditorFocus(true)}
                onBlur={() => focused.set(false)}
                onSubmit={submit}
              />
            </If>
          </View>
        }>
          <SkillEditor
            autoCorrect={app.device.values().composerAutoCorrect}
            ref={register}
            skills={slash.skills()}
            value={chat.draft()}
            height={textHeight()}
            maxSize={fileLimit}
            edit={edit}
            compose={compose}
            focus={onEditorFocus}
            size={content.set}
            paste={(e) => paste(e.files.map((f) => new File([f.data], f.name, { type: f.mime })), e.tooLarge.length, e.uris.length)}
            enter={focused() && !p.blocked && !menu() && !composing() &&
              (!app.device.values().commandEnter || files.active() || slash.active())}
            submit={submit}
          />
        </If>
        <View class="flex-row items-center gap-1.5 h-8" style={{ marginTop: compact() ? 4 : 13 }}>
          <Button
            testID="attachment"
            ref={(node) => { attachmentButton = node; }}
            style={pressTransition}
            accessibilityLabel="引用项目文件或添加本机附件"
            tooltip={<Tooltip>{"引用项目文件或添加本机附件  " + keymap.label("mod+shift+o")}</Tooltip>}
            class={"size-8 items-center justify-center rounded-lg hover:bg-hover " + pressClass}
            onPress={() => {
              menu.set(undefined);
              slash.close();
              files.browse();
            }}
          >
            <Icon name="clip" size={16} color={tc("#808080")} />
          </Button>
          <Permissions
            app={app}
            chat={chat}
            active={menu() === "permissions"}
            change={(v) => setMenu("permissions", v)}
          />
          <View class="flex-1" />
          <If when={menu() === "context" || app.device.values().contextMeter && !chat.handoff() && ((codex.harness() !== "claude" && codex.threadId()) || codex.quota().length > 0)}>
            <ContextMeter
              chat={chat}
              active={menu() === "context"}
              blocked={p.blocked || composing() || files.active() || (!!menu() && menu() !== "context")}
              change={(open) => setMenu("context", open)}
            />
          </If>
          <ModelPicker
            app={app}
            chat={chat}
            animate={modelByButton()}
            active={menu() === "model"}
            width={width()}
            anchor={queueModelAnchor()}
            loading={loading()}
            change={(v) => {
              queueModelAnchor.set(undefined);
              setMenu("model", v, true);
            }}
            focus={focus}
            configure={p.configure}
          />
          <If when={codex.steering()}>
            <Label size={11.5} color={tones().muted}>确认补充…</Label>
          </If>
          <If when={chat.busy() && slash.side() && !slash.active()}>
            <Pill id="send-side" label="开启旁支" disabled={p.blocked || composing()} onPress={slash.submitSide} />
          </If>
          <If when={canSteer()}>
            <Button
              testID="steer-send"
              accessibilityLabel="立即补充"
              tooltip={<Tooltip>{"立即补充到当前轮  " + keymap.label(keys().send)}</Tooltip>}
              disabled={!!app.unsaved()}
              class="h-7 px-2 rounded-md flex-row items-center justify-center shrink-0 hover:bg-hover disabled:opacity-40"
              onPress={steer}
            >
              <Label size={12} color={tones().ink}>{narrowBar() ? "补充" : "立即补充"}</Label>
            </Button>
          </If>
          <If when={(chat.busy() || chat.queued().length > 0) && canFollow()}>
            <Button
              testID="queue-send"
              accessibilityLabel={queueActionFullLabel()}
              tooltip={<Tooltip>{queueTooltip()}</Tooltip>}
              class="h-7 px-2.5 rounded-lg flex-row items-center justify-center gap-1.5 shrink-0 bg-hover hover:bg-active"
              onPress={queue}
            >
              <Label size={12} weight={500} color={tones().ink}>{queueActionLabel()}</Label>
              <If when={!narrowBar()}>
                <Label size={11} color={tones().muted}>{queueActionHint()}</Label>
              </If>
            </Button>
          </If>
          <If
            when={chat.busy()}
            else={
              <Button
                testID="send"
                accessibilityLabel={chat.queueEdit() ? "保存修改" : t("Send")}
                tooltip={<Tooltip>{sendTooltip()}</Tooltip>}
                disabled={!canSend()}
                class={"size-8 items-center justify-center rounded-full active:opacity-80 " + (canSend() ? "bg-primary" : "bg-[#808080]") + " " + pressClass}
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
              accessibilityLabel={t("Stop")}
              disabled={codex.stopping()}
              class={"size-8 items-center justify-center rounded-full bg-primary active:opacity-80 disabled:opacity-40 " + pressClass}
              onPress={() => app.cancel(chat)}
            >
              <View class="size-3 rounded-[2px] bg-primary-foreground" />
            </Button>
          </If>
        </View>
      </View>
      <If when={!solo && app.device.values().showBranch && p.branch}>
        <View class="flex-row items-center justify-end pt-[6px] h-[24px] px-[11px]">
          <View class="flex-row gap-1 items-center max-w-[40%]" tooltip={<Tooltip>{p.branch}</Tooltip>}>
            <Icon name="branch" size={13} />
            <View class="shrink">
              <Label literal middle color={muted} size={12}>
                {p.branch}
              </Label>
            </View>
          </View>
        </View>
      </If>
    </returnToComposer.Provider>
  );
}
