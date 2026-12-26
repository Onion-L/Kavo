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
