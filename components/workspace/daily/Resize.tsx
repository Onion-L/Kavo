import { AnimatedValue, cleanup, View, type Signal } from "nsh";

export const minConversationWidth = 474;

export function Resize(p: {
  value: Signal<number>;
  preview?: Signal<number | undefined>;
  size?: number;
  min: number;
  max: number;
  edge: "top" | "left" | "right";
}) {
  const delta = new AnimatedValue(0);
  const vertical = p.edge === "top";
  let original = 0,
    origin = 0,
    frame = 0,
    drag = 0;
  function width(distance: number) {
    const next = origin + (p.edge === "right" ? distance : -distance);
    return Math.max(p.min, Math.min(p.max, Math.round(next)));
  }
  // The pan value lives on the UI thread. Sample only during a drag and ignore late reads.
  function start() {
    cancelAnimationFrame(frame);
    original = p.value();
    origin = p.size ?? Math.min(original, p.max);
    const token = ++drag;
    async function tick() {
      const value = await delta.getValue();
      if (drag !== token) return;
      const target = p.preview ?? p.value;
      const next = width(value);
      if (target() !== next) target.set(next);
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
  }
  function end() {
    drag++;
    cancelAnimationFrame(frame);
    p.preview?.set(undefined);
    delta.set(0);
  }
  cleanup(end);
  return (
    <View
      testID={"resize-" + p.edge}
      hitSlop={3}
      class={
        "absolute " +
        (vertical
          ? "h-1 left-0 right-0 top-0"
          : "w-1 top-0 bottom-0 " + (p.edge === "left" ? "left-0" : "right-0"))
      }
      style={{ cursor: vertical ? "row-resize" : "col-resize" }}
      pan={vertical ? { y: delta } : { x: delta }}
      onPanStart={start}
      onPanEnd={(e) => {
        if (!e.cancelled) p.value.set(width(vertical ? e.translation.y : e.translation.x));
        else if (!p.preview) p.value.set(original);
        end();
      }}
    />
  );
}
