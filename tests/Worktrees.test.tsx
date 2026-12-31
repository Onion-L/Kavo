import { expect, open, test } from "nsh/test";
import type { Project, Snapshot } from "../components/workspace/contracts";
import type { Daily } from "../components/workspace/daily";
import { suggestedCommands } from "../components/workspace/daily/WorktreeEnvironment";

async function setup(failedOpens?: string[], check?: () => Awaited<ReturnType<Daily["worktreeIssues"]>>) {
  let projects: Project[] = [];
  const app = await open("../App.tsx", {
    platform: "macos", width: 1180, height: 700, reducedMotion: true, storage: {},
    modules: { "kavo-native": {
      ...(check && { "Projects.worktreeIssues": check }),
      ...(failedOpens && {
        "Projects.worktrees": (path: string, identity: string) => {
          if (path === "/new") {
            failedOpens.push("open");
            throw new Error("目录暂时不可用");
          }
          return { items: [{ path, identity, branch: "main", primary: true, commit: "12345678" }],
            branches: ["12345678 main"], name: "project", parent: "/work", dirty: false };
        },
        "Projects.createWorktree": () => {
          failedOpens.push("create");
          return { path: "/new", identity: "tree" };
        },
      }),
      "LocalStore.load": () => JSON.stringify({ snapshot: null, receipts: [] }),
      "LocalStore.save": (json: string) => { projects = (JSON.parse(json) as Snapshot).projects; },
      "LocalStore.saveDraft": () => {},
      "LocalStore.select": () => {},
      "Projects.standalone": () => ({ path: "/isolated", identity: "solo:3:1" }),
      "CodexModels.cached": () => "",
      "CodexModels.list": () => "[]",
    } },
  });
  await app.waitFor("message");
  await app.press("Add project");
  await app.waitFor("aa");
  await app.paste("folder-search", { text: "~/.kavo-diff" });
  await app.press("add-folder");
  await app.waitFor("folder-search", { state: "gone" });
  await app.waitUntil(() => projects.some((p) => p.path.endsWith("/.kavo-diff")));
  const main = projects.find((p) => p.path.endsWith("/.kavo-diff"))!;
  const manage = async () => {
    await app.press("workspace-card-toggle");
    await app.waitFor("workspace-worktrees");
    await app.press("workspace-worktrees");
    await app.waitFor("worktree-new");
    await app.waitUntil(() => app.accessibility("worktree-new")?.disabled === false);
  };
  return { app, manage, main, projects: () => projects };
}

test("worktrees: create from committed files, reopen independently, cancel and remove clean checkout", async () => {
  const { app, manage, main, projects } = await setup();
  await app.type("message", "原项目草稿");
  await manage();
  await app.press("worktree-new");
  await app.waitFor("worktree-name");
  expect(app.shows("当前目录有未提交的修改，这些修改不会带入新工作树。")).toBe(true);
  await app.type("worktree-name", "feature/isolated");
  expect(app.value("worktree-folder")).toBe(".kavo-diff-feature-isolated");
  const path = main.path + "-feature-isolated";
  await app.press("worktree-create");
  await app.waitFor("worktree-create", { state: "gone" });
  await app.waitUntil(() => projects().some((project) => project.path === path));
  expect(projects().find((project) => project.path === path)!.identity === main.identity).toBe(false);
  expect(app.value("message")).toBe("");
  await app.type("message", "工作树草稿");
  await app.press("Toggle right sidebar");
  await app.press("Changes");
  await app.waitFor("feature/isolated");
  expect(app.shows("change-long.txt")).toBe(false);
  await app.press("Close panel");
  await app.press("Toggle terminal");
  await app.waitFor("PTY ready");
  await app.press("收起终端");
  await manage();
  expect(app.shows("worktree-remove-" + main.path)).toBe(false);
  await app.press("worktree-open-" + main.path);
  await app.waitUntil(() => app.value("message") === "原项目草稿");
  await manage();
  await app.press("worktree-remove-" + path);
  await app.waitFor("终端运行中");
  expect(app.accessibility("worktree-confirm")?.disabled).toBe(true);
  await app.press("终端运行中");
  await app.waitUntil(() => app.value("message") === "工作树草稿");
  await app.waitFor("PTY ready");
  await app.press("结束终端");
  await app.press("end-terminal");
  await app.waitFor("terminal-panel", { state: "gone" });
  await manage();
  await app.press("worktree-open-" + main.path);
  await app.waitUntil(() => app.value("message") === "原项目草稿");
  await manage();
  await app.press("worktree-remove-" + path);
  await app.press("worktree-cancel");
  await app.waitFor("worktree-open-" + path);
  await app.press("worktree-remove-" + path);
  await app.waitUntil(() => app.accessibility("worktree-confirm")?.disabled === false);
  await app.press("worktree-confirm");
  await app.waitFor("worktree-confirm", { state: "gone" });
  await app.waitUntil(() => app.accessibility("worktree-new")?.disabled === false);
  expect(app.shows("worktree-open-" + path)).toBe(false);
  await app.press("worktree-new");
  await app.press("已有分支");
  await app.press("worktree-base");
  await app.waitFor("worktree-ref-feature/isolated");
  expect(app.shows("worktree-ref-main")).toBe(false);
}, 30000);

test("worktrees: project menu offers existing branches and keeps invalid paths in the form", async () => {
  const { app, main } = await setup();
  await app.hover("project-" + main.path);
  await app.press("project-menu-" + main.path);
  await app.press("Git 工作树");
  await app.waitUntil(() => app.accessibility("worktree-new")?.disabled === false);
  await app.press("worktree-new");
  await app.press("已有分支");
  await app.press("worktree-base");
  await app.waitFor("worktree-ref-incoming");
  await app.press("worktree-ref-incoming");
  await app.waitFor("incoming");
  await app.clear("worktree-folder");
  await app.type("worktree-folder", "../bad");
  expect(app.accessibility("worktree-create")?.disabled).toBe(true);
  await app.clear("worktree-folder");
  await app.type("worktree-folder", ".kavo-diff");
  await app.press("worktree-create");
  await app.waitFor("worktree-error");
  expect(app.shows("worktree-folder")).toBe(true);
  await app.keyboard.press("escape");
  expect(app.shows("worktree-folder")).toBe(false);
});

test("worktrees: retry project opening without repeating a successful Git creation", async () => {
  const calls: string[] = [];
  const { app, manage } = await setup(calls);
  await manage();
  await app.press("worktree-new");
  await app.type("worktree-name", "retry-open");
  await app.press("worktree-create");
  await app.waitFor("目录暂时不可用");
  expect(app.shows("工作树已创建")).toBe(true);
  expect(calls).toEqual(["create", "open"]);
  await app.press("worktree-create");
  await app.waitUntil(() => calls.length === 3);
  expect(calls).toEqual(["create", "open", "open"]);
  await app.waitFor("目录暂时不可用");
  await app.keyboard.press("escape");
  expect(app.shows("worktree-create")).toBe(false);
});

test("worktrees: new session picker previews the selected base without moving the draft", async () => {
  const { app } = await setup();
  await app.type("message", "不应迁移的草稿");
  await app.press("New session");
  await app.waitFor("new-worktree");
  await app.press("new-worktree");
  await app.waitFor("worktree-name");
  await app.press("worktree-base");
  await app.type("worktree-search", "incoming");
  await app.press("worktree-ref-incoming");
  await app.waitFor("incoming");
  await app.type("worktree-name", "preview-only");
  await app.press("关闭工作树");
  expect(app.value("message")).toBe("不应迁移的草稿");
});

test("environment: lockfiles suggest editable commands without executing or copying package script bodies", () => {
  const pkg = JSON.stringify({ scripts: { dev: "never copy me", test: "anything" }, packageManager: "bun@1.0.0" });
  expect(suggestedCommands(["package.json", "package-lock.json"], pkg)).toEqual(["bun install", "bun run test", "bun run dev"]);
  expect(suggestedCommands(["package.json", "package-lock.json"], '{"scripts":{"start":"x"}}')).toEqual(["npm ci", "", "npm run start"]);
  expect(suggestedCommands(["package.json", "pnpm-lock.yaml"], '{"packageManager":"bad; run","scripts":{"check":"x"}}'))
    .toEqual(["pnpm install", "pnpm run check", ""]);
  expect(suggestedCommands(["Cargo.toml"], "")).toEqual(["cargo fetch", "cargo test", "cargo run"]);
  expect(suggestedCommands([], "")).toEqual(["", "", ""]);
});

test("environment: choose commands after creation, halt at a failed step and retry just that step", async () => {
  const { app, manage, main, projects } = await setup();
  await app.type("message", "保留原稿");
  await app.press("Toggle terminal");
  await app.waitFor("PTY ready");
  await app.press("收起终端");
  await manage();
  await app.press("worktree-new");
  await app.type("worktree-name", "env-failure");
  await app.press("worktree-setup");
  await app.waitFor("worktree-environment");
  await app.waitUntil(() => app.accessibility("worktree-select-install")?.disabled === false);
  expect(app.shows("terminal-panel")).toBe(false);
  expect(app.accessibility("worktree-run")?.disabled).toBe(true);
  for (const [step, value] of [["install", "prepare"], ["test", "false"], ["start", "never"]]) {
    await app.type("worktree-command-" + step, value);
    await app.press("worktree-select-" + step);
  }
  await app.press("worktree-run");
  await app.waitFor("失败 · 退出码 1");
  expect(app.shows("action [false]")).toBe(true);
  expect(app.shows("terminal-select-3")).toBe(false);
  expect(projects().some((p) => p.path === main.path + "-env-failure")).toBe(true);
  await app.press("terminal-select-1");
  await app.waitFor("action [prepare]");
  expect(app.shows("已完成 · 退出码 0")).toBe(true);
  await app.press("terminal-select-2");
  await app.waitFor("terminal-retry-2");
  await app.press("terminal-retry-2");
  await app.waitFor("失败 · 退出码 1");
  expect(app.shows("terminal-select-3")).toBe(false);
  await app.press("收起终端");
  await manage();
  await app.press("worktree-open-" + main.path);
  await app.waitUntil(() => app.value("message") === "保留原稿");
  await app.press("Toggle terminal");
  await app.waitFor("PTY ready");
  expect(app.shows("terminal-sidebar")).toBe(false);
  await app.quitRequest();
  await app.press("quit-confirm");
  await app.waitUntil(() => app.quit());
}, 30000);

test("environment: independent shell, running action and port query stay with the selected checkout", async () => {
  const { app, main, manage } = await setup();
  await manage();
  await app.press("worktree-environment-" + main.path);
  await app.waitFor("worktree-shell");
  await app.press("worktree-shell");
  await app.waitFor("PTY ready");
  await app.press("收起终端");
  await manage();
  await app.press("worktree-environment-" + main.path);
  await app.waitUntil(() => app.accessibility("worktree-select-start")?.disabled === false);
  await app.type("worktree-command-start", "wait");
  await app.press("worktree-select-start");
  await app.press("worktree-run");
  await app.waitFor("action [wait]");
  await app.press("terminal-ports-2");
  await app.waitFor("未发现监听端口");
  await app.press("terminal-select-1");
  expect(app.shows("PTY ready")).toBe(true);
  expect(app.shows("action [wait]")).toBe(false);
  await app.press("收起终端");
  await manage();
  await app.press("worktree-environment-" + main.path);
  await app.waitFor("运行中");
  await app.waitFor("已有环境命令运行中，可点击上方终端查看或停止。");
  await app.press("关闭工作树");
  await app.quitRequest();
  await app.press("quit-confirm");
  await app.waitUntil(() => app.quit());
}, 30000);

test("environment: a running step blocks checkout and stopping it cancels all later steps", async () => {
  const { app, main, manage } = await setup();
  await manage();
  await app.press("worktree-environment-" + main.path);
  await app.waitUntil(() => app.accessibility("worktree-select-install")?.disabled === false);
  await app.type("worktree-command-install", "wait");
  await app.press("worktree-select-install");
  await app.type("worktree-command-start", "never");
  await app.press("worktree-select-start");
  await app.press("worktree-run");
  await app.waitFor("action [wait]");
  await app.press("workspace-card-toggle");
  await app.waitFor("workspace-branch");
  await app.press("workspace-branch");
  await app.press("branch-incoming");
  await app.waitFor("workspace-card-error");
  expect(app.shows("工作区正在被「新建会话」使用，请等待完成或核对结果。")).toBe(true);
  await app.keyboard.press("escape");
  await app.press("结束终端");
  await app.press("end-terminal");
  await app.waitFor("terminal-panel", { state: "gone" });
  await manage();
  await app.press("worktree-environment-" + main.path);
  await app.waitFor("worktree-environment");
  expect(app.shows("终端与监听端口")).toBe(false);
}, 30000);

test("environment: cleanup lists blocking files, survives failed checks and requires a clean recheck", async () => {
  let checks = 0;
  const { app, manage, main } = await setup(undefined, () => {
    checks++;
    if (checks === 2) throw new Error("暂时无法检查文件");
    return checks === 1 ? [
      { kind: "generated", count: 1, examples: ["node_modules/"] },
      { kind: "config", count: 1, examples: [".env"] },
      { kind: "modified", count: 1, examples: ["src/index.ts"] },
    ] : [];
  });
  await manage();
  await app.press("worktree-new");
  await app.type("worktree-name", "before-remove");
  await app.press("worktree-setup");
  await app.waitFor("worktree-environment");
  await app.press("返回工作树");
  const path = main.path + "-before-remove";
  await app.waitUntil(() => app.accessibility("worktree-remove-" + path)?.disabled === false);
  await app.press("worktree-remove-" + path);
  await app.waitFor("node_modules/");
  expect(app.shows(".env")).toBe(true);
  expect(app.shows("未提交修改 · 1")).toBe(true);
  expect(app.accessibility("worktree-confirm")?.disabled).toBe(true);
  await app.press("worktree-recheck");
  await app.waitFor("暂时无法检查文件");
  expect(app.accessibility("worktree-confirm")?.disabled).toBe(true);
  await app.press("worktree-recheck");
  await app.waitUntil(() => app.accessibility("worktree-confirm")?.disabled === false);
  expect(app.shows(".env")).toBe(false);
  await app.press("worktree-confirm");
  await app.waitFor("worktree-new");
  expect(checks).toBe(3);
  expect(app.shows("worktree-open-" + path)).toBe(false);
}, 30000);
