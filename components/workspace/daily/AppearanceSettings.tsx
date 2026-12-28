import { colorScheme, computed, linkedSignal, signal, View, type JSX } from "nsh";
import { Button, Input, Menu, MenuItem, MenuSeparator } from "nsh/base";
import { Icon, Label, themePalette } from "../controls";
import { Body, Confirm } from "../overlays";
import type { Prompt } from "../preview";
import {
  presetBadgeColors,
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
  SettingSelect,
  SettingSlider,
  SettingSwitch,
  ColorFieldControl,
  SegmentedSwitch,
} from "./AppearanceControls";

const SECTION_INDEX: { id: string; terms: string }[] = [
  { id: "mode", terms: "颜色模式 appearancemode 浅色 深色 跟随系统 模式 color scheme mode" },
  { id: "highContrast", terms: "高对比度模式 highcontrast 对比度 contrast" },
  { id: "theme", terms: "主题 预设 主题预设 theme preset 导入 导出" },
  { id: "accent", terms: "强调色 accent 高亮 选中 颜色" },
  { id: "bg", terms: "背景 背景颜色 background canvas 画布 颜色" },
  { id: "fg", terms: "前景 前景色 foreground 主要文本 文字颜色 ink 颜色" },
  { id: "font", terms: "字体 界面字体 uifont geist font 字体选择" },
  { id: "uiFontSize", terms: "界面字号 uifontsize 字号 基础字号 px" },
  { id: "textSize", terms: "内容字体大小 textsize 对话字号 内容字号 字号 px" },
  { id: "codeFontSize", terms: "代码字体大小 codefontsize 代码字号 字号 px" },
  { id: "uiFontWeight", terms: "界面字体样式 uifontweight 字重 粗细" },
  { id: "contentFont", terms: "内容字体 contentfont contentfontweight 消息字体" },
  { id: "monoFont", terms: "代码字体 monofont codefontweight 等宽字体 代码字体样式" },
  { id: "sidebarTranslucent", terms: "半透明侧边栏 sidebartranslucent 侧边栏 透明 毛玻璃" },
  { id: "smartPunctuation", terms: "智能标点 smartpunctuation 引号 破折号 自动纠正 autocorrect" },
  { id: "fullWidth", terms: "页面全宽显示 全宽 宽屏 chatwidth fullwidth 页面" },
  { id: "streamerMode", terms: "主播模式 streamermode 隐私 遮蔽 敏感" },
  { id: "diffMarkers", terms: "差异标记 diffmarkers diff 颜色 +/- 标记" },
  { id: "pointerCursor", terms: "使用指针光标 光标 pointercursor" },
  { id: "fontSmoothing", terms: "字体平滑 fontsmoothing 抗锯齿 平滑" },
  { id: "glassExtra", terms: "毛玻璃不透明度 glassopacity 材质风格 windowmaterial 窗口整体毛玻璃 glassenabled" },
  { id: "contrastSlider", terms: "自定义对比度 contrast 对比度滑块" },
  { id: "sidebarExtra", terms: "紧凑侧边栏 compactrows 侧边栏状态文字 sidebarstatustext" },
  { id: "wrap", terms: "自动换行 wordwrap 换行" },
  { id: "math", terms: "渲染数学公式 数学 math latex 公式" },
  { id: "effort", terms: "推理强度显示 effortdisplay 推理强度" },
  { id: "panelMotion", terms: "面板动画时长 动画 paneldurationms" },
  { id: "separateFonts", terms: "分别设置字体 separatefonts 提示词字体 promptfont 终端字体 terminalfont" },
];

export function appearanceHasMatches(query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return SECTION_INDEX.some((s) => s.terms.includes(q));
}

function hasMatch(query: string, id: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return SECTION_INDEX.find((s) => s.id === id)?.terms.includes(q) ?? false;
}

const ADVANCED_IDS = [
  "uiFontSize", "textSize", "codeFontSize", "uiFontWeight", "contentFont", "monoFont",
  "sidebarTranslucent", "smartPunctuation", "fullWidth", "streamerMode", "diffMarkers",
  "pointerCursor", "fontSmoothing", "glassExtra", "contrastSlider", "sidebarExtra",
  "wrap", "math", "effort", "panelMotion", "separateFonts",
];

function selectItems(obj: Record<string, string>) {
  return Object.entries(obj).map(([value, title]) => ({ value, title }));
}

function FlatRow(p: { title: string; desc?: string; last?: boolean; testID?: string; children: JSX.Element }) {
  return (
    <View
      testID={p.testID}
      class={"flex-row items-center justify-between gap-4 py-3 " + (p.last ? "" : "border-b border-line")}
    >
      <View class="flex-1 min-w-0 gap-1">
        <Label size={13.5} weight={500} color={themePalette().ink}>{p.title}</Label>
        <If when={p.desc}>{(d) => <Body size={12} color={themePalette().muted}>{d()}</Body>}</If>
      </View>
      <View class="flex-row items-center justify-end gap-2 shrink-0">{p.children}</View>
    </View>
  );
}

function PxInput(p: {
  value: number;
  min: number;
  max: number;
  label: string;
  testID: string;
  onCommit: (next: number) => void;
}) {
  const draft = linkedSignal(() => String(p.value));
  function commit() {
    const raw = draft().trim();
    const parsed = Number(raw);
    if (!raw || !Number.isFinite(parsed)) {
      draft.set(String(p.value));
      return;
    }
    const next = Math.min(p.max, Math.max(p.min, Math.round(parsed)));
    draft.set(String(next));
    if (next !== p.value) p.onCommit(next);
  }
  return (
    <View class="flex-row items-center gap-2">
      <Input
        testID={p.testID}
        accessibilityLabel={p.label}
        class="w-16 h-8 rounded-lg bg-elevated border border-line px-2 text-center text-[13px] text-ink focus:border-focus"
        value={draft()}
        onChange={(e) => draft.set(e.value)}
        onSubmit={commit}
        onBlur={commit}
      />
      <Label size={12.5} color={themePalette().muted}>px</Label>
    </View>
  );
}

function ModeThumb(p: { mode: AppearanceMode; active: boolean; onPress: () => void; label: string }) {
  const bg = () => (p.mode === "dark" ? "#1B1B20" : "#FFFFFF");
  const rail = () => (p.mode === "dark" ? "#121216" : "#ECECEF");
  const bar = () => (p.mode === "dark" ? "#45454F" : "#D4D4DC");
  return (
    <Button
      testID={"appearance-mode-" + p.mode}
      accessibilityLabel={p.label}
      class="rounded-xl items-center justify-center focus-visible:ring-2 focus-visible:ring-focus"
      style={{
        width: 78,
        height: 48,
        padding: 3,
        borderWidth: p.active ? 2 : 1,
        borderColor: p.active ? themePalette().accent : themePalette().lineStrong,
        backgroundColor: "transparent",
      }}
      onPress={p.onPress}
    >
      <If when={p.mode === "system"} else={
        <View class="w-full h-full rounded-lg overflow-hidden flex-row" style={{ backgroundColor: bg(), borderWidth: 1, borderColor: "#00000022" }}>
          <View class="h-full" style={{ width: 15, backgroundColor: rail() }}>
            <View class="mt-1.5 mx-1 h-1 rounded-sm" style={{ width: 8, backgroundColor: bar() }} />
            <View class="mt-1 mx-1 h-1 rounded-sm" style={{ width: 9, backgroundColor: bar() }} />
          </View>
          <View class="flex-1 p-1.5 gap-1 justify-center">
            <View class="h-1 rounded-sm" style={{ width: 32, backgroundColor: bar() }} />
            <View class="h-1 rounded-sm" style={{ width: 24, backgroundColor: "#3B82F6" }} />
            <View class="h-2 rounded-sm mt-0.5" style={{ backgroundColor: rail() }} />
          </View>
        </View>
      }>
        <View class="w-full h-full rounded-lg overflow-hidden flex-row" style={{ borderWidth: 1, borderColor: "#00000022" }}>
          <View class="h-full" style={{ flex: 1, backgroundColor: "#F5F5F8" }}>
            <View class="mt-1.5 ml-1.5 h-1 rounded-sm" style={{ width: 20, backgroundColor: "#D0D0D8" }} />
            <View class="mt-1 ml-1.5 h-1 rounded-sm" style={{ width: 16, backgroundColor: "#D0D0D8" }} />
            <View class="mt-1.5 ml-1.5 h-2 rounded-sm" style={{ width: 24, backgroundColor: "#FFFFFF" }} />
          </View>
          <View class="h-full" style={{ flex: 1, backgroundColor: "#1E1E24" }}>
            <View class="mt-1.5 ml-1.5 h-1 rounded-sm" style={{ width: 20, backgroundColor: "#45454F" }} />
            <View class="mt-1 ml-1.5 h-1 rounded-sm" style={{ width: 15, backgroundColor: "#4FA8FF" }} />
            <View class="mt-1.5 ml-1.5 h-2 rounded-sm" style={{ width: 24, backgroundColor: "#2C2C34" }} />
          </View>
        </View>
      </If>
    </Button>
  );
}

function ThemeBadge(p: { colors: ThemeColors }) {
  const b = () => presetBadgeColors(p.colors);
  return (
    <View class="size-5 rounded-full items-center justify-center shrink-0" style={{ backgroundColor: b().bg }}>
      <Label literal size={10.5} weight={600} color={b().fg}>Aa</Label>
    </View>
  );
}

export function AppearanceSettings(p: {
  app: Daily;
  query: string;
  narrow: boolean;
  onReset: () => void;
  openStudio: (mode: StudioMode) => void;
}) {
  const { app } = p;
  const device = app.device;
  const q = () => p.query;
  const show = (id: string) => hasMatch(q(), id);
  const advancedOpen = signal(true);
  const confirmDelete = signal<Prompt>();

  if (!app.installedFonts().length) void app.loadFonts();

  const modeValue = () => device.values().appearanceMode as AppearanceMode;
  const isLightShown = () => colorScheme() === "light";
  const shownHalf = (): AppearanceScheme => (isLightShown() ? "light" : "dark");
  const activeThemeId = () => (isLightShown() ? device.values().lightTheme : device.values().darkTheme);

  const presetTargets = computed<ThemeTarget[]>(() => app.appearance.targets().filter((t) => t.builtin));
  const customTargets = computed<ThemeTarget[]>(() => app.appearance.targets().filter((t) => !t.builtin));
  const allTargets = computed<ThemeTarget[]>(() => app.appearance.targets());

  function colorsOfTarget(id: string): ThemeColors {
    const t = allTargets().find((item) => item.id === id);
    const half = shownHalf();
    const fallback = presetTargets()[0];
    const picked = t?.[half] ?? t?.[half === "light" ? "dark" : "light"] ?? fallback?.[half];
    return picked!;
  }

  function activeHalfBase(): ThemeColors {
    const v = device.values();
    const base = colorsOfTarget(activeThemeId());
    const overrides = isLightShown() ? v.lightOverrides : v.darkOverrides;
    const out: ThemeColors = { ...base, ...overrides };
    if (overrides.accent && base.primary.toLowerCase() === base.accent.toLowerCase()) out.primary = overrides.accent;
    return out;
  }

  const currentThemeName = () => allTargets().find((t) => t.id === activeThemeId())?.name ?? "Graphite";
  const isCurrentCustom = () => customTargets().some((t) => t.id === activeThemeId());

  return (
    <View class="w-full gap-6" testID="appearance-hero">
      <View class="gap-1 pt-1" testID="appearance-title">
        <Label size={25} weight={600} color={themePalette().ink}>外观</Label>
        <Label size={13} color={themePalette().muted}>选择应用中显示的颜色和字体</Label>
      </View>

      <If when={!q() || ["mode", "highContrast", "theme", "accent", "bg", "fg", "font"].some(show)}>
        <View>
          <View class="pb-2.5 border-b border-line">
            <Label size={14.5} weight={600} color={themePalette().ink}>视觉风格</Label>
          </View>

          <If when={show("mode")}>
            <FlatRow title="颜色模式" desc="使用浅色或深色模式，或跟随系统设置">
              <View class="flex-row items-center gap-2.5">
                <ModeThumb mode="system" label="跟随系统" active={modeValue() === "system"} onPress={() => void app.appearance.setMode("system")} />
                <ModeThumb mode="light" label="浅色" active={modeValue() === "light"} onPress={() => void app.appearance.setMode("light")} />
                <ModeThumb mode="dark" label="深色" active={modeValue() === "dark"} onPress={() => void app.appearance.setMode("dark")} />
              </View>
            </FlatRow>
          </If>

          <If when={show("highContrast")}>
            <FlatRow title="高对比度模式" desc="让颜色较淡的文本、图标和控件更清晰易辨">
              <SettingSwitch
                value={device.values().highContrast}
                onChange={(v) => void device.update({ highContrast: v })}
                label="高对比度模式"
                testID="preference-highContrast"
              />
            </FlatRow>
          </If>

          <If when={show("theme")}>
            <FlatRow title="主题" desc="先选择一个预设，再调整其颜色和字体">
              <View class="flex-row items-center gap-1.5">
                <Button
                  testID="add-theme"
                  accessibilityLabel="添加主题"
                  tooltip={undefined}
                  class="size-8 items-center justify-center rounded-lg hover:bg-hover"
                  onPress={() => p.openStudio({ kind: "import" })}
                >
                  <Icon name="download" size={15} color={themePalette().muted} />
                </Button>
                <Button
                  testID="theme-copy-current"
                  accessibilityLabel="复制当前主题"
                  class="size-8 items-center justify-center rounded-lg hover:bg-hover"
                  onPress={() => p.openStudio({ kind: "editor", sourceId: activeThemeId(), duplicate: true })}
                >
                  <Icon name="copy" size={15} color={themePalette().muted} />
                </Button>
                <Menu
                  placement="bottom"
                  align="end"
                  offset={6}
                  popupClass="w-[232px] max-h-[360px] gap-0.5 rounded-xl border border-line bg-surface p-1.5 shadow-xl"
                  trigger={
                    <View
                      testID="theme-select-trigger"
                      accessibilityLabel="主题预设"
                      class="flex-row items-center gap-2 w-[172px] h-8 px-2.5 rounded-lg bg-elevated border border-line hover:bg-hover"
                    >
                      <ThemeBadge colors={activeHalfBase()} />
                      <Label literal flex size={12.5} weight={500} color={themePalette().ink}>{currentThemeName()}</Label>
                      <Icon name="down" size={12} color={themePalette().muted} />
                    </View>
                  }
                >
                  <View class="px-2 pt-1 pb-1.5"><Label size={11} color={themePalette().muted}>预设主题</Label></View>
                  <Each of={presetTargets()}>
                    {(t) => (
                      <MenuItem
                        testID={"theme-option-" + t().id}
                        accessibilityLabel={"选择主题 " + t().name}
                        class="flex-row items-center gap-2.5 h-9 px-2 rounded-lg hover:bg-hover"
                        onSelect={() => void app.appearance.applyPreset(t().id)}
                      >
                        <ThemeBadge colors={t()[shownHalf()] ?? t()[isLightShown() ? "dark" : "light"]!} />
                        <Label literal flex size={12.5} color={themePalette().ink}>{t().name}</Label>
                        <If when={activeThemeId() === t().id}>
                          <Icon name="check" size={13} color={themePalette().link} />
                        </If>
                      </MenuItem>
                    )}
                  </Each>
                  <If when={customTargets().length}>
                    <MenuSeparator class="mx-2 my-1 h-px bg-line" />
                    <View class="px-2 py-1"><Label size={11} color={themePalette().muted}>自定义主题</Label></View>
                    <Each of={customTargets()}>
                      {(t) => (
                        <MenuItem
                          testID={"theme-option-" + t().id}
                          accessibilityLabel={"选择主题 " + t().name}
                          class="flex-row items-center gap-2.5 h-9 px-2 rounded-lg hover:bg-hover"
                          onSelect={() => void app.appearance.applyPreset(t().id)}
                        >
                          <ThemeBadge colors={t()[shownHalf()] ?? t()[isLightShown() ? "dark" : "light"]!} />
                          <Label literal flex size={12.5} color={themePalette().ink}>{t().name}</Label>
                          <If when={activeThemeId() === t().id}>
                            <Icon name="check" size={13} color={themePalette().link} />
                          </If>
                        </MenuItem>
                      )}
                    </Each>
                  </If>
                  <MenuSeparator class="mx-2 my-1 h-px bg-line" />
                  <MenuItem
                    testID="theme-menu-export"
                    accessibilityLabel="导出当前主题 JSON"
                    class="flex-row items-center gap-2 h-8 px-2 rounded-lg hover:bg-hover"
                    onSelect={() => p.openStudio({ kind: "export", themeId: activeThemeId() })}
                  >
                    <Icon name="upload" size={13} color={themePalette().inkSoft} />
                    <Label size={12} color={themePalette().inkSoft}>导出当前主题 JSON…</Label>
                  </MenuItem>
                  <MenuItem
                    testID="theme-menu-create"
                    accessibilityLabel="新建自定义主题"
                    class="flex-row items-center gap-2 h-8 px-2 rounded-lg hover:bg-hover"
                    onSelect={() => p.openStudio({ kind: "editor" })}
                  >
                    <Icon name="plus" size={13} color={themePalette().link} />
                    <Label size={12} color={themePalette().link}>新建自定义主题…</Label>
                  </MenuItem>
                  <MenuItem
                    testID="theme-menu-edit"
                    accessibilityLabel="编辑当前主题"
                    class="flex-row items-center gap-2 h-8 px-2 rounded-lg hover:bg-hover"
                    onSelect={() => {
                      const id = activeThemeId();
                      p.openStudio(isCurrentCustom() ? { kind: "editor", sourceId: id } : { kind: "editor", sourceId: id, duplicate: true });
                    }}
                  >
                    <Icon name="pen" size={13} color={themePalette().inkSoft} />
                    <Label size={12} color={themePalette().inkSoft}>{isCurrentCustom() ? "编辑当前主题" : "基于当前主题新建"}</Label>
                  </MenuItem>
                  <If when={isCurrentCustom()}>
                    <MenuItem
                      testID="theme-menu-delete"
                      accessibilityLabel="删除当前主题"
                      destructive
                      class="flex-row items-center gap-2 h-8 px-2 rounded-lg hover:bg-hover"
                      onSelect={() => {
                        const t = customTargets().find((item) => item.id === activeThemeId());
                        if (!t) return;
                        confirmDelete.set({
                          title: `删除主题「${t.name}」？`,
                          body: "只移除 Kavo 里保存的主题配置，不影响会话与项目文件。",
                          action: "删除",
                          danger: true,
                          accept: () => { void device.deleteTheme(t.id); },
                        });
                      }}
                    >
                      <Icon name="trash" size={13} color={themePalette().error} />
                      <Label size={12} color={themePalette().error}>删除当前主题</Label>
                    </MenuItem>
                  </If>
                </Menu>
              </View>
            </FlatRow>
          </If>

          <If when={show("accent")}>
            <FlatRow title="强调色" desc="设置高亮显示、开关和选中控件的颜色">
              <ColorFieldControl
                color={activeHalfBase().accent}
                onChange={(v) => void app.appearance.setColorOverride("accent", v)}
                label="强调色"
                testID="preference-accentColor"
              />
            </FlatRow>
          </If>

          <If when={show("bg")}>
            <FlatRow title="背景" desc="设置应用内容的背景颜色">
              <ColorFieldControl
                color={activeHalfBase().canvas}
                onChange={(v) => void app.appearance.setColorOverride("canvas", v)}
                label="背景颜色"
                testID="preference-bgColor"
              />
            </FlatRow>
          </If>

          <If when={show("fg")}>
            <FlatRow title="前景" desc="选择主要文本颜色">
              <ColorFieldControl
                color={activeHalfBase().ink}
                onChange={(v) => void app.appearance.setColorOverride("ink", v)}
                label="前景颜色"
                testID="preference-fgColor"
              />
            </FlatRow>
          </If>

          <If when={show("font")}>
            <FlatRow title="字体" desc="设置菜单和控件的字体" last>
              <FontPicker
                app={app}
                value={device.values().uiFont}
                defaultLabel="Geist"
                allowSystem
                triggerWidth={168}
                label="界面字体"
                testID="preference-uiFont"
                onChange={(v) => void device.update({ uiFont: v })}
              />
            </FlatRow>
          </If>
        </View>
      </If>

      <If when={!q() || ADVANCED_IDS.some(show)}>
        <View>
          <View class="flex-row items-center justify-between py-2.5 border-b border-line">
            <Button
              testID="appearance-advanced-toggle"
              accessibilityLabel="高级"
              expanded={advancedOpen() || !!q()}
              class="flex-row items-center gap-1.5 h-7 rounded-md"
              onPress={() => advancedOpen.update((v) => !v)}
            >
              <Label size={14.5} weight={600} color={themePalette().ink}>高级</Label>
              <View style={{ transform: advancedOpen() || q() ? "rotate(0deg)" : "rotate(-90deg)" }}>
                <Icon name="down" size={12} color={themePalette().muted} />
              </View>
            </Button>
            <Button
              testID="reset-appearance-inline"
              accessibilityLabel="重置为默认设置"
              class="h-7 px-2 rounded-md hover:bg-hover items-center justify-center"
              onPress={() => p.onReset()}
            >
              <Label size={12.5} color={themePalette().muted}>重置为默认设置</Label>
            </Button>
          </View>

          <If when={advancedOpen() || !!q()}>
            <View>
              <If when={show("uiFontSize")}>
                <FlatRow title="界面字号" desc="调整界面的基础字号（12–20 px）">
                  <PxInput
                    value={device.values().uiFontSize}
                    min={12}
                    max={20}
                    label="界面字号"
                    testID="preference-uiFontSize"
                    onCommit={(v) => void device.update({ uiFontSize: v })}
                  />
                </FlatRow>
              </If>
              <If when={show("textSize")}>
                <FlatRow title="内容字体大小" desc="调整消息与回复正文的字号（12–22 px）">
                  <PxInput
                    value={device.values().textSize}
                    min={12}
                    max={22}
                    label="内容字体大小"
                    testID="preference-textSize"
                    onCommit={(v) => void device.update({ textSize: v })}
                  />
                </FlatRow>
              </If>
              <If when={show("codeFontSize")}>
                <FlatRow title="代码字体大小" desc="调整代码块、差异和文件预览的字号（10–18 px）">
                  <PxInput
                    value={device.values().codeFontSize}
                    min={10}
                    max={18}
                    label="代码字体大小"
                    testID="preference-codeFontSize"
                    onCommit={(v) => void device.update({ codeFontSize: v })}
                  />
                </FlatRow>
              </If>
              <If when={show("uiFontWeight")}>
                <FlatRow title="界面字体样式" desc="调整界面文字的粗细和样式">
                  <SettingSelect
                    value={device.values().uiFontWeight}
                    items={selectItems(choices.uiFontWeight)}
                    onChange={(v) => void device.update({ uiFontWeight: v })}
                    label="界面字体样式"
                    testID="preference-uiFontWeight"
                    width={140}
                  />
                </FlatRow>
              </If>
              <If when={show("contentFont")}>
                <FlatRow title="内容字体" desc="设置聊天消息和页面的字体">
                  <View class="flex-row items-center gap-2">
                    <FontPicker
                      app={app}
                      value={device.values().contentFont}
                      defaultLabel="与界面字体相同"
                      triggerWidth={168}
                      label="内容字体"
                      testID="preference-contentFont"
                      onChange={(v) => void device.update({ contentFont: v })}
                    />
                    <SettingSelect
                      value={device.values().contentFontWeight}
                      items={selectItems(choices.contentFontWeight)}
                      onChange={(v) => void device.update({ contentFontWeight: v })}
                      label="内容字体样式"
                      testID="preference-contentFontWeight"
                      width={96}
                    />
                  </View>
                </FlatRow>
              </If>
              <If when={show("monoFont")}>
                <FlatRow title="代码字体" desc="设置代码字体及其样式">
                  <View class="flex-row items-center gap-2">
                    <FontPicker
                      app={app}
                      value={device.values().monoFont}
                      defaultLabel="Geist Mono"
                      monospace
                      triggerWidth={168}
                      label="代码字体"
                      testID="preference-monoFont"
                      onChange={(v) => void device.update({ monoFont: v })}
                    />
                    <SettingSelect
                      value={device.values().codeFontWeight}
                      items={selectItems(choices.codeFontWeight)}
                      onChange={(v) => void device.update({ codeFontWeight: v })}
                      label="代码字体样式"
                      testID="preference-codeFontWeight"
                      width={96}
                    />
                  </View>
                </FlatRow>
              </If>
              <If when={show("sidebarTranslucent")}>
                <FlatRow title="半透明侧边栏" desc="让背景透过侧边栏显示">
                  <SettingSwitch
                    value={device.values().sidebarTranslucent}
                    onChange={(v) => void device.update({ sidebarTranslucent: v })}
                    label="半透明侧边栏"
                    testID="preference-sidebarTranslucent"
                  />
                </FlatRow>
              </If>
              <If when={show("smartPunctuation")}>
                <FlatRow title="智能标点" desc="在输入时自动设置引号、破折号、省略号和数学符号的格式">
                  <SettingSwitch
                    value={device.values().smartPunctuation}
                    onChange={(v) => void device.update({ smartPunctuation: v })}
                    label="智能标点"
                    testID="preference-smartPunctuation"
                  />
                </FlatRow>
              </If>
              <If when={show("fullWidth")}>
                <FlatRow title="页面全宽显示" desc="以全宽显示消息和输入框，仅影响你的视图">
                  <SettingSwitch
                    value={device.values().chatWidth === "full"}
                    onChange={(v) => void device.update({ chatWidth: v ? "full" : "comfortable" })}
                    label="页面全宽显示"
                    testID="preference-fullWidth"
                  />
                </FlatRow>
              </If>
              <If when={show("streamerMode")}>
                <FlatRow title="主播模式" desc="隐藏敏感设置，并遮蔽对话中的密码、API 密钥、邮箱地址、IP 地址和电话号码">
                  <SettingSwitch
                    value={device.values().streamerMode}
                    onChange={(v) => void device.update({ streamerMode: v })}
                    label="主播模式"
                    testID="preference-streamerMode"
                  />
                </FlatRow>
              </If>
              <If when={show("diffMarkers")}>
                <FlatRow title="差异标记" desc="使用颜色或 +/- 标记显示更改">
                  <SegmentedSwitch
                    value={device.values().diffMarkers}
                    options={[{ value: "color", label: "颜色" }, { value: "signs", label: "+/-" }]}
                    onChange={(v) => void device.update({ diffMarkers: v })}
                    label="差异标记"
                    testID="preference-diffMarkers"
                  />
                </FlatRow>
              </If>
              <If when={show("pointerCursor")}>
                <FlatRow title="使用指针光标" desc="悬停交互元素时切换为指针光标">
                  <SettingSwitch
                    value={device.values().pointerCursor}
                    onChange={(v) => void device.update({ pointerCursor: v })}
                    label="使用指针光标"
                    testID="preference-pointerCursor"
                  />
                </FlatRow>
              </If>
              <If when={show("fontSmoothing")}>
                <FlatRow title="字体平滑" desc="使用 macOS 灰度字体抗锯齿让文字边缘更细腻">
                  <SettingSwitch
                    value={device.values().fontSmoothing}
                    onChange={(v) => void device.update({ fontSmoothing: v })}
                    label="字体平滑"
                    testID="preference-fontSmoothing"
                  />
                </FlatRow>
              </If>

              <If when={!q() || show("glassExtra")}>
                <View class="pt-4 pb-1 border-b border-line">
                  <Label size={12} weight={500} color={themePalette().subtle}>更多外观微调</Label>
                </View>
              </If>

              <If when={show("glassExtra")}>
                <FlatRow title="半透明不透明度" desc="数值越高，侧边栏和窗口材质背景越不透明（100% 关闭材质）">
                  <SettingSlider
                    value={device.values().glassOpacity}
                    min={40}
                    max={100}
                    step={5}
                    defaultValue={85}
                    onChange={(v) => void device.update({ glassOpacity: v })}
                    label="半透明不透明度"
                    testID="preference-glassOpacity"
                  />
                </FlatRow>
                <FlatRow title="材质风格" desc="选择系统材质类型（macOS 映射到不同 NSVisualEffect 材质）">
                  <SettingSelect
                    value={device.values().windowMaterial}
                    items={selectItems(choices.windowMaterial)}
                    onChange={(v) => void device.update({ windowMaterial: v })}
                    label="材质风格"
                    testID="preference-windowMaterial"
                  />
                </FlatRow>
                <FlatRow title="全窗口毛玻璃材质" desc="让主内容区也透出系统材质，而不只是侧边栏">
                  <SettingSwitch
                    value={device.values().glassEnabled}
                    onChange={(v) => void device.update({ glassEnabled: v })}
                    label="全窗口毛玻璃材质"
                    testID="preference-glassEnabled"
                  />
                </FlatRow>
              </If>
              <If when={show("contrastSlider")}>
                <FlatRow title="自定义对比度" desc="微调界面文字和边框对比度（高对比度模式开启时在此基础上增强）">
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
                </FlatRow>
              </If>
              <If when={show("sidebarExtra")}>
                <FlatRow title="紧凑侧边栏" desc="减小会话行高，显示更多会话">
                  <SettingSwitch
                    value={device.values().compactRows}
                    onChange={(v) => void device.update({ compactRows: v })}
                    label="紧凑侧边栏"
                    testID="preference-compactRows"
                  />
                </FlatRow>
                <FlatRow title="侧边栏状态文字" desc="在会话行右侧显示状态文字；关闭后只保留图标">
                  <SettingSwitch
                    value={device.values().sidebarStatusText}
                    onChange={(v) => void device.update({ sidebarStatusText: v })}
                    label="侧边栏状态文字"
                    testID="preference-sidebarStatusText"
                  />
                </FlatRow>
              </If>
              <If when={show("wrap")}>
                <FlatRow title="自动换行" desc="默认对对话代码块、Git 差异和文件预览中的长行自动换行">
                  <SettingSwitch
                    value={device.values().wordWrap}
                    onChange={(v) => void device.update({ wordWrap: v })}
                    label="自动换行"
                    testID="preference-wordWrap"
                  />
                </FlatRow>
              </If>
              <If when={show("math")}>
                <FlatRow title="渲染数学公式" desc="在回复和 Markdown 预览中排版 LaTeX 公式；关闭后显示 TeX 源码">
                  <SettingSwitch
                    value={device.values().mathRendering}
                    onChange={(v) => void device.update({ mathRendering: v })}
                    label="渲染数学公式"
                    testID="preference-mathRendering"
                  />
                </FlatRow>
              </If>
              <If when={show("effort")}>
                <FlatRow title="推理强度显示" desc="在输入框模型按钮上用名称或条形显示推理强度">
                  <SettingSelect
                    value={device.values().effortDisplay}
                    items={selectItems(choices.effortDisplay)}
                    onChange={(v) => void device.update({ effortDisplay: v })}
                    label="推理强度显示"
                    testID="preference-effortDisplay"
                  />
                </FlatRow>
              </If>
              <If when={show("panelMotion")}>
                <FlatRow title="面板动画时长" desc="左右侧边栏开合的过渡时长，0 ms 立即切换">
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
                </FlatRow>
              </If>
              <If when={show("separateFonts")}>
                <FlatRow title="分别设置字体" desc="分别设置提示词和终端字体，而非共用界面或代码字体" last>
                  <SettingSwitch
                    value={device.values().separateFonts}
                    onChange={(v) => void device.update({ separateFonts: v })}
                    label="分别设置字体"
                    testID="preference-separateFonts"
                  />
                </FlatRow>
                <If when={device.values().separateFonts}>
                  <FlatRow title="提示词字体" desc="仅用于提示词输入框">
                    <FontPicker
                      app={app}
                      value={device.values().promptFont}
                      defaultLabel="跟随界面字体"
                      label="提示词字体"
                      testID="preference-promptFont"
                      onChange={(v) => void device.update({ promptFont: v })}
                    />
                  </FlatRow>
                  <FlatRow title="提示词字号" desc="提示词文本字号（12–20 px）">
                    <PxInput
                      value={device.values().promptFontSize}
                      min={12}
                      max={20}
                      label="提示词字号"
                      testID="preference-promptFontSize"
                      onCommit={(v) => void device.update({ promptFontSize: v })}
                    />
                  </FlatRow>
                  <FlatRow title="终端字体" desc="仅用于本机终端输出">
                    <FontPicker
                      app={app}
                      value={device.values().terminalFont}
                      defaultLabel="跟随代码字体"
                      monospace
                      label="终端字体"
                      testID="preference-terminalFont"
                      onChange={(v) => void device.update({ terminalFont: v })}
                    />
                  </FlatRow>
                  <FlatRow title="终端字号" desc="终端文字字号（8–20 px）" last>
                    <PxInput
                      value={device.values().terminalFontSize}
                      min={8}
                      max={20}
                      label="终端字号"
                      testID="preference-terminalFontSize"
                      onCommit={(v) => void device.update({ terminalFontSize: v })}
                    />
                  </FlatRow>
                </If>
              </If>
            </View>
          </If>
        </View>
      </If>

      <If when={confirmDelete()}>
        {(item) => <Confirm prompt={item()} close={() => confirmDelete.set(undefined)} />}
      </If>
    </View>
  );
}
