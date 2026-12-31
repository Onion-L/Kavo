import { pressClass, pressTransition } from "./motion";
import { translations } from "./zh-CN";
import { colorScheme, context, Image, Text, View, type ImageAsset, type JSX } from "nsh";
import { Button, Menu, MenuItem, Toggle } from "nsh/base";
import { Tooltip } from "../ui";
import { fontSlot, fontSmoothing as bridgeFontSmoothing, fontWeights, foregroundColor, hasThemeRuntime, palette, tc } from "./themeBridge";

export { palette as themePalette, tc } from "./themeBridge";
import "../../assets/fonts/Geist-Medium.ttf";
import regular from "../../assets/fonts/Geist.ttf";
import mono from "../../assets/fonts/GeistMono.ttf";
import plus from "../../assets/icons/plus.svg";
import down from "../../assets/icons/chevron-down.svg";
import left from "../../assets/icons/chevron-left.svg";
import right from "../../assets/icons/chevron-right.svg";
import back from "../../assets/icons/arrow-left.svg";
import forward from "../../assets/icons/arrow-right.svg";
import up from "../../assets/icons/arrow-up.svg";
import bottom from "../../assets/icons/arrow-down.svg";
import folder from "../../assets/icons/folder.svg";
import folderDashed from "../../assets/kavo/folder-dashed.svg";
import dashed from "../../assets/icons/folder-plus.svg";
import sort from "../../assets/icons/arrow-down-wide-narrow.svg";
import settings from "../../assets/icons/settings.svg";
import grid from "../../assets/icons/layout-grid.svg";
import laptop from "../../assets/icons/laptop.svg";
import bot from "../../assets/icons/bot.svg";
import diff from "../../assets/icons/file-diff.svg";
import dots from "../../assets/icons/ellipsis.svg";
import tuning from "../../assets/icons/sliders-horizontal.svg";
import splitHorizontal from "../../assets/kavo/split-horizontal.svg";
import splitVertical from "../../assets/kavo/split-vertical.svg";
import terminal from "../../assets/icons/square-terminal.svg";
import branch from "../../assets/icons/git-branch.svg";
import lock from "../../assets/icons/lock-open.svg";
import shield from "../../assets/icons/shield.svg";
import clip from "../../assets/icons/paperclip.svg";
import stop from "../../assets/icons/square.svg";
import check from "../../assets/icons/check.svg";
import circleCheck from "../../assets/icons/circle-check.svg";
import listChecks from "../../assets/icons/list-checks.svg";
import close from "../../assets/icons/x.svg";
import document from "../../assets/icons/file-text.svg";
import copy from "../../assets/icons/copy.svg";
import link from "../../assets/kavo/link.svg";
import fork from "../../assets/icons/git-fork.svg";
import reply from "../../assets/icons/reply.svg";
import compose from "../../assets/icons/square-pen.svg";
import codex from "../../assets/providers/codex-dark.svg";
import codexLight from "../../assets/providers/codex-light.svg";
import glm from "../../assets/providers/glm.svg";
import grok from "../../assets/providers/grok.svg";
import pi from "../../assets/providers/pi.svg";
import opencode from "../../assets/providers/opencode-dark.svg";
import opencodeLight from "../../assets/providers/opencode-light.svg";
import kimi from "../../assets/providers/kimi.svg";
import claude from "../../assets/providers/claude.svg";
import antigravity from "../../assets/providers/antigravity.svg";
import star from "../../assets/kavo/star.svg";
import starred from "../../assets/kavo/star-filled.svg";
import layers from "../../assets/kavo/commands/model.svg";
import shieldKeyhole from "../../assets/kavo/commands/permissions.svg";
import compact from "../../assets/kavo/commands/compact.svg";
import review from "../../assets/kavo/commands/review.svg";
import map from "../../assets/kavo/commands/plan.svg";
import flask from "../../assets/kavo/commands/test.svg";
import skill from "../../assets/kavo/commands/skill.svg";
import template from "../../assets/kavo/commands/template.svg";
import zed from "../../assets/icons/zap.svg";

import archive from "../../assets/icons/archive.svg";
import unarchive from "../../assets/icons/archive-restore.svg";
import keyboard from "../../assets/icons/keyboard.svg";
import key from "../../assets/icons/key-round.svg";
import cube from "../../assets/icons/box.svg";
import pen from "../../assets/icons/pencil.svg";
import pin from "../../assets/icons/pin.svg";
import trash from "../../assets/icons/trash-2.svg";
import search from "../../assets/icons/search.svg";
import refresh from "../../assets/icons/refresh-cw.svg";
import play from "../../assets/icons/play.svg";
import pause from "../../assets/icons/pause.svg";
import expand from "../../assets/icons/maximize-2.svg";
import collapse from "../../assets/icons/minimize-2.svg";
import undo from "../../assets/icons/undo-2.svg";
import clock from "../../assets/icons/clock.svg";
import inbox from "../../assets/icons/inbox.svg";
import calendar from "../../assets/icons/calendar.svg";
import usage from "../../assets/icons/chart-pie.svg";
import chart from "../../assets/icons/chart-column.svg";
import chat from "../../assets/icons/message-circle.svg";
import home from "../../assets/icons/house.svg";
import drive from "../../assets/icons/hard-drive.svg";
import eye from "../../assets/icons/eye.svg";
import list from "../../assets/icons/list.svg";
import progressList from "../../assets/kavo/progress-list.svg";
import progressDone from "../../assets/kavo/progress-done.svg";
import filter from "../../assets/icons/list-filter.svg";
import rightPanel from "../../assets/icons/panel-right.svg";
import tree from "../../assets/icons/panel-left.svg";
import split from "../../assets/icons/columns-2.svg";
import minus from "../../assets/icons/minus.svg";
import info from "../../assets/icons/info.svg";
import cloud from "../../assets/icons/cloud.svg";
import add from "../../assets/icons/file-plus.svg";
import tag from "../../assets/icons/tag.svg";
import prompt from "../../assets/icons/scroll-text.svg";
import external from "../../assets/icons/arrow-up-right.svg";
import drag from "../../assets/icons/grip-vertical.svg";
import finder from "../../assets/icons/folder-open.svg";
import ghostty from "../../assets/icons/ghost.svg";
import cursor from "../../assets/icons/mouse-pointer-2.svg";
import vscode from "../../assets/icons/code-xml.svg";
import pycharm from "../../assets/icons/file-code.svg";
import shell from "../../assets/icons/terminal.svg";
import sun from "../../assets/icons/sun.svg";
import moon from "../../assets/icons/moon.svg";
import monitor from "../../assets/icons/monitor.svg";
import download from "../../assets/icons/download.svg";
import upload from "../../assets/icons/upload.svg";
import goal from "../../assets/icons/goal.svg";
import power from "../../assets/icons/power.svg";
const providerLogos = { codex, opencode, kimi, claude, antigravity, glm, grok, pi };
const icons = {
  ...providerLogos,
  archive,
  unarchive,
  keyboard,
  key,
  cube,
  pen,
  pin,
  trash,
  search,
  refresh,
  play,
  pause,
  expand,
  collapse,
  undo,
  clock,
  calendar,
  inbox,
  usage,
  chart,
  chat,
  home,
  drive,
  eye,
  list,
  progressList,
  progressDone,
  filter,
  rightPanel,
  tree,
  split,
  minus,
  info,
  cloud,
  add,
  tag,
  prompt,
  external,
  drag,
  finder,
  ghostty,
  cursor,
  vscode,
  pycharm,
  shell,
  sun,
  moon,
  monitor,
  download,
  upload,
  goal,
  power,
  plus,
  down,
  left,
  right,
  back,
  forward,
  up,
  bottom,
  folder,
  folderDashed,
  dashed,
  sort,
  settings,
  grid,
  laptop,
  bot,
  diff,
  dots,
  tuning,
  terminal,
  splitHorizontal,
  splitVertical,
  branch,
  lock,
  shield,
  clip,
  caret: right,
  expanded: down,
  stop,
  check,
  circleCheck,
  listChecks,
  close,
  document,
  copy,
  link,
  fork,
  reply,
  compose,
  star,
  starred,
  layers,
  shieldKeyhole,
  compact,
  review,
  map,
  flask,
  skill,
  template,
  zed,
} satisfies Record<string, ImageAsset>;

export type Glyph = keyof typeof icons;
export const appearance = context<{
  font: () => string;
  accent: () => string;
  chinese: () => boolean;
  canvas: () => string;
}>({
  font: () => "Geist",
  accent: () => "#f1f1f1",
  chinese: () => false,
  canvas: () => (colorScheme() === "dark" ? "#000" : "#fff"),
});
export function t(value: string) {
  if (!appearance().chinese()) return value;
  return Object.hasOwn(translations, value) ? translations[value] : value;
}
export function localLabel(value: JSX.Element) {
  return typeof value === "string" ? t(value) : value;
}
export const font = {
  get regular() {
    if (hasThemeRuntime()) return fontSlot("regular");
    const name = appearance().font();
    return name === "System" ? undefined : name === "Geist Mono" ? mono : regular;
  },
  get mono() {
    return hasThemeRuntime() ? fontSlot("mono") : mono;
  },
  get code() {
    return hasThemeRuntime() ? fontSlot("mono") : mono;
  },
  get prompt() {
    return hasThemeRuntime() ? fontSlot("prompt") : font.regular;
  },
  get terminal() {
    return hasThemeRuntime() ? fontSlot("terminal") : mono;
  },
  get content() {
    return hasThemeRuntime() ? fontSlot("content") : font.regular;
  },
};
export function selectionColor(dark: string) {
  return tc(dark);
}
const darkTones = {
  ink: "#ededed",
  muted: "#a1a1a1",
  running: "#5da7ff",
  waiting: "#ffbf70",
  error: "#ff928a",
  code: "#dedede",
  codeBg: "#141414",
  inlineBg: "#262626",
  added: "#becb95",
  removed: "#eba49b",
  addedBg: "#25291d",
  removedBg: "#302120",
  addedWord: "#3b4528",
  removedWord: "#59332e",
};
const lightTones = {
  ink: "#171717",
  muted: "#555555",
  running: "#1664b2",
  waiting: "#914600",
  error: "#b32626",
  code: "#323439",
  codeBg: "#f6f6f7",
  inlineBg: "#f1f1f3",
  added: "#11613c",
  removed: "#a1282f",
  addedBg: "#e6f6ec",
  removedBg: "#fdebec",
  addedWord: "#bce9cd",
  removedWord: "#ffc8c8",
};
export function tones() {
  if (!hasThemeRuntime()) return colorScheme() === "dark" ? darkTones : lightTones;
  const p = palette();
  return {
    ink: p.ink,
    muted: p.muted,
    running: p.running,
    waiting: p.waiting,
    error: p.error,
    code: p.codeInk,
    codeBg: p.codeBg,
    inlineBg: p.inlineBg,
    added: p.added,
    removed: p.removed,
    addedBg: p.addedBg,
    removedBg: p.removedBg,
    addedWord: p.addedWord,
    removedWord: p.removedWord,
  };
}
export function foreground(dark: string) {
  return foregroundColor(dark);
}
export const ink = darkTones.ink;
export const muted = darkTones.muted;
export const subtle = "#717171";
export const hover = "rounded-[7px] hover:bg-hover active:bg-active";
export const row = "flex-row items-center " + hover;

export function Icon(p: { name: Glyph; size?: number; color?: string }) {
  const provider = () => Object.hasOwn(providerLogos, p.name);
  const size = () => p.size ?? 16;
  const padding = () => p.name === "codex" ? size() / 2 : 0;
  function source() {
    if (p.name === "codex" && colorScheme() === "light") return codexLight;
    if (p.name === "opencode" && colorScheme() === "light") return opencodeLight;
    return icons[p.name];
  }
  return (
    <Image
      src={source()}
      testID={provider() ? "provider-logo-" + p.name : undefined}
      style={{
        width: size() + padding() * 2,
        height: size() + padding() * 2,
        margin: -padding(),
        flexShrink: 0,
        objectFit: provider() ? "contain" : undefined,
        pointerEvents: provider() ? "none" : undefined,
        tintColor: p.name === "glm" || p.name === "grok" || p.name === "kimi" || p.name === "pi" ? palette().ink : provider() ? undefined : foreground(p.color ?? muted),
      }}
    />
  );
}

export function Label(p: {
  children: JSX.Element;
  size?: number;
  color?: string;
  weight?: number;
  flex?: boolean;
  literal?: boolean;
  middle?: boolean;
}) {
  return (
    <Text
      style={{
        fontFamily: font.regular,
        fontSize: p.size ?? 13,
        fontWeight: p.weight ?? fontWeights().ui(),
        color: foreground(p.color ?? ink),
        fontSmoothing: bridgeFontSmoothing() ? "antialiased" : undefined,
        numberOfLines: 1,
        textOverflow: p.middle ? "ellipsis-middle" : "ellipsis",
        flex: p.flex ? 1 : undefined,
      }}
    >
      {p.literal ? p.children : localLabel(p.children)}
    </Text>
  );
}

export function Action(p: {
  id?: string;
  label: string;
  icon?: Glyph;
  children?: JSX.Element;
  size?: number;
  glyphSize?: number;
  selected?: boolean;
  pressed?: boolean;
  highlightSelection?: boolean;
  disabled?: boolean;
  dim?: boolean;
  onPress: () => void;
}) {
  const body = () => (
    <If when={p.icon} else={p.children}>
      {(name) => <Icon name={name()} size={p.glyphSize} />}
    </If>
  );
  const className = "items-center justify-center focus-visible:ring-2 focus-visible:ring-focus " + (p.dim === false ? "" : "disabled:opacity-40 ") + hover + " " + pressClass;
  const style = { ...pressTransition, width: p.size ?? 28, height: p.size ?? 28 };
  const selectionStyle = () => p.highlightSelection === false ? undefined : { backgroundColor: selectionColor("#ffffff1c") };
  if (p.pressed !== undefined) {
    return (
      <Toggle
        testID={p.id}
        accessibilityLabel={p.label}
        tooltip={<Tooltip>{t(p.label)}</Tooltip>}
        class={className}
        style={style}
        pressed={p.pressed}
        pressedStyle={selectionStyle()}
        disabled={p.disabled}
        onChange={p.onPress}
      >
        {body()}
      </Toggle>
    );
  }
  return (
    <Button
      testID={p.id}
      accessibilityLabel={p.label}
      tooltip={<Tooltip>{t(p.label)}</Tooltip>}
      class={className}
      style={style}
      selected={p.selected}
      selectedStyle={selectionStyle()}
      disabled={p.disabled}
      onPress={p.onPress}
    >
      {body()}
    </Button>
  );
}

export function PanelIcon(p: { right?: boolean; open: boolean }) {
  return (
    <View class="w-[13px] h-[12px] border border-[#a1a1a1] rounded-[3px] justify-center px-[2px]">
      <View
        class="h-[6px] bg-[#a1a1a1] rounded-[0.5px]"
        style={{ width: p.open ? 3.5 : 1, alignSelf: p.right ? "flex-end" : "flex-start" }}
      />
    </View>
  );
}

export type Choice = {
  title: string;
  literal?: boolean;
  icon?: Glyph;
  selected?: boolean;
  run: () => void;
};

export function Choices(p: {
  label: string;
  testID?: string;
  options: Choice[];
  children: JSX.Element;
  above?: boolean;
  end?: boolean;
  hint?: string;
  class?: string;
}) {
  return (
    <Menu
      placement={p.above ? "top" : "bottom"}
      align={p.end ? "end" : "start"}
      offset={5}
      popupClass="min-w-[190px] gap-0.5 rounded-xl border border-[#dedede] dark:border-[#323232] bg-[#fdfdfd] dark:bg-[#191919] p-1.5 shadow-lg"
      trigger={
        <View
          testID={p.testID ?? p.label}
          accessibilityLabel={p.label}
          tooltip={p.hint ? <Tooltip>{p.hint}</Tooltip> : undefined}
          class={row + " " + (p.class ?? "")}
        >
          {p.children}
        </View>
      }
    >
      <Each of={p.options}>
        {(item) => (
          <MenuItem
            onSelect={() => item().run()}
            accessibilityLabel={item().title}
            class={row + " h-8 gap-2 px-2 focus:bg-[#ebebeb] dark:focus:bg-[#2b2b2b]"}
          >
            <If when={item().icon}>{(icon) => <Icon name={icon()} size={14} />}</If>
            <Label flex literal={item().literal}>
              {item().title}
            </Label>
            <If when={item().selected}>
              <Icon name="check" size={14} color={ink} />
            </If>
          </MenuItem>
        )}
      </Each>
    </Menu>
  );
}
