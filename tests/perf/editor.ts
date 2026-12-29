import { expect, open, test } from "nsh/test";

export function editor() {
  test("macOS: same text, empty drafts, undo/redo, selection and composition", async () => {
    const app = await open("../../App.tsx", { platform: "macos" });
    await app.waitFor("message-199");
    async function select(id: "s1" | "s2", settle = true) {
      await app.press("session-" + id);
      await app.waitFor("message-199", { state: id === "s1" ? "shown" : "gone" });
      if (settle) await app.wait(100);
    }
    const value = () => app.value("message");
    const key = (shortcut: string) => app.keyboard.press(shortcut);

    for (let i = 0; i < 4; i++) {
      await select("s2", false);
      await select("s1", false);
    }
    expect(app.count("message")).toBe(1);
    expect(app.count("model-picker")).toBe(1);
    await key("k");
    expect(value()).toBe("k");
    await key("mod+z");
    expect(value()).toBe("");
    await select("s2");
    await key("mod+shift+z");
    expect(value()).toBe("");
    await select("s1");
    await key("mod+shift+z");
    expect(value()).toBe("");

    await app.type("message", "x");
    await key("mod+z");
    expect(value()).toBe("");
    await key("mod+shift+z");
    expect(value()).toBe("x");

    await select("s2");
    expect(value()).toBe("");
    await app.type("message", "x");
    await select("s1");
    expect(value()).toBe("x");
    await key("mod+z");
    expect(value()).toBe("x");
    await key("mod+shift+z");
    expect(value()).toBe("x");

    await select("s2");
    await select("s1");
    await key("mod+a");
    await select("s2");
    await select("s1");
    await key("k");
    expect(value()).toBe("xk");
    await app.clear("message");
    await select("s2");
    await app.clear("message");
    await select("s1");
    await key("mod+z");
    expect(value()).toBe("");
    await app.type("message", "q");
    await key("mod+z");
    expect(value()).toBe("");
    await select("s2");
    await key("mod+shift+z");
    expect(value()).toBe("");

    await app.type("message", "b");
    await select("s1");
    await app.type("message", "x");
    await app.compose("message", "zhong");
    await select("s2");
    expect(value()).toBe("b");
    await key("a");
    expect(value()).toBe("ba");
    await key("mod+a");
    await select("s1");
    expect(value()).toBe("xzhong");
    await key("k");
    expect(value()).toBe("xzhongk");
    await select("s2");
    expect(value()).toBe("ba");
  });
}
