import { Clipboard, cleanup, computed, Scroll, signal, Text, View, colorScheme } from "nsh";
import { Button } from "nsh/base";
import { FileDialog } from "nsh/desktop";
import { readFile, writeFile } from "fs/promises";
import { Icon, Label, font, themePalette } from "../controls";
import { Body, LiteralInput } from "../overlays";
import {
  MAX_THEME_JSON_BYTES,
  THEME_ROLES,
  buildPalette,
  contrastRatio,
  deriveThemeColors,
  parseThemeImport,
  serializeTheme,
  type ParsedTheme,
  type ThemeColors,
  type ThemeRole,
} from "../appearanceTheme";
import type { AppearanceScheme } from "../appearanceTheme";
import type { Daily } from "../daily";
import { ColorFieldControl, SettingRow, cardBox } from "./AppearanceControls";

export type StudioMode =
  | { kind: "editor"; sourceId?: string; duplicate?: boolean }
  | { kind: "import" }
  | { kind: "export"; themeId: string };

const ROLE_LABELS: Record<ThemeRole, string> = {
  canvas: "画布背景",
  sidebar: "侧边栏",
  surface: "卡片与面板",
  elevated: "输入框与浮起控件",
  ink: "正文文字",
  muted: "次要文字",
  border: "边框与分隔线",
  accent: "主题强调色",
  primary: "主按钮底色",
  bubble: "用户气泡底色",
  codeBg: "代码块背景",
};

function RibbonStrip(p: { colors: string[] }) {
  const weights = [30, 22, 20, 16, 12];
  return (
    <View class="flex-row h-16 w-full rounded-t-xl overflow-hidden">
      <Each of={p.colors}>
        {(c, i) => (
          <View class="h-full" style={{ backgroundColor: c(), flex: weights[i() % weights.length] }} />
        )}
      </Each>
    </View>
  );
}

function EditorSpecimen(p: { colors: ThemeColors; scheme: AppearanceScheme }) {
  const pal = () => buildPalette(p.colors, { scheme: p.scheme });
  return (
    <View class="rounded-xl overflow-hidden border" style={{ borderColor: pal().line }}>
      <View class="p-3 gap-2" style={{ backgroundColor: pal().canvasSolid }}>
        <View class="flex-row items-center justify-between">
          <Label size={11} color={pal().muted}>预览 · {p.scheme === "dark" ? "深色" : "浅色"}</Label>
          <View class="px-1.5 py-0.5 rounded" style={{ backgroundColor: pal().accentSoft }}>
            <Label size={10.5} color={pal().link}>Accent</Label>
          </View>
        </View>
        <View class="self-end max-w-[86%] rounded-xl px-2.5 py-1.5" style={{ backgroundColor: pal().bubble }}>
          <Label size={12} color={pal().bubbleInk}>把侧边栏也调成这个色调</Label>
        </View>
        <Body size={12.5} color={pal().ink}>好的，正文与链接会随着主题实时调整：</Body>
        <Body size={11.5} color={pal().link}>阅读主题色板文档</Body>
        <View class="rounded-lg p-2.5 gap-1" style={{ backgroundColor: pal().codeBg }}>
          <Label literal size={11.5} color={pal().codeInk}>{'const accent = "' + p.colors.accent + '";'}</Label>
          <Label literal size={11} color={pal().added}>+ 已应用新配色</Label>
          <Label literal size={11} color={pal().removed}>- 旧的主题色</Label>
        </View>
        <View class="flex-row items-center gap-2 pt-1">
          <View class="h-7 px-3 rounded-lg items-center justify-center" style={{ backgroundColor: pal().primary }}>
            <Label size={12} weight={500} color={pal().onPrimary}>主按钮</Label>
          </View>
          <View class="h-7 px-2.5 rounded-lg items-center justify-center border" style={{ borderColor: pal().lineStrong }}>
            <Label size={12} color={pal().inkSoft}>次要操作</Label>
          </View>
        </View>
      </View>
    </View>
  );
}

function ThemeEditor(p: { app: Daily; mode: Extract<StudioMode, { kind: "editor" }>; narrow: boolean; onClose: () => void }) {
  const source = () => {
    if (!p.mode.sourceId) return undefined;
    return p.app.appearance.targets().find((t) => t.id === p.mode.sourceId);
  };
  const src = source();
  const curPal = p.app.appearance.palette();
  const startLight: ThemeColors = src?.light ?? deriveThemeColors("light", "#F5F5F7", src?.dark?.accent ?? curPal.accent);
  const startDark: ThemeColors = src?.dark ?? deriveThemeColors("dark", "#16181C", src?.light?.accent ?? curPal.accent);

  const name = signal(
    p.mode.duplicate ? `${src?.name ?? "自定义"} 副本` : p.mode.sourceId ? (src?.name ?? "自定义主题") : "",
  );
  const includeLight = signal(src ? !!src.light || !src.dark : true);
  const includeDark = signal(src ? !!src.dark || !src.light : true);
  const activeHalf = signal<AppearanceScheme>(colorScheme());
  const drafts = signal<{ light: ThemeColors; dark: ThemeColors }>({ light: startLight, dark: startDark });
  const simple = signal(!src || !!p.mode.duplicate);
  const error = signal("");
  const copied = signal(false);

  const syncPreview = () => {
    p.app.appearance.startPreview(drafts()[activeHalf()], activeHalf());
  };
  syncPreview();
  cleanup(() => p.app.appearance.stopPreview());

  const editColors = () => drafts()[activeHalf()];
  const setHalfColors = (next: ThemeColors) => {
    const h = activeHalf();
    drafts.set({ ...drafts(), [h]: next });
    syncPreview();
  };
  const previewPal = computed(() => buildPalette(editColors(), {
    scheme: activeHalf(),
    contrast: p.app.device.values().contrast,
  }));

  function switchHalf(h: AppearanceScheme) {
    activeHalf.set(h);
    syncPreview();
  }
  function setSeed(kind: "canvas" | "accent", value: string) {
    const current = editColors();
    const canvas = kind === "canvas" ? value : current.canvas;
    const accent = kind === "accent" ? value : current.accent;
    setHalfColors(deriveThemeColors(activeHalf(), canvas, accent));
  }
  async function save() {
    const trimmed = name().trim();
    if (!trimmed || trimmed.length > 48) {
      error.set("主题名称需为 1–48 个字符");
      return;
    }
    if (!includeLight() && !includeDark()) {
      error.set("至少需要保留一套配色");
      return;
    }
    const editingExisting = p.mode.sourceId && !p.mode.duplicate ? p.mode.sourceId : undefined;
    try {
      await p.app.appearance.saveCustomTheme({
        id: editingExisting,
        name: trimmed,
        light: includeLight() ? drafts().light : undefined,
        dark: includeDark() ? drafts().dark : undefined,
      }, true);
      onDone();
    } catch (e) {
      error.set("保存主题失败：" + String(e));
    }
  }
  function onDone() {
    p.app.appearance.stopPreview();
    p.onClose();
  }

  const title = () => p.mode.duplicate ? "复制主题" : p.mode.sourceId ? "编辑主题" : "创建主题";
  const contrastBadgeTextValue = (role: ThemeRole) => {
    const note = contrastNote(role);
    return note ? note.ratio.toFixed(1) + ":1" : "";
  };
  const contrastNote = (role: ThemeRole) => {
    const p0 = previewPal();
    if (role === "ink") return { ratio: contrastRatio(p0.ink, p0.canvasSolid), ok: contrastRatio(p0.ink, p0.canvasSolid) >= 4.5 };
    if (role === "muted") return { ratio: contrastRatio(p0.muted, p0.canvasSolid), ok: contrastRatio(p0.muted, p0.canvasSolid) >= 4.5 };
    if (role === "primary") return { ratio: contrastRatio(p0.onPrimary, p0.primary), ok: contrastRatio(p0.onPrimary, p0.primary) >= 4.5 };
    return undefined;
  };

  return (
    <View class="flex-1 min-w-0 bg-canvas">
      <View class="flex-row h-12 items-center gap-3 px-4 border-b border-line shrink-0">
        <Button
          testID="studio-back"
          accessibilityLabel="返回外观设置"
          class="flex-row items-center gap-1.5 h-8 px-2 rounded-lg hover:bg-hover"
          onPress={onDone}
        >
          <Icon name="left" size={14} color={themePalette().inkSoft} />
          <Label size={13} color={themePalette().inkSoft}>返回</Label>
        </Button>
        <Label size={14} weight={600}>{title()}</Label>
        <Label size={11.5} color={themePalette().muted}>实时预览已应用到整个窗口</Label>
        <View class="flex-1" />
        <Button
          testID="theme-editor-cancel"
          accessibilityLabel="取消编辑主题"
          class="h-8 px-3 rounded-lg bg-hover hover:opacity-90 items-center justify-center"
          onPress={onDone}
        >
          <Label size={12.5} color={themePalette().inkSoft}>取消</Label>
        </Button>
        <Button
          testID="theme-save"
          accessibilityLabel="保存并应用主题"
          class="h-8 px-3.5 rounded-lg bg-primary items-center justify-center hover:opacity-90"
          onPress={() => void save()}
        >
          <Label size={12.5} weight={500} color={themePalette().onPrimary}>保存并应用</Label>
        </Button>
      </View>
      <Scroll class="flex-1" contentClass="p-5">
        <View class={"w-full mx-auto " + (p.narrow ? "gap-5 max-w-[720px]" : "flex-row items-start gap-5 max-w-[1060px]")}>
          <View class={"min-w-0 gap-5 " + (p.narrow ? "w-full" : "flex-1")}>
            {p.narrow ? <EditorSpecimen colors={editColors()} scheme={activeHalf()} /> : null}
            <View class={cardBox + " p-4 gap-3"}>
              <Label size={13.5} weight={600}>主题名称</Label>
              <LiteralInput
                testID="theme-name"
                accessibilityLabel="主题名称"
                class="h-9 rounded-lg bg-elevated border border-line px-3 text-[13px] text-ink"
                placeholder="例如：午夜蓝、松林晨光…"
                value={name()}
                onChange={(e) => { name.set(e.value); error.set(""); }}
                onSubmit={() => void save()}
              />
              <View class="flex-row items-center gap-2">
                <Label size={12} color={themePalette().muted}>配色范围</Label>
                <View class="flex-1" />
                <Label size={11.5} color={themePalette().subtle}>至少保留一套</Label>
              </View>
              <View class="flex-row gap-2.5">
                <Each of={(["dark", "light"] as const)}>
                  {(h) => (
                    <View
                      class="flex-1 flex-row items-center gap-2 rounded-lg border px-3 h-10"
                      style={{
                        borderColor: activeHalf() === h() ? themePalette().focus : themePalette().line,
                        backgroundColor: activeHalf() === h() ? themePalette().hoverSolid : themePalette().elevated,
                      }}
                    >
                      <Button
                        testID={"editor-half-" + h()}
                        accessibilityLabel={h() === "dark" ? "编辑深色配色" : "编辑浅色配色"}
                        class="flex-1 flex-row items-center gap-2 h-full"
                        selected={activeHalf() === h()}
                        onPress={() => switchHalf(h())}
                      >
                        <Icon name={h() === "dark" ? "moon" : "sun"} size={14} color={themePalette().inkSoft} />
                        <Label size={12.5} weight={500}>{h() === "dark" ? "深色配色" : "浅色配色"}</Label>
                      </Button>
                      <Button
                        testID={"editor-include-" + h()}
                        accessibilityLabel={(includeState(h()) ? "不保存" : "保存") + (h() === "dark" ? "深色" : "浅色") + "配色"}
                        class="px-2 h-6 rounded-md bg-hover items-center justify-center"
                        onPress={() => toggleInclude(h())}
                      >
                        <Label size={11} color={includeState(h()) ? themePalette().link : themePalette().muted}>
                          {includeState(h()) ? "已包含" : "未包含"}
                        </Label>
                      </Button>
                    </View>
                  )}
                </Each>
              </View>
            </View>

            <View class={cardBox}>
              <View class="flex-row items-center justify-between px-4 pt-3.5 pb-3">
                <View class="gap-0.5">
                  <Label size={14} weight={600}>调色板</Label>
                  <Body size={11.5} color={themePalette().muted}>
                    {simple() ? "两个种子色自动派生整套配色，文字对比度自动达标" : "逐项微调 11 个语义角色，右侧标出关键文字对比度"}
                  </Body>
                </View>
                <View class="flex-row rounded-lg bg-elevated border border-line p-0.5 gap-0.5">
                  <Button
                    testID="editor-mode-simple"
                    class="h-7 px-2.5 rounded-md items-center justify-center"
                    selected={simple()}
                    onPress={() => simple.set(true)}
                  >
                    <Label size={12} color={simple() ? themePalette().ink : themePalette().muted}>简单</Label>
                  </Button>
                  <Button
                    testID="editor-mode-advanced"
                    class="h-7 px-2.5 rounded-md items-center justify-center"
                    selected={!simple()}
                    onPress={() => simple.set(false)}
                  >
                    <Label size={12} color={!simple() ? themePalette().ink : themePalette().muted}>高级</Label>
                  </Button>
                </View>
              </View>
              <If when={simple()} else={
                <View>
                  <View class="flex-row items-center justify-between px-4 pb-3">
                    <Body size={11.5} color={themePalette().subtle}>点击色块打开取色器，支持 Hex 输入和屏幕取色</Body>
                    <Button
                      testID="editor-regenerate"
                      class="flex-row items-center gap-1.5 h-7 px-2 rounded-md hover:bg-hover"
                      onPress={() => setHalfColors(deriveThemeColors(activeHalf(), editColors().canvas, editColors().accent))}
                    >
                      <Icon name="refresh" size={12} color={themePalette().link} />
                      <Label size={11.5} color={themePalette().link}>按背景与强调色重新派生</Label>
                    </Button>
                  </View>
                  <Each of={THEME_ROLES}>
                    {(role) => (
                      <SettingRow
                        first={false}
                        title={ROLE_LABELS[role()]}
                        testID={"editor-role-row-" + role()}
                        desc={contrastBadgeText(role())}
                      >
                        <View class="flex-row items-center gap-2">
                          {contrastBadgeTextValue(role()) ? (
                            <View
                              class="px-1.5 py-0.5 rounded"
                              style={{ backgroundColor: contrastNote(role())?.ok ? themePalette().addedBg : themePalette().warningSoft }}
                            >
                              <Label literal size={10.5} color={contrastNote(role())?.ok ? themePalette().added : themePalette().waiting}>
                                {contrastBadgeTextValue(role())}
                              </Label>
                            </View>
                          ) : null}
                          <ColorFieldControl
                            color={editColors()[role()]}
                            onChange={(v) => setHalfColors({ ...editColors(), [role()]: v })}
                            label={ROLE_LABELS[role()]}
                            testID={"role-" + role()}
                          />
                        </View>
                      </SettingRow>
                    )}
                  </Each>
                </View>
              }>
                <View>
                  <SettingRow
                    first
                    title="背景种子色"
                    desc="决定主画布、侧边栏与代码背景的明度和色相基调"
                    testID="seed-canvas-row"
                  >
                    <ColorFieldControl
                      color={editColors().canvas}
                      onChange={(v) => setSeed("canvas", v)}
                      label="背景种子色"
                      testID="seed-canvas"
                    />
                  </SettingRow>
                  <SettingRow
                    title="强调种子色"
                    desc="用于按钮、链接、选中态与图表强调，自动保证文字可读"
                    testID="seed-accent-row"
                  >
                    <ColorFieldControl
                      color={editColors().accent}
                      onChange={(v) => setSeed("accent", v)}
                      label="强调种子色"
                      testID="seed-accent"
                    />
                  </SettingRow>
                </View>
              </If>
            </View>

            <If when={error()}>
              <Body color={themePalette().error}>{error()}</Body>
            </If>
            <View class="flex-row items-center gap-2 px-1">
              <Button
                testID="editor-copy-json"
                class="flex-row items-center gap-1.5 h-8 px-2.5 rounded-lg hover:bg-hover"
                onPress={async () => {
                  const json = serializeTheme({
                    name: name().trim() || "未命名主题",
                    light: includeLight() ? drafts().light : undefined,
                    dark: includeDark() ? drafts().dark : undefined,
                  });
                  await Clipboard.writeText(json).catch(() => "failed");
                  copied.set(true);
                }}
              >
                <Icon name="copy" size={13} color={themePalette().muted} />
                <Label size={12} color={copied() ? themePalette().link : themePalette().muted}>{copied() ? "已复制 JSON" : "复制主题 JSON"}</Label>
              </Button>
            </View>
          </View>
          <If when={!p.narrow}>
            <View class="w-[280px] shrink gap-3">
              <Label size={12.5} weight={600} color={themePalette().muted}>组件预览</Label>
              <EditorSpecimen colors={editColors()} scheme={activeHalf()} />
              <Body size={11.5} color={themePalette().subtle}>关闭或取消后自动恢复原来的主题，不会写入存储。</Body>
            </View>
          </If>
        </View>
      </Scroll>
    </View>
  );

  function includeState(h: AppearanceScheme) {
    return h === "light" ? includeLight() : includeDark();
  }
  function toggleInclude(h: AppearanceScheme) {
    const next = !includeState(h);
    if (!next && ((h === "light" && !includeDark()) || (h === "dark" && !includeLight()))) return;
    if (h === "light") includeLight.set(next);
    else includeDark.set(next);
  }
  function contrastBadgeText(role: ThemeRole) {
    if (role === "ink") return "主文字与画布的对比度，目标 ≥ 4.5:1";
    if (role === "muted") return "次要文字与画布的对比度，建议 ≥ 4.5:1";
    if (role === "primary") return "主按钮底色（按钮文字色自动取高对比黑或白）";
    return undefined;
  }
}

function ThemeImport(p: { app: Daily; onClose: () => void }) {
  const text = signal("");
  const error = signal("");
  const notice = signal("");
  const pending = signal<ParsedTheme[] | null>(null);
  const conflictNote = signal("");
  const busy = signal(false);

  const parsed = computed((): { ok: boolean; items: ParsedTheme[]; message: string } => {
    if (!text().trim()) return { ok: false, items: [], message: "" };
    try {
      return { ok: true, items: parseThemeImport(text()), message: "" };
    } catch (e) {
      return { ok: false, items: [], message: e instanceof Error ? e.message : String(e) };
    }
  });

  async function finish(drafts: ParsedTheme[], strategy: "keepBoth" | "overwrite", extraErrors: string[] = []) {
    try {
      const installed = await p.app.appearance.importThemes(drafts, strategy);
      pending.set(null);
      if (extraErrors.length) {
        notice.set(`已导入 ${installed.length} 个主题；另有 ${extraErrors.length} 个未导入：${extraErrors[0]}`);
        error.set(extraErrors.join("\n"));
        return;
      }
      p.onClose();
    } catch (e) {
      error.set("导入失败：" + (e instanceof Error ? e.message : String(e)));
    }
  }

  function startImport(drafts: ParsedTheme[], extraErrors: string[] = []) {
    const custom = p.app.device.themes();
    const conflicts = drafts.filter((d) =>
      custom.some((t) => t.id === d.id || t.name.toLowerCase() === d.name.toLowerCase()),
    );
    if (conflicts.length) {
      pending.set(drafts);
      conflictNote.set(`已有同名自定义主题：${conflicts.map((c) => c.name).join("、")}。选择覆盖或保留两者。`);
      return;
    }
    void finish(drafts, "keepBoth", extraErrors);
  }

  async function fromFiles() {
    if (busy()) return;
    error.set("");
    busy.set(true);
    try {
      const paths = await FileDialog.openFiles({
        title: "导入主题 JSON",
        filters: [{ name: "主题 JSON", extensions: ["json"] }],
      });
      const drafts: ParsedTheme[] = [];
      const errs: string[] = [];
      for (const filePath of paths) {
        try {
          const content = await readFile(filePath, "utf8");
          drafts.push(...parseThemeImport(content));
        } catch (e) {
          errs.push(`${filePath.split("/").pop()}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      if (drafts.length) startImport(drafts, errs);
      else if (errs.length) error.set(errs.join("\n"));
    } catch (e) {
      error.set("无法打开文件选择器：" + (e instanceof Error ? e.message : String(e)));
    } finally {
      busy.set(false);
    }
  }

  return (
    <View class="flex-1 min-w-0 bg-canvas">
      <View class="flex-row h-12 items-center gap-3 px-4 border-b border-line shrink-0">
        <Button
          testID="studio-back"
          accessibilityLabel="返回外观设置"
          class="flex-row items-center gap-1.5 h-8 px-2 rounded-lg hover:bg-hover"
          onPress={p.onClose}
        >
          <Icon name="left" size={14} color={themePalette().inkSoft} />
          <Label size={13} color={themePalette().inkSoft}>返回</Label>
        </Button>
        <Label size={14} weight={600}>添加主题</Label>
      </View>
      <Scroll class="flex-1" contentClass="p-5">
        <View class="w-full max-w-[720px] mx-auto gap-5">
          <View class={cardBox + " p-4 gap-3"}>
            <Label size={14} weight={600}>从文件导入</Label>
            <Body color={themePalette().muted}>
              选择 Kavo 主题 JSON（version: 1 或角色配色格式）或 VS Code 主题 JSON；单文件不超过 {Math.round(MAX_THEME_JSON_BYTES / 1024)} KB，可一次多选。
            </Body>
            <View class="flex-row items-center gap-2 pt-1">
              <Button
                testID="theme-import-files"
                accessibilityLabel="选择主题 JSON 文件"
                class="flex-row items-center gap-2 h-9 px-3.5 rounded-lg bg-primary hover:opacity-90"
                disabled={busy()}
                onPress={() => void fromFiles()}
              >
                <Icon name="finder" size={14} color={themePalette().onPrimary} />
                <Label size={12.5} weight={500} color={themePalette().onPrimary}>选择 JSON 文件</Label>
              </Button>
            </View>
          </View>

          <View class={cardBox + " p-4 gap-3"}>
            <View class="gap-1">
              <Label size={14} weight={600}>粘贴 JSON</Label>
              <Body color={themePalette().muted}>支持 JSONC 注释与尾逗号；也可粘贴 VS Code 的 colors 配色定义。</Body>
            </View>
            <LiteralInput
              multiline
              testID="theme-import-json"
              accessibilityLabel="粘贴主题 JSON"
              class="h-36 w-full rounded-lg bg-elevated border border-line p-2.5 text-[12px] text-ink"
              placeholder={'{\n  "version": 1,\n  "name": "我的主题",\n  "dark": { "canvas": "#14181F", "accent": "#6EB4FF" }\n}'}
              value={text()}
              onChange={(e) => { text.set(e.value); error.set(""); notice.set(""); pending.set(null); }}
            />
            <If when={text().trim() && parsed().message}>
              <Body color={themePalette().error}>{parsed().message}</Body>
            </If>
            <If when={parsed().ok}>
              <View class="gap-2">
                <Label size={12} color={themePalette().muted}>识别到 {parsed().items.length} 个主题：</Label>
                <Each of={parsed().items}>
                  {(item) => (
                    <View class="flex-row items-center gap-3 rounded-lg border border-line bg-elevated p-2.5">
                      <View class="w-16 h-8 rounded-md overflow-hidden border border-line shrink-0">
                        <RibbonStrip colors={swatchList(item().light ?? item().dark!)} />
                      </View>
                      <View class="flex-1 min-w-0 gap-0.5">
                        <Label literal size={12.5} weight={500}>{item().name}</Label>
                        <Label size={11} color={themePalette().muted}>
                          {[item().light ? "浅色" : "", item().dark ? "深色" : ""].filter(Boolean).join(" + ")}
                        </Label>
                      </View>
                    </View>
                  )}
                </Each>
              </View>
            </If>
            <If when={pending()}>
              <View class="rounded-lg bg-elevated border border-line-strong p-3 gap-2.5" testID="import-conflict-box">
                <Label size={12.5} weight={500} color={themePalette().waiting}>{conflictNote()}</Label>
                <View class="flex-row items-center gap-2">
                  <Button
                    testID="import-keep-both"
                    accessibilityLabel="保留两者"
                    class="h-8 px-3 rounded-lg bg-primary items-center justify-center"
                    onPress={() => void finish(pending()!, "keepBoth")}
                  >
                    <Label size={12} weight={500} color={themePalette().onPrimary}>保留两者</Label>
                  </Button>
                  <Button
                    testID="import-overwrite"
                    accessibilityLabel="覆盖已有"
                    class="h-8 px-3 rounded-lg bg-hover items-center justify-center"
                    onPress={() => void finish(pending()!, "overwrite")}
                  >
                    <Label size={12} color={themePalette().inkSoft}>覆盖已有</Label>
                  </Button>
                  <Button
                    testID="import-cancel-conflict"
                    accessibilityLabel="取消导入"
                    class="h-8 px-3 rounded-lg hover:bg-hover items-center justify-center"
                    onPress={() => pending.set(null)}
                  >
                    <Label size={12} color={themePalette().muted}>取消</Label>
                  </Button>
                </View>
              </View>
            </If>
            <If when={error()}>
              <Body color={themePalette().error}>{error()}</Body>
            </If>
            <If when={notice()}>
              <Body color={themePalette().waiting}>{notice()}</Body>
            </If>
            <View class="flex-row justify-end">
              <Button
                testID="theme-import-submit"
                accessibilityLabel="导入主题"
                class="h-8 px-3.5 rounded-lg bg-primary items-center justify-center hover:opacity-90 disabled:opacity-40"
                disabled={!parsed().ok || !!pending()}
                onPress={() => { if (parsed().ok) startImport(parsed().items); }}
              >
                <Label size={12.5} weight={500} color={themePalette().onPrimary}>导入</Label>
              </Button>
            </View>
          </View>
        </View>
      </Scroll>
    </View>
  );
}

function swatchList(colors: ThemeColors) {
  return [colors.canvas, colors.surface, colors.bubble, colors.accent, colors.ink];
}

function ThemeExport(p: { app: Daily; themeId: string; onClose: () => void }) {
  const theme = () => {
    const t = p.app.appearance.targets().find((item) => item.id === p.themeId);
    return t ? { ...t, id: t.builtin ? undefined : t.id } : undefined;
  };
  const json = () => {
    const t = theme();
    return t ? serializeTheme({ id: t.id, name: t.name, light: t.light, dark: t.dark }) : "";
  };
  const status = signal("");
  const error = signal("");
  return (
    <View class="flex-1 min-w-0 bg-canvas">
      <View class="flex-row h-12 items-center gap-3 px-4 border-b border-line shrink-0">
        <Button
          testID="studio-back"
          accessibilityLabel="返回外观设置"
          class="flex-row items-center gap-1.5 h-8 px-2 rounded-lg hover:bg-hover"
          onPress={p.onClose}
        >
          <Icon name="left" size={14} color={themePalette().inkSoft} />
          <Label size={13} color={themePalette().inkSoft}>返回</Label>
        </Button>
        <Label size={14} weight={600}>{theme()?.name ?? "主题导出"}</Label>
      </View>
      <Scroll class="flex-1" contentClass="p-5">
        <View class="w-full max-w-[720px] mx-auto gap-4">
          <View class={cardBox + " p-4 gap-3"}>
            <Label size={14} weight={600}>导出主题文件</Label>
            <Body color={themePalette().muted}>包含主题 id、名称和已有明暗两套完整配色，可直接在其他 Kavo 中通过「添加主题」导入。</Body>
            <If when={theme()} else={<Body color={themePalette().error}>该主题已不存在。</Body>}>
              <View class="max-h-[300px] rounded-lg bg-code-bg border border-line p-3 overflow-hidden">
                <Scroll class="max-h-[280px]">
                  <View selectable>
                    <Text style={{ fontFamily: font.mono, fontSize: 12, lineHeight: 18, color: themePalette().codeInk }}>
                      {json()}
                    </Text>
                  </View>
                </Scroll>
              </View>
            </If>
            <If when={status()}><Body color={themePalette().added}>{status()}</Body></If>
            <If when={error()}><Body color={themePalette().error}>{error()}</Body></If>
            <View class="flex-row items-center gap-2 justify-end">
              <Button
                testID="export-copy"
                accessibilityLabel="复制主题 JSON"
                class="h-8 px-3 rounded-lg bg-hover items-center justify-center hover:opacity-90"
                onPress={async () => {
                  const res = await Clipboard.writeText(json()).catch(() => "failed");
                  if (res === "failed") error.set("复制失败，请选中上方 JSON 手动复制");
                  else status.set("已复制 JSON 到剪贴板");
                }}
              >
                <Label size={12} color={themePalette().inkSoft}>复制 JSON</Label>
              </Button>
              <Button
                testID="export-save"
                accessibilityLabel="保存主题 JSON 文件"
                class="h-8 px-3 rounded-lg bg-primary items-center justify-center hover:opacity-90"
                disabled={!theme()}
                onPress={async () => {
                  try {
                    const t = theme();
                    if (!t) return;
                    const path = await FileDialog.saveFile({
                      title: "导出主题",
                      fileName: t.id + ".json",
                      filters: [{ name: "主题 JSON", extensions: ["json"] }],
                    });
                    if (!path) return;
                    await writeFile(path, json());
                    status.set("已保存到 " + path);
                  } catch (e) {
                    error.set("保存失败：" + (e instanceof Error ? e.message : String(e)));
                  }
                }}
              >
                <Label size={12} weight={500} color={themePalette().onPrimary}>保存为 .json 文件</Label>
              </Button>
            </View>
          </View>
        </View>
      </Scroll>
    </View>
  );
}

export function ThemeStudio(p: { app: Daily; mode: StudioMode; narrow: boolean; onClose: () => void }) {
  if (p.mode.kind === "editor") return <ThemeEditor app={p.app} mode={p.mode} narrow={p.narrow} onClose={p.onClose} />;
  if (p.mode.kind === "import") return <ThemeImport app={p.app} onClose={p.onClose} />;
  return <ThemeExport app={p.app} themeId={p.mode.themeId} onClose={p.onClose} />;
}
