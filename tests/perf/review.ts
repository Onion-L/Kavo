import { expect, open, test } from "nsh/test";

const realNow = performance.now.bind(performance);

export function reviewSuite(samples: number, counts: number[]) {
  for (const count of counts) {
    test("review navigation across " + count + " files", async () => {
      const names = Array.from({ length: count }, (_, i) => "file" + i + ".txt");
      const patches = names.map((name, i) => "diff --git a/" + name + " b/" + name +
        "\n--- a/" + name + "\n+++ b/" + name + "\n@@ -1,16 +1,16 @@\n-rem" + i + "\n+add" + i + "\n" + " other\n".repeat(15));
      const app = await open("../../App.tsx", {
        platform: "macos", width: 1560, height: 680, reducedMotion: true, storage: {},
        modules: { "kavo-native": {
          "LocalStore.load": () => JSON.stringify({ snapshot: null, receipts: [] }),
          "LocalStore.save": () => {},
          "LocalStore.select": () => {},
          "Projects.standalone": () => ({ path: "/isolated", identity: "solo:3:1" }),
          "CodexModels.cached": () => "",
          "CodexModels.list": () => "[]",
          "Projects.changes": () => ({ branch: "main", files: names.map((x) => " M " + x), work: patches, originals: [], index: [] }),
          "Projects.patch": (_path: string, _identity: string, file: string) => patches[names.indexOf(file)],
        } },
      });
      await app.waitFor("message");
      await app.press("Add project");
      await app.waitFor("aa");
      await app.paste("folder-search", { text: "~/.kavo-diff" });
      await app.press("add-folder");
      await app.waitFor("folder-search", { state: "gone" });
      await app.press("Toggle right sidebar");
      await app.press("Changes");
      await app.waitFor("diff-header-change-" + names[0]);
      expect(app.accessibility("上一个文件")?.disabled).toBe(true);
      const last = names[count - 1];
      await app.press("打开文件标签页");
      await app.waitFor("review-target-filter");
      await app.paste("review-target-filter", { text: last });
      await app.waitFor("open-tab-change-" + last);
      await app.press("open-tab-change-" + last);
      await app.waitFor("Back");
      await app.press("全部变更");
      await app.waitFor("diff-header-change-" + last);
      await app.waitUntil(() => app.accessibility("下一个文件")?.disabled === true);
      for (let i = 0; i < samples; i++) {
        const previous = i % 2 === 0;
        const start = realNow();
        await app.press(previous ? "上一个文件" : "下一个文件");
        await app.waitUntil(() => app.accessibility("下一个文件")?.disabled === !previous);
        console.log("KAVO_PERF nav" + count + " " + (realNow() - start));
        await app.press("复制补丁");
        const index = count - (previous ? 2 : 1);
        await app.waitUntil(() => !!app.clipboard()?.includes("+add" + index + "\n"));
      }
    }, 120000);
  }
}
