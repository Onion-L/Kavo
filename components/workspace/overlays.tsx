import {
  Action,
  Icon,
  Label,
  font,
  foreground,
  ink,
  localLabel,
  muted,
  row,
  selectionColor,
  subtle,
  t,
  type Choice,
  type Glyph,
} from "./controls";
import {
  windowSize,
  context,
  effect,
  keymap,
  reduceMotion,
  Scroll,
  signal,
  Text,
  View,
  type InputRef,
  type JSX,
  type Point,
  type ViewRef,
} from "nsh";
import { Button, Dialog, Input, Popover } from "nsh/base";
import { Tooltip } from "../ui";
import { motion, popupMotion, popupStart, pressClass, pressTransition } from "./motion";
import { menuCursor } from "./menu";
import type { Prompt } from "./preview";

export const field =
  "bg-[#0000000c] dark:bg-[#ffffff0e] h-8 rounded-lg px-2.5 text-[13px] text-[#171717] dark:text-[#ededed] placeholder:text-[#747474] focus:border-[#555555]";
export const divider = "h-px my-1 bg-[#00000014] dark:bg-[#ffffff14]";
export function Body(p: { children: JSX.Element; color?: string; size?: number }) {
  return (
    <Text
      style={{
        fontFamily: font.regular,
        fontSize: p.size ?? 12,
        color: foreground(p.color ?? muted),
        lineHeight: (p.size ?? 12) + 5,
      }}
    >
      {localLabel(p.children)}
    </Text>
  );
}
export const returnToComposer = context<() => void>(() => {});
export function Popup(p: {
  animate?: boolean;
  label: string;
  class?: string;
  above?: boolean;
  end?: boolean;
  side?: boolean;
  point?: Point;
  active?: boolean;
  onHover?: () => void;
  offset?: number;
  escape?: () => void;
  width?: number;
  trigger: JSX.Element;
  children: JSX.Element;
  open: boolean;
  change: (value: boolean) => void;
}) {
  const refocus = returnToComposer();
  const popup = popupMotion(p.end ? "right" : "left", !!p.animate);
  effect(() => {
    if (!p.open || p.side) return;
    return keymap.bind(
      "escape",
      () => {
        if (p.escape) {
          p.escape();
          return;
        }
        p.change(false);
        refocus();
      },
      { when: "always", overFocused: true },
    );
  });
  return (
    <Popover
      open={p.open}
      onOpenChange={(e) => {
        if (p.side && e.reason === "triggerPress") {
          p.change(true);
          return;
        }
        if (!e.open && e.reason === "cancel" && p.escape) {
          p.escape();
          return;
        }
        p.change(e.open);
        if (!e.open && (e.reason === "cancel" || e.reason === "triggerPress")) refocus();
      }}
      placement={p.side ? "right" : p.above ? "top" : "bottom"}
      align={p.end ? "end" : "start"}
      offset={p.point ? 0 : (p.offset ?? (p.side ? 0 : 6))}
      popupClass="gap-0.5 rounded-xl border border-[#dedede] dark:border-[#303030] bg-[#ffffff] dark:bg-[#1b1b1b] p-1 shadow-xl"
      popupStyle={[{ width: p.width ?? 224 }, popup.style()]}
      popupStartingStyle={p.animate && popupStart()}
      onPosition={p.animate ? popup.position : undefined}
      trigger={
        <View
          testID={p.label}
          accessibilityLabel={p.label}
          class={row + " " + (p.class ?? "")}
          onMouseEnter={p.onHover}
          style={
            p.point
              ? {
                  position: "absolute",
                  left: p.point.x,
                  top: p.point.y,
                  width: 1,
                  height: 1,
                  opacity: 0,
                }
              : { backgroundColor: p.open || p.active ? selectionColor("#ffffff16") : undefined }
          }
        >
          {p.trigger}
        </View>
      }
    >
      {p.children}
    </Popover>
  );
}
// Keep the buttons in the window's focus tree. A macOS popover has a
// separate native window and a click can otherwise reach the editor below.
export function ActionMenu(p: {
  label: string;
  class: string;
  hint?: string;
  width: number;
  end?: boolean;
  above?: boolean;
  trigger: JSX.Element;
  children: JSX.Element;
  open: boolean;
  change: (value: boolean) => void;
}) {
  let trigger: ViewRef;
  const box = signal<{ x: number; y: number; right: number; bottom: number }>();
  const shown = signal(false);
  const focus = returnToComposer();
  function dismiss() {
    p.change(false);
    focus();
  }
  effect(() => {
    if (!p.open) return;
    const unbind = keymap.bind("escape", dismiss, { when: "always", overFocused: true });
    let cancelled = false;
    let revealFrame = 0;
    void trigger.measure().then((layout) => {
      if (cancelled || !layout) return;
      const { x, y } = layout.pagePosition;
      box.set({ x, y, right: x + layout.bounds.size.width, bottom: y + layout.bounds.size.height });
      revealFrame = requestAnimationFrame(() => {
        if (!cancelled) shown.set(true);
      });
    });
    return () => {
      unbind();
      cancelled = true;
      cancelAnimationFrame(revealFrame);
      box.set(undefined);
      shown.set(false);
    };
  });
  function position() {
    const anchor = box();
    if (!anchor) return { opacity: 0, pointerEvents: "none" as const };
    const size = windowSize();
    const x = p.end ? anchor.right - p.width : anchor.x;
    const left = Math.max(8, Math.min(x, size.width - p.width - 8));
    const flipAbove = p.above && anchor.y > 210;
    const reduced = reduceMotion();
    const origin = (flipAbove ? "bottom " : "top ") + (p.end ? "right" : "left");
    return {
      left,
      ...(flipAbove ? { bottom: size.height - anchor.y + 6 } : { top: anchor.bottom + 6 }),
      transformOrigin: origin,
      opacity: shown() ? 1 : 0,
      transform: shown() || reduced ? "none" : "scale(0.97)",
      transitionProperty: reduced ? "opacity" : "opacity, transform",
      transitionDuration: motion.popup,
      transitionTimingFunction: motion.out,
    };
  }
  return (
    <>
      <Button
        ref={(node) => { trigger = node; }}
        class={row + " " + p.class + " " + pressClass}
        style={pressTransition}
        testID={p.label}
        accessibilityLabel={p.label}
        hasPopup
        expanded={p.open}
        tooltip={p.hint ? <Tooltip>{p.hint}</Tooltip> : undefined}
        onPress={() => p.change(true)}
      >
        {p.trigger}
      </Button>
      <If when={p.open}>
        <Dialog animation="none" autoFocus={false} accessibilityLabel={p.hint ?? p.label}
          onOpenChange={(e) => { if (!e.open) dismiss(); }}
          class="absolute gap-0.5 rounded-xl border border-[#dedede] dark:border-[#303030] bg-[#ffffff] dark:bg-[#1b1b1b] p-1 shadow-xl"
          style={{ width: p.width, ...position() }}>
          {p.children}
        </Dialog>
      </If>
    </>
  );
}

export function NavigationMenu(p: {
  label: string;
  hint: string;
  class: string;
  end?: boolean;
  options: Choice[];
  children: JSX.Element;
}) {
  const open = signal(false);
  function choose(i: number) {
    const action = p.options[i];
    if (!open() || !action) return;
    open.set(false);
    action.run();
  }
  const cursor = menuCursor(open, () => p.options.length,
    () => Math.max(0, p.options.findIndex((o) => o.selected)), choose, false);
  return (
    <ActionMenu label={p.label} hint={p.hint} class={p.class} trigger={p.children}
      open={open()} change={(value) => open.set(value)} end={p.end} width={198}>
      <Each of={p.options}>
        {(option, i) => (
          <Item name={option().title} icon={option().icon} selected={option().selected}
            active={cursor.active() === i()} onHover={() => cursor.active.set(i())}
            onPress={() => choose(i())} />
        )}
      </Each>
    </ActionMenu>
  );
}

export function Item(p: {
  rowRef?: (node: ViewRef) => void;
  name: string;
  literal?: boolean;
  path?: string;
  meta?: string;
  icon?: Glyph;
  detail?: string;
  hint?: string;
  tint?: string;
  onHover?: () => void;
  hideCheck?: boolean;
  selected?: boolean;
  active?: boolean;
  danger?: boolean;
  onPress: () => void;
  id?: string;
}) {
  return (
    <Button
      ref={p.rowRef}
      class={row + " px-2 gap-2"}
      style={{
        minHeight: p.path ? 48 : 33,
        paddingVertical: p.detail ? 8 : 4,
        alignItems: p.detail ? "flex-start" : "center",
        backgroundColor: (p.active ?? p.selected) ? selectionColor("#ffffff16") : undefined,
      }}
      testID={p.id}
      tooltip={
        p.hint || p.path || (p.literal && p.name.length > 18) ? (
          <Tooltip>{p.hint || p.path || p.name}</Tooltip>
        ) : undefined
      }
      onMouseEnter={p.onHover}
      selected={p.selected}
      accessibilityLabel={p.name}
      onPress={p.onPress}
    >
      <If when={p.icon}>
        {(icon) => (
          <View style={{ marginTop: p.detail ? 2 : 0 }}>
            <Icon
              name={icon()}
              size={p.detail ? 15 : 15}
              color={p.danger ? "#ff817c" : (p.tint ?? muted)}
            />
          </View>
        )}
      </If>
      <View class="flex-1 gap-0.5">
        <Label
          literal={p.literal}
          middle={p.literal}
          size={p.detail ? 13.5 : undefined}
          color={p.danger ? "#ff817c" : (p.tint ?? ink)}
          weight={p.selected || p.detail ? 500 : 400}
        >
          {p.name}
        </Label>
        <If when={p.path}>
          <Label literal middle color={muted} size={12}>
            {p.path}
          </Label>
        </If>
        <If when={p.detail}>
          <Body>{p.detail}</Body>
        </If>
      </View>
      <If when={p.meta}>
        <Label color={muted} size={12}>
          {p.meta}
        </Label>
      </If>
      <If when={!p.hideCheck && (p.selected || p.meta)}>
        <View class="size-[14px] self-center">
          <If when={p.selected}>
            <Icon name="check" color={ink} size={14} />
          </If>
        </View>
      </If>
    </Button>
  );
}
export function Caption(p: { children: JSX.Element }) {
  return (
    <View class="px-2 py-1">
      <Label size={11} color={subtle} weight={500}>
        {p.children}
      </Label>
    </View>
  );
}
export function NoResults(p: { children: string }) {
  return (
    <View class="h-[60px] flex-row gap-2 items-center justify-center">
      <Icon name="search" size={15} />
      <Label size={12} color={muted}>
        {p.children}
      </Label>
    </View>
  );
}
export function Find(p: {
  placeholder: string;
  value: string;
  set: (v: string) => void;
  submit?: () => void;
  compact?: boolean;
  focus?: boolean;
  id?: string;
  back?: () => void;
  label?: string;
}) {
  let input: InputRef;
  return (
    <View
      class={
        "flex-row items-center pl-2.5 pr-1 gap-2 h-[35px] " +
        (p.compact ? "rounded-[8px] bg-[#0000000a] dark:bg-[#ffffff0a] mb-0.5" : "")
      }
    >
      <Icon name="search" size={15} />
      <Input
        ref={(node) => (input = node)}
        autoFocus={p.focus ?? true}
        submitBehavior="submit"
        testID={p.id}
        accessibilityLabel={p.label ?? p.placeholder}
        class="flex-1 h-8 text-[13px] text-[#171717] dark:text-[#ededed] placeholder:text-[#666666] dark:placeholder:text-[#a1a1a1]"
        placeholder={t(p.placeholder)}
        value={p.value}
        onChange={(e) => p.set(e.value)}
        onKeyDown={(e) => {
          if (e.key === "Backspace" && !p.value) p.back?.();
        }}
        onSubmit={p.submit}
      />
      <If when={p.value}>
        <Action
          label="Clear search"
          icon="close"
          glyphSize={12}
          onPress={() => {
            p.set("");
            input.focus();
          }}
        />
      </If>
    </View>
  );
}
export function Pill(p: {
  label: string;
  onPress: () => void;
  icon?: Glyph;
  primary?: boolean;
  danger?: boolean;
  disabled?: boolean;
  id?: string;
}) {
  return (
    <Button
      testID={p.id}
      accessibilityLabel={p.label}
      style={pressTransition}
      class={
        row +
        " justify-center h-[30px] px-3 gap-1.5 disabled:opacity-40 " +
        pressClass + " " +
        (p.danger
          ? "bg-[#be3e39] hover:bg-[#db544c]"
          : p.primary
            ? "bg-[#333333] dark:bg-[#ededed] hover:opacity-90"
            : "bg-[#0000000c] dark:bg-[#ffffff0e]")
      }
      disabled={p.disabled}
      onPress={p.onPress}
    >
      <If when={p.icon}>
        {(icon) => <Icon name={icon()} color={p.primary ? "#181818" : muted} size={14} />}
      </If>
      <Label
        size={12.5}
        color={
          p.danger ? "#fff" : p.primary ? (foreground(ink) === ink ? "#111111" : "#ffffff") : ink
        }
        weight={500}
      >
        {p.label}
      </Label>
    </Button>
  );
}
export function Confirm(p: { prompt: Prompt; close: () => void }) {
  keymap.bind("escape", p.close, { when: "always", overFocused: true });
  const item = p.prompt;
  const value = signal(item.value ?? "");
  const error = () => item.validate?.(value().trim());
  const disabled = () => !!error() || (!!item.field && !value().trim());
  function submit() {
    if (disabled()) return;
    p.close();
    item.accept(value().trim());
  }
  return (
    <Dialog
      open
      animation="fade"
      accessibilityLabel={item.title}
      onOpenChange={(e) => {
        if (!e.open) p.close();
      }}
      backdropClass="bg-black/60"
      class="m-auto w-[420px] p-5 gap-4 rounded-2xl bg-[#ffffff] dark:bg-[#181818] border border-[#dedede] dark:border-[#323232] shadow-xl"
    >
      <Label size={16} weight={500}>
        {item.title}
      </Label>
      <If when={item.body}>
        <Scroll class="max-h-[220px]">
          <Body size={13}>{item.body}</Body>
        </Scroll>
      </If>
      <If when={item.field}>
        <Input
          autoFocus
          selectTextOnFocus
          testID="dialog-input"
          accessibilityLabel={item.field}
          placeholder={t(item.field ?? "")}
          class={field + " bg-[#eeeeee] dark:bg-[#252525] h-9"}
          value={value()}
          onChange={(e) => value.set(e.value)}
          onSubmit={submit}
        />
      </If>
      <If when={error()}>
        <Body color="#ff817c">{error()}</Body>
      </If>
      <View class="flex-row gap-2 justify-end mt-1">
        <Pill label="Cancel" onPress={p.close} />
        <Pill
          id="confirm"
          label={item.action}
          primary
          danger={item.danger}
          disabled={disabled()}
          onPress={submit}
        />
      </View>
    </Dialog>
  );
}
