import { effect, mount, signal, Text } from "nsh";
import { Window } from "nsh/desktop";
import { createDaily } from "../../components/workspace/daily";
import { cliPermissions, type Harness } from "../../components/workspace/contracts";

const peers: Record<Harness, string> = {
  codex: "app-server.sh", opencode: "acp.py", claude: "claude.py",
  glm: "agents.py", kimi: "agents.py", antigravity: "agents.py", grok: "agents.py", pi: "agents.py",
};

export function adapters(root: string, harness: Harness) {
  mount(() => Probe(root, harness));
}

function Probe(root: string, harness: Harness) {
  const app = createDaily({ isolated: true });
  const state = signal("running");
  let active = false, stopping = false, connected = 0, first = 0, stop = 0;
  effect(() => {
    const c = app.chat();
    const connection = c?.codex.connection()?.state;
    const message = c?.messages().at(-1);
    if (!active || !c) return;
    if (!connected && connection === "connected") connected = performance.now();
    if (!first && message?.kind === "reply" && message.text) {
      first = performance.now();
      if (stopping) {
        stop = performance.now();
        app.cancel(c);
      }
    }
  });

  async function measure() {
    await app.initialized;
    app.setCommand(root + peers[harness], harness);
    const opening = performance.now();
    if (!await app.standalone()) throw new Error(app.error());
    console.log("KAVO_TIME create " + (performance.now() - opening));
    const c = app.chat()!;
    await app.loadProvider(c, harness);
    const effort = app.providerModels(c, harness).options().find(o => o.id === "local/basic")?.defaultEffort ?? "";
    if (!app.apply(c, "local/basic", effort, harness)) throw new Error("setup " + c.modelError());
    c.codex.mode.set(cliPermissions(harness) ? "fullAccess" : harness === "opencode" ? "confirm" : "readOnly");
    if (!await app.flush()) throw new Error(app.unsaved());
    let thread = "";
    for (let i = 0; i < 24; i++) {
      stopping = i >= 14;
      const stage = stopping ? "cancel" : i ? "next" : "new";
      const text = harness === "codex" || harness === "opencode" ? "kavo-perf-" + stage
        : stopping && harness === "claude" ? "kavo-perf-interrupt" : stage;
      c.draft.set(text);
      first = connected = stop = 0;
      active = true;
      const start = performance.now();
      await app.send(c);
      const end = performance.now();
      active = false;
      const turn = c.log.turns.at(-1);
      const reply = turn?.items.find(m => m.kind === "reply");
      const expected = harness === "codex" || harness === "opencode" ? text :
        (harness === "claude" ? "Claude" : harness) + (i ? " resumed" : " first") +
        (harness === "claude" ? "" : " " + text);
      const id = c.codex.threadId();
      if (c.error() || app.unsaved() || !id || c.log.bindings.length !== 1 || (thread && thread !== id) ||
        c.log.turns.length !== i + 1 || !(start <= connected && connected <= first && first <= end) ||
        (stopping ? !stop || turn?.status !== "interrupted" : turn?.status !== "completed" ||
          reply?.kind !== "reply" || !reply.text.startsWith(expected) || reply.text.includes("private")))
        throw new Error([i, c.error(), app.unsaved(), turn?.status, id, c.log.bindings.length, c.log.turns.length, start, connected, first, end, JSON.stringify(turn?.items).slice(-450), reply?.text, expected].join(" "));
      thread = id;
      console.log("KAVO_ADAPTER " + [harness, stage, connected-start, first-start, end-start, stop ? end-stop : 0].join(" "));
    }
    state.set("done");
  }
  void measure().catch(e => {
    console.log("KAVO_FAIL " + harness + " " + String(e));
    state.set("failed");
  });
  return <Window id="main" title="Adapters">{() => <Text>{state()}</Text>}</Window>;
}
