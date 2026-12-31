import { configureProviderFixtures } from "./providerFixtures";
import { harnessLabel } from "../components/workspace/handoff";
import { expect, open, test } from "nsh/test";
import { cliPermissions, extraHarnesses, type Harness } from "../components/workspace/contracts";

async function agent(h: Harness) {
  const app = await open("../App.tsx", {
    platform: "macos", width: 1160, height: 920,
    storage: { "kavo.device.v1": JSON.stringify({ newChat: h }) },
  });
  await app.waitFor("Settings");
  await app.press("Settings");
  await configureProviderFixtures(app, [h]);
  await app.hover("project-no-project");
  await app.press("new-standalone");
  await app.waitUntil(() => app.accessibility("Add project")?.disabled === false);
  await app.waitFor("message");
  await app.keyboard.press("alt+m");
  await app.waitFor(h + "-filter");
  await app.press(h + "-filter");
  await app.waitFor("model-local/basic");
  await app.press("model-local/basic");
  await app.keyboard.press("escape");
  if (cliPermissions(h)) {
    await app.type("message", "hold");
    await app.press("send");
    const warning = "请先在权限菜单中确认使用 " + harnessLabel(h) + " 的本机 CLI 权限。";
    await app.waitFor(warning);
    expect(app.value("message")).toBe("hold");
    await app.press("review-cli-permission");
    await app.press("mode-fullAccess");
    await app.press("cancel-permission");
    expect(app.shows(warning)).toBe(true);
    await app.press("review-cli-permission");
    await app.press("mode-fullAccess");
    await app.press("allow-permission");
    expect(app.shows(warning)).toBe(false);
    expect(app.value("message")).toBe("hold");
    await app.clear("message");
  }
  return app;
}

for (const h of extraHarnesses) {
  test("agent bridge " + h + " streams and resumes the original thread", async () => {
    const app = await agent(h);
    await app.type("message", "hello");
    await app.press("send");
    await app.waitFor(h + " first hello");
    await app.waitFor("send");
    await app.type("message", "next");
    await app.press("send");
    await app.waitFor(h + " resumed next");
    await app.waitFor("send");
    expect(app.shows("private")).toBe(false);
  });
}

test("agent bridge GLM honors a one-time approval", async () => {
  const app = await agent("glm");
  await app.keyboard.press("alt+p");
  await app.waitFor("mode-confirm");
  await app.press("mode-confirm");
  await app.type("message", "approval");
  await app.press("send");
  await app.waitFor("decide-allow");
  await app.press("decide-allow");
  await app.waitFor("glm first approval");
});

for (const h of ["pi", "glm"] as const) {
  test("agent bridge " + h + " waits for cancellation", async () => {
    const app = await agent(h);
    await app.type("message", "cancel");
    await app.press("send");
    await app.waitFor(h + " first cancel");
    await app.press("stop");
    await app.waitFor("send");
    await app.type("message", "after");
    await app.press("send");
    await app.waitFor(h + " resumed after");
  });
}

test("agent bridge GLM read-only declines execution without prompting", async () => {
  const app = await agent("glm");
  await app.keyboard.press("alt+p");
  await app.waitFor("mode-readOnly");
  await app.press("mode-readOnly");
  await app.type("message", "blocked");
  await app.press("send");
  await app.waitFor("glm first blocked");
  await app.waitFor("send");
  expect(app.shows("decide-allow")).toBe(false);
});

test("agent bridge Kimi applies model-specific thinking before sending", async () => {
  const app = await agent("kimi");
  await app.keyboard.press("alt+m");
  await app.waitFor("model-local/reason");
  await app.press("model-local/reason");
  await app.press("effort-on");
  await app.keyboard.press("escape");
  await app.type("message", "think");
  await app.press("send");
  await app.waitFor("kimi first think");
});

test("agent bridge Pi restores the same model and session after relaunch", async () => {
  const app = await agent("pi");
  await app.type("message", "relaunch");
  await app.press("send");
  await app.waitFor("pi first relaunch");
  await app.waitFor("send");
  await app.quitRequest();
  await app.waitUntil(() => app.quit());
  const restored = await open("../App.tsx", { platform: "macos", width: 1160, height: 920 });
  await restored.waitFor("pi first relaunch");
  await restored.type("message", "continue");
  await restored.press("send");
  await restored.waitFor("pi resumed continue");
});

test("agent bridge live Kimi matches a complete Bash input to the one-time approval", async () => {
  const app = await agent("kimi");
  await app.type("message", "bash-approval");
  await app.press("send");
  await app.waitFor("decide-allow");
  await app.press("decide-allow");
  await app.waitFor("kimi first bash-approval");
  await app.waitFor("send");
  await app.type("message", "bash-mismatch");
  await app.press("send");
  await app.waitFor("kimi resumed bash-mismatch");
  expect(app.shows("decide-allow")).toBe(false);
});

for (const [h, error] of [
  ["antigravity", "Antigravity 当前所在地区不支持此 API。"],
  ["pi", "Pi 模型服务余额不足，请检查所选提供商的账户或切换模型。"],
  ["glm", "GLM Agent 登录不可用，请在终端运行 glm-acp-agent --setup。"],
] as const) {
  test("agent bridge live " + h + " distinguishes provider failures from replies", async () => {
    const app = await agent(h);
    await app.type("message", "rejected");
    await app.press("send");
    await app.waitFor(error);
    await app.waitFor("send");
    expect(app.shows("secret-detail")).toBe(false);
    expect(app.shows("id:message-0 >> text:rejected")).toBe(true);
    expect(app.value("message")).toBe("");
  });
}

test("agent bridge Pi requires explicit permission to enable shell tools and restores read-only on relaunch", async () => {
  const app = await agent("pi");
  await app.keyboard.press("alt+p");
  await app.waitFor("mode-fullAccess");
  await app.press("mode-fullAccess");
  await app.press("cancel-permission");
  await app.type("message", "restricted");
  await app.press("send");
  await app.waitFor("pi first restricted");
  await app.waitFor("send");
  await app.keyboard.press("alt+p");
  await app.waitFor("mode-fullAccess");
  await app.press("mode-fullAccess");
  await app.press("allow-permission");
  await app.type("message", "enabled");
  await app.press("send");
  await app.waitFor("pi resumed enabled");
  await app.waitFor("send");
  await app.quitRequest();
  await app.waitUntil(() => app.quit());
  const restored = await open("../App.tsx", { platform: "macos", width: 1160, height: 920 });
  await restored.waitFor("pi resumed enabled");
  await restored.type("message", "restricted");
  await restored.press("send");
  await restored.waitFor("pi resumed restricted");
});

test("agent bridge Pi binds one-time approvals to the original command and stops pending calls", async () => {
  const app = await agent("pi");
  await app.keyboard.press("alt+p");
  await app.waitFor("mode-confirm");
  await app.press("mode-confirm");
  for (const choice of ["allow", "deny", "mismatch", "stop"]) {
    await app.type("message", "guard-" + choice);
    await app.press("send");
    if (choice !== "mismatch") {
      await app.waitFor("decide-allow");
      if (choice === "stop") await app.press("stop");
      else await app.press("decide-" + choice);
    }
    if (choice !== "stop") await app.waitFor("pi " + (choice === "allow" ? "first" : "resumed") + " guard-" + choice);
    await app.waitFor("send");
    expect(app.shows("decide-allow")).toBe(false);
  }
});

test("agent bridge Pi auto edit permits a verified workspace file and still asks for shell", async () => {
  const app = await agent("pi");
  await app.keyboard.press("alt+p");
  await app.waitFor("mode-autoEdit");
  await app.press("mode-autoEdit");
  await app.press("allow-permission");
  await app.type("message", "guard-write");
  await app.press("send");
  await app.waitFor("pi first guard-write");
  await app.waitFor("send");
  await app.type("message", "guard-deny");
  await app.press("send");
  await app.waitFor("decide-deny");
  await app.press("decide-deny");
  await app.waitFor("pi resumed guard-deny");
});

test("agent bridge Antigravity reapplies the model and validates native command approvals", async () => {
  const app = await agent("antigravity");
  await app.type("message", "command-allow");
  await app.press("send");
  await app.waitFor("decide-allow");
  await app.press("decide-allow");
  await app.waitFor("antigravity first command-allow");
  await app.waitFor("send");
  await app.type("message", "command-mismatch");
  await app.press("send");
  await app.waitFor("antigravity resumed command-mismatch");
  await app.waitFor("send");
  await app.type("message", "question");
  await app.press("send");
  await app.waitFor("question-choice-1");
  expect(app.shows("decide-allow")).toBe(false);
  await app.press("question-choice-1");
  await app.press("question-submit");
  await app.waitFor("antigravity resumed question");
});
