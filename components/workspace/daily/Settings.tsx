import { computed, keymap, reduceMotion, Scroll, signal, View, type InputRef, type JSX, type ScrollRef, type Signal } from "nsh";
import { Button, Dialog, Select, Switch, Tab, Tabs } from "nsh/base";
import { Action, Icon, Label, muted, row, t, tones, tc } from "../controls";
import { byHarness, cliPermissions, defaultCommand, harnesses, type Harness } from "../contracts";
import { harnessLabel } from "../handoff";
import type { Daily } from "../daily";
import { motion, popupMotion, popupStart } from "../motion";
import { Body, field, Pill, LiteralInput } from "../overlays";
import type { Navigation } from "./Navigation";
import { loginHint, previousRun, providerStatus } from "./providerStatus";
import { appearanceDefaultsPatch, choices, defaults, type Preference } from "./preferences";
import { AppearanceSettings, appearanceHasMatches } from "./AppearanceSettings";
import { ThemeStudio, type StudioMode } from "./ThemeStudio";
import { nextKey, previousKey } from "./TerminalTools";
import { composerKeys } from "./followUp";

function Provider(p: {
  app: Daily;
  harness: Harness;
  command: Signal<string>;
  focus: boolean;
  clean: boolean;
  apply: () => void;
}) {
  const { app, harness, command } = p;
  const codex = harness === "codex";
  const name = harnessLabel(harness);
  const target = app.chat;
  const models = () => {
    const c = target();
    return c && app.providerModels(c, harness);
  };
  const pinned = () => {
    const chat = target();
    return chat && app.pinnedSource(chat, harness);
  };
  const updating = signal(false);
  const updated = signal(false);
  const expanded = signal(false);
  const details = signal(false);
  const favorites = app.providerFavorites(harness);
  const catalog = () => models()?.choices() ?? [];
  const changed = () => command().trim() !== app.providerCommand(harness)();
  const loading = () => updating() || models()?.loading();
  const disabled = () => !target() || loading() || changed() || target()?.busy();
  const sdk = () => {
    const source = pinned() || command().trim();
    return harness === "grok" && (source === "kavo-grok" || source.endsWith("/kavo-grok.mjs"));
  };
  const custom = () => !!pinned() || command().trim() !== defaultCommand(harness);
  const live = () => changed() || loading() ? undefined : models()?.discovery();
  const error = () => changed() || loading() ? "" : models()?.error() ?? "";
  const summary = () => providerStatus(harness, live()?.version, !changed() && !loading() && !!catalog().length, error());
  const history = () => {
    const chat = target();
    return chat && pinned() && previousRun(chat, harness);
  };
  const canChoose = () => {
    const chat = target();
    return p.clean && chat && !chat.busy() && !chat.command && !chat.log.turns.length &&
      !chat.log.fork && !chat.handoff() && !chat.log.bindings.length && !chat.codex.needsReview() && !chat.codex.approvals().length;
  };
  const status = () => {
    if (changed()) return "先应用 CLI 路径";
    if (loading()) return "正在更新…";
    if (models()?.stale()) return "更新失败";
    const count = models()?.choices().length;
    return count ? (updated() ? "已更新 · " : "") + count + " 个模型" : "尚未加载";
  };
  async function refresh() {
    const chat = target();
    if (!chat || disabled()) return;
    updating.set(true);
    updated.set(false);
    try {
      updated.set(!!(await app.loadProvider(chat, harness, true)));
    } finally {
      updating.set(false);
    }
  }
  return (
    <View class={box + " px-4 py-3 gap-2"}>
      <View class="flex-row items-center gap-2">
        <Icon name={harness} size={18} />
        <Label size={14} weight={500} literal>{name}</Label>
        <Button
          testID={harness + "-catalog"}
          accessibilityLabel={name + " 模型列表"}
          class={row + " gap-1 h-7 px-2"}
          disabled={!catalog().length || changed()}
          expanded={expanded()}
          onPress={() => expanded.update((v) => !v)}
        >
          <Label size={12} color={models()?.stale() ? tones().error : muted}>{status()}</Label>
          <If when={catalog().length && !changed()}>
            <View
              style={{
                transform: expanded() ? "rotate(90deg)" : "none",
                transitionProperty: reduceMotion() ? "none" : "transform",
                transitionDuration: motion.popup,
                transitionTimingFunction: motion.out,
              }}
            >
              <Icon name="right" size={12} />
            </View>
          </If>
        </Button>
        <View class="flex-1" />
        <Pill
          id={codex ? "provider-refresh" : harness + "-refresh"}
          label={models()?.stale() ? "重新检测" : "刷新模型"}
          icon="refresh"
          disabled={disabled()}
          onPress={refresh}
        />
      </View>
      <View class="flex-row items-center gap-3">
        <Label size={12.5} color={tc("#BDBDBD")}>CLI 路径</Label>
        <LiteralInput
          testID={harness + "-command"}
          accessibilityLabel={name + " CLI 路径"}
          class={field + " flex-1 border border-line"}
          autoFocus={p.focus}
          selectTextOnFocus
          placeholder={defaultCommand(harness)}
          value={command()}
          onChange={(e) => command.set(e.value)}
          onSubmit={p.apply}
        />
        <If when={command() !== defaultCommand(harness)}>
          <Action label={"恢复默认 " + name + " 命令"} icon="undo" onPress={() => command.set(defaultCommand(harness))} />
        </If>
      </View>
      <If when={harness === "grok"}>
        <View class="flex-row items-center gap-3">
          <Pill label="Grok Build SDK" primary={command() === "kavo-grok"} onPress={() => command.set("kavo-grok")} />
          <Pill label="Grok CLI" primary={command() === "grok"} onPress={() => command.set("grok")} />
          <Label flex size={12} color={muted}>SDK 和 CLI 分别登录，原会话沿用原执行端。</Label>
        </View>
      </If>
      <Button
        testID={harness + "-details"}
        accessibilityLabel={name + " 版本、登录和权限"}
        class={row + " gap-1.5 h-5"}
        expanded={details()}
        onPress={() => details.update((open) => !open)}
      >
        <Label flex color={muted} size={12}>{summary()}</Label>
        <Label color={tc("#BDBDBD")} size={12}>登录与权限</Label>
        <Icon name={details() ? "down" : "right"} size={12} />
      </Button>
      <If when={pinned()}>
        {(path) => <Label literal middle color={muted} size={12}>{"刷新当前会话绑定的 CLI · " + path()}</Label>}
      </If>
      <If when={!pinned() && live()?.cli}>
        {(path) => <Label literal middle color={muted} size={12}>{"本次检测 · " + path()}</Label>}
      </If>
      <If when={error()}>
        {(message) => <Body color={tones().error}>{message()}</Body>}
      </If>
      <If when={details()}>
        <View class={line + " pt-2 gap-1"}>
          <If when={history()}>
            {(text) => <Label literal middle size={12}>{text()}</Label>}
          </If>
          <Body>{sdk()
            ? "在 Kavo 项目中运行 bun run setup:grok 安装 SDK，再运行 bun run login:grok 完成浏览器登录。"
            : loginHint(harness, custom())}</Body>
          <Body>{cliPermissions(harness) ? "使用前须确认本机 CLI 权限。CLI 配置可能允许直接执行命令、修改文件和联网。"
            : harness === "pi" ? "默认只读。逐次确认会询问命令和写入，自动编辑只放行可核对的工作区文件。"
            : harness === "glm" ? "支持只读、逐次确认和完全访问。使用社区维护的 GLM Agent。"
            : harness === "claude" ? "仅支持只读和逐次确认。" : "支持只读、逐次确认、自动编辑和完全访问。"}</Body>
          <Body>刷新可能创建空白会话，不发送对话内容。发送消息才会验证模型能否回复，可能消耗额度。</Body>
        </View>
      </If>
      <If when={expanded() && !changed() && catalog().length}>
        <View class={line + " pt-2"}>
          <Each of={catalog()}>
            {(model) => (
              <View class="flex-row items-center gap-1">
                <Button
                  testID={"settings-favorite-" + harness + "-" + model().id}
                  class={row + " flex-1 h-8 px-2 gap-2"}
                  accessibilityLabel={(favorites().includes(model().id) ? "取消收藏 " : "收藏 ") + model().name}
                  selected={favorites().includes(model().id)}
                  onPress={() => app.toggleFavorite(harness, model().id)}
                >
                  <Icon name={favorites().includes(model().id) ? "starred" : "star"} size={14} />
                  <Label literal flex>{model().name}</Label>
                  <View class="max-w-[48%]">
                    <Label literal middle color={muted} size={12}>{model().id}</Label>
                  </View>
                </Button>
                <If when={canChoose()}>
                  <Pill
                    id={"settings-select-" + harness + "-" + model().id}
                    label="选用"
                    disabled={disabled()}
                    onPress={() => {
                      const chat = target();
                      if (chat && canChoose() && app.apply(chat, model().id, model().defaultEffort, harness)) p.apply();
                    }}
                  />
                </If>
              </View>
            )}
          </Each>
        </View>
      </If>
    </View>
  );
}

const pages = [
  ["General", "通用", "tuning"],
  ["Appearance", "外观", "grid"],
  ["Chat", "聊天", "chat"],
  ["Shortcuts", "快捷键", "keyboard"],
  ["Providers", "提供商", "cube"],
  ["Projects", "项目", "folder"],
] as const;
type Page = (typeof pages)[number][0];
type Setting = [Preference, string, string];
const groups: { page: Page; title: string; rows: Setting[] }[] = [
  {
    page: "General", title: "通知", rows: [
      ["notifications", "系统通知", "Kavo 在后台时，提醒你会话已完成、出错或需要审批。"],
      ["inApp", "应用内通知", "在窗口内显示其他会话的提醒，点击可切换到该会话。"],
    ],
  },
  {
    page: "General", title: "侧边栏", rows: [
      ["projectOrder", "项目排序", "同时用于侧边栏和新建会话时的项目列表。"],
      ["runningFirst", "执行中的会话优先", "在各自的分组内，将运行中和等待审批的会话排在前面。"],
      ["timestamps", "会话时间", "在会话标题右侧显示最近更新时间。"],
    ],
  },
  {
    page: "General", title: "新会话", rows: [
      ["newChat", "默认提供商", "仅影响新建会话，已有会话继续使用原来的提供商。"],
    ],
  },
  {
    page: "Chat", title: "输入", rows: [
      ["commandEnter", "使用 " + keymap.label("mod+enter") + " 发送", "开启后，Enter 换行，" + keymap.label("mod+shift+enter") + " 加入队列。"],
      ["hints", "输入提示", "在空白输入框内显示引用文件和选择模型的快捷键。"],
    ],
  },
  {
    page: "Chat", title: "对话内容", rows: [
      ["expandTools", "展开工具详情", "默认显示每轮调用的工具。手动展开或收起的记录保持原样。"],
      ["contextMeter", "上下文用量", "在输入框内显示用量圆环。隐藏后仍可输入 /compact 压缩。"],
      ["includeHistory", "切换提供商时附带对话摘录", "自动准备最近的对话内容。发送前可以编辑或清空摘录。"],
    ],
  },
  {
    page: "Projects", title: "项目导航", rows: [
      ["projectPaths", "显示项目路径", "在侧边栏的项目名称下显示完整路径。同名项目始终显示路径。"],
      ["changesFirst", "优先显示变更", "首次打开项目的右侧栏时，先查看 Git 变更。No project 下的会话仍打开文件列表。"],
      ["showBranch", "显示 Git 分支", "读取项目变更后，在输入框下方显示当前分支。"],
    ],
  },
];
const shortcuts = (keys: ReturnType<typeof composerKeys>) => [
  ["工作区", [
    ["新建会话", "mod+n"], [t("New chat in No project"), "mod+alt+n"], ["搜索会话", "mod+k"],
    ["查找会话、文件或差异", "mod+f"], ["下一处匹配", "enter"], ["上一处匹配", "shift+enter"],
    ["切换左侧栏", "mod+b"], ["切换右侧栏", "mod+alt+b"], ["切换终端", "ctrl+`"], ["打开设置", "mod+,"],
    ["在默认编辑器中打开项目", "mod+o"],
  ]],
  ["输入与对话", [
    ["发送消息或立即补充", keys.send], ["加入队列", keys.queue], ["插入换行", keys.newline], ["选择模型", "alt+m"], ["引用文件", "@"],
    ["选择权限", "alt+p"], ["添加本机附件", "mod+shift+o"],
    ["编辑最后一条待发消息", "alt+up"], ["立即发送队首消息", keys.first],
  ]],
  ["终端聚焦时", [
    ["左右分屏", "mod+d"], ["上下分屏", "mod+shift+d"], ["新建终端", "mod+n"],
    ["结束终端", "mod+w"], ["上一个终端", previousKey], ["下一个终端", nextKey],
    ["中断前台程序", "ctrl+c"], ["复制终端输出", "mod+shift+c"],
  ]],
  ["模型选择器", [
    ["切换到 Codex", "alt+left"], ["切换到 OpenCode", "alt+right"], ["切换到 Claude Code", "alt+c"], ["搜索模型", "mod+f"],
    ["选择前九个模型", "alt+1…9"],
  ]],
  ["设置", [["搜索设置", "mod+f"], ["清空搜索或关闭设置", "escape"]]],
] as const;

const box = "rounded-xl bg-surface border border-line overflow-hidden";
const line = "border-t border-line";
const pageName = (id: Page) => pages.find(([key]) => key === id)![1];

function Control(p: { app: Daily; setting: Setting; first: boolean; narrow: boolean }) {
  const device = p.app.device;
  const id = p.setting[0];
  const options = id in choices ? choices[id as keyof typeof choices] as Record<string, string> : undefined;
  const value = () => device.values()[id];
  const update = (v: boolean | string) => {
    if (id === "notifications" && v) void device.enableNotifications();
    else void device.update({ [id]: v });
  };
  const popup = popupMotion("right", true);
  return (
    <View class={"flex-row items-center gap-5 px-4 " + (p.first ? "" : line)}
      style={{ paddingVertical: p.narrow ? 11 : 15 }}>
      <View class="flex-1 min-w-0 gap-1">
        <Label size={13.5} weight={500}>{p.setting[1]}</Label>
        <Body color={tc("#979797")}>{p.setting[2]}</Body>
      </View>
      <If when={options} else={
        <Switch
          testID={"preference-" + id}
          accessibilityLabel={p.setting[1]}
          checked={value() === true}
          disabled={id === "notifications" && device.requesting()}
          class="rounded-full focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-50"
          hitSlop={5}
          trackClass="h-[18px] w-[32px] rounded-full p-[2px] bg-selected checked:bg-brand"
          trackStyle={{
            transitionProperty: reduceMotion() ? "none" : "background-color",
            transitionDuration: motion.popup,
            transitionTimingFunction: motion.out,
          }}
          thumbClass="size-[14px] rounded-full bg-muted-fg origin-left motion-safe:active:scale-x-115 checked:origin-right checked:bg-white checked:translate-x-[14px]"
          thumbStyle={{
            transitionProperty: reduceMotion() ? "none" : "transform, background-color",
            transitionDuration: motion.popup,
            transitionTimingFunction: motion.out,
          }}
          onChange={(e) => update(e.checked)}
        />
      }>
        {(items) => (
          <Select
            testID={"preference-" + id}
            accessibilityLabel={p.setting[1]}
            value={String(value())}
            items={Object.entries(items()).map(([k, title]) => ({ value: k, title }))}
            align="end"
            offset={5}
            onChange={(e) => { if (e.value !== null) update(e.value); }}
            popupClass="min-w-[148px] gap-0.5 rounded-xl border border-line bg-surface p-1.5 shadow-lg"
            popupStyle={popup.style()}
            popupStartingStyle={popupStart()}
            onPosition={popup.position}
            itemClass={row + " h-8 justify-between px-2 text-[13px] text-ink focus:bg-hover selected:bg-hover selected:font-medium"}
            trigger={
              <View class={row + " w-[148px] h-[30px] px-2.5 gap-2 bg-elevated border border-line-strong focus-visible:ring-2 focus-visible:ring-focus"}>
                <Label literal flex>{items()[String(value())]}</Label>
                <Icon name="down" size={13} />
              </View>
            }
          />
        )}
      </If>
    </View>
  );
}

function Section(p: { title: string; children: JSX.Element }) {
  return (
    <View class="gap-3">
      <View class="pl-4"><Label size={15} weight={600}>{p.title}</Label></View>
      <View class={box}>{p.children}</View>
    </View>
  );
}

export function Settings(p: { nav: Navigation; width: number; height: number }) {
  const { nav } = p;
  const { app } = nav;
  const device = app.device;
  const section = signal<Page>(nav.modal() === "projectSettings" ? "Projects" : nav.configuring() ? "Providers" : "General");
  const studio = signal<StudioMode | null>(null);
  const query = signal("");
  const search = () => query().trim().toLowerCase();
  const narrow = () => p.width < 990 || p.height < 675;
  const commands = byHarness((h) => signal(app.providerCommand(h)()));
  let input: InputRef;
  let content: ScrollRef | undefined;
  const matches = (page: Page, ...terms: string[]) => search()
    ? [pageName(page), page, ...terms].join(" ").toLowerCase().includes(search())
    : section() === page;
  const fields = computed(() => groups.map(({ page, title, rows }) => ({
    page, title, rows: rows.filter(([id, label, text]) => matches(page, title, id, label, text,
      id in choices ? Object.values(choices[id as keyof typeof choices]).join(" ") : "")),
  })).filter((g) => g.rows.length));
  const keys = computed(() => shortcuts(composerKeys(device.values().commandEnter)).map(([title, entries]) => ({
    title, rows: entries.filter(([label, combo]) => matches("Shortcuts", title, label, combo)),
  })).filter((g) => g.rows.length));
  const sources = computed(() => app.device.values().streamerMode ? [] : harnesses.filter((h) => matches("Providers", "模型 CLI 命令 路径 刷新 登录 认证 版本 权限", harnessLabel(h))));
  const dirty = () => !app.device.values().streamerMode && harnesses.some((h) => commands[h]().trim() !== app.providerCommand(h)());
  const keyboardLabel = (combo: string) => {
    if (combo === "@") return combo;
    if (combo === "alt+1…9") return keymap.label("alt+1") + " – " + keymap.label("alt+9");
    return keymap.label(combo);
  };
  function apply() {
    for (const h of harnesses) app.setCommand(commands[h](), h);
    nav.close();
  }
  function closeStudio() {
    app.appearance.stopPreview();
    studio.set(null);
  }
  function reset() {
    if (!search() && section() === "Appearance") {
      app.appearance.stopPreview();
      void device.update(appearanceDefaultsPatch());
      return;
    }
    const patch: Partial<typeof defaults> = {};
    for (const group of fields())
      for (const [id] of group.rows) Object.assign(patch, { [id]: defaults[id] });
    void device.update(patch);
  }
  function go(page: Page) {
    closeStudio();
    section.set(page);
    filter("");
  }
  function filter(text: string) {
    if (studio()) closeStudio();
    query.set(text);
    content?.scrollTo({ y: 0, animated: false });
  }
  const showAppearance = () => search() ? appearanceHasMatches(search()) : section() === "Appearance";
  keymap.bind("escape", () => {
    if (studio()) closeStudio();
    else if (query()) filter("");
    else nav.close();
  }, { when: "always", overFocused: true });
  keymap.bind("mod+f", () => { if (!studio()) input.focus(); }, { when: "always", overFocused: true });
  keymap.bind("/", () => { if (!studio()) input.focus(); });
  return (
    <Dialog
      open
      animation="fade"
      accessibilityLabel={t("Settings")}
      backdropClass="bg-black/65"
      onOpenChange={(e) => { if (!e.open) nav.close(); }}
      class="m-auto flex-row overflow-hidden rounded-2xl border border-line-strong bg-surface"
      style={{
        cursor: app.device.values().pointerCursor ? "pointer" : undefined,
        width: Math.min(1232, Math.floor(p.width * (narrow() ? 0.95 : 0.86))),
        height: Math.min(824, p.height - 88, Math.floor(p.height * 0.89)),
      }}
      testID="settings-dialog"
    >
      <View class="bg-surface border-r border-line" style={{ width: narrow() ? 174 : 224 }}>
        <View class="flex-row items-center px-3.5 h-12 gap-2">
          <Icon name="search" size={15} />
          <LiteralInput
            ref={(node) => (input = node)}
            testID="settings-search"
            accessibilityLabel="搜索设置"
            class="flex-1 text-[13px] text-ink placeholder:text-muted-fg h-8"
            value={query()}
            placeholder="搜索设置"
            onChange={(e) => filter(e.value)}
          />
          <If when={query()} else={
            <View class="rounded bg-hover px-1.5 py-0.5"><Label size={11} color={muted}>/</Label></View>
          }>
            <Action label="清除搜索" icon="close" size={21} glyphSize={13} onPress={() => { filter(""); input.focus(); }} />
          </If>
        </View>
        <Scroll class="flex-1">
          <Tabs
            orientation="vertical"
            accessibilityLabel="设置分类"
            class="px-2 pb-3 gap-0.5"
            indicatorClass="inset-x-2 rounded-[7px] bg-selected"
          >
            <Each of={pages}>
              {(page, i) => (
                <>
                  <If when={i() === 4}>
                    <View class="px-2.5 pt-4 pb-1.5"><Label color={tc("#898989")} size={11.5}>工作区</Label></View>
                  </If>
                  <Tab
                    testID={"settings-" + page()[0]}
                    accessibilityLabel={page()[1]}
                    selected={!search() && section() === page()[0]}
                    class={row + " h-[34px] gap-2.5 px-2.5 focus-visible:ring-1 focus-visible:ring-focus"}
                    onPress={() => go(page()[0])}
                  >
                    <Icon name={page()[2]} size={15} color={!search() && section() === page()[0] ? "#EFEFEF" : muted} />
                    <Label color={!search() && section() === page()[0] ? "#F5F5F5" : "#ADADAD"}>{page()[1]}</Label>
                  </Tab>
                </>
              )}
            </Each>
          </Tabs>
        </Scroll>
      </View>
      <View class="flex-1 min-w-0">
        <If when={!studio()}>
          <View class="flex-1 min-w-0">
        <View class="flex-row h-12 items-center gap-3 pl-5 pr-3.5 border-b border-line">
          <Label color={muted}>设置</Label>
          <Label color={tc("#686868")}>/</Label>
          <Label flex weight={500}>{search() ? "搜索结果" : pageName(section())}</Label>
          <If when={!search() && (fields().length || section() === "Appearance")}>
            <Button class={row + " gap-1.5 h-7 px-2"} testID="reset-settings" onPress={reset}>
              <Icon name="undo" size={13} />
              <Label color={tc("#BDBDBD")} size={12}>恢复本页默认设置</Label>
            </Button>
          </If>
          <Action label="Close settings" icon="close" onPress={nav.close} />
        </View>
        <If when={device.error()}>
          <View class="px-5 pt-3"><Body color={tones().error}>{device.error()}</Body></View>
        </If>
        <Scroll ref={(node) => (content = node)} class="flex-1" testID="settings-content">
          <View class="w-full self-center" style={{
            maxWidth: !search() && section() === "Appearance" ? 860 : 850,
            paddingHorizontal: narrow() ? 18 : 32, paddingVertical: narrow() ? 16 : 28, gap: narrow() ? 22 : 32,
          }}>
            <If when={showAppearance()}>
              <AppearanceSettings app={app} query={search()} narrow={narrow()} openStudio={(m) => studio.set(m)} onReset={reset} />
            </If>
            <Each of={fields()}>
              {(group) => (
                <Section title={(search() ? pageName(group().page) + "  /  " : "") + group().title}>
                  <Each of={group().rows}>
                    {(setting, i) => <Control app={app} setting={setting()} first={!i()} narrow={narrow()} />}
                  </Each>
                </Section>
              )}
            </Each>
            <If when={!search() && section() === "Providers" && app.device.values().streamerMode}>
              <Section title="模型提供商">
                <View class="px-4 py-4" testID="streamer-providers-hidden"><Body>主播模式已开启，模型提供商的 CLI 路径与配置已隐藏。</Body></View>
              </Section>
            </If>
            <If when={sources().length}>
              <View class="gap-3">
                <View class="px-4 gap-1">
                  <Label size={15} weight={600}>模型提供商</Label>
                  <Body>任选一个已安装的 CLI，在终端登录后刷新模型。点模型数量展开列表，新对话可直接选用。</Body>
                </View>
                <Each of={sources()}>
                  {(h) => (
                    <Provider app={app} harness={h()} command={commands[h()]}
                      focus={!search() && nav.configuring() === h()} clean={!dirty()} apply={apply} />
                  )}
                </Each>
                <View class="px-3">
                  <Body>点模型数量可查看和收藏模型。CLI 路径请填绝对路径，不带参数。应用后只影响尚未绑定的会话。</Body>
                </View>
              </View>
            </If>
            <Each of={keys()}>
              {(group) => (
                <Section title={(search() ? "快捷键  /  " : "") + group().title}>
                  <Each of={group().rows}>
                    {(shortcut, i) => (
                      <View class={"flex-row items-center h-[43px] px-4 " + (i() ? line : "")}>
                        <Label flex>{shortcut()[0]}</Label>
                        <View class="px-2 min-w-6 h-6 rounded-md justify-center items-center bg-hover border border-line">
                          <Label literal size={12} color={tc("#C9C9C9")}>{keyboardLabel(shortcut()[1])}</Label>
                        </View>
                      </View>
                    )}
                  </Each>
                </Section>
              )}
            </Each>
            <If when={!fields().length && !keys().length && !sources().length && !showAppearance()}>
              <View class="items-center gap-3 pt-16">
                <Icon name="search" size={22} />
                <Label color={muted}>没有找到匹配的设置</Label>
                <Pill label="清除搜索" onPress={() => { filter(""); input.focus(); }} />
              </View>
            </If>
          </View>
        </Scroll>
        <If when={sources().length || dirty()}>
          <View class="flex-row items-center justify-end gap-2 px-5 h-14 border-t border-line">
            <Label flex size={12} color={muted}>{dirty() ? "CLI 路径尚未应用" : ""}</Label>
            <Pill label="Cancel" onPress={nav.close} />
            <Pill id="confirm" label="Apply" primary onPress={apply} />
          </View>
        </If>
          </View>
        </If>
        <If when={studio()}>
          {(m) => <ThemeStudio app={app} mode={m()!} narrow={narrow()} onClose={closeStudio} />}
        </If>
      </View>
    </Dialog>
  );
}
