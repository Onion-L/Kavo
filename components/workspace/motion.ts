import { reduceMotion, signal, type OverlayPosition } from "nsh";

// Native layout APIs accept tuples, style transitions accept the CSS spelling.
type Bezier = [number, number, number, number];
const outBezier: Bezier = [0.23, 1, 0.32, 1];
const moveBezier: Bezier = [0.77, 0, 0.175, 1];
const drawerBezier: Bezier = [0.32, 0.72, 0, 1];
const curve = (points: Bezier) => `cubic-bezier(${points.join(", ")})` as const;

export const motion = {
  hover: 120,
  press: 160,
  popup: 150,
  panel: 200,
  send: 200,
  outBezier,
  moveBezier,
  drawerBezier,
  out: curve(outBezier),
  move: curve(moveBezier),
  drawer: curve(drawerBezier),
} as const;

export const popupStart = () => ({
  opacity: 0,
  transform: reduceMotion() ? "none" : "scale(0.97)",
});

// A popup may flip below the composer when the draft grows. Its anchored
// corner follows the resolved side, independent of later content updates.
export function popupMotion(edge: "left" | "right", animate = true, ready?: () => boolean) {
  const placement = signal<OverlayPosition["placement"]>();
  const pending = () => !placement() || (ready ? !ready() : false);
  return {
    position: (e: Pick<OverlayPosition, "placement">) => placement.set(e.placement),
    style: () => animate && {
      transitionProperty: reduceMotion() ? "opacity" : "opacity, transform",
      transitionDuration: motion.popup,
      transitionTimingFunction: motion.out,
      transformOrigin: (placement() === "bottom" ? "top " : "bottom ") + edge,
      opacity: 1,
      transform: "none",
    },
    start: () => animate && pending() && popupStart(),
  };
}

// Keep the native pressed state, including drag-away cancellation.
export const pressTransition = {
  transitionProperty: "transform",
  transitionDuration: motion.press,
  transitionTimingFunction: motion.out,
} as const;
// NSH can reuse a class across mounts. Each activeStyle creates a fresh rule list.
export const pressClass = "motion-safe:active:scale-97";
