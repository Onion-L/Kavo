import { cleanup, effect, keymap, Picker, Scroll, signal, View, type Bounds, type ViewRef } from "nsh";
import { Button, Dialog, Input } from "nsh/base";
import { Tooltip } from "../../ui";
import { Action, font, Icon, Label, muted, t, tones } from "../controls";
import { isStandalone, type Chat, type Daily } from "../daily";
import { pressClass, pressTransition } from "../motion";
import { menuCursor } from "../menu";
import { ActionMenu, Body, Item, Pill, returnToComposer } from "../overlays";
import type { Harness, Settings } from "../contracts";
import { contextLimit, harnessLabel } from "../handoff";
import { ModelPicker } from "./ModelPicker";
import { SkillEditor, type ComposerRef } from "./SkillEditor";
import { commands, CommandPicker } from "./Commands";
import { ContextMeter } from "./ContextMeter";
import { Attachments } from "./Attachments";
import { QuoteChips } from "./Quotes";
import { TaskChips } from "./BackgroundTasks";
import { GoalCard } from "./GoalCard";
import { backgroundRecords, taskState } from "./tasks";
import { ReferencePicker, References, references } from "./References";

const fileLimit = 12 * 1024 * 1024;
const modes = ["readOnly", "confirm", "autoEdit", "fullAccess"] as const;
const permissions = {
  readOnly: { label: "只读", icon: "eye", tint: undefined },
  confirm: { label: "逐次确认", icon: "shield", tint: undefined },
  autoEdit: { label: "自动编辑", icon: "pen", tint: "#5DA7FF" },
  fullAccess: { label: "完全访问", icon: "lock", tint: "#F59E0B" },
} as const;

function permissionHint(mode: Settings["mode"], source: Harness) {
  switch (mode) {
    case "readOnly":
      return source !== "codex" ? "仅读取文件，不执行命令" : "只读沙箱，禁止提权";
    case "confirm":
      return source !== "codex" ? "修改文件和执行命令前询问" : "修改文件和执行非可信命令前询问";
    case "autoEdit":
      return source === "opencode" ? "自动编辑项目文件，执行命令前询问" : "可自动编辑项目文件并在沙箱内执行命令";
    case "fullAccess":
      return "可修改项目外文件、执行命令，无需确认";
  }
}

function HandoffEditor(p: { chat: Chat; close: () => void }) {
  const staged = p.chat.handoff()!;
  const value = signal(staged.context);
  keymap.bind("escape", p.close, { when: "always", overFocused: true });
  return (
    <Dialog
      open
      accessibilityLabel="交接内容"
      onOpenChange={(e) => { if (!e.open) p.close(); }}
      backdropClass="bg-black/60"
      class="m-auto w-[500px] max-w-[92%] p-4 gap-3 rounded-2xl bg-[#1E1E1E] border border-[#373737]"
    >
      <Label size={15} weight={500}>{"随下条消息发给 " + harnessLabel(staged.target)}</Label>
      <Input
        multiline
        autoFocus
        testID="handoff-context"
        accessibilityLabel="交接内容"
        placeholder="留空则不附带历史摘录"
        class="rounded-lg bg-[#141414] p-3 h-[200px]"
        style={{ fontFamily: font.regular, fontSize: 14, lineHeight: 22, color: "#EEEEEE" }}
        value={value()}
        onChange={(e) => value.set(e.value)}
      />
      <View class="flex-row gap-2 items-center">
        <Pill label="清空" onPress={() => value.set("")} />
        <View class="flex-1" />
        <If when={value().length > contextLimit}>
          <Label size={12} color={tones().error}>请缩短至 16000 字以内</Label>
        </If>
        <Pill label="Cancel" onPress={p.close} />
        <Pill label="完成" primary id="handoff-save" disabled={value().length > contextLimit} onPress={() => {
          if (p.chat.handoff() === staged && !p.chat.busy()) p.chat.handoff.set({ ...staged, context: value() });
          p.close();
        }} />
      </View>
    </Dialog>
  );
}

function Permissions(p: {
  app: Daily;
  chat: Chat;
  active: boolean;
  change: (open: boolean) => void;
}) {
  const { app, chat } = p;
  const focus = returnToComposer();
  const warning = signal<"autoEdit" | "fullAccess">();
  effect(() => { if (!p.active) warning.set(undefined); });
  const available = () => chat.nextHarness() === "claude" ? modes.slice(0, 2) : modes;
  const selected = () => chat.handoff()?.settings.mode ?? chat.codex.mode();
  const current = () => permissions[selected()];
  function close() {
    p.change(false);
    focus();
  }
  function apply(mode: Settings["mode"]) {
    if (!p.active || app.chat() !== chat) return;
    const staged = chat.handoff();
    if (staged) chat.handoff.set({ ...staged, settings: { ...staged.settings, mode } });
    else chat.codex.mode.set(mode);
    close();
  }
  function choose(index: number) {
    const mode = available()[index];
    if (!mode || warning()) return;
    const currentMode = selected();
    if (
      currentMode !== mode && currentMode !== "fullAccess" &&
      (mode === "fullAccess" || (mode === "autoEdit" && chat.nextHarness() === "codex"))
    ) {
      cursor.active.set(0);
      warning.set(mode);
      return;
    }
    apply(mode);
  }
  const cursor = menuCursor(
    () => p.active,
    () => warning() ? 2 : available().length,
    () => modes.indexOf(selected()),
    (i) => {
      const mode = warning();
      if (!mode) choose(i);
      else if (i === 1) apply(mode);
      else close();
    },
    false,
  );
  return (
    <ActionMenu
      hint={"权限  " + keymap.label("alt+p")}
      label="permissions"
      above
      end
      width={warning() ? 284 : 292}
      class="px-1.5 h-7 gap-1.5"
      open={p.active}
      change={p.change}
      trigger={
        <>
          <Icon name={current().icon} size={14} color={current().tint} />
          <Label color={current().tint ?? muted} size={12}>{current().label}</Label>
        </>
      }
    >
      <If when={!warning()}>
        <Each of={available()}>
          {(mode, i) => (
            <Item
              id={"mode-" + mode()}
              name={permissions[mode()].label}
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
      </If>
      <If when={warning()}>
        {(mode) => (
          <>
            <View class="p-2 gap-1">
              <Label weight={500}>{"允许" + permissions[mode()].label + "？"}</Label>
              <Body>
                {mode() === "fullAccess"
                  ? "从下一轮起，本会话可直接修改项目外的文件、执行命令和联网。"
                  : "从下一轮起，Codex 可以修改项目文件，也可以在沙箱内直接执行命令。"}
              </Body>
            </View>
            <Item
              id="cancel-permission"
              name="取消"
              active={cursor.active() === 0}
              onHover={() => cursor.active.set(0)}
              onPress={close}
            />
            <Item
              id="allow-permission"
              name={"允许" + permissions[mode()].label}
              danger={mode() === "fullAccess"}
              active={cursor.active() === 1}
              onHover={() => cursor.active.set(1)}
              onPress={() => apply(mode())}
            />
          </>
        )}
      </If>
    </ActionMenu>
  );
}

export function Composer(p: {
  app: Daily;
  chat: Chat;
  editor: (ref: ComposerRef) => void;
  height: number;
  branch: string;
  onProject: () => void;
  configure: (h: Harness) => void;
  onEditQuote?: (id: string, anchor: Bounds) => void;
  blocked: boolean;
  capture: (active: boolean) => void;
}) {
  const { app, chat } = p;
  const { codex } = chat;
  // Only Codex runs goals; another provider of this chat shows none.
  const goal = () => (codex.harness() === "codex" ? codex.goal() : undefined);
  // As T3 Code: a goal command stops the work it changes, then goes once that stop is confirmed.
  function goalCommand(text: string) {
    if (!chat.busy()) {
      void app.sendControl(chat, text);
      return;
    }
    app.cancel(chat);
    let done = false;
    effect(() => {
      if (done || chat.busy()) return;
      done = true;
      // Only a confirmed stop lets the command go; an unknown outcome leaves it to the user.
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
  const projectLabel = () => {
    if (solo) return "No project";
    return chat.messages().length ? t("Local working copy") : chat.project.name;
  };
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
  const content = signal(24);
  const focused = signal(false);
  const refreshing = signal<Harness>();
  const models = () => codex.models(chat.nextHarness());
  const loading = () => refreshing() === chat.nextHarness() || models().loading();
  type Menu = "model" | "permissions" | "context" | "handoff";
  const menu = signal<Menu>();
  const modelByButton = signal(false);
  const composing = signal(false);
  let committed = -Infinity;
  let input: ComposerRef;
  let selection: { start: number; end: number } | undefined;
  let composer!: ViewRef;
  const files = references(app, chat, composing, focus);
  const slash = commands(app, chat, composing, focus, (name) => setMenu(name, true));
  function register(node: ComposerRef) {
    input = node;
    p.editor(node);
  }
  function edit(value: string) {
    const before = chat.draft();
    const wasRich = slash.rich();
    files.edit(value, selection);
    if (files.trigger()) slash.close();
    else slash.edit(before, value, wasRich, selection);
    selection = undefined;
  }
  function compose(active: boolean) {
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
        input.focus();
        if (caret !== undefined) input.setSelection(caret);
      }
    });
  }
  cleanup(() => {
    mounted = false;
    cancelAnimationFrame(frame);
    p.capture(false);
  });
  function setMenu(name: Menu, open: boolean, byButton = false) {
    if (open) {
      files.close();
      slash.close();
      modelByButton.set(byButton);
      menu.set(name);
      if (name === "model" && !models().choices().length && !chat.modelError()) void discover(false);
    } else if (menu() === name) menu.set(undefined);
  }
  effect(() => {
    if (p.blocked) {
      files.close();
      slash.close();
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
    if (p.blocked || menu() || composing() || files.active() || slash.active() || app.right() || !chat.busy()) return;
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
    !files.active() && !slash.active() &&
    !chat.importing() &&
    !!(chat.draft().trim() || chat.files().length || chat.quotes().length || chat.attachments().length);
  function send() {
    if (!canSend() || app.chat() !== chat) return;
    void app.send(chat);
    focus();
  }
  function submit() {
    // A single Enter can commit a marked character and also reach onSubmit.
    if (composing() || Date.now() - committed < 120) return;
    if (files.active()) return files.cursor.submit();
    if (slash.active()) {
      if (chat.draft() !== "/compact") return slash.cursor.submit();
      slash.close();
    }
    send();
  }
  effect(() => {
    if (!app.device.values().commandEnter || !focused() || p.blocked || menu() || composing() || files.active()) return;
    return keymap.bind("mod+enter", submit, { when: "always", overFocused: true });
  });
  const retry = () => discover(true);
  async function discover(refresh: boolean) {
    if (loading()) return;
    // The directory check runs before the native catalog starts loading.
    const source = chat.nextHarness();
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
      <If when={chat.handoff()}>
        <View class="flex-row items-center gap-2 px-2 mb-1">
          <Label flex size={13} color={muted}>{harnessLabel(codex.harness()) + " → " + harnessLabel(chat.nextHarness())}</Label>
          <Button
            testID="handoff-preview"
            class={"h-7 px-2 justify-center rounded-md hover:bg-[#FFFFFF0C] " + pressClass}
            style={pressTransition}
            disabled={chat.busy()}
            onPress={() => setMenu("handoff", true)}
          >
            <Label size={13} color="#CBCBCB">{chat.handoff()?.context.trim() ? "查看交接内容" : "添加交接内容"}</Label>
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
      <GoalCard goal={goal} busy={chat.busy} onCommand={goalCommand} onEdit={editGoal} />
      <TaskChips
        goal={goal}
        running={() => backgroundRecords(chat.messages()).filter((record) => taskState(record.value()) === "running").length}
      />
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
        <If when={chat.importing()}>
          <View class="px-2 mb-2"><Label color={muted} size={12}>正在处理附件…</Label></View>
        </If>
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
          <ReferencePicker pick={pick} picker={files} anchor={composer} height={p.height} />
        </If>
        <If when={slash.rich()} else={
          <Input
            multiline
            autoFocus
            testID="message"
            accessibilityLabel="Message"
            ref={register}
            placeholder={hint()}
            value={chat.draft()}
            submitBehavior={app.device.values().commandEnter && !files.active() && !slash.active() ? "newline" : "submit"}
            class="mx-2"
            style={{
              height: textHeight(),
              fontFamily: font.regular,
              fontSize: 14,
              lineHeight: 24,
              color: "#FAFAFA",
              placeholderColor: "#929292",
            }}
            pasteMaxSize={fileLimit}
            onPaste={(e) => paste(e.files, e.tooLarge.length, e.uris.length)}
            onContentSizeChange={(e) => content.set(e.size.height)}
            onSelectionChange={(range) => (selection = range)}
            onChange={(e) => edit(e.value)}
            onCompositionChange={(e) => compose(e.composing)}
            onFocus={() => {
              focused.set(true);
              menu.set(undefined);
            }}
            onBlur={() => focused.set(false)}
            onSubmit={submit}
          />
        }>
          <SkillEditor
            ref={register}
            skills={slash.skills()}
            value={chat.draft()}
            height={textHeight()}
            maxSize={fileLimit}
            edit={edit}
            compose={compose}
            focus={(active) => { focused.set(active); if (active) menu.set(undefined); }}
            size={content.set}
            paste={(e) => paste(e.files.map((f) => new File([f.data], f.name, { type: f.mime })), e.tooLarge.length, e.uris.length)}
            enter={focused() && !p.blocked && !menu() && !composing() &&
              (!app.device.values().commandEnter || files.active() || slash.active())}
            submit={submit}
          />
        </If>
        <View class="flex-row items-center gap-2 h-8" style={{ marginTop: compact() ? 4 : 13 }}>
          <Button
            testID="attachment"
            style={pressTransition}
            accessibilityLabel="引用项目文件或添加本机附件"
            tooltip={<Tooltip>{"引用项目文件或添加本机附件  " + keymap.label("mod+shift+o")}</Tooltip>}
            class={"size-8 items-center justify-center rounded-lg hover:bg-[#FFFFFF12] " + pressClass}
            onPress={() => {
              menu.set(undefined);
              slash.close();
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
            width={width()}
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
                accessibilityLabel={t("Send")}
                disabled={!canSend()}
                class={"size-8 items-center justify-center rounded-full bg-[#EEEEEE] hover:bg-white active:opacity-80 disabled:bg-[#808080] " + pressClass}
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
              class={"size-8 items-center justify-center rounded-full bg-[#EEEEEE] active:opacity-80 disabled:opacity-40 " + pressClass}
              onPress={() => app.cancel(chat)}
            >
              <View class="size-3 rounded-[2px] bg-[#171717]" />
            </Button>
          </If>
        </View>
      </View>
      <View class="flex-row items-center pt-[7px] h-[35px] px-[11px] gap-2.5">
        <If when={!solo || chat.messages().length}>
          <Button
            testID="composer-project"
            onPress={p.onProject}
            accessibilityLabel={chat.project.path}
            class={"flex-row items-center gap-1.5 shrink max-w-[45%] px-1.5 h-7 rounded-[7px] hover:bg-[#FFFFFF0C] " + pressClass}
            style={pressTransition}
            tooltip={<Tooltip>{chat.project.path}</Tooltip>}
          >
            <Icon name={solo ? "folderDashed" : "folder"} size={14} />
            <View class="shrink">
              <Label literal middle size={12} color={muted}>
                {projectLabel()}
              </Label>
            </View>
          </Button>
        </If>
        <View class="flex-1" />
        <If when={!solo && app.device.values().showBranch && p.branch}>
          <View class="flex-row gap-1 items-center max-w-[30%]" tooltip={<Tooltip>{p.branch}</Tooltip>}>
            <Icon name="branch" size={14} />
            <View class="shrink">
              <Label literal middle color={muted} size={12}>
                {p.branch}
              </Label>
            </View>
          </View>
        </If>
        <If when={app.device.values().contextMeter && !chat.handoff() && ((codex.harness() !== "claude" && codex.threadId()) || codex.quota().length > 0)}>
          <ContextMeter
            chat={chat}
            active={menu() === "context"}
            blocked={p.blocked || composing() || files.active() || (!!menu() && menu() !== "context")}
            change={(open) => setMenu("context", open)}
          />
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
