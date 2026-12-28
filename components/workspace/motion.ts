import { reduceMotion, signal, type OverlayPosition } from "nsh";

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

export const pressTransition = {
  transitionProperty: "transform",
  transitionDuration: motion.press,
  transitionTimingFunction: motion.out,
} as const;
export const pressClass = "motion-safe:active:scale-97";
