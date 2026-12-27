import { colorScheme, computed, signal, Text, View } from "nsh";
import { Button, Menu, MenuItem } from "nsh/base";
import { Icon, Label, font, themePalette, type Glyph } from "../controls";
import { Body } from "../overlays";
import { pressClass, pressTransition } from "../motion";
import {
  BUILTIN_THEMES,
  type AppearanceMode,
  type AppearanceScheme,
  type ThemeColors,
} from "../appearanceTheme";
import type { ThemeTarget } from "./appearance";
import type { Daily } from "../daily";
import { choices } from "./preferences";
import type { StudioMode } from "./ThemeStudio";
import {
  FontPicker,
  SettingRow,
  SettingSelect,
  SettingSlider,
  SettingSwitch,
  cardBox,
} from "./AppearanceControls";

const SECTION_INDEX: { id: string; terms: string[] }[] = [
  { id: "mode", terms: ["配色模式", "主题", "浅色", "深色", "跟随系统", "appearanceMode", "color scheme", "theme", "half"] },
  { id: "contrast", terms: ["对比度", "contrast", "文字边框明暗"] },
  { id: "glass", terms: ["毛玻璃", "窗口材质", "glass", "backdrop", "material", "glassOpacity", "windowMaterial", "玻璃不透明度"] },
  { id: "chatWidth", terms: ["聊天宽度", "对话区宽度", "chatWidth", "wideChat", "全宽", "宽屏", "舒适", "适中"] },
  { id: "sidebar", terms: ["侧边栏", "紧凑侧边栏", "compactRows", "sidebarStatusText", "状态文字", "sidebar"] },
  { id: "uiFont", terms: ["界面字体", "uiFont", "字体", "font"] },
  { id: "uiScale", terms: ["界面字号", "缩放", "uiScale", "字号", "文字大小"] },
  { id: "monoFont", terms: ["等宽字体", "代码字体", "monoFont", "代码字号", "codeFontSize", "code", "font", "字号"] },
  { id: "textSize", terms: ["对话字号", "textSize", "字号", "正文大小", "文字大小"] },
  { id: "wrap", terms: ["自动换行", "wordWrap", "换行", "代码换行"] },
  { id: "math", terms: ["渲染数学公式", "数学", "math", "latex", "tex", "公式"] },
  { id: "effort", terms: ["推理强度显示", "effort", "effortDisplay", "推理强度", "条形"] },
  { id: "separateFonts", terms: ["分别设置字体", "separateFonts", "提示词字体", "promptFont", "promptFontSize", "提示词字号"] },
  { id: "terminalFont", terms: ["终端字体", "terminalFont", "terminalFontSize", "终端字号"] },
  { id: "smoothing", terms: ["字体灰度平滑", "抗锯齿", "fontSmoothing", "antialiased", "平滑"] },
  { id: "panelMotion", terms: ["面板动画时长", "动画", "panelDurationMs", "motion", "过渡时长", "高级"] },
];

export function appearanceHasMatches(query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return SECTION_INDEX.some((s) => s.terms.join(" ").toLowerCase().includes(q));
}

function hasMatch(query: string, id: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return SECTION_INDEX.find((s) => s.id === id)?.terms.join(" ").toLowerCase().includes(q) ?? false;
}

const FONT_SIZE_ITEMS = (min: number, max: number) =>
  Array.from({ length: max - min + 1 }, (_, i) => {
    const n = min + i;
    return { value: String(n), title: `${n} px` };
  });

function currentHalfColor(app: Daily, half: AppearanceScheme): string {
  const t = app.appearance.targets().find((item) => item.id === (half === "light" ? app.device.values().lightTheme : app.device.values().darkTheme));
  return (t?.[half] ?? t?.[half === "light" ? "dark" : "light"] ?? BUILTIN_THEMES[0][half]).canvas;
}

function TargetHalfDot(p: { app: Daily; half: AppearanceScheme }) {
  return (
    <View
      class="size-3 rounded-full border border-line-strong"
      style={{ backgroundColor: currentHalfColor(p.app, p.half) }}
    />
  );
}

export function AppearanceSettings(p: {
  app: Daily;
  query: string;
  narrow: boolean;
  openStudio: (mode: StudioMode) => void;
}) {
  const { app } = p;
  const device = app.device;
  const q = () => p.query;
  const show = (id: string) => hasMatch(q(), id);
  const advancedOpen = signal(false);
  const isAdvancedOpen = () => advancedOpen() || !!q().trim();

  if (!app.installedFonts().length) void app.loadFonts();

  const modeValue = () => device.values().appearanceMode as AppearanceMode;
  const effectiveDark = () => colorScheme() === "dark";
  const modeItems = [
    { id: "system" as const, title: "跟随系统", icon: "monitor" as Glyph },
    { id: "light" as const, title: "浅色", icon: "sun" as Glyph },
    { id: "dark" as const, title: "深色", icon: "moon" as Glyph },
  ];

  const rows = computed<ThemeTarget[]>(() => app.appearance.targets());
  const galleryRows = computed(() => {
    const cols = p.narrow ? 1 : 3;
    const list = rows();
    const out: ThemeTarget[][] = [];
    for (let i = 0; i < list.length; i += cols) out.push(list.slice(i, i + cols));
    return out;
  });
  const heroColors = () => {
    const pal = app.appearance.palette();
    return [pal.canvasSolid, pal.surface, pal.bubble, pal.accent, pal.ink];
  };
  const activeThemeLabel = () => {
    const v = device.values();
    const id = effectiveDark() ? v.darkTheme : v.lightTheme;
    return app.appearance.targets().find((t) => t.id === id)?.name ?? "Graphite";
  };
  const feedback = signal("");
  let feedbackTimer: ReturnType<typeof setTimeout> | undefined;
  function flash(msg: string) {
    feedback.set(msg);
    if (feedbackTimer !== undefined) clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(() => feedback.set(""), 2600);
  }

  function applyTarget(id: string) {
    void app.appearance.applyTheme(id).then(({ light, dark }) => {
      const isDark = effectiveDark();
      const visible = isDark ? dark : light;
      flash(visible ? "已应用当前配色" : light ? "已设为浅色主题，切换浅色模式后生效" : "已设为深色主题，切换深色模式后生效");
    });
  }

  function HalfMenu(half: AppearanceScheme) {
    const currentId = () => (half === "light" ? device.values().lightTheme : device.values().darkTheme);
    const currentName = () => app.appearance.targets().find((t) => t.id === currentId())?.name ?? currentId();
    return (
      <Menu
        placement="bottom"
        align="start"
        offset={5}
        popupClass="min-w-[180px] max-h-[320px] overflow-hidden gap-0.5 rounded-xl border border-line bg-surface p-1.5 shadow-lg"
        trigger={
          <View
            testID={"half-select-" + half}
            accessibilityLabel={half === "light" ? "浅色模式主题" : "深色模式主题"}
            class="flex-row items-center gap-2 h-8 px-2.5 rounded-lg bg-elevated border border-line hover:bg-hover"
          >
            <TargetHalfDot app={app} half={half} />
            <Label size={12} color={themePalette().muted}>{half === "light" ? "浅色用" : "深色用"}</Label>
            <Label literal size={12} weight={500} color={themePalette().ink}>{currentName()}</Label>
            <Icon name="down" size={11} color={themePalette().muted} />
          </View>
        }
      >
        <Each of={rows()}>
          {(t) => (
            <MenuItem
              class="flex-row items-center gap-2 h-8 px-2 rounded-lg hover:bg-hover"
              accessibilityLabel={(half === "light" ? "设为浅色主题 " : "设为深色主题 ") + t().name}
              onSelect={() => {
                void app.appearance.assignHalf(t().id, half);
                flash(half === "light" ? `浅色模式将使用 ${t().name}` : `深色模式将使用 ${t().name}`);
              }}
            >
              <Label literal flex size={12.5} color={themePalette().ink}>{t().name}</Label>
              <If when={currentId() === t().id}>
                <Icon name="check" size={13} color={themePalette().accent} />
              </If>
            </MenuItem>
          )}
        </Each>
      </Menu>
    );
  }

  function ThemeCard(props: { t: ThemeTarget }) {
    const t = props.t;
    const confirmDelete = signal(false);
    const target = () => app.appearance.targets().find((item) => item.id === t.id) ?? t;
    const colors = (half: AppearanceScheme): ThemeColors => target()[half] ?? target()[half === "light" ? "dark" : "light"]!;
    const isActive = () => device.values().lightTheme === t.id || device.values().darkTheme === t.id;
    const usedBadges = () => {
      const v = device.values();
      const out: string[] = [];
      if (v.lightTheme === t.id) out.push("浅色使用中");
      if (v.darkTheme === t.id) out.push("深色使用中");
      return out;
    };
    return (
      <View
        class="flex-1 min-w-0 rounded-xl bg-surface overflow-hidden"
        style={{
          borderWidth: 1,
          borderColor: isActive() ? themePalette().focus : themePalette().line,
        }}
        testID={"theme-card-" + t.id}
      >
        <Button
          accessibilityLabel={"应用主题 " + t.name}
          testID={"theme-apply-" + t.id}
          class="w-full text-left items-stretch"
          style={pressTransition}
          onPress={() => applyTarget(t.id)}
        >
          <View class="flex-row h-16 w-full rounded-t-[11px] overflow-hidden">
            <View class="h-full flex-row" style={{ flex: 2 }}>
              <Each of={[colors("light").canvas, colors("light").surface, colors("light").bubble, colors("light").accent]}>
                {(bg, i) => (
                  <View class="h-full" style={{ backgroundColor: bg(), flex: [5, 4, 3, 2][i()] }} />
                )}
              </Each>
            </View>
            <View class="h-full flex-row" style={{ flex: 1 }}>
              <Each of={[colors("dark").canvas, colors("dark").surface, colors("dark").accent]}>
                {(bg, i) => (
                  <View class="h-full" style={{ backgroundColor: bg(), flex: [4, 3, 3][i()] }} />
                )}
              </Each>
            </View>
          </View>
          <View class="px-3 pt-2.5 pb-1 gap-1">
            <View class="flex-row items-center gap-1.5">
              <Label literal flex size={13.5} weight={600} color={themePalette().ink}>{target().name}</Label>
              <If when={isActive()}>
                <View class="px-1.5 py-0.5 rounded bg-brand-soft">
                  <Icon name="check" size={11} color={themePalette().link} />
                </View>
              </If>
            </View>
            <Label literal size={11.5} color={themePalette().muted}>{target().hint}</Label>
          </View>
        </Button>
        <View class="flex-row items-center justify-between px-2.5 pb-2.5 pt-1 gap-1 min-h-[34px]">
          <View class="flex-row items-center gap-1 flex-1 min-w-0 flex-wrap">
            <Each of={usedBadges()}>
              {(b) => (
                <View class="px-1.5 py-0.5 rounded bg-elevated border border-line">
                  <Label literal size={10} color={themePalette().link}>{b()}</Label>
                </View>
              )}
            </Each>
          </View>
          <View class="flex-row items-center gap-0.5">
            <If when={!target().builtin}>
              <Button
                testID={"theme-edit-" + t.id}
                accessibilityLabel={"编辑主题 " + t.name}
                class="size-7 items-center justify-center rounded-md hover:bg-hover"
                onPress={() => p.openStudio({ kind: "editor", sourceId: t.id })}
              >
                <Icon name="pen" size={13} color={themePalette().muted} />
              </Button>
              <Button
                testID={"theme-export-" + t.id}
                accessibilityLabel={"导出主题 " + t.name}
                class="size-7 items-center justify-center rounded-md hover:bg-hover"
                onPress={() => p.openStudio({ kind: "export", themeId: t.id })}
              >
                <Icon name="download" size={13} color={themePalette().muted} />
              </Button>
            </If>
            <Button
              testID={"theme-duplicate-" + t.id}
              accessibilityLabel={"复制主题 " + t.name}
                            class="size-7 items-center justify-center rounded-md hover:bg-hover"
              onPress={() => p.openStudio({ kind: "editor", sourceId: t.id, duplicate: true })}
            >
              <Icon name="copy" size={13} color={themePalette().muted} />
            </Button>
            <If when={!target().builtin}>
              <Button
                testID={"theme-delete-" + t.id}
                accessibilityLabel={"删除主题 " + t.name}
                class="size-7 items-center justify-center rounded-md hover:bg-hover"
                onPress={() => confirmDelete.update((v) => !v)}
              >
                <Icon name="trash" size={13} color={confirmDelete() ? themePalette().error : themePalette().muted} />
              </Button>
            </If>
          </View>
        </View>
        <If when={confirmDelete()}>
          <View class="flex-row items-center gap-2 px-3 py-2 border-t border-line bg-elevated">
            <Label flex size={11.5} color={themePalette().error}>删除此自定义主题？</Label>
            <Button
              testID={"theme-delete-confirm-" + t.id}
              class="px-2 h-6 rounded bg-hover"
              onPress={() => {
                confirmDelete.set(false);
                void device.deleteTheme(t.id);
              }}
            >
              <Label size={11} color={themePalette().error}>删除</Label>
            </Button>
            <Button class="px-2 h-6 rounded hover:bg-hover" onPress={() => confirmDelete.set(false)}>
              <Label size={11} color={themePalette().muted}>取消</Label>
            </Button>
          </View>
        </If>
      </View>
    );
  }

  return (
    <View class="w-full gap-7">
      <If when={show("mode")}>
        <View class="gap-5">
          <View class="rounded-2xl overflow-hidden border border-line bg-canvas shadow-sm" testID="appearance-hero">
            <View class="flex-row">
              <View class="p-5 gap-2 min-w-0" style={{ backgroundColor: themePalette().canvasSolid, flex: 7 }}>
                <View class="flex-row items-center gap-2">
                  <Label size={11.5} weight={500} color={themePalette().link}>当前配色</Label>
                  <Label literal size={11.5} color={themePalette().muted}>{activeThemeLabel()}</Label>
                  <Label size={11} color={themePalette().subtle}>{effectiveDark() ? "· 深色" : "· 浅色"}</Label>
                </View>
                <View class="flex-row items-baseline gap-3">
                  <Label size={38} weight={300} color={themePalette().ink}>Aa 永</Label>
                  <Label size={13} color={themePalette().muted}>色彩与文字在同一页面上工作</Label>
                </View>
                <View class="flex-row items-center gap-2 flex-wrap">
                  <View class="px-1.5 py-0.5 rounded" style={{ backgroundColor: themePalette().inlineBg }}>
                    <Label literal size={12} color={themePalette().codeInk}>font-family: theme</Label>
                  </View>
                  <Label size={12} color={themePalette().link}>链接与焦点色</Label>
                  <Label size={12} color={themePalette().added}>+ 新增</Label>
                  <Label size={12} color={themePalette().removed}>- 删除</Label>
                </View>
              </View>
              <View class="flex-row min-w-0" style={{ flex: 5 }}>
                <Each of={heroColors()}>
                  {(c, i) => (
                    <View class="h-full flex-col justify-end p-1.5" style={{ backgroundColor: c(), flex: [3, 2, 2, 2, 2][i()] }}>
                    </View>
                  )}
                </Each>
              </View>
            </View>
            <View class="flex-row items-center gap-3 px-4 py-3 bg-surface border-t border-line flex-wrap">
              <View class="flex-row items-center gap-1 rounded-full bg-elevated border border-line p-1" testID="appearance-mode-segmented">
                <Each of={modeItems}>
                  {(m) => (
                    <Button
                      testID={"appearance-mode-" + m().id}
                      accessibilityLabel={m().title}
                      selected={modeValue() === m().id}
                      class={"flex-row items-center gap-1.5 h-8 px-3 rounded-full focus-visible:ring-2 focus-visible:ring-focus " + pressClass}
                      style={pressTransition}
                      selectedStyle={{ backgroundColor: themePalette().selected }}
                      onPress={() => void app.appearance.setMode(m().id)}
                    >
                      <Icon name={m().icon} size={14} color={modeValue() === m().id ? themePalette().ink : themePalette().muted} />
                      <Label size={12.5} weight={modeValue() === m().id ? 600 : 400} color={modeValue() === m().id ? themePalette().ink : themePalette().muted}>
                        {m().title}
                      </Label>
                    </Button>
                  )}
                </Each>
              </View>
              <Label size={11.5} color={themePalette().muted}>
                {modeValue() === "system" ? `跟随系统（当前${effectiveDark() ? "深色" : "浅色"}）` : modeValue() === "dark" ? "固定深色配色" : "固定浅色配色"}
              </Label>
              <View class="flex-1" />
              <If when={feedback()}>
                <Label size={11.5} color={themePalette().link}>{feedback()}</Label>
              </If>
            </View>
          </View>

          <View class="gap-3">
            <View class="flex-row items-center gap-2 px-1 flex-wrap">
              <Label size={15} weight={600}>主题库</Label>
              <Label size={12} color={themePalette().muted}>点卡片同时应用到它支持的明暗配色</Label>
              <View class="flex-1" />
              <Button
                testID="create-theme"
                accessibilityLabel="创建主题"
                class={"flex-row items-center gap-1.5 h-8 px-3 rounded-lg bg-primary hover:opacity-90 " + pressClass}
                onPress={() => p.openStudio({ kind: "editor" })}
              >
                <Icon name="pen" size={13} color={themePalette().onPrimary} />
                <Label size={12} weight={500} color={themePalette().onPrimary}>创建主题</Label>
              </Button>
              <Button
                testID="add-theme"
                accessibilityLabel="添加主题"
                class={"flex-row items-center gap-1.5 h-8 px-3 rounded-lg bg-elevated border border-line hover:bg-hover " + pressClass}
                onPress={() => p.openStudio({ kind: "import" })}
              >
                <Icon name="plus" size={14} color={themePalette().inkSoft} />
                <Label size={12} weight={500} color={themePalette().inkSoft}>添加主题</Label>
              </Button>
            </View>
            <View class="flex-row items-center gap-2 px-1 flex-wrap">
              {HalfMenu("light")}
              {HalfMenu("dark")}
              <View class="flex-1" />
              <Label size={11} color={themePalette().subtle}>可为浅色与深色分别指定不同主题</Label>
            </View>
            <Each of={galleryRows()}>
              {(rowItems) => (
                <View class="flex-row gap-3">
                  <Each of={rowItems()}>
                    {(t) => <ThemeCard t={t()} />}
                  </Each>
                  <If when={rowItems().length < (p.narrow ? 1 : 3)}>
                    <View style={{ flex: (p.narrow ? 1 : 3) - rowItems().length }} />
                  </If>
                </View>
              )}
            </Each>
          </View>
        </View>
      </If>

      <If when={show("contrast") || show("glass") || show("chatWidth") || show("sidebar")}>
        <View class="gap-3">
          <View class="pl-1 flex-row items-baseline gap-2">
            <Label size={15} weight={600}>界面与材质</Label>
            <Label size={11.5} color={themePalette().muted}>调整透明度、对比度和版面密度</Label>
          </View>
          <View class={cardBox}>
            <If when={show("contrast")}>
              <SettingRow
                first
                title="对比度"
                desc="调整界面文字与边框的对比度；高于 100% 时边框只按四分之一幅度增强"
                testID="row-contrast"
              >
                <SettingSlider
                  value={device.values().contrast}
                  min={50}
                  max={200}
                  step={5}
                  defaultValue={100}
                  onChange={(v) => void device.update({ contrast: v })}
                  label="对比度"
                  testID="preference-contrast"
                />
              </SettingRow>
            </If>
            <If when={show("glass")}>
              <View class={show("contrast") ? "border-t border-line" : ""}>
                <SettingRow
                  first={!show("contrast")}
                  title="窗口毛玻璃材质"
                  desc="让窗口与侧边栏透出系统材质；关闭后使用纯主题背景色"
                >
                  <SettingSwitch
                    value={device.values().glassEnabled}
                    onChange={(v) => void device.update({ glassEnabled: v })}
                    label="窗口毛玻璃材质"
                    testID="preference-glassEnabled"
                  />
                </SettingRow>
                <If when={device.values().glassEnabled}>
                  <SettingRow title="毛玻璃不透明度" desc="数值越高，窗口与侧边栏越不透明；100% 时自动关闭材质以节省开销">
                    <SettingSlider
                      value={device.values().glassOpacity}
                      min={40}
                      max={100}
                      step={5}
                      defaultValue={85}
                      onChange={(v) => void device.update({ glassOpacity: v })}
                      label="毛玻璃不透明度"
                      testID="preference-glassOpacity"
                    />
                  </SettingRow>
                  <SettingRow title="材质风格" desc="选择系统材质的类型（macOS 映射到不同的 NSVisualEffect 材质）">
                    <SettingSelect
                      value={device.values().windowMaterial}
                      items={Object.entries(choices.windowMaterial).map(([value, title]) => ({ value, title }))}
                      onChange={(v) => void device.update({ windowMaterial: v })}
                      label="材质风格"
                      testID="preference-windowMaterial"
                    />
                  </SettingRow>
                </If>
              </View>
            </If>
            <If when={show("chatWidth")}>
              <SettingRow
                first={!show("contrast") && !show("glass")}
                title="聊天宽度"
                desc="设置大屏幕上消息和输入框的最大宽度（适中 736、宽屏 960 点或全宽自适应）"
                testID="row-chatWidth"
              >
                <SettingSelect
                  value={device.values().chatWidth}
                  items={Object.entries(choices.chatWidth).map(([value, title]) => ({ value, title }))}
                  onChange={(v) => void device.update({ chatWidth: v })}
                  label="聊天宽度"
                  testID="preference-chatWidth"
                  width={172}
                />
              </SettingRow>
            </If>
            <If when={show("sidebar")}>
              <View class={show("contrast") || show("glass") || show("chatWidth") ? "border-t border-line" : ""}>
                <SettingRow title="紧凑侧边栏" desc="减小会话行高，在同样高度里显示更多会话">
                  <SettingSwitch
                    value={device.values().compactRows}
                    onChange={(v) => void device.update({ compactRows: v })}
                    label="紧凑侧边栏"
                    testID="preference-compactRows"
                  />
                </SettingRow>
                <SettingRow title="侧边栏状态文字" desc="在会话行右侧显示「Running / Pending」等状态文字；关闭后只保留状态图标">
                  <SettingSwitch
                    value={device.values().sidebarStatusText}
                    onChange={(v) => void device.update({ sidebarStatusText: v })}
                    label="侧边栏状态文字"
                    testID="preference-sidebarStatusText"
                  />
                </SettingRow>
              </View>
            </If>
          </View>
        </View>
      </If>

      <If when={show("uiFont") || show("uiScale") || show("monoFont") || show("textSize") || show("wrap") || show("math") || show("effort")}>
        <View class="gap-3">
          <View class="pl-1 flex-row items-baseline gap-2">
            <Label size={15} weight={600}>字体排版与阅读</Label>
            <Label size={11.5} color={themePalette().muted}>字体、字号、换行与公式</Label>
          </View>
          <View class={cardBox}>
            <If when={show("uiFont")}>
              <View class="px-4 pt-3.5 pb-4 gap-3">
                <View class="flex-row items-center gap-3">
                  <View class="flex-1 min-w-0 gap-1">
                    <View class="flex-row items-center gap-1.5">
                      <Label size={13.5} weight={500}>界面字体</Label>
                      <If when={device.values().uiFont}>
                        <Button
                          testID="uiFont-reset"
                          accessibilityLabel="重置界面字体"
                          class="size-6 items-center justify-center rounded hover:bg-hover"
                          onPress={() => void device.update({ uiFont: "" })}
                        >
                          <Icon name="undo" size={12} color={themePalette().muted} />
                        </Button>
                      </If>
                    </View>
                    <Body size={12} color={themePalette().muted}>代码块、差异和终端以外的界面与正文字体</Body>
                  </View>
                  <FontPicker
                    app={app}
                    value={device.values().uiFont}
                    defaultLabel="Geist（默认）"
                    allowSystem
                    label="界面字体"
                    testID="preference-uiFont"
                    onChange={(v) => void device.update({ uiFont: v })}
                  />
                </View>
                <View class="rounded-lg bg-canvas border border-line px-3.5 py-3" testID="ui-font-preview">
                  <Text
                    style={{ fontFamily: font.regular, fontSize: 14, lineHeight: 21, color: themePalette().ink }}
                  >
                    让界面像作品一样耐看：Use theme tokens to keep surfaces calm.
                  </Text>
                  <View class="flex-row items-center gap-2 mt-1.5">
                    <View class="px-1.5 py-0.5 rounded" style={{ backgroundColor: themePalette().inlineBg }}>
                      <Label literal size={11.5} color={themePalette().codeInk}>{`settings.fontFamily = "${device.values().uiFont || "Geist"}"`}</Label>
                    </View>
                    <Label size={11.5} color={themePalette().link}>中文 ABC 123</Label>
                  </View>
                </View>
              </View>
            </If>
            <If when={show("uiScale")}>
              <SettingRow
                first={!show("uiFont")}
                title="界面字号缩放"
                desc="按比例缩放全部界面文字（默认 100%）"
                testID="row-uiScale"
              >
                <SettingSlider
                  value={device.values().uiScale}
                  min={85}
                  max={120}
                  step={5}
                  defaultValue={100}
                  onChange={(v) => void device.update({ uiScale: v })}
                  label="界面字号缩放"
                  testID="preference-uiScale"
                />
              </SettingRow>
            </If>
            <If when={show("monoFont")}>
              <View class={show("uiFont") || show("uiScale") ? "border-t border-line" : ""}>
                <View class="px-4 pt-3.5 pb-4 gap-3">
                  <View class="flex-row items-center gap-3">
                    <View class="flex-1 min-w-0 gap-1">
                      <View class="flex-row items-center gap-1.5">
                        <Label size={13.5} weight={500}>等宽代码字体</Label>
                        <If when={device.values().monoFont}>
                          <Button
                            testID="monoFont-reset"
                            accessibilityLabel="重置等宽代码字体"
                            class="size-6 items-center justify-center rounded hover:bg-hover"
                            onPress={() => void device.update({ monoFont: "" })}
                          >
                            <Icon name="undo" size={12} color={themePalette().muted} />
                          </Button>
                        </If>
                      </View>
                      <Body size={12} color={themePalette().muted}>用于代码块、差异和文件预览；未单独设置终端字体时也用于终端</Body>
                    </View>
                    <FontPicker
                      app={app}
                      value={device.values().monoFont}
                      defaultLabel="Geist Mono（默认）"
                      monospace
                      label="等宽代码字体"
                      testID="preference-monoFont"
                      onChange={(v) => void device.update({ monoFont: v })}
                    />
                  </View>
                  <SettingRow first title="代码字号" desc="代码块、Git 差异和文件预览的字号">
                    <SettingSelect
                      value={String(device.values().codeFontSize)}
                      items={FONT_SIZE_ITEMS(10, 18)}
                      onChange={(v) => void device.update({ codeFontSize: Number(v) })}
                      label="代码字号"
                      testID="preference-codeFontSize"
                    />
                  </SettingRow>
                  <CodeAndTerminalPreview app={app} />
                </View>
              </View>
            </If>
            <If when={show("textSize")}>
              <SettingRow
                first={!show("uiFont") && !show("uiScale") && !show("monoFont")}
                title="对话字号"
                desc="调整消息与回复正文的文字大小；代码字号由上方代码字号单独控制"
                testID="row-textSize"
              >
                <SettingSelect
                  value={device.values().textSize}
                  items={Object.entries(choices.textSize).map(([value, title]) => ({ value, title }))}
                  onChange={(v) => void device.update({ textSize: v })}
                  label="对话字号"
                  testID="preference-textSize"
                />
              </SettingRow>
            </If>
            <If when={show("wrap")}>
              <SettingRow title="自动换行" desc="默认对对话代码块、Git 差异和文件预览中的长行自动换行；关闭后横向滚动">
                <SettingSwitch
                  value={device.values().wordWrap}
                  onChange={(v) => void device.update({ wordWrap: v })}
                  label="自动换行"
                  testID="preference-wordWrap"
                />
              </SettingRow>
            </If>
            <If when={show("math")}>
              <SettingRow title="渲染数学公式" desc="在回复和 Markdown 预览中排版 LaTeX 公式（$…$、$$…$$）；关闭后显示原始 TeX 源码">
                <SettingSwitch
                  value={device.values().mathRendering}
                  onChange={(v) => void device.update({ mathRendering: v })}
                  label="渲染数学公式"
                  testID="preference-mathRendering"
                />
              </SettingRow>
            </If>
            <If when={show("effort")}>
              <SettingRow title="推理强度显示" desc="在输入框模型按钮上用名称（如 High）或条形显示推理强度；特殊档位仍显示名称">
                <View class="flex-row items-center gap-3">
                  <View class="flex-row items-end gap-[2px] h-3" accessibilityElementsHidden>
                    <Each of={[0, 1, 2, 3]}>
                      {(i) => (
                        <View
                          class="w-[2.5px] rounded-[1px]"
                          style={{
                            height: 4 + i() * 2,
                            backgroundColor: device.values().effortDisplay === "bars" ? themePalette().accent : themePalette().lineStrongSolid,
                          }}
                        />
                      )}
                    </Each>
                  </View>
                  <SettingSelect
                    value={device.values().effortDisplay}
                    items={Object.entries(choices.effortDisplay).map(([value, title]) => ({ value, title }))}
                    onChange={(v) => void device.update({ effortDisplay: v })}
                    label="推理强度显示"
                    testID="preference-effortDisplay"
                  />
                </View>
              </SettingRow>
            </If>
          </View>
        </View>
      </If>

      <If when={show("separateFonts") || show("terminalFont") || show("smoothing") || show("panelMotion")}>
        <View class={cardBox}>
          <Button
            testID="appearance-advanced-toggle"
            accessibilityLabel="高级外观设置"
            expanded={isAdvancedOpen()}
            class="flex-row items-center justify-between px-4 h-11 w-full hover:bg-hover"
            onPress={() => advancedOpen.update((v) => !v)}
          >
            <View class="flex-row items-center gap-2">
              <Label size={13.5} weight={600}>高级</Label>
              <Label size={11.5} color={themePalette().muted}>分别设置字体、文字平滑与面板动画</Label>
            </View>
            <View style={{ transform: isAdvancedOpen() ? "rotate(90deg)" : "none" }}>
              <Icon name="right" size={12} color={themePalette().muted} />
            </View>
          </Button>
          <If when={isAdvancedOpen()}>
            <View class="border-t border-line">
              <If when={show("separateFonts")}>
                <SettingRow title="分别设置字体" desc="分别设置提示词输入框和终端的字体与字号，不共用界面字体或代码字体">
                  <SettingSwitch
                    value={device.values().separateFonts}
                    onChange={(v) => void device.update({ separateFonts: v })}
                    label="分别设置字体"
                    testID="preference-separateFonts"
                  />
                </SettingRow>
              </If>
              <If when={device.values().separateFonts}>
                <If when={show("separateFonts")}>
                  <SettingRow title="提示词字体" desc="仅用于输入提示词的文本框，适合使用等宽字体">
                    <FontPicker
                      app={app}
                      value={device.values().promptFont}
                      defaultLabel="跟随界面字体"
                      label="提示词字体"
                      testID="preference-promptFont"
                      onChange={(v) => void device.update({ promptFont: v })}
                    />
                  </SettingRow>
                  <SettingRow title="提示词字号" desc="输入框文字字号（12–20 px）">
                    <SettingSelect
                      value={String(device.values().promptFontSize)}
                      items={FONT_SIZE_ITEMS(12, 20)}
                      onChange={(v) => void device.update({ promptFontSize: Number(v) })}
                      label="提示词字号"
                      testID="preference-promptFontSize"
                    />
                  </SettingRow>
                </If>
                <If when={show("terminalFont") || show("separateFonts")}>
                  <SettingRow title="终端字体" desc="仅用于本机终端输出，独立于代码块和差异">
                    <FontPicker
                      app={app}
                      value={device.values().terminalFont}
                      defaultLabel="跟随代码字体"
                      monospace
                      label="终端字体"
                      testID="preference-terminalFont"
                      onChange={(v) => void device.update({ terminalFont: v })}
                    />
                  </SettingRow>
                  <SettingRow title="终端字号" desc="终端单元格文字字号（8–20 px）">
                    <SettingSelect
                      value={String(device.values().terminalFontSize)}
                      items={FONT_SIZE_ITEMS(8, 20)}
                      onChange={(v) => void device.update({ terminalFontSize: Number(v) })}
                      label="终端字号"
                      testID="preference-terminalFontSize"
                    />
                  </SettingRow>
                </If>
              </If>
              <If when={show("smoothing")}>
                <SettingRow title="字体灰度平滑" desc="在 macOS 上使用更细的灰度抗锯齿渲染文字（antialiased），关闭时使用系统默认平滑">
                  <SettingSwitch
                    value={device.values().fontSmoothing}
                    onChange={(v) => void device.update({ fontSmoothing: v })}
                    label="字体灰度平滑"
                    testID="preference-fontSmoothing"
                  />
                </SettingRow>
              </If>
              <If when={show("panelMotion")}>
                <SettingRow title="面板动画时长" desc="左右侧边栏开合的过渡时长；设为 0 ms 时立即切换">
                  <SettingSlider
                    value={device.values().panelDurationMs}
                    min={0}
                    max={400}
                    step={25}
                    defaultValue={200}
                    format={(v) => `${v} ms`}
                    onChange={(v) => void device.update({ panelDurationMs: v })}
                    label="面板动画时长"
                    testID="preference-panelDurationMs"
                  />
                </SettingRow>
              </If>
            </View>
          </If>
        </View>
      </If>

      <If when={q() && !appearanceHasMatches(q())}>
        <View />
      </If>
    </View>
  );
}

function CodeAndTerminalPreview(p: { app: Daily }) {
  const dev = p.app.device;
  return (
    <View class="gap-2">
      <View class="rounded-lg overflow-hidden border border-line" style={{ backgroundColor: themePalette().codeBg }}>
        <View class="flex-row items-center justify-between px-3 py-1.5 bg-surface border-b border-line">
          <View class="flex-row items-center gap-1.5">
            <Icon name="document" size={12} color={themePalette().muted} />
            <Label literal size={11.5} color={themePalette().inkSoft}>src/palette.ts</Label>
          </View>
          <View class="flex-row items-center gap-2">
            <Label literal size={11} color={themePalette().removed}>-1</Label>
            <Label literal size={11} color={themePalette().added}>+1</Label>
          </View>
        </View>
        <View class="py-1.5">
          <DiffLine num="1" text={'export function tone(hex: string) {'} />
          <DiffLine num="2" text={"  return hex.toUpperCase();"} removed />
          <DiffLine num="2" text={"  return normalizeHex(hex); // 00 1lI"} added />
          <DiffLine num="3" text={"}"} />
        </View>
      </View>
      <View class="rounded-lg border border-line p-3 gap-1" style={{ backgroundColor: themePalette().terminalBg }} testID="terminal-font-preview">
        <TextLine app={p.app} color={themePalette().terminalInk} text="$ nsh test Appearance.test.tsx" family={font.terminal} />
        <TextLine app={p.app} color={themePalette().added} text="  ✓ 24 passed" family={font.terminal} />
        <TextLine app={p.app} color={themePalette().waiting} text="  ▲ 1 warning" family={font.terminal} />
        <TextLine app={p.app} color={themePalette().removed} text="  ✗ 0 failed" family={font.terminal} />
        <View class="flex-row items-center gap-2 pt-1">
          <View class="px-1.5 py-0.5 rounded" style={{ backgroundColor: themePalette().accent }}>
            <Label literal size={10.5} color={themePalette().onAccent}>READY</Label>
          </View>
          <TextLine app={p.app} color={themePalette().muted} text="watching for changes, press q to quit" family={font.terminal} />
        </View>
      </View>
    </View>
  );

  function DiffLine(l: { num: string; text: string; added?: boolean; removed?: boolean }) {
    const bg = l.added ? themePalette().addedBg : l.removed ? themePalette().removedBg : undefined;
    return (
      <View
        class="flex-row items-center px-2.5"
        style={{
          backgroundColor: bg,
          minHeight: Math.round(dev.values().codeFontSize * 1.6) + 2,
        }}
      >
        <View class="w-6 shrink-0">
          <Label literal size={10.5} color={l.added ? themePalette().added : l.removed ? themePalette().removed : themePalette().subtle}>
            {l.num}
          </Label>
        </View>
        <Text
          style={{
            fontFamily: font.code,
            fontSize: dev.values().codeFontSize,
            lineHeight: Math.round(dev.values().codeFontSize * 1.5),
            color: l.added ? themePalette().added : l.removed ? themePalette().removed : themePalette().codeInk,
            numberOfLines: 1,
            textOverflow: "ellipsis",
          }}
        >
          {l.text}
        </Text>
      </View>
    );
  }

  function TextLine(t: { app: Daily; color: string; text: string; family?: string }) {
    const size = fontSizeTerminal(t.app);
    return (
      <Text style={{ fontFamily: t.family, fontSize: size, lineHeight: size + 6, color: t.color, numberOfLines: 1 }}>
        {t.text}
      </Text>
    );
  }

  function fontSizeTerminal(app: Daily) {
    const v = app.device.values();
    return v.separateFonts ? v.terminalFontSize : v.codeFontSize;
  }
}
