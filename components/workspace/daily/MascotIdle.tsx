import { AnimatedValue, Canvas, Easing, effect, signal, type AnimatedNode, type CanvasRenderingContext2D } from "nsh";
import { motion } from "../motion";

const pickup = 800;
const roundMs = pickup + 3200 + pickup;
const duration = 2 * roundMs;
const ice = "#A7D8FF";
const blue = "#538FCA";
const ease = Easing.inOut(Easing.sin);
type Pen = CanvasRenderingContext2D;
type Action = { time: AnimatedNode; elapsed: AnimatedNode; unpack: AnimatedNode; tucked: AnimatedNode };
type Pose = {
  name: string;
  lift?: AnimatedNode;
  tilt?: AnimatedNode;
  stretch?: AnimatedNode;
  eyes?: AnimatedNode;
  paint: (ctx: Pen, fur: string) => void;
  behind?: (ctx: Pen) => void;
};

function curve(time: AnimatedNode, inputRange: number[], outputRange: number[]) {
  return time.interpolate({ inputRange, outputRange, easing: ease });
}

function sip({ time, unpack, tucked }: Action): Pose {
  const raise = curve(time, [180, 890, 2380, 3020], [0, 1, 1, 0]);
  const drink = curve(time, [650, 1200, 1580, 2040, 2570], [0, 1, 0.44, 1, 0]);
  const gripX = curve(unpack, [0, 0.32, 0.8], [9, 0, 2.5]);
  const gripY = curve(unpack, [0, 0.32, 0.75], [-5.6, -3.5, 5]);
  return {
    name: "sip",
    lift: raise.mul(-1.5),
    tilt: drink.mul(9),
    eyes: curve(time, [820, 1080, 2170, 2450], [1, 0.19, 0.19, 1]),
    paint(ctx, fur) {
      ctx.translate(tucked.mul(2), tucked.mul(13));
      ctx.translate(raise.mul(3).add(drink.mul(3)).sub(1), raise.mul(-1.2).add(drink.mul(4)).add(21));
      ctx.rotate(drink.mul(0.86));
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = blue;
      ctx.beginPath();
      ctx.arc(0, 4.5, 3, -Math.PI / 2, Math.PI / 2);
      ctx.stroke();
      ctx.fillStyle = ice;
      ctx.beginPath();
      ctx.moveTo(-11, 0);
      ctx.lineTo(0, 0);
      ctx.lineTo(-0.5, 6.5);
      ctx.quadraticCurveTo(-1, 10, -5.5, 10);
      ctx.quadraticCurveTo(-10, 10, -10.5, 6.5);
      ctx.fill();
      ctx.fillStyle = blue;
      ctx.beginPath();
      ctx.ellipse(-5.5, 0, 5.5, 1.3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#F2FAFF";
      ctx.fillRect(-9, 2, 1.5, 4);
      ctx.fillStyle = fur;
      ctx.beginPath();
      ctx.arc(gripX, gripY, 2.3, 0, Math.PI * 2);
      ctx.fill();
    },
  };
}

function laptop({ time, elapsed, unpack, tucked }: Action): Pose {
  const lid = curve(elapsed, [120, 660, roundMs + 2620, roundMs + 3080], [0, 1, 1, 0]);
  const tap = curve(time, [710, 920, 1430, 1610, 1830, 1970, 2390, 2580], [0, 1, 1, 0, 0, 1, 1, 0]);
  const keys = curve(time.mod(350), [0, 175, 350], [-1, 1, -1]).mul(tap);
  const gripX = curve(unpack, [0, 0.32, 0.74], [12, 2, -3]);
  const gripY = curve(unpack, [0, 0.32, 0.53, 0.88, 1], [28.4, 32, 30.8, 26.1, 26.8]);
  return {
    name: "laptop",
    tilt: curve(time, [280, 740, 1370, 1710, 2120, 2550, 2970], [0, -6, -8, -3, -8, -6, 0]),
    eyes: curve(time, [1550, 1680, 1810], [1, 0.14, 1]),
    paint(ctx, fur) {
      ctx.save();
      ctx.translate(tucked.mul(2), tucked.mul(6.8).add(29));
      ctx.rotate(tucked.mul(-0.35));
      ctx.translate(0, -29);
      ctx.fillStyle = blue;
      ctx.fillRect(-19.5, 29, 24, 2);
      ctx.translate(-18.5, 29);
      ctx.transform(1, 0, lid.sub(1).mul(1.18), lid.mul(0.92).add(0.08), 0, 0);
      ctx.fillStyle = ice;
      ctx.beginPath();
      ctx.moveTo(-1, 0);
      ctx.lineTo(-4, -10);
      ctx.quadraticCurveTo(-4.5, -12, -2, -12);
      ctx.lineTo(7, -12);
      ctx.quadraticCurveTo(9, -12, 9.5, -10);
      ctx.lineTo(12.5, 0);
      ctx.fill();
      ctx.fillStyle = blue;
      ctx.beginPath();
      ctx.arc(4, -6, 1.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = fur;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(gripX.add(side * 2.55), gripY.add(keys.mul(side * 1.7)), 2.3, 1.9, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  };
}

function skip({ time, unpack, tucked }: Action): Pose {
  const cycle = time.interpolate({ inputRange: [400, 2800], outputRange: [0, 3] }).mod(1);
  const lift = curve(cycle, [0.15, 0.5, 0.85], [0, -7, 0]);
  const spread = curve(time, [-150, 320, 2880, 3350], [0, 1, 1, 0]);
  const coil = curve(unpack, [0.48, 0.81], [0, 1]).mul(spread.mul(-1).add(1));
  const bow = curve(cycle, [0, 0.5, 1], [-56, 0, -56]).mul(spread).add(34);
  const front = curve(cycle, [0.47, 0.53, 0.96, 1], [1, 0, 0, 1])
    .mul(curve(time, [240, 400, 2800, 2960], [0, 1, 1, 0]));
  const hand = lift.add(tucked.mul(9)).add(25);
  const gripY = hand.add(curve(unpack, [0, 0.32, 0.74], [-5.6, -3, 0]));
  const left = curve(unpack, [0, 0.32, 0.8], [7, 0, -1]);
  const right = curve(unpack, [0, 0.32, 1], [16, 6, 25]);
  function rope(ctx: Pen, opacity: AnimatedNode) {
    ctx.globalAlpha = opacity;
    ctx.strokeStyle = "#73B7ED";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(left, hand);
    ctx.bezierCurveTo(-18, bow.sub(coil.mul(21)), spread.mul(47).add(9).sub(coil.mul(18)), bow, right, hand);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  return {
    name: "skip",
    lift,
    stretch: curve(cycle, [0, 0.12, 0.32, 0.65, 0.87, 1], [1, 0.9, 1.05, 1, 0.89, 1]),
    behind: (ctx) => rope(ctx, front.mul(-1).add(1)),
    paint(ctx, fur) {
      rope(ctx, front);
      ctx.fillStyle = fur;
      for (const x of [left, right]) {
        ctx.beginPath();
        ctx.arc(x, gripY, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  };
}

const activities = [sip, laptop, skip];

export function mascotIdle(enabled: () => boolean) {
  const pose = signal<Pose | null>(null);
  const time = new AnimatedValue(0);
  const eyes = new AnimatedValue(1);
  const unpack = time.interpolate({ inputRange: [0, pickup, duration - pickup, duration], outputRange: [0, 1, 1, 0] });
  const tucked = curve(unpack, [0.32, 0.88, 1], [1, -0.08, 0]);
  const reach = curve(unpack, [0, 0.34, 1], [0, 1, 0]);
  const blinkBetween = curve(time, [roundMs - 120, roundMs, roundMs + 120], [1, 0.12, 1]);
  const action = { time: time.mod(roundMs).sub(pickup), elapsed: time.sub(pickup), unpack, tucked };
  let next = Math.floor(Math.random() * activities.length);
  effect(() => {
    if (!enabled()) return;
    let stopped = false;
    const blink = setTimeout(() => {
      void eyes.keyframes([1, 0.12, 1], { duration: 240, easing: motion.moveBezier });
    }, 2400);
    let timer = setTimeout(play, 8000);
    async function play() {
      time.set(0);
      const activity = activities[next](action);
      pose.set({
        ...activity,
        eyes: blinkBetween.mul(activity.eyes ?? 1),
        tilt: reach.mul(-7).add(activity.tilt ?? 0),
        stretch: reach.mul(-0.11).add(1).mul(activity.stretch ?? 1),
      });
      next = (next + 1) % activities.length;
      await time.timing(duration, { duration, easing: "linear" });
      if (stopped) return;
      pose.set(null);
      timer = setTimeout(play, 20000);
    }
    return () => {
      stopped = true;
      clearTimeout(blink);
      clearTimeout(timer);
      eyes.set(1);
      time.set(0);
      pose.set(null);
    };
  });
  return { pose, eyes };
}

export function IdleProp(p: { pose: Pose; fur: string; behind?: boolean }) {
  return (
    <Canvas testID={p.behind ? undefined : "mascot-" + p.pose.name}
      class="absolute -left-6 -top-4 w-[68px] h-[47px] pointer-events-none"
      draw={(ctx) => {
        ctx.beginPath();
        ctx.rect(0, 0, 68, 47);
        ctx.clip();
        ctx.translate(24, 16);
        if (p.behind) p.pose.behind?.(ctx);
        else p.pose.paint(ctx, p.fur);
      }}
    />
  );
}
