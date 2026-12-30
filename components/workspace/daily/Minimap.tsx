import { displayText } from "../themeBridge";
import {
  cleanup, computed, reduceMotion, signal, Text, View,
  type Bounds, type KeyEvent, type ViewRef,
} from "nsh";
import { TextView } from "nsh/base";
import { font, t, themePalette } from "../controls";
import type { Turn } from "../turns";
import { motion } from "../motion";
import { skillParts } from "./mention";

const spacing = 8;
const stripWidth = 8;
const expandedWidths = [24, 18, 13, 10];
const minItems = 2;
const minMarkSpacing = 5;
const hitLeft = 12;
const hitWidth = 40;
const cardOffset = 32;
const cardWidth = 320;
const railMargin = 236;
const previewSource = 1500;

type Preview = { title: string; body?: string };

export const minimapTargetOffset = 24;

export function minimapRailHeight(count: number, room: number) {
  return Math.min(Math.max(1, (count - 1) * spacing), Math.max(64, room - railMargin));
}

export function minimapCenter(index: number, count: number, height: number) {
  return count <= 1 ? 0 : (Math.max(0, Math.min(index, count - 1)) / (count - 1)) * height;
}

export function minimapMarkCount(count: number, height: number) {
  return height <= 0 ? count : Math.min(count, Math.max(2, Math.floor(height / minMarkSpacing) + 1));
}

export function minimapMark(index: number, count: number, marks: number) {
  return marks >= count ? index : Math.round((index / (count - 1)) * (marks - 1));
}

export function minimapIndexAt(y: number, height: number, count: number) {
  if (count <= 0 || height <= 0) return null;
  if (count === 1) return 0;
  const progress = Math.max(0, Math.min(1, y / height));
  return Math.max(0, Math.min(count - 1, Math.round(progress * (count - 1))));
}

export function minimapHitStrip(gutter: number) {
  const room = Number.isFinite(gutter) ? Math.max(0, Math.floor(gutter)) : 0;
  const left = Math.min(hitLeft, Math.floor(room / 4));
  return { left, width: Math.min(hitWidth, room - left) };
}

export function minimapScale(distance: number | null, room = expandedWidths[0]) {
  const width = distance == null ? stripWidth : expandedWidths[distance] ?? stripWidth;
  return Math.max(1, Math.min(width, room) / stripWidth);
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

export function minimapPreview(turn: Turn): Preview {
  const user = turn.user;
  const title = user
    ? oneLine(user.skills?.length ? skillParts(user.text, user.skills).map((part) => part.text).join("") : user.text)
    : "";
  const body = turn.answer
    ? oneLine(TextView.plainText(TextView.parse(turn.answer.slice(0, previewSource), { html: false, images: false })))
    : "";
  return { title: displayText(title) || t("User message"), body: displayText(body) || undefined };
}

export function TimelineMinimap(p: {
  turns: () => Turn[];
  viewable: () => ReadonlySet<number>;
  size: () => Bounds | undefined;
  gutter: () => number;
  centre?: () => number;
  room?: () => number;
  blocked?: boolean;
  onJump: (index: number) => void;
}) {
  const colors = computed(() => themePalette());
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
  const current = computed(() => {
    const i = active();
    if (i != null && i < count()) return i;
    const first = p.viewable().values().next();
    return first.done ? 0 : Math.min(first.value, count() - 1);
  });
  const total = computed(() => minimapMarkCount(count(), height()));
  const activeMark = computed(() => {
    const i = active();
    return i == null || i >= count() ? null : minimapMark(i, count(), total());
  });
  const inView = computed(() => {
    const n = count(), marks = total();
    const result = new Set<number>();
    for (const i of p.viewable()) {
      if (i >= 0 && i < n) result.add(minimapMark(i, n, marks));
    }
    return result;
  });
  const retracting = signal<number | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(timer));
  function select(index: number | null) {
    if (index === active()) return;
    clearTimeout(timer);
    const previous = index == null && !reduceMotion() ? activeMark() : null;
    retracting.set(previous);
    if (previous != null) timer = setTimeout(() => retracting.set(null), motion.hover);
    active.set(index);
  }
  const overlays = computed(() => {
    const marks = new Set(inView());
    const focus = activeMark() ?? retracting();
    if (focus != null) {
      const start = Math.max(0, focus - expandedWidths.length + 1);
      const end = Math.min(total() - 1, focus + expandedWidths.length - 1);
      for (let i = start; i <= end; i++) marks.add(i);
    }
    return [...marks];
  });
  const tickShadows = computed(() => {
    const n = total(), h = height(), color = colors().hoverSolid;
    return Array.from({ length: n - 1 }, (_, i) => ({ x: 0, y: minimapCenter(i + 1, n, h), color }));
  });
  const stripRoom = computed(() => Math.max(1, hit().width - 4));
  function stripStyle() {
    return {
      position: "absolute",
      left: 0,
      width: Math.min(stripWidth, stripRoom()),
      height: 2,
      borderRadius: 1,
    } as const;
  }
  const preview = computed(() => {
    const i = active();
    return i == null || i >= count() ? undefined : minimapPreview(p.turns()[i]);
  });
  function point(y: number) {
    select(minimapIndexAt(y, height(), count()));
  }
  function jump(index: number, pointer: boolean) {
    if (!shown() || index < 0 || index >= count()) return;
    p.onJump(index);
    if (pointer) strip.blur();
  }
  function key(e: KeyEvent) {
    const n = count();
    const move = (i: number) => select(Math.max(0, Math.min(n - 1, i)));
    if (e.key === "ArrowDown") move(current() + 1);
    else if (e.key === "ArrowUp") move(current() - 1);
    else if (e.key === "Home") move(0);
    else if (e.key === "End") move(n - 1);
    else if (e.key === "Escape" && !e.modifiers.alt && !e.modifiers.control && !e.modifiers.platform && !e.modifiers.shift) {
      select(null);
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
          focusVisibleStyle={{ boxShadow: "inset 0 0 0 2px " + colors().focus }}
          style={{
            position: "absolute",
            left: hit().left,
            top: top(),
            width: hit().width,
            height: height(),
            zIndex: 1,
            cursor: "pointer",
          }}
          onMouseEnter={(e) => point(e.position.y)}
          onMouseMove={(e) => point(e.position.y)}
          onMouseLeave={() => select(null)}
          onBlur={() => select(null)}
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
          }}
        >
          <View
            testID="minimap-marks"
            style={{
              ...stripStyle(),
              top: -1,
              backgroundColor: colors().hoverSolid,
              boxShadow: tickShadows(),
            }}
          />
          <Each of={overlays()} key={(i) => i}>
            {(i) => {
              const ready = signal(reduceMotion());
              if (!ready()) {
                const frame = requestAnimationFrame(() => ready.set(true));
                cleanup(() => cancelAnimationFrame(frame));
              }
              const distance = () => !ready() || activeMark() == null ? null : Math.abs(i() - activeMark()!);
              return (
                <View
                  testID={"minimap-strip-" + i()}
                  style={{
                    ...stripStyle(),
                    transform: "scaleX(" + minimapScale(distance(), stripRoom()) + ")",
                    transformOrigin: "left center",
                    transitionProperty: reduceMotion() ? "none" : "transform",
                    transitionDuration: motion.hover,
                    transitionTimingFunction: motion.out,
                    top: minimapCenter(i(), total(), height()) - 1,
                    backgroundColor: activeMark() === i() ? colors().subtle : colors().hoverSolid,
                  }}
                >
                  <View
                    testID={"minimap-inview-" + i()}
                    style={{
                      width: "100%",
                      height: 2,
                      borderRadius: 1,
                      backgroundColor: colors().ink,
                      opacity: inView().has(i()) ? 0.55 : 0,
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
                    borderColor: colors().lineStrong,
                    backgroundColor: colors().elevated,
                    boxShadow: colors().scheme === "light" ? "0 12px 32px #00000040" : undefined,
                  }}
                >
                  <Text
                    testID="minimap-card-title"
                    style={{
                      fontFamily: font.regular,
                      fontSize: 14,
                      fontWeight: 500,
                      lineHeight: 20,
                      color: colors().ink,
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
                          color: colors().muted,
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
