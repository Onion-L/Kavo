import {
  colorScheme, computed, reduceMotion, signal, Text, View,
  type Bounds, type KeyEvent, type ViewRef,
} from "nsh";
import { TextView } from "nsh/base";
import { font, muted, t } from "../controls";
import type { Turn } from "../turns";
import { motion } from "../motion";
import { skillParts } from "./mention";

// One strip per turn, 8 points apart, centred on the window like T3 Code's timeline minimap.
const spacing = 8;
const stripWidth = 24;
const minItems = 2;
const minMarkSpacing = 5;
const hitLeft = 32;
const hitWidth = 40;
const navigationReach = 14;
const cardOffset = 32;
const cardWidth = 320;
// Room for the preview of the first and last turns above and below the rail.
const railMargin = 236;
const previewSource = 1500;

type Preview = { title: string; body?: string };

export const minimapTargetOffset = 24;

export function minimapRailHeight(count: number, room: number) {
  return Math.min(Math.max(1, (count - 1) * spacing), Math.max(64, room - railMargin));
}

/** A strip's centre, from the rail's top. */
export function minimapCenter(index: number, count: number, height: number) {
  return count <= 1 ? 0 : (Math.max(0, Math.min(index, count - 1)) / (count - 1)) * height;
}

/** Strips closer than 5 points share one bar. */
export function minimapMarkCount(count: number, height: number) {
  return height <= 0 ? count : Math.min(count, Math.max(2, Math.floor(height / minMarkSpacing) + 1));
}

/** The bar nearest the turn's own position on the rail. */
export function minimapMark(index: number, count: number, marks: number) {
  return marks >= count ? index : Math.round((index / (count - 1)) * (marks - 1));
}

export function minimapIndexAt(y: number, height: number, count: number) {
  if (count <= 0 || height <= 0) return null;
  if (count === 1) return 0;
  const progress = Math.max(0, Math.min(1, y / height));
  return Math.max(0, Math.min(count - 1, Math.round(progress * (count - 1))));
}

/** The hover target sits 32 points in from the edge once the margin leaves room for the arrows. */
export function minimapHitStrip(gutter: number) {
  const room = Number.isFinite(gutter) ? Math.max(0, Math.floor(gutter)) : 0;
  if (room < hitLeft + navigationReach) return { left: 0, width: Math.min(8, room) };
  return { left: hitLeft, width: Math.min(hitWidth, room - hitLeft) };
}

/** Strips widen next to the hovered one: 8, 10 and 16 points around the 24-point hovered strip. */
export function minimapScale(distance: number | null) {
  if (distance == null || distance === 0) return 1;
  return distance === 1 ? 2 / 3 : distance === 2 ? 5 / 12 : 1 / 3;
}

// Opaque greys as the translucent strips composite on a black canvas, so the rail reads the
// same on Kavo's graphite workspace. The in-view tint stays translucent over them.
const darkPalette = {
  idle: "#282828", active: "#606060", tint: "#F5F5F5",
  card: "linear-gradient(to bottom, #0E0E0E, #111111)", border: "#262626", shadow: undefined,
};
const lightPalette = {
  idle: "#D5D5D5", active: "#999999", tint: "#171717",
  card: "linear-gradient(to bottom, #FFFFFF, #FCFCFC)", border: "#E2E2E2", shadow: "0 12px 32px #00000040",
};
const palette = () => (colorScheme() === "dark" ? darkPalette : lightPalette);

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** The card shows a few lines; bound the parsing work for long replies and streaming ones. */
export function minimapPreview(turn: Turn): Preview {
  const user = turn.user;
  const title = user
    ? oneLine(user.skills?.length ? skillParts(user.text, user.skills).map((part) => part.text).join("") : user.text)
    : "";
  const body = turn.answer
    ? oneLine(TextView.plainText(TextView.parse(turn.answer.slice(0, previewSource), { html: false, images: false })))
    : "";
  return { title: title || t("User message"), body: body || undefined };
}

export function TimelineMinimap(p: {
  turns: () => Turn[];
  viewable: () => ReadonlySet<number>;
  size: () => Bounds | undefined;
  gutter: () => number;
  /** Where the window's vertical centre falls in the conversation. Defaults to its own centre. */
  centre?: () => number;
  /** The window's height, which caps a long rail. Defaults to the conversation's. */
  room?: () => number;
  blocked?: boolean;
  onJump: (index: number) => void;
}) {
  const hovered = signal(false);
  const focused = signal(false);
  const active = signal<number | null>(null);
  let strip: ViewRef;
  const count = computed(() => p.turns().length);
  const height = computed(() => minimapRailHeight(count(), p.room?.() ?? p.size()?.size.height ?? 0));
  const hit = computed(() => minimapHitStrip(p.gutter()));
  const shown = computed(() => count() >= minItems && !p.blocked && hit().width > 0);
  const top = computed(() => {
    const room = p.size()?.size.height ?? 0;
    const y = (p.centre?.() ?? room / 2) - height() / 2;
    return room ? Math.max(0, Math.min(y, room - height())) : y;
  });
  const visible = computed(() => shown() && (hovered() || focused()));
  // A pointer-free step starts from the first turn in view.
  const current = computed(() => {
    const i = active();
    if (i != null && i < count()) return i;
    const first = p.viewable().values().next();
    return first.done ? 0 : Math.min(first.value, count() - 1);
  });
  const marks = computed(() => {
    const n = count(), total = minimapMarkCount(n, height());
    const groups: number[][] = Array.from({ length: total }, () => []);
    for (let i = 0; i < n; i++) groups[minimapMark(i, n, total)].push(i);
    return groups;
  });
  const activeMark = computed(() => {
    const i = active();
    return i == null || i >= count() ? null : minimapMark(i, count(), marks().length);
  });
  const preview = computed(() => {
    const i = active();
    return i == null || i >= count() ? undefined : minimapPreview(p.turns()[i]);
  });
  function point(y: number) {
    active.set(minimapIndexAt(y, height(), count()));
  }
  function jump(index: number, pointer: boolean) {
    if (!shown() || index < 0 || index >= count()) return;
    p.onJump(index);
    // A click leaves the keyboard with the draft; the arrows keep the rail for the next step.
    if (pointer) strip.blur();
  }
  function key(e: KeyEvent) {
    const n = count();
    const move = (i: number) => active.set(Math.max(0, Math.min(n - 1, i)));
    if (e.key === "ArrowDown") move(current() + 1);
    else if (e.key === "ArrowUp") move(current() - 1);
    else if (e.key === "Home") move(0);
    else if (e.key === "End") move(n - 1);
    else if (e.key === "Escape" && !e.modifiers.alt && !e.modifiers.control && !e.modifiers.platform && !e.modifiers.shift) {
      active.set(null);
    }
  }
  return (
    <If when={shown()}>
      <>
        <View
          testID="timeline-minimap"
          ref={(node) => (strip = node)}
          role="button"
          focusable
          accessibilityLabel={t("Jump to message")}
          accessibilityValue={{ text: preview()?.title }}
          focusVisibleStyle={{ boxShadow: "inset 0 0 0 2px " + (colorScheme() === "dark" ? "#F5F5F5B3" : "#171717B3") }}
          style={{
            position: "absolute",
            left: hit().left,
            top: top(),
            width: hit().width,
            height: height(),
            zIndex: 1,
            cursor: "pointer",
          }}
          onMouseEnter={(e) => { hovered.set(true); point(e.position.y); }}
          onMouseMove={(e) => point(e.position.y)}
          onMouseLeave={() => { hovered.set(false); active.set(null); }}
          onFocus={() => focused.set(true)}
          onBlur={() => { focused.set(false); active.set(null); }}
          onPress={(e) => jump(e.clickCount ? minimapIndexAt(e.position.y, height(), count()) ?? current() : current(), e.clickCount > 0)}
          onKeyDown={key}
        />
        <View
          testID="minimap-rail"
          accessibilityElementsHidden
          style={{
            position: "absolute",
            left: hit().left,
            top: top(),
            width: cardOffset + cardWidth,
            height: height(),
            pointerEvents: "none",
            opacity: visible() ? 1 : 0,
            transitionProperty: "opacity",
            transitionDuration: motion.popup,
          }}
        >
          <Each of={marks()} key="index">
            {(group, i) => {
              const colors = palette();
              const distance = () => (activeMark() == null ? null : Math.abs(i() - activeMark()!));
              const inView = () => group().some((index) => p.viewable().has(index));
              return (
                <View
                  testID={"minimap-strip-" + i()}
                  style={{
                    position: "absolute",
                    left: 0,
                    top: minimapCenter(i(), marks().length, height()) - 1,
                    width: stripWidth,
                    height: 2,
                    borderRadius: 1,
                    backgroundColor: activeMark() === i() ? colors.active : colors.idle,
                    transform: "scaleX(" + minimapScale(distance()) + ")",
                    transformOrigin: "left center",
                    transitionProperty: reduceMotion() ? "none" : "transform",
                    transitionDuration: motion.popup,
                    transitionTimingFunction: "ease",
                  }}
                >
                  <View
                    testID={"minimap-inview-" + i()}
                    style={{
                      position: "absolute",
                      left: 0,
                      top: 0,
                      width: stripWidth,
                      height: 2,
                      borderRadius: 1,
                      backgroundColor: colors.tint,
                      opacity: inView() ? 0.55 : 0,
                      transitionProperty: "opacity",
                      transitionDuration: motion.popup,
                    }}
                  />
                </View>
              );
            }}
          </Each>
          <If when={preview()}>
            {(item) => (
              <View
                style={{
                  position: "absolute",
                  left: cardOffset,
                  top: minimapCenter(active()!, count(), height()) - 80,
                  width: cardWidth,
                  height: 160,
                  justifyContent: "center",
                }}
              >
                <View
                  testID="minimap-card"
                  style={{
                    padding: 12,
                    borderWidth: 1,
                    borderRadius: 12,
                    borderColor: palette().border,
                    backgroundImage: palette().card,
                    boxShadow: palette().shadow,
                  }}
                >
                  <Text
                    testID="minimap-card-title"
                    style={{
                      fontFamily: font.regular,
                      fontSize: 14,
                      fontWeight: 500,
                      lineHeight: 20,
                      color: palette().tint,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {item().title}
                  </Text>
                  <If when={item().body}>
                    {(body) => (
                      <Text
                        testID="minimap-card-body"
                        style={{
                          fontFamily: font.regular,
                          fontSize: 14,
                          lineHeight: 20,
                          color: muted,
                          marginTop: 4,
                          numberOfLines: 3,
                          textOverflow: "ellipsis",
                        }}
                      >
                        {body()}
                      </Text>
                    )}
                  </If>
                </View>
              </View>
            )}
          </If>
        </View>
      </>
    </If>
  );
}
