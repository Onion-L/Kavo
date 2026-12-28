import { AnimatedValue, cleanup, effect, reduceMotion, signal, type ViewStyle } from "nsh";
import { motion } from "../motion";

// Drive the sheet independently of the conversation's one layout change.
// Keep it mounted on the way out, but stop accepting input at once.
export function panelMotion(open: () => boolean, edge: "left" | "right", durationMs?: () => number) {
  const duration = () => (durationMs ? durationMs() : motion.panel);
  const progress = new AnimatedValue(open() ? 1 : 0);
  const moving = signal(false);
  let requested = false;
  let active = 0;
  effect(() => {
    const target = open() ? 1 : 0;
    const animate = !reduceMotion() && requested && duration() > 0;
    requested = false;
    const token = ++active;
    if (!animate) {
      progress.set(target);
      queueMicrotask(() => {
        if (token === active) moving.set(false);
      });
      return;
    }
    void progress.timing(target, { duration: duration(), easing: motion.drawerBezier })
      .then(({ finished }) => {
        if (token === active && finished) moving.set(false);
      });
  });
  cleanup(() => {
    active++;
    progress.set(0);
  });
  const offset = progress.sub(1);
  return {
    prepare: () => {
      if (reduceMotion() || duration() <= 0) return;
      requested = true;
      moving.set(true);
    },
    progress,
    visible: () => open() || moving(),
    // The pinned list stays in place while its clipping edge moves with the conversation.
    pinnedContent: (width: number): ViewStyle => ({
      translate: offset.mul(-width),
      opacity: progress.interpolate({ inputRange: [0.15, 0.9], outputRange: [0, 1] }),
    }),
    style: (width: number): ViewStyle => ({
      width,
      display: open() || moving() ? "flex" : "none",
      pointerEvents: open() ? "auto" : "none",
      translate: offset.mul(edge === "left" ? width : -width - 7),
    }),
  };
}
