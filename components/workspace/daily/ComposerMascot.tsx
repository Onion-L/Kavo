import { AnimatedValue, Canvas, cleanup, Easing, Image, reduceMotion, signal, View, type AnimatedNode, type PanEvent } from "nsh";
import mascot from "../../../assets/kavo/mascot.svg";
import { mixHex } from "../appearanceTheme";
import { themePalette, tones } from "../controls";
import { returnToComposer } from "../overlays";
import { IdleProp, mascotIdle } from "./MascotIdle";

const returnSpeed = 0.5;
const flightMs = 1000;
const returnMs = flightMs + 200;
const freeFallMs = 360;
const brakingMs = 160;
const blue = "#6BAAEC";
const ice = "#CDE8FF";

function Parachute(p: { fur: string }) {
  return (
    <Canvas testID="mascot-parachute" class="absolute -left-[15px] -top-[31px] w-[54px] h-[60px]" draw={(ctx) => {
      ctx.fillStyle = blue;
      ctx.beginPath();
      ctx.moveTo(1, 19);
      ctx.bezierCurveTo(3, -5, 51, -5, 53, 19);
      for (let panel = 1; panel <= 5; panel++) {
        const edge = 53 - panel * 10.4;
        ctx.quadraticCurveTo(edge + 5.2, 16.5, edge, 19);
      }
      ctx.fill();
      ctx.lineCap = "round";
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(27, 0);
        ctx.scale(side, 1);
        ctx.fillStyle = ice;
        ctx.beginPath();
        ctx.moveTo(0, 1);
        ctx.bezierCurveTo(9, 1, 15, 9, 15.6, 19);
        ctx.quadraticCurveTo(10.4, 16.5, 5.2, 19);
        ctx.bezierCurveTo(5, 9, 3, 2, 0, 1);
        ctx.fill();
        ctx.strokeStyle = tones().muted;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(25.5, 19);
        ctx.lineTo(16, 48);
        ctx.lineTo(5.2, 19);
        ctx.stroke();
        ctx.strokeStyle = p.fur;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(8, 55);
        ctx.quadraticCurveTo(16, 56, 16, 48);
        ctx.stroke();
        ctx.fillStyle = p.fur;
        ctx.beginPath();
        ctx.arc(16, 48, 2.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }} />
  );
}

function Rocket() {
  return (
    <Canvas testID="mascot-rocket" class="w-8 h-9" draw={(ctx) => {
      ctx.fillStyle = "#FFB36B";
      ctx.beginPath();
      ctx.moveTo(16, 35);
      ctx.bezierCurveTo(2, 17, 30, 17, 16, 35);
      ctx.fill();
      ctx.fillStyle = blue;
      ctx.beginPath();
      ctx.moveTo(5, 26);
      ctx.quadraticCurveTo(5, 16, 16, 13);
      ctx.quadraticCurveTo(27, 16, 27, 26);
      ctx.quadraticCurveTo(16, 20, 5, 26);
      ctx.fill();
      ctx.fillStyle = ice;
      ctx.beginPath();
      ctx.moveTo(16, 1);
      ctx.quadraticCurveTo(6, 9, 11, 22);
      ctx.lineTo(21, 22);
      ctx.quadraticCurveTo(26, 9, 16, 1);
      ctx.fill();
      ctx.fillStyle = "#357DBB";
      ctx.beginPath();
      ctx.arc(16, 13, 3, 0, Math.PI * 2);
      ctx.fill();
    }} />
  );
}

function FlyingRabbit(p: { elapsed: AnimatedValue; color: string; rocketAngle?: number; turn?: AnimatedNode }) {
  const fallingEar = (delay: number, rotation: number, recoil: number) => p.elapsed.interpolate({
    inputRange: [0, freeFallMs + delay, freeFallMs + brakingMs + delay, 670 + delay, 805, flightMs, flightMs + 90, returnMs],
    outputRange: [0, -rotation, -rotation * 0.4, -rotation * 0.72, -18, -12, recoil, 0],
    easing: Easing.inOut(Easing.sin),
  });
  const risingEar = (delay: number, sweep: number) => p.elapsed.interpolate({
    inputRange: [0, 45 + delay, 320 + delay, 390 + delay, 460 + delay, 710 + delay, 845 + delay, flightMs, flightMs + 90, returnMs],
    outputRange: [0, 0, sweep, sweep - 7, sweep - 3, p.turn ? 8 : -13, 4, -7, 8, 0],
    easing: Easing.inOut(Easing.sin),
  });
  const climbing = p.rocketAngle !== undefined;
  const rise = Math.cos((p.rocketAngle ?? 0) * Math.PI / 180);
  const longSweep = p.turn ? -120 - 23 * rise : 18 + 27 * rise;
  const shortSweep = p.turn ? -169 - 32 * rise : 45 + 38 * rise;
  const longEar = climbing ? risingEar(0, longSweep) : fallingEar(0, 42, 5);
  const shortEar = climbing ? risingEar(40, shortSweep) : fallingEar(35, 34, 11);
  const shift = p.turn?.mul(-12) ?? 0;
  const split = "27px 26px, 29px 24px, 35px 20px, 42px 17px";
  return (
    <>
      <Image testID="mascot-long-ear" src={mascot} class="absolute inset-0" style={{
        tintColor: p.color, transformOrigin: p.turn ? "23px 27px" : "22px 26px", rotate: longEar,
        clipPath: "polygon(18px 23px, 20px 25.75px, 23px 26.5px, 26px 26px, " + split + ", 42px 8px, 17px 8px)",
      }} />
      <Image testID="mascot-short-ear" src={mascot} class="absolute inset-0" style={{
        tintColor: p.color, transformOrigin: "28px 28px", rotate: shortEar, translate: [shift, 0],
        clipPath: "polygon(26px 28px, " + split + ", 42px 28px, 31px 29.5px)",
      }} />
      <Image src={mascot} class="absolute inset-0" style={{
        tintColor: p.color,
        clipPath: "polygon(0 25px, 21px 24.5px, 27px 26px, 30px 27px, 33px 31px, 34px 42px, 0 42px)",
      }} />
    </>
  );
}

export function ComposerMascot(p: { idle: boolean }) {
  const focus = returnToComposer();
  const pan = { x: new AnimatedValue(0), y: new AnimatedValue(0) };
  const elapsed = new AnimatedValue(0);
  const state = signal<"rest" | "drag" | "glide" | "rocket" | "hop">("rest");
  const angle = signal(0);
  const fur = () => mixHex(tones().ink, themePalette().canvas, 0.18);
  const turningRight = () => state() === "rocket" && angle() > 18;
  const turn = elapsed.interpolate({
    inputRange: [45, 315, 490, 730],
    outputRange: [0, 1, 1, 0],
    easing: Easing.inOut(Easing.sin),
  });
  const glance = turn.mul(7);
  const deploy = elapsed.interpolate({ inputRange: [0, 180, flightMs - 260, flightMs], outputRange: [0, 1, 1, 0] });
  const canopy = elapsed.interpolate({
    inputRange: [freeFallMs - 60, freeFallMs + 120, flightMs - 140, flightMs],
    outputRange: [0, 1, 1, 0],
    easing: Easing.inOut(Easing.sin),
  });
  const sway = elapsed.interpolate({
    inputRange: [freeFallMs, 565, 815, flightMs],
    outputRange: [0, -8, 5, 0],
    easing: Easing.inOut(Easing.sin),
  });
  const smile = elapsed.interpolate({ inputRange: [freeFallMs, 450, 845, 930], outputRange: [0, 1, 1, 0] });
  const open = smile.mul(-1).add(1);
  const stretch = elapsed.interpolate({
    inputRange: [0, freeFallMs, freeFallMs + brakingMs, 670],
    outputRange: [1, 1.12, 0.94, 1],
  });
  const squash = elapsed.interpolate({
    inputRange: [0, flightMs - 120, flightMs, flightMs + 75, returnMs],
    outputRange: [1, 1, 1.04, 0.86, 1],
  });
  const falling = squash.mul(stretch);
  const idle = mascotIdle(() => p.idle && !reduceMotion() && state() === "rest");
  function reset() {
    pan.x.set(0);
    pan.y.set(0);
    elapsed.set(0);
  }
  cleanup(reset);
  function release(e: PanEvent) {
    if (!e.cancelled) focus();
    const x = e.value?.x ?? e.translation.x;
    const y = e.value?.y ?? e.translation.y;
    const distance = Math.hypot(x, y);
    if (e.cancelled || reduceMotion() || distance < 2) {
      reset();
      state.set("rest");
      return;
    }
    const glide = y < -36;
    const lift = Math.min(38, distance * 0.32);
    angle.set(Math.atan2(-x, Math.max(0, y)) * 180 / Math.PI);
    state.set(glide ? "glide" : distance <= 36 ? "hop" : "rocket");
    const travel = { duration: flightMs / returnSpeed, easing: Easing.inOut(Easing.sin) };
    void pan.x.timing(0, travel);
    if (glide) {
      void pan.y.keyframes([
        { value: y, easing: Easing.quad },
        { offset: freeFallMs / flightMs, value: y * 0.46, easing: Easing.out(Easing.quad) },
        { offset: (freeFallMs + brakingMs) / flightMs, value: y * 0.22, easing: Easing.sin },
        0,
      ], { duration: travel.duration });
    } else {
      void pan.y.keyframes([
        y,
        { offset: y > 0 ? 0.68 : 0.46, value: Math.min(0, y) - lift, easing: Easing.quad },
        0,
      ], travel);
    }
    void elapsed.timing(returnMs, { duration: returnMs / returnSpeed, easing: "linear" }).then(({ finished }) => {
      if (finished) state.set("rest");
    });
  }
  return (
    <View
      testID="composer-mascot"
      accessibilityElementsHidden
      focusable={false}
      onPress={() => focus()}
      class="absolute right-6 -top-8 w-8 h-[31px]"
      style={{
        translate: [pan.x, pan.y], zIndex: 2, cursor: state() === "drag" ? "grabbing" : "grab",
        transformOrigin: "12px -12px", rotate: state() === "glide" ? sway : 0,
      }}
      pan={pan}
      onPanStart={() => {
        elapsed.set(0);
        state.set("drag");
      }}
      onPanEnd={release}
    >
      <If when={state() === "glide"}>
        <View class="absolute inset-0 pointer-events-none" style={{ opacity: canopy, transformOrigin: "12px 22px", transform: [{ scale: canopy }] }}>
          <Parachute fur={fur()} />
        </View>
      </If>
      <If when={state() === "rocket"}>
        <View class="absolute -left-1 top-[19px] pointer-events-none" style={{ opacity: deploy, transform: [{ rotate: angle() }, { scale: deploy }] }}>
          <Rocket />
        </View>
      </If>
      <If when={idle.pose()?.behind && idle.pose()}>
        {(pose) => <IdleProp pose={pose()} fur={fur()} behind />}
      </If>
      <View class="absolute inset-0 pointer-events-none" style={{
        transformOrigin: "12px 31px", translate: [0, idle.pose()?.lift ?? 0], rotate: idle.pose()?.tilt ?? 0,
        transform: [{ scaleY: state() === "glide" ? falling : idle.pose()?.stretch ?? squash }],
      }}>
        <View class="absolute size-[50px]" style={{ left: -9.5, top: -10 }}>
          <If when={state() === "glide" || state() === "rocket"} else={<Image src={mascot} class="absolute inset-0" style={{ tintColor: fur() }} />}>
            <FlyingRabbit elapsed={elapsed} color={fur()} rocketAngle={state() === "rocket" ? angle() : undefined} turn={turningRight() ? turn : undefined} />
          </If>
        </View>
        <View class="absolute left-[3px] top-[18px] w-[11px] h-2" style={{
          opacity: state() === "glide" ? open : 1,
          translate: [turningRight() ? glance : 0, 0],
          transform: [{ scaleY: state() === "glide" ? open : idle.pose()?.eyes ?? idle.eyes }],
        }}>
          <View class="absolute top-px w-[3.5px] h-[7px] rounded-full bg-canvas" style={{ transform: "rotate(11deg)" }} />
          <View class="absolute right-[0.5px] w-1 h-2 rounded-full bg-canvas" style={{ transform: "rotate(22deg)" }} />
        </View>
        <If when={state() === "glide"}>
          <Canvas testID="mascot-smile" class="absolute left-px top-[19px] w-[14px] h-[7px]" style={{ opacity: smile }} draw={(ctx) => {
            ctx.strokeStyle = themePalette().canvas;
            ctx.lineCap = "round";
            ctx.lineWidth = 1.7;
            ctx.beginPath();
            for (const x of [3.5, 10.5]) {
              ctx.moveTo(x - 1.8, 4.5);
              ctx.quadraticCurveTo(x, 1.1, x + 1.8, 4.5);
            }
            ctx.stroke();
          }} />
        </If>
      </View>
      <If when={idle.pose()}>
        {(pose) => <IdleProp pose={pose()} fur={fur()} />}
      </If>
    </View>
  );
}
