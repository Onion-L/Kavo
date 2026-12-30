import { expect, open, test } from "nsh/test";

export function desktop() {
  test("native workspace", async () => {
    const opened = performance.now();
    const app = await open("../../App.tsx", { platform: "macos" });
    await app.waitFor("message-39");
    console.log("KAVO_TIME ready " + (performance.now() - opened));
    const mark = (name: string) => console.log("KAVO_PHASE " + name + " " + Date.now());

    mark("idle0");
    await app.wait(60_000);
    for (let i = 1; i <= 3; i++) {
      mark("switch" + i);
      for (let n = 0; n < 25; n++) {
        const start = performance.now();
        await app.press("session-s2");
        await app.waitFor("message-39", { state: "gone" });
        if (!app.shows("message-19")) await app.waitFor("message-19");
        const back = performance.now();
        await app.press("session-s1");
        await app.waitFor("message-39");
        const end = performance.now();
        console.log("KAVO_TIME click " + (back - start));
        console.log("KAVO_TIME click " + (end - back));
      }
      mark("idle" + i);
      await app.wait(60_000);
    }
    mark("ready");
    for (let i = 1; i <= 3; i++) {
      if (app.shows("回到底部")) await app.press("回到底部");
      await app.waitFor("回到底部", { state: "gone" });
      await app.wait(2000);
      mark("scroll" + i);
      const start = performance.now();
      let steps = 0;
      while (performance.now() - start < 30_000) {
        await app.scroll("transcript", steps % 16 < 8 ? -480 : 480);
        if (!steps) expect(app.shows("回到底部")).toBe(true);
        steps++;
      }
      mark("stop" + i);
      console.log("KAVO_STEPS " + steps);
    }
  }, 900_000);
}
