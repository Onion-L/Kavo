import { isolatedStore } from "../isolatedStore";
import { mount, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { Settings } from "../../components/workspace/contracts";
import { createDaily } from "../../components/workspace/daily";

function Rename(p: { count: number; store: ReturnType<typeof isolatedStore> }) {
  const saved = signal("");
  let n = 0;
  const app = createDaily({ isolated: true, saveChanges: async (patch) => {
    await p.store.saveChanges(patch);
    saved.set("saved-" + n);
  } });
  async function verify() {
    const { snapshot } = await p.store.load();
    const ok = snapshot?.current === "s0" && snapshot.sessions.length === p.count &&
      snapshot.sessions.every((s, i) => s.id === "s" + i && s.title === (i === p.count - 1 ? "title-" + n : "chat-" + i));
    saved.set(ok ? "verified" : "mismatch");
  }
  return <View>
    <Text>{app.unsaved() || app.error() || (app.ready() ? "ready" : "loading")}</Text>
    <Text>{saved()}</Text>
    <Button onPress={() => app.rename(app.sessions().at(-1)!, "title-" + ++n)}><Text>rename</Text></Button>
    <Button onPress={verify}><Text>verify</Text></Button>
  </View>;
}

function AutosaveDisk() {
  const store = isolatedStore();
  const size = signal(0);
  async function setup(count: number) {
    const settings: Settings = { model: "local", effort: "", mode: "readOnly" };
    const sessions = Array.from({ length: count }, (_, i) => ({
      id: "s" + i, projectId: "p", identity: "1:2", title: "chat-" + i, updated: 1,
      draft: { id: "d" + i, revision: 0, text: "", files: [], settings },
      needsReview: false, activeBindingId: null, bindings: [], turns: [],
    }));
    await store.seed({
      revision: 1, current: "s0", projects: [{ id: "p", name: "Test", path: "/perf", identity: "1:2" }],
      preferences: { left: true, right: false, leftWidth: 254, rightWidth: 344, command: "codex", favorites: [] },
      sessions,
    });
    size.set(count);
  }
  return <View>
    {size() ? <Rename count={size()} store={store} /> : [1, 200, 5000, 10000].map((n) =>
      <Button onPress={() => setup(n)}><Text>{"setup-" + n}</Text></Button>)}
  </View>;
}

mount(AutosaveDisk);
