import { platform, signal, type ViewRef } from "nsh";

// The inset panels start 8pt below the window edge. Center all three rows at y=30.
export const titleBarHeight = 60;
const panelRowHeight = titleBarHeight - 2 * 8;

export function panelHeader(height = panelRowHeight) {
  return { height, paddingBottom: platform.os === "macos" ? height - panelRowHeight : 0 };
}

export type ChatWidth = "comfortable" | "wide" | "full";

export function conversationColumn(height = 900, chatWidth: ChatWidth | string = "comfortable") {
  const inset = height < 680 ? 16 : 31;
  if (chatWidth === "full") return { maxWidth: "100%" as const, paddingHorizontal: inset };
  return { maxWidth: (chatWidth === "wide" ? 960 : 736) + inset * 2, paddingHorizontal: inset };
}

/** The room between the conversation's edge and the start of its messages. */
export function conversationGutter(width: number, height = 900, chatWidth: ChatWidth | string = "comfortable") {
  const { maxWidth, paddingHorizontal } = conversationColumn(height, chatWidth);
  return paddingHorizontal + (maxWidth === "100%" ? 0 : Math.max(0, (width - maxWidth) / 2));
}

// macOS overlays can use the whole display. Reserve the title controls and
// the gap above the anchor before revealing the first frame.
export function composerMenuRoom(anchor: ViewRef | (() => ViewRef)) {
  const height = signal<number>();
  async function measure() {
    const target = typeof anchor === "function" ? anchor() : anchor;
    const box = await target.measure();
    // Leave 4pt below the bottom of a 28pt toolbar button.
    const top = platform.os === "macos" ? titleBarHeight / 2 + 14 + 4 : 40;
    if (box) height.set(Math.max(112, Math.floor(box.pagePosition.y) - 8 - top));
  }
  return {
    height: () => height() ?? 382,
    ready: () => height() !== undefined,
    pending: () => !height() && { opacity: 0 },
    measure,
  };
}
