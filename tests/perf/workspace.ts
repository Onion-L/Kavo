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

const realNow = performance.now.bind(performance);

function boot(
  data: string,
  save: (raw: string) => void = () => {},
  select: (id: string, revision: number) => void = () => {},
  saveDraft: (session: string, id: string, revision: number, draftRevision: number, text: string) => void = () => {},
) {
  return open("../../App.tsx", {
    platform: "macos", width: 1512, height: 949, locale: "zh-CN", colorScheme: "dark",
    clock: { time: 1_800_000_000_000 },
    modules: {
      "kavo-native": {
        "LocalStore.load": () => data,
        "LocalStore.save": save,
        "LocalStore.saveDraft": saveDraft,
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

export function suite(samples: number) {
  for (let i = 0; i < samples; i++) {
    test("perf workspace " + i, async () => {
      const fresh = await measure("empty", () => boot(empty));
      expect(fresh.shows("message")).toBe(true);
      let saved = "";
      let selected = "";
      let received = 0;
      let edit: unknown[] = [];
      const app = await measure("restore", () => boot(history, (raw) => {
        received = realNow();
        saved = raw;
      }, (id, revision) => { selected = id + "/" + revision; }, (...args) => {
        received = realNow();
        edit = args;
      }));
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
      saved = "";
      const start = realNow();
      await app.clock!.fastForward(120);
      console.log("KAVO_PERF flush " + (received - start));
      expect(saved).toBe("");
      expect(edit).toEqual(["s100", "d100", 3, 201, "a"]);
    });
  }
}

export function streamSuite(samples: number) {
  test("rich incremental transcript updates", async () => {
    const app = await open("../../tests/perf/Stream.tsx", { platform: "macos", width: 1000, height: 800, clock: {} });
    for (const id of ["prose", "code", "long"]) {
      for (let n = 0; n < samples; n++) {
        await measure(id, () => app.press(id));
        expect(app.layout("message-1")!.height).toBeGreaterThan(0);
      }
    }
  }, 90000);
  for (let i = 0; i < samples; i++) {
    test("long tool output " + i, async () => {
      const app = await open("../../tests/ToolFlow.tsx", { platform: "macos", width: 680, height: 560, clock: {} });
      await app.press("allow");
      await app.press("tool-edit");
      await measure("tool", () => app.press("long"));
      expect(app.shows("输出已截断")).toBe(true);
    });
  }
}
