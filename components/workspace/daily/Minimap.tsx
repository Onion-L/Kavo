import { displayText } from "../themeBridge";
import {
  computed, reduceMotion, signal, Text, View,
  type Bounds, type KeyEvent, type ViewRef,
} from "nsh";
import { TextView } from "nsh/base";
import { font, t, themePalette } from "../controls";
import type { Turn } from "../turns";
import { motion } from "../motion";
import { skillParts } from "./mention";

const spacing = 8;
const stripWidth = 24;
const minItems = 2;
const minMarkSpacing = 5;
const restingDistance = 3;
const hitLeft = 32;
const hitWidth = 40;
const navigationReach = 14;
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
  if (room < hitLeft + navigationReach) return { left: 0, width: Math.min(8, room) };
  return { left: hitLeft, width: Math.min(hitWidth, room - hitLeft) };
}

export function minimapScale(distance: number | null) {
  if (distance == null || distance === 0) return 1;
  return distance === 1 ? 2 / 3 : distance === 2 ? 5 / 12 : 1 / 3;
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
  const current = computed(() => {
    const i = active();
    if (i != null && i < count()) return i;
    const first = p.viewable().values().next();
    return first.done ? 0 : Math.min(first.value, count() - 1);
  });
  const geometry = computed(() => ({ total: minimapMarkCount(count(), height()), height: height() }));
  const total = () => geometry().total;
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
  const resting = signal<{ geometry: ReturnType<typeof geometry>; highlights: Set<number> }>();
  function dismiss() {
    active.set(null);
    if (!hovered() && !focused()) resting.set({ geometry: geometry(), highlights: inView() });
  }
  const highlights = computed(() => {
    if (visible()) return inView();
    const saved = resting();
    return saved && saved.geometry === geometry() ? saved.highlights : undefined;
  });
  const overlays = computed(() => {
    const marks = new Set(highlights());
    const focus = activeMark();
    if (focus != null) {
      const start = Math.max(0, focus - restingDistance);
      const end = Math.min(total() - 1, focus + restingDistance);
      for (let i = start; i <= end; i++) marks.add(i);
    }
    return [...marks];
  });
  const tickShadows = computed(() => {
    const n = total(), h = geometry().height, color = colors().hoverSolid;
    return Array.from({ length: n - 1 }, (_, i) => ({ x: 0, y: minimapCenter(i + 1, n, h), color }));
  });
  function stripStyle(distance: number | null) {
    return {
      position: "absolute",
      left: 0,
      width: stripWidth,
      height: 2,
      borderRadius: 1,
      transform: "scaleX(" + minimapScale(distance) + ")",
      transformOrigin: "left center",
      transitionProperty: reduceMotion() ? "none" : "transform",
      transitionDuration: motion.popup,
      transitionTimingFunction: "ease",
    } as const;
  }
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
          onMouseEnter={(e) => { hovered.set(true); point(e.position.y); }}
          onMouseMove={(e) => point(e.position.y)}
          onMouseLeave={() => { hovered.set(false); dismiss(); }}
          onFocus={() => focused.set(true)}
          onBlur={() => { focused.set(false); dismiss(); }}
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
          <If when={!!highlights()}>
            <>
              <View
                testID="minimap-marks"
                style={{
                  ...stripStyle(activeMark() == null ? null : restingDistance),
                  top: -1,
                  backgroundColor: colors().hoverSolid,
                  boxShadow: tickShadows(),
                }}
              />
              <Each of={overlays()} key={(i) => i}>
                {(i) => (
                  <View
                    testID={"minimap-strip-" + i()}
                    style={{
                      ...stripStyle(activeMark() == null ? null : Math.abs(i() - activeMark()!)),
                      top: minimapCenter(i(), total(), height()) - 1,
                      backgroundColor: activeMark() === i() ? colors().subtle : colors().hoverSolid,
                    }}
                  >
                    <View
                      testID={"minimap-inview-" + i()}
                      style={{
                        width: stripWidth,
                        height: 2,
                        borderRadius: 1,
                        backgroundColor: colors().ink,
                        opacity: highlights()?.has(i()) ? 0.55 : 0,
                        transitionProperty: "opacity",
                        transitionDuration: motion.popup,
                      }}
                    />
                  </View>
                )}
              </Each>
            </>
          </If>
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
