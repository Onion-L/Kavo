import { expect, open, test } from "nsh/test";
import type { RecordRow, Settings, Snapshot, Turn } from "../../components/workspace/contracts";

const settings: Settings = { model: "local", effort: "", mode: "readOnly" };
const keyword = "雪松标记";

function session(index: number): RecordRow {
  const id = "s" + index;
  const bindingId = "b" + index;
  const count = index === 100 ? 100 : 10;
  const draft = { id: "d" + index, revision: 2 * count, text: "", files: [], settings };
  return {
    id, projectId: "p", identity: "1:2", title: "会话 " + index, updated: 1, draft,
    needsReview: false, activeBindingId: bindingId,
    bindings: [{
      id: bindingId, harness: "codex", command: "codex", threadId: id, confirmedModel: settings.model,
    }],
    turns: Array.from({ length: count }, (_, i): Turn => {
      const key = id + "-" + i;
      const text = "请检查文件 " + key;
      const reply = "**检查结果**\n\n" + "已读取 `workspace.rs`，文件内容正常。".repeat(4);
      return {
        key, bindingId, turnId: key, request: settings, confirmedModel: settings.model,
        consumed: { ...draft, revision: 2 * i + 1, text }, status: "completed",
        items: [
          { id: key + "/0", nativeId: "", kind: "user", text },
          { id: key + "/1", nativeId: key, kind: "reply", text: reply + (i === 99 ? keyword : "") },
        ],
      };
    }),
  };
}

const snapshot: Snapshot = {
  revision: 1, current: "s0",
  preferences: {
    left: true, right: false, leftWidth: 254, rightWidth: 344, command: "codex", favorites: [],
  },
  projects: [{ id: "p", path: "/perf", name: "示例", identity: "1:2" }],
  sessions: Array.from({ length: 101 }, (_, i) => session(i)),
};
const history = JSON.stringify({ snapshot, receipts: [] });
const empty = JSON.stringify({ snapshot: null, receipts: [] });

// NSH 0.11.1 replaces the driver's performance.now after module evaluation
// with the app's manual clock. Keep the system timer across open and fastForward.
const realNow = performance.now.bind(performance);

function boot(data: string, save: (raw: string) => void = () => {}, select: (id: string, revision: number) => void = () => {}) {
  return open("../../App.tsx", {
    platform: "macos", width: 1512, height: 949, locale: "zh-CN", colorScheme: "dark",
    clock: { time: 1_800_000_000_000 },
    modules: {
      "kavo-native": {
        "LocalStore.load": () => data,
        "LocalStore.save": save,
        "LocalStore.select": select,
        "Projects.standalone": () => ({ path: "/perf/solo", identity: "solo:1:3" }),
        "CodexModels.cached": () => "",
      },
    },
  });
}

async function measure<T>(id: string, action: () => Promise<T>) {
  const start = realNow();
  const result = await action();
  console.log("KAVO_PERF " + id + " " + (realNow() - start));
  return result;
}

// Each test owns fresh engines. Only the test driver reads the real clock.
export function suite(samples: number) {
  for (let i = 0; i < samples; i++) {
    test("perf workspace " + i, async () => {
      const fresh = await measure("empty", () => boot(empty));
      expect(fresh.shows("message")).toBe(true);
      let saved = "";
      let selected = "";
      let received = 0;
      const app = await measure("restore", () => boot(history, (raw) => {
        received = realNow();
        saved = raw;
      }, (id, revision) => { selected = id + "/" + revision; }));
      expect(app.shows("message-19")).toBe(true);
      await measure("search", () => app.keyboard.press("mod+k"));
      expect(app.shows("session-search")).toBe(true);
      await measure("filter", () => app.paste("session-search", { text: keyword }));
      expect(app.value("session-search")).toBe(keyword);
      await measure("switch", () => app.submit("session-search"));
      expect(app.shows("message-199")).toBe(true);
      expect(selected).toBe("s100/2");
      expect(saved).toBe("");
      await measure("scroll", () => app.scroll("transcript", -480));
      expect(app.shows("回到底部")).toBe(true);
      await measure("input", () => app.type("message", "a"));
      expect(app.value("message")).toBe("a");
      // The driver can wait ~100 ms after the mock receives the snapshot.
      saved = "";
      const start = realNow();
      await app.clock!.fastForward(120);
      console.log("KAVO_PERF flush " + (received - start));
      const data: Snapshot = JSON.parse(saved);
      expect(data.current).toBe("s100");
      expect(data.revision).toBe(3);
      expect(data.sessions.length).toBe(101);
      expect(data.sessions.find((s) => s.id === "s100")?.draft.text).toBe("a");
    });
  }
}
