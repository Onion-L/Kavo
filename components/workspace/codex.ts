import { CodexSession } from "kavo-native";
import { signal } from "nsh";
import type { Message, Session } from "./preview";

// One client per conversation. Callback closures always reference the sending
// session, even when the user switches projects while a turn is streaming.
export function createCodexChat() {
  let client: CodexSession | undefined;
  const status = signal("");
  const model = signal("");
  const threadId = signal("");
  const turnId = signal("");

  async function send(target: Session, cwd: string, text: string, command: string) {
    if (status()) return;
    const items = new Map<string, number>();
    const append = (message: Message) => target.messages.update((list) => [...list, message]);
    status.set("Connecting…");
    turnId.set("");
    try {
      client ??= new CodexSession(cwd, command);
      const result = await client.sendMessage(text, (event) => {
        if (event.kind === "connected") {
          threadId.set(event.id);
          model.set(event.text);
        } else if (event.kind === "started") {
          turnId.set(event.id);
          if (status() !== "Stopping…") status.set("Working…");
        } else if (event.kind === "delta" || event.kind === "message") {
          // The final item contains the whole message, including any deltas.
          const index = items.get(event.id) ?? target.messages().length;
          items.set(event.id, index);
          target.messages.update((list) => {
            const next = list.slice();
            const previous = next[index]?.text ?? "";
            next[index] = {
              kind: "reply",
              text: event.kind === "delta" ? previous + event.text : event.text,
            };
            return next;
          });
        }
      });
      if (result === "interrupted") append({ kind: "status", text: "Stopped" });
      else if (!items.size)
        append({ kind: "status", text: "Codex finished without a text reply." });
    } catch (error) {
      append({ kind: "error", text: error instanceof Error ? error.message : String(error) });
    } finally {
      if (!threadId()) disconnect();
      status.set("");
    }
  }
  function cancel() {
    if (!client || !status() || status() === "Stopping…") return;
    status.set("Stopping…");
    client.cancel();
  }
  function disconnect() {
    client?.disconnect();
    client = undefined;
  }
  return { status, model, threadId, turnId, send, cancel, disconnect };
}
