import { expect, open, test } from "nsh/test";

const realNow = performance.now.bind(performance);

export function searchSuite(samples: number, counts: number[]) {
  for (const count of counts) {
    test("merge paged search results for " + count + " sessions", async () => {
      const settings = { model: "saved", effort: "high", mode: "confirm" };
      const sessions = Array.from({ length: count }, (_, i) => ({
        id: "s" + i, projectId: "p", identity: "1:2", title: "session " + i, updated: 1,
        draft: { id: "d" + i, revision: 2, text: i % 10 ? "" : "draft " + i, files: [], settings },
        needsReview: false, activeBindingId: "b" + i, turns: [],
        bindings: [{ id: "b" + i, harness: "codex", command: "codex", threadId: "t" + i, confirmedModel: "saved" }],
      }));
      const history = JSON.stringify({
        snapshot: {
          revision: 1, current: "s0", projects: [{ id: "p", name: "Test", path: "/perf", identity: "1:2" }],
          preferences: { left: true, right: false, leftWidth: 282, rightWidth: 370, command: "codex", favorites: [] },
          sessions,
        },
        receipts: [],
        deferred: sessions.slice(1).map(({ id }) => ({ id, before: 1, status: "completed", key: "k" + id })),
      });
      const requests: string[] = [];
      const app = await open("../../App.tsx", {
        platform: "macos", width: 1060, height: 720, clock: {},
        modules: { "kavo-native": {
          "LocalStore.load": () => history,
          "LocalStore.select": () => {},
          "LocalStore.saveChanges": () => {},
          "Projects.validate": () => {},
          "CodexModels.cached": () => "",
          "CodexModels.source": () => "codex",
          "CodexModels.list": () => JSON.stringify([
            { id: "saved", name: "saved", efforts: [{ id: "high", description: "Thorough" }], defaultEffort: "high" },
          ]),
          "LocalStore.searchHistory": (term: string, raw: string) => {
            const ranges: [string, number, number][] = JSON.parse(raw);
            requests.push(...ranges.map(([id]) => id));
            const id = ranges[0][0];
            return JSON.stringify([[id, 0, "b" + id.slice(1), false, [["user", term + " " + id, ""]]]]);
          },
        } },
      });
      await app.waitFor("message");
      await app.clock!.pause();
      await app.keyboard.press("mod+k");
      for (let i = 0; i < samples; i++) {
        if (i) await app.clear("session-search");
        const text = "sample" + i;
        requests.length = 0;
        const start = realNow();
        await app.paste("session-search", { text });
        console.log("KAVO_PERF query" + count + " " + (realNow() - start));
        expect(app.value("session-search")).toBe(text);
        expect(requests.length).toBe(0);
        const scan = realNow();
        await app.clock!.fastForward(160);
        console.log("KAVO_PERF older" + count + " " + (realNow() - scan));
        expect(requests.length).toBe(count - 1);
        expect(requests.every((id, n) => id === sessions[n + 1].id)).toBe(true);
        expect(app.texts().join("")).toContain(text + " s1");
      }
    }, 120000);
  }
}
