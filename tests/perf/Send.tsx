import { effect, mount, signal, Text } from "nsh";
import { Window } from "nsh/desktop";
import { createDaily } from "../../components/workspace/daily";
import type { Harness } from "../../components/workspace/contracts";

export function bench(root: string, harness: Harness) {
  mount(() => Send(root, harness));
}

function Send(root: string, harness: Harness) {
  const app = createDaily({ isolated: true });
  const state = signal("running");
  let entered = 0, started = 0, first = 0, returned = 0;
  effect(() => {
    const c = app.chat();
    const id = c?.codex.turnId();
    const last = c?.messages().at(-1);
    if (entered && id && !started) started = performance.now();
    if (entered && !first && last?.kind === "reply" && last.text) first = performance.now();
  });

  async function measure() {
    await app.initialized;
    app.setCommand(root + (harness === "codex" ? "app-server.sh" : "acp.py"), harness);
    if (!(await app.standalone())) throw new Error(app.error());
    const c = app.chat()!;
    await app.loadProvider(c, harness);
    if (!app.apply(c, "local/basic", "", harness) || !(await app.flush()))
      throw new Error("model setup " + c.modelError());

    // Keep model discovery out of the sample. Both saves and the actual adapter run.
    const send = c.codex.send;
    c.codex.send = async (...args) => {
      entered = performance.now();
      const result = await send(...args);
      returned = performance.now();
      return result;
    };
    const stages = ["new", ...Array<string>(23).fill("next"), "first", "end", "first", "end", "first", "end"];
    for (const stage of stages) {
      const text = "kavo-perf-" + stage;
      c.draft.set(text);
      first = started = entered = returned = 0;
      const start = performance.now();
      await app.send(c);
      const done = performance.now();
      const turn = c.log.turns.at(-1);
      const reply = turn?.items.at(-1);
      if (turn?.status !== "completed" || reply?.kind !== "reply" || reply.text !== text ||
          app.unsaved() || c.error() || !(start < entered && entered <= started && started <= first &&
          first <= returned && returned < done))
        throw new Error("incomplete " + stage + " " + c.error() + " " + app.unsaved());
      const durations = [entered - start, started - entered, first - started, returned - first, done - returned];
      console.log("KAVO_SEND " + stage + " " + durations.join(" "));
    }
    state.set("done");
  }
  void measure().catch((error) => {
    console.log("KAVO_FAIL " + String(error));
    state.set("failed");
  });
  return <Window id="main" title="Perf">{() => <Text>{state()}</Text>}</Window>;
}
