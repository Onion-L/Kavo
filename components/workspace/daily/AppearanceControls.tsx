import { reduceMotion, Scroll, signal, Text, View, type JSX } from "nsh";
import {
  Button,
  ColorArea,
  ColorEyeDropper,
  ColorField,
  ColorPicker,
  ColorSlider,
  ColorSwatch,
  Popover,
  Radio,
  RadioGroup,
  Select,
  Slider,
  Switch,
} from "nsh/base";
import { Icon, Label, themePalette } from "../controls";
import { motion, popupMotion, popupStart } from "../motion";
import { Body, LiteralInput } from "../overlays";
import type { Daily } from "../daily";

export const cardBox = "rounded-xl bg-surface border border-line overflow-hidden";
export const hairline = "border-t border-line";

export function SettingRow(p: {
  title: string;
  desc?: string;
  first?: boolean;
  testID?: string;
  children: JSX.Element;
}) {
  return (
    <View
      testID={p.testID}
      class={"flex-row items-center gap-4 px-4 py-3 " + (p.first ? "" : hairline)}
    >
      <View class="flex-1 min-w-0 gap-1">
        <Label size={13.5} weight={500} color={themePalette().ink}>{p.title}</Label>
        <If when={p.desc}>{(d) => <Body size={12} color={themePalette().muted}>{d()}</Body>}</If>
      </View>
      {p.children}
    </View>
  );
}

export function SettingSwitch(p: {
  value: boolean;
  onChange: (next: boolean) => void;
  label: string;
  testID: string;
  disabled?: boolean;
}) {
  return (
    <Switch
      testID={p.testID}
      accessibilityLabel={p.label}
      checked={p.value}
      disabled={p.disabled}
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
      onChange={(e) => p.onChange(e.checked)}
    />
  );
}

export function SettingSelect(p: {
  value: string;
  items: { value: string; title: string }[];
  onChange: (value: string) => void;
  label: string;
  testID: string;
  width?: number;
}) {
  const popup = popupMotion("right", true);
  const title = () => p.items.find((it) => it.value === p.value)?.title ?? p.value;
  return (
    <Select
      testID={p.testID}
      accessibilityLabel={p.label}
      value={p.value}
      items={p.items}
      align="end"
      offset={5}
      onChange={(e) => {
        if (e.value !== null) p.onChange(e.value);
      }}
      popupClass="min-w-[160px] gap-0.5 rounded-xl border border-line bg-surface p-1.5 shadow-lg"
      popupStyle={popup.style()}
      popupStartingStyle={popupStart()}
      onPosition={popup.position}
      itemClass="flex-row items-center h-8 justify-between px-2 text-[13px] text-ink rounded-md focus:bg-hover selected:bg-hover"
      trigger={
        <View
          class="flex-row items-center gap-2 px-2.5 bg-elevated border border-line focus-visible:ring-2 focus-visible:ring-focus rounded-lg"
          style={{ width: p.width ?? 168, height: 30 }}
        >
          <Label literal flex size={13} color={themePalette().ink}>{title()}</Label>
          <Icon name="down" size={13} color={themePalette().muted} />
        </View>
      }
    />
  );
}

export function SettingSlider(p: {
  value: number;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  onChange: (value: number) => void;
  format?: (v: number) => string;
  label: string;
  testID: string;
}) {
  const fmt = () => (p.format ? p.format(p.value) : `${p.value}%`);
  return (
    <View class="flex-row items-center gap-2.5">
      <Button
        testID={p.testID + "-reset"}
        accessibilityLabel={p.label + "恢复默认"}
        tooltip={undefined}
        class="size-7 items-center justify-center rounded-md hover:bg-hover"
        style={{ opacity: p.value === p.defaultValue ? 0.35 : 1 }}
        onPress={() => p.onChange(p.defaultValue)}
      >
        <Icon name="undo" size={13} color={themePalette().muted} />
      </Button>
      <View class="min-w-11 items-end px-1.5 h-6 justify-center rounded-md bg-elevated border border-line">
        <Label literal size={11.5} color={themePalette().inkSoft}>{fmt()}</Label>
      </View>
      <Slider
        testID={p.testID}
        accessibilityLabel={p.label}
        value={p.value}
        min={p.min}
        max={p.max}
        step={p.step}
        class="w-32 h-7 justify-center"
        trackClass="w-full h-6 justify-center flex-row items-center"
        indicatorClass="h-1.5 w-full rounded-full bg-selected overflow-hidden"
        rangeClass="h-1.5 rounded-full bg-brand"
        thumbClass="size-3.5 rounded-full bg-white border border-line-strong focus-visible:ring-2 focus-visible:ring-focus"
        renderThumb={() => <View testID={"slider-thumb-" + p.testID} class="size-3.5 rounded-full" />}
        onChange={(e) => {
          if (typeof e.value === "number") p.onChange(e.value);
        }}
      />
    </View>
  );
}

const PRESET_COLORS = [
  "#161616", "#FFFFFF", "#397AF6", "#4FA8FF", "#2B8A57",
  "#E59A6C", "#B18CFF", "#E05A6B", "#D4B84A", "#6B7280",
];

export function ColorFieldControl(p: {
  color: string;
  onChange: (next: string) => void;
  label: string;
  testID: string;
}) {
  const open = signal(false);
  return (
    <Popover
      open={open()}
      onOpenChange={(e) => open.set(e.open)}
      placement="bottom"
      align="end"
      offset={6}
      popupClass="w-[252px] rounded-xl border border-line bg-surface p-3 shadow-xl"
      trigger={
        <View
          testID={p.testID}
          accessibilityLabel={p.label}
          class="flex-row items-center gap-2 h-8 px-2 rounded-lg bg-elevated border border-line hover:bg-hover focus-visible:ring-2 focus-visible:ring-focus"
        >
          <View
            class="size-3.5 rounded-full border border-line-strong"
            style={{ backgroundColor: p.color }}
          />
          <Label literal size={12} color={themePalette().inkSoft}>{p.color.toUpperCase()}</Label>
        </View>
      }
    >
      <ColorPicker
        value={p.color}
        format="hex"
        onChange={(e) => p.onChange(e.value)}
      >
        <ColorArea
          class="w-[226px] h-[136px] rounded-lg"
          accessibilityLabel={p.label + "色域"}
          panelClass="w-full h-full rounded-lg"
          thumbClass="size-3.5 rounded-full border-2 border-white"
          fillThumb
        />
        <View class="h-5 w-[226px] mt-2 flex-row items-center">
          <ColorSlider
            colorSpace="hsb"
            channel="hue"
            accessibilityLabel={p.label + "色相"}
            class="w-full h-5 justify-center"
            trackClass="w-full h-2.5 rounded-full"
            thumbClass="size-4 rounded-full border-2 border-white"
          />
        </View>
        <View class="flex-row items-center gap-2 mt-2.5">
          <ColorField
            testID={p.testID + "-hex"}
            accessibilityLabel={p.label + " Hex 值"}
            format="hex"
            class="flex-1 h-8 rounded-md bg-elevated px-2 text-[12px] text-ink border border-line"
          />
          <ColorEyeDropper
            accessibilityLabel={p.label + "从屏幕取色"}
            class="size-8 items-center justify-center rounded-md bg-elevated border border-line hover:bg-hover disabled:opacity-40"
          >
            <Icon name="cursor" size={14} color={themePalette().inkSoft} />
          </ColorEyeDropper>
        </View>
        <View class="flex-row flex-wrap items-center gap-2.5 mt-3">
          <Each of={PRESET_COLORS}>
            {(c) => (
              <ColorSwatch
                color={c()}
                accessibilityLabel={p.label + "预设 " + c()}
                class="size-4 rounded-full border border-line"
              />
            )}
          </Each>
        </View>
        <View class="flex-row justify-end mt-2.5">
          <Button
            testID={p.testID + "-done"}
            accessibilityLabel={p.label + "完成取色"}
            class="h-7 px-2.5 rounded-md bg-hover items-center justify-center"
            onPress={() => open.set(false)}
          >
            <Label size={11.5} color={themePalette().inkSoft}>完成</Label>
          </Button>
        </View>
      </ColorPicker>
    </Popover>
  );
}

export function FontPicker(p: {
  app: Daily;
  value: string;
  defaultLabel: string;
  label: string;
  testID: string;
  allowSystem?: boolean;
  monospace?: boolean;
  triggerWidth?: number;
  onChange: (value: string) => void;
}) {
  const open = signal(false);
  const query = signal("");
  const loading = signal(false);
  const onlyMono = signal(!!p.monospace);
  const displayLabel = () => {
    if (!p.value) return p.defaultLabel;
    if (p.value === "System") return "系统字体";
    return p.value;
  };
  const filtered = () => {
    const q = query().trim().toLowerCase();
    const list = p.app.installedFonts().filter((f) => (!onlyMono() || f.monospace));
    const matched = q ? list.filter((f) => f.family.toLowerCase().includes(q)) : list;
    return matched.slice(0, 80);
  };
  const canUseTyped = () => {
    const q = query().trim();
    if (!q) return false;
    return !p.app.installedFonts().some((f) => f.family.toLowerCase() === q.toLowerCase());
  };
  async function load() {
    if (loading()) return;
    loading.set(true);
    try {
      await p.app.loadFonts();
    } finally {
      loading.set(false);
    }
  }
  function choose(v: string) {
    p.onChange(v);
    open.set(false);
    query.set("");
  }
  return (
    <Popover
      open={open()}
      onOpenChange={(e) => {
        open.set(e.open);
        if (e.open) {
          query.set("");
          void load();
        }
      }}
      placement="bottom"
      align="end"
      offset={6}
      popupClass="w-[288px] rounded-xl border border-line bg-surface p-2 shadow-xl"
      trigger={
        <View
          testID={p.testID}
          accessibilityLabel={p.label}
          class="flex-row items-center justify-between gap-2 h-[30px] px-2.5 rounded-lg bg-elevated border border-line hover:bg-hover focus-visible:ring-2 focus-visible:ring-focus"
          style={{ width: p.triggerWidth ?? 196 }}
        >
          <View class="flex-1 min-w-0">
            <Text
              style={{
                fontFamily: p.value && p.value !== "System" ? p.value : undefined,
                fontSize: 12.5,
                color: themePalette().ink,
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {displayLabel()}
            </Text>
          </View>
          <Icon name="down" size={12} color={themePalette().muted} />
        </View>
      }
    >
      <LiteralInput
        testID={p.testID + "-search"}
        accessibilityLabel={p.label + "搜索"}
        autoFocus
        class="h-8 rounded-md bg-elevated px-2.5 text-[12.5px] text-ink border border-line"
        placeholder="搜索或输入字体名称…"
        value={query()}
        onChange={(e) => query.set(e.value)}
        onSubmit={() => {
          const list = filtered();
          if (list.length) choose(list[0].family);
          else if (canUseTyped()) choose(query().trim());
        }}
      />
      <View class="flex-row items-center justify-between px-1 pt-2 pb-1">
        <Label size={11.5} color={themePalette().muted}>
          {loading() && !p.app.installedFonts().length ? "正在读取系统字体…" : `共 ${p.app.installedFonts().length} 个字体家族`}
        </Label>
        <Button
          testID={p.testID + "-mono-toggle"}
          accessibilityLabel="仅显示等宽字体"
          selected={onlyMono()}
          class="px-2 h-6 rounded-md hover:bg-hover"
          onPress={() => onlyMono.update((v) => !v)}
        >
          <Label size={11} color={onlyMono() ? themePalette().link : themePalette().muted}>仅等宽</Label>
        </Button>
      </View>
      <Scroll class="max-h-[248px]" contentClass="gap-0.5 pr-1">
        <Button
          testID={p.testID + "-default"}
          class="flex-row items-center px-2 h-8 rounded-md hover:bg-hover"
          selected={!p.value}
          onPress={() => choose("")}
        >
          <Label flex literal size={12.5} color={themePalette().ink}>{p.defaultLabel}</Label>
          <If when={!p.value}><Icon name="check" size={13} color={themePalette().accent} /></If>
        </Button>
        <If when={p.allowSystem && !onlyMono()}>
          <Button
            testID={p.testID + "-system"}
            class="flex-row items-center px-2 h-8 rounded-md hover:bg-hover"
            selected={p.value === "System"}
            onPress={() => choose("System")}
          >
            <Label flex size={12.5} color={themePalette().ink}>系统字体</Label>
            <If when={p.value === "System"}><Icon name="check" size={13} color={themePalette().accent} /></If>
          </Button>
        </If>
        <Each of={filtered()} key={(f) => f.family}>
          {(f) => (
            <Button
              class="flex-row items-center gap-2 px-2 h-8 rounded-md hover:bg-hover"
              accessibilityLabel={"选择字体 " + f().family}
              onPress={() => choose(f().family)}
            >
              <View class="flex-1 min-w-0">
                <Text
                  style={{
                    fontFamily: f().family,
                    fontSize: 12.5,
                    color: themePalette().ink,
                    numberOfLines: 1,
                    textOverflow: "ellipsis",
                  }}
                >
                  {f().family}
                </Text>
              </View>
              <If when={p.value === f().family}>
                <Icon name="check" size={13} color={themePalette().accent} />
              </If>
            </Button>
          )}
        </Each>
        <If when={canUseTyped()}>
          <Button
            testID={p.testID + "-custom"}
            class="flex-row items-center gap-1.5 px-2 h-8 rounded-md hover:bg-hover"
            onPress={() => choose(query().trim())}
          >
            <Icon name="plus" size={13} color={themePalette().link} />
            <Label literal flex size={12} color={themePalette().link}>{`使用「${query().trim()}」`}</Label>
          </Button>
        </If>
        <If when={!filtered().length && !canUseTyped() && !loading()}>
          <View class="px-2 py-3"><Body size={12} color={themePalette().muted}>没有匹配的字体</Body></View>
        </If>
      </Scroll>
    </Popover>
  );
}

export function SegmentedSwitch(p: {
  compact?: boolean;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  label: string;
  testID: string;
}) {
  return (
    <RadioGroup
      axis="horizontal"
      class={"flex-row items-center rounded-lg gap-0.5 " + (p.compact ? "bg-hover p-[3px]" : "bg-elevated border border-line p-0.5")}
      accessibilityLabel={p.label}
    >
      <Each of={p.options}>
        {(opt) => (
          <Radio
            testID={p.testID + "-" + opt().value}
            accessibilityLabel={p.label + " " + opt().label}
            checked={p.value === opt().value}
            checkedStyle={{ backgroundColor: p.compact ? themePalette().elevated : themePalette().selected }}
            class={"rounded-md items-center justify-center hover:bg-hover focus-visible:ring-2 focus-visible:ring-focus " +
              (p.compact ? "h-6 px-2.5" : "h-7 px-3")}
            style={{ transitionProperty: reduceMotion() ? "none" : "background-color", transitionDuration: motion.hover }}
            onChange={() => p.onChange(opt().value)}
          >
            <Label size={12} weight={500} color={p.value === opt().value ? themePalette().ink : themePalette().muted}>
              {opt().label}
            </Label>
          </Radio>
        )}
      </Each>
    </RadioGroup>
  );
}
