import { mount, signal, Text, untracked, View } from "nsh";
import { Window } from "nsh/desktop";
import { Composer } from "../components/workspace/Composer";
import { createPreview } from "../components/workspace/preview";

function ApprovalFlow() {
  const app = createPreview();
  const chat = untracked(() => app.newChat("Kavo"));
  const decisions = signal<string[]>([]);
  chat.title.set("Check");
  chat.codex.mode.set("confirm");
  chat.codex.status.set("working");
  chat.codex.cancel = () => {
    chat.codex.status.set("stopping");
    chat.codex.approvals.set([]);
  };
  chat.codex.approvals.set(
    ["first", "second"].map((id) => ({
      id,
      itemId: id,
      title: "Run this command?",
      target: id,
      reason: "",
      cwd: "/",
      choices: ["allow", "deny"],
    })),
  );
  // Hold the reply in flight so duplicate input and the next request can be tested independently.
  chat.codex.answer = (id, choice) => {
    decisions.update((list) => [...list, id + ":" + choice]);
    chat.codex.answering.set(id);
    setTimeout(() => {
      chat.codex.approvals.update((queue) => queue.slice(1));
      chat.codex.answering.set("");
    }, 500);
  };
  return (
    <View class="flex-1">
      <Text>{decisions().join(",") || "No decisions"}</Text>
      <Composer app={app} />
    </View>
  );
}

mount(() => (
  <Window id="main" title="Approval test" defaultSize={{ width: 800, height: 600 }}>
    {ApprovalFlow}
  </Window>
));
