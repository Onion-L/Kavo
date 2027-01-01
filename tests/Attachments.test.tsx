import { configureProviderFixtures } from "./providerFixtures";
import { expect, open, test } from "nsh/test";

const project = decodeURIComponent(new URL(".", import.meta.url).pathname.slice(0, -1));
const png = project + "/pixel.png";
const window = { platform: "macos" as const, width: 1120, height: 740 };

async function editor(source: "codex" | "opencode" | "claude", model: string) {
  const app = await open("../App.tsx", window);
  await app.waitFor("Settings");
  await app.press("Settings");
  await configureProviderFixtures(app, source === "claude" ? ["codex", "opencode", "claude"] : ["codex", "opencode"]);
  await app.hover("project-no-project");
  await app.press("new-standalone");
  await app.waitUntil(() => app.accessibility("Add project")?.disabled === false);
  await app.waitFor("message");
  await app.keyboard.press("alt+m");
  await app.waitFor(source + "-filter");
  await app.press(source + "-filter");
  await app.waitFor("model-" + model);
  await app.press("model-" + model);
  await app.keyboard.press("escape");
  return app;
}

test("daily attachments: paste, preview, remove and persist only the original draft", async () => {
  const app = await editor("codex", "other-folder");
  await app.setViewport(780, 520);
  await app.paste("message", { text: "mixed paste", files: [png] });
  await app.waitFor("attachment-draft-0");
  expect(app.value("message")).toBe("mixed paste");
  expect(app.layout("attachment-draft-0")?.clipped).toBe(false);
  await app.press("attachment-draft-0");
  await app.waitFor("关闭附件预览");
  await app.keyboard.press("escape");
  await app.press("remove-attachment-0");
  expect(app.shows("attachment-draft-0")).toBe(false);
  await app.paste("message", { files: [png] });
  await app.waitFor("attachment-draft-0");
  expect(app.layout("remove-attachment-0")?.clipped).toBe(false);
  await app.paste("message", { files: [png] });
  await app.wait(100);
  expect(app.shows("attachment-draft-1")).toBe(false);
  app.onPick(() => [0, 1, 2, 3, 4].map((i) => ({
    name: `note-${i}.txt`,
    type: "text/plain",
    data: new TextEncoder().encode(`content-${i}`),
  })));
  await app.keyboard.press("mod+shift+o");
  await app.waitFor("attachment-draft-5");
  expect(app.shows("每条消息最多添加 4 个本机附件。")).toBe(false);
  await app.press("remove-attachment-5");
  await app.press("remove-attachment-4");
  await app.press("remove-attachment-3");
  await app.press("remove-attachment-2");
  await app.press("remove-attachment-1");
  await app.keyboard.press("mod+alt+n");
  await app.waitUntil(() => app.value("message") === "");
  expect(app.shows("attachment-draft-0")).toBe(false);
  await app.keyboard.press("mod+b");
  await app.press("mixed paste");
  await app.waitFor("attachment-draft-0");
  await app.quitRequest();
  await app.waitUntil(() => app.quit());
  const again = await open("../App.tsx", window);
  await again.waitFor("attachment-draft-0");
  expect(again.value("message")).toBe("mixed paste");
  await again.waitUntil(() => again.accessibility("attachment-draft-0")?.disabled === false);
  await again.press("attachment-draft-0");
  await again.waitFor("关闭附件预览");
  expect(again.shows("stop")).toBe(false);
});

test("daily attachments: Codex receives the selected text and image only on their own turn", async () => {
  const app = await editor("codex", "other-folder");
  app.onPick(() => [{ name: "sample.txt", type: "text/plain", data: new TextEncoder().encode("quoted-example") }]);
  await app.keyboard.press("mod+shift+o");
  await app.waitFor("attachment-draft-0");
  await app.paste("message", { files: [png] });
  await app.waitFor("attachment-draft-1");
  await app.type("message", "attachment-probe");
  await app.press("send");
  await app.waitFor("final3");
  await app.waitFor("send");
  expect(app.shows("attachment-draft-0")).toBe(false);
  await app.waitFor("attachment-sent-1");
  await app.press("attachment-sent-0");
  await app.waitFor("quoted-example");
  await app.press("关闭附件预览");
  await app.type("message", "attachment-followup");
  await app.press("send");
  await app.waitFor("final4");
  await app.waitFor("send");
  await app.quitRequest();
  await app.waitUntil(() => app.quit());
  const again = await open("../App.tsx", window);
  await again.waitFor("attachment-sent-1");
  await again.waitUntil(() => again.accessibility("attachment-sent-0")?.disabled === false);
  await again.press("attachment-sent-0");
  await again.waitFor("quoted-example");
});

test("daily attachments: OpenCode uses an image block and resumes without repeating the image", async () => {
  const app = await editor("opencode", "local/basic");
  await app.paste("message", { files: [png] });
  await app.waitFor("attachment-draft-0");
  expect(app.accessibility("send")?.disabled).toBe(false);
  await app.type("message", "attachment-image");
  await app.press("send");
  await app.waitFor("text:echo:image-received");
  await app.waitFor("send");
  await app.type("message", "attachment-followup");
  await app.press("send");
  await app.waitFor("text:echo:attachment-followup");
});

test("daily attachments: invalid images preserve the draft", async () => {
  const app = await editor("codex", "no-effort");
  await app.type("message", "保留内容");
  app.onPick(() => [{ name: "bad.png", type: "image/png", data: new Uint8Array([1, 2]) }]);
  await app.press("attachment");
  await app.press("pick-attachment");
  await app.waitFor("无法读取图片，请使用有效的 PNG、JPEG 或 WebP。");
  expect(app.shows("attachment-draft-0")).toBe(false);
  expect(app.value("message")).toBe("保留内容");
  expect(app.shows("attachment-sent-0")).toBe(false);
});

test("daily attachments: Codex receives an image without advertised image support", async () => {
  const app = await editor("codex", "no-effort");
  await app.paste("message", { text: "attachment-undeclared", files: [png] });
  await app.waitFor("attachment-draft-0");
  await app.press("send");
  await app.waitFor("final3");
  await app.waitFor("send");
  expect(app.value("message")).toBe("");
  expect(app.shows("attachment-sent-0")).toBe(true);
});

test("queue attachments: OpenCode receives an image-only message without advertised image support", async () => {
  const app = await editor("opencode", "local/smart");
  await app.paste("message", { files: [png] });
  await app.waitFor("attachment-draft-0");
  await app.keyboard.press("mod+enter");
  await app.waitFor("queue-paused");
  await app.type("message", "下一条草稿");
  await app.press("queue-resume");
  await app.waitFor("text:echo:当前模型无法识别这张图片");
  await app.waitFor("send");
  expect(app.shows("queue-list")).toBe(false);
  expect(app.shows("attachment-sent-0")).toBe(true);
  expect(app.value("message")).toBe("下一条草稿");
});

for (const model of ["claude-sonnet-5-6", "local/basic"]) {
  test("daily attachments: Claude sends an image once with " + model, async () => {
    const app = await editor("claude", model);
    await app.paste("message", { files: [png] });
    await app.waitFor("attachment-draft-0");
    await app.type("message", "image-check");
    await app.press("send");
    await app.waitFor("Claude first");
    await app.waitFor("send");
    await app.waitFor("attachment-sent-0");
    await app.type("message", "follow-up");
    await app.press("send");
    await app.waitFor("Claude resumed");
  });
}

test("queue attachments: deliver only the queued files and preserve an independent follow-up", async () => {
  const app = await editor("codex", "other-folder");
  await app.setViewport(1120, 900);
  await app.type("message", "ask-before-completing");
  await app.press("send");
  await app.waitFor("decide-allow");
  app.onPick(() => [{ name: "sample.txt", type: "text/plain", data: new TextEncoder().encode("quoted-example") }]);
  await app.keyboard.press("mod+shift+o");
  await app.waitFor("attachment-draft-0");
  await app.paste("message", { text: "attachment-probe", files: [png] });
  await app.waitFor("attachment-draft-1");
  expect(app.shows("steer-send")).toBe(false);
  await app.press("queue-send");
  await app.waitFor("queue-active");
  expect(app.shows("attachment-draft-0")).toBe(false);
  await app.type("message", "attachment-followup");
  await app.press("decide-allow");
  await app.waitFor("final4");
  await app.waitFor("send");
  expect(app.value("message")).toBe("attachment-followup");
  await app.press("send");
  await app.waitFor("final5");
});

test("queue attachments: reopen mid-edit and keep files of both messages and independent draft", async () => {
  const app = await editor("codex", "other-folder");
  await app.type("message", "ask-before-completing");
  await app.press("send");
  await app.waitFor("decide-allow");
  for (const name of ["queued A", "queued B", "unsent draft"]) {
    await app.type("message", name);
    app.onPick(() => [{ name: name + ".txt", type: "text/plain", data: new TextEncoder().encode("contents of " + name) }]);
    await app.keyboard.press("mod+shift+o");
    await app.waitFor("attachment-draft-0");
    if (name !== "unsent draft") await app.press("queue-send");
  }
  await app.press("queue-edit-1");
  await app.type("message", " changed");
  await app.press("decide-allow");
  await app.waitFor("send");
  await app.quitRequest();
  await app.waitUntil(() => app.quit());
  const again = await open("../App.tsx", window);
  await again.waitFor("queue-editing");
  expect(again.value("message")).toBe("queued B changed");
  expect(again.shows("attachment-draft-0")).toBe(true);
  await again.press("queue-cancel");
  await again.waitFor("queue-paused");
  expect(again.value("message")).toBe("unsent draft");
  expect(again.shows("attachment-draft-0")).toBe(true);
  for (const [id, text] of [["queue-edit", "queued A"], ["queue-edit-1", "queued B"]]) {
    await again.press(id);
    expect(again.value("message")).toBe(text);
    await again.waitUntil(() => again.accessibility("attachment-draft-0")?.disabled === false);
    await again.press("attachment-draft-0");
    await again.waitFor("关闭附件预览");
    await again.waitFor("contents of " + text);
    await again.keyboard.press("escape");
    await again.press("queue-cancel");
  }
  expect(again.shows("stop")).toBe(false);
});

test("queue attachments: OpenCode sends the image on its own turn, then resumes without it", async () => {
  const app = await editor("opencode", "local/basic");
  await app.type("message", "edit-flag");
  await app.press("send");
  await app.waitFor("decide-deny");
  await app.paste("message", { text: "attachment-image", files: [png] });
  await app.waitFor("attachment-draft-0");
  await app.press("queue-send");
  await app.type("message", "attachment-followup");
  await app.press("queue-send");
  expect(app.shows("queue-now")).toBe(false);
  await app.press("decide-deny");
  await app.waitFor("text:echo:attachment-followup");
  await app.waitFor("send");
  expect(app.shows("text:echo:image-received")).toBe(true);
  expect(app.shows("queue-active")).toBe(false);
});

test("project logo: native image scan picks a project icon, persists and resets", async () => {
  const app = await open("../App.tsx", window);
  await app.waitFor("Settings");
  await app.press("Settings");
  await configureProviderFixtures(app, ["codex"]);
  const destination = decodeURIComponent(new URL(".", import.meta.url).pathname.slice(0, -1));
  await app.press("Add project");
  await app.waitFor("folder-search");
  await app.paste("folder-search", { text: destination });
  await app.press("add-folder");
  await app.waitFor("id:project-row-" + destination + " >> text:T");
  await app.hover("project-" + destination);
  await app.press("project-menu-" + destination);
  await app.press("设置项目图标");
  await app.waitFor("project-logo-picker");
  await app.waitFor("logo-thumb-pixel.png");
  await app.press("logo-file-pixel.png");
  await app.waitUntil(() => !!app.storage()["kavo.projectLogos.v1"]);
  const saved = JSON.parse(app.storage()["kavo.projectLogos.v1"]) as Record<string, string>;
  const projectId = Object.keys(saved)[0];
  expect(saved[projectId].startsWith("data:image/png;base64,")).toBe(true);
  await app.waitFor("id:project-row-" + destination + " >> id:project-logo-image-" + projectId);
  expect(app.texts("project-row-" + destination)).toEqual(["tests"]);
  await app.quitRequest();
  await app.waitUntil(() => app.quit());
  const again = await open("../App.tsx", { ...window, storage: app.storage() });
  await again.waitFor("id:project-row-" + destination + " >> id:project-logo-image-" + projectId);
  await again.hover("project-" + destination);
  await again.press("project-menu-" + destination);
  await again.waitFor("恢复默认图标");
  await again.press("恢复默认图标");
  await again.waitFor("id:project-row-" + destination + " >> id:project-logo-default-" + projectId);
  expect(JSON.parse(again.storage()["kavo.projectLogos.v1"])).toEqual({});
});
