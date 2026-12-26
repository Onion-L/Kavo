import { AnimatedValue, cleanup, effect, reduceMotion, signal, type ViewStyle } from "nsh";
import { motion } from "../motion";

// Drive the sheet independently of the conversation's one layout change.
// Keep it mounted on the way out, but stop accepting input at once.
export function panelMotion(open: () => boolean, edge: "left" | "right") {
  const progress = new AnimatedValue(open() ? 1 : 0);
  const moving = signal(false);
  let requested = false;
  effect(() => {
    const target = open() ? 1 : 0;
    const animate = !reduceMotion() && requested;
    requested = false;
    if (!animate) {
      progress.set(target);
      moving.set(false);
      return;
    }
    let current = true;
    moving.set(true);
    void progress.timing(target, { duration: motion.panel, easing: motion.drawerBezier })
      .then(({ finished }) => {
        if (current && finished) moving.set(false);
      });
    return () => { current = false; };
  });
  cleanup(() => progress.set(0));
  const offset = progress.sub(1);
  return {
    prepare: () => { requested = true; },
    progress,
    visible: () => open() || moving(),
    style: (width: number): ViewStyle => ({
      width,
      display: open() || moving() ? "flex" : "none",
      pointerEvents: open() ? "auto" : "none",
      translate: offset.mul(edge === "left" ? width : -width - 7),
    }),
  };
}
