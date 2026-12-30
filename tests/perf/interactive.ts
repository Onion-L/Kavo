import { expect, open, test } from "nsh/test";

export function interactive() {
  test("native interactive timing", async () => {
    const opened = performance.now();
    const app = await open("../../App.tsx", { platform: "macos" });
    await app.waitFor("message-199");
    await app.waitFor("message");
    console.log("KAVO_TIME launch " + (performance.now() - opened));
    console.log("KAVO_PHASE rest " + Date.now());
    await app.wait(15000);
    console.log("KAVO_PHASE actions " + Date.now());
    for (let i = 0; i < 13; i++) {
      const start = performance.now();
      await app.type("message", "x");
      expect(app.value("message")).toBe("x");
      console.log("KAVO_TIME key " + (performance.now() - start));
      await app.clear("message");
      const search = performance.now();
      await app.keyboard.press("mod+k");
      await app.waitFor("session-search");
      console.log("KAVO_TIME palette " + (performance.now() - search));
      await app.keyboard.press("escape");
      await app.waitFor("session-search", { state: "gone" });
    }
    console.log("KAVO_PHASE finish " + Date.now());
  }, 90000);
}
