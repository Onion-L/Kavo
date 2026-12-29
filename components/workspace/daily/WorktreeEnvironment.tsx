import { cleanup, computed, Scroll, signal, View } from "nsh";
import { Button, Toggle } from "nsh/base";
import { Tooltip } from "../../ui";
import { Action, Icon, Label, muted, row, tones } from "../controls";
import type { Chat, Daily } from "../daily";
import { Body, field, LiteralInput, Pill } from "../overlays";
import { displayText } from "../themeBridge";
import type { Pane, TreeAction } from "./terminalState";

type Tree = Awaited<ReturnType<Daily["worktrees"]>>["items"][number];
type Issues = Awaited<ReturnType<Daily["worktreeIssues"]>>;
type Target = { app: Daily; target: Tree; locate: (chat: Chat, pane?: Pane) => void };
const steps = [
  { id: "install", name: "安装依赖", hint: "如 bun install" },
  { id: "test", name: "运行测试", hint: "如 bun test" },
  { id: "start", name: "启动项目", hint: "如 bun run dev" },
];

export function suggestedCommands(files: string[], manifest: string) {
  if (files.includes("package.json")) {
    const pkg = JSON.parse(manifest);
    const declared = String(pkg?.packageManager ?? "").split("@")[0];
    const manager = ["npm", "bun", "pnpm", "yarn"].includes(declared) ? declared :
      files.includes("bun.lock") || files.includes("bun.lockb") ? "bun" : files.includes("pnpm-lock.yaml") ? "pnpm" :
      files.includes("yarn.lock") ? "yarn" : "npm";
    const run = (names: string[]) => {
      const name = names.find((key) => typeof pkg?.scripts?.[key] === "string");
      return name ? manager + " run " + name : "";
    };
    return [
      manager === "npm" && files.includes("package-lock.json") ? "npm ci" : manager + " install",
      run(["test", "check"]), run(["dev", "start", "serve"]),
    ];
  }
  if (files.includes("Cargo.toml")) return ["cargo fetch", "cargo test", "cargo run"];
  if (files.includes("go.mod")) return ["go mod download", "go test ./...", "go run ."];
  return ["", "", ""];
}

export function WorktreeEnvironment(p: Target & {
  height: number; busy: boolean; launch: (actions: TreeAction[]) => void; open: () => void;
}) {
  const { app, target } = p;
  const panes = computed(() => app.sessions()
    .filter((c) => c.project.identity === target.identity && c.project.path === target.path)
    .flatMap((owner) => owner.terminal.all().map((pane) => ({ owner, pane }))));
  const inputs = steps.map((step) => ({ ...step, enabled: signal(false), command: signal("") }));
  const loading = signal(true);
  const warning = signal("");
  const selected = () => inputs.filter((step) => step.enabled());
  const invalid = () => selected().some((step) => !step.command().trim() || new TextEncoder().encode(step.command()).length > 16384);
  const running = () => panes().some(({ pane }) => pane.action && pane.running());
  const blocked = () => p.busy || loading() || running() || !selected().length || invalid();
  let closed = false;
  cleanup(() => { closed = true; });
  function refresh() {
    for (const { pane } of panes()) if (pane.running()) void pane.ports();
  }
  refresh();
  void app.worktreeManifest(target).then(({ files, manifest }) => {
    if (closed) return;
    const commands = suggestedCommands(files, manifest);
    inputs.forEach((step, i) => {
      const recent = panes().findLast(({ pane }) => pane.action?.name === step.name &&
        pane.action.branch === target.branch && pane.action.commit === target.commit)?.pane.action;
      step.command.set(recent?.command ?? commands[i]);
    });
  }).catch(() => {
    if (!closed) warning.set("未能读取项目配置，可手动填写命令。");
  }).finally(() => { if (!closed) loading.set(false); });
  function launch() {
    if (blocked()) return;
    p.launch(selected().map((step) => ({
      name: step.name, command: step.command(), branch: target.branch, commit: target.commit,
    })));
  }
  return (
    <>
      <Scroll style={{ maxHeight: Math.max(160, Math.min(486, p.height - 226)) }}>
        <View class="gap-3 p-4" testID="worktree-environment">
          <View class="gap-1" selectable>
            <View class="flex-row items-center gap-2">
              <Icon name="branch" size={15} />
              <Label literal middle flex weight={600}>{target.branch || "分离的 HEAD"}</Label>
              <Label literal size={12} color={muted}>{target.commit.slice(0, 8)}</Label>
            </View>
            <Body>{displayText(target.path)}</Body>
          </View>
          <If when={panes().length}>
            <View class="border-t border-line pt-2 gap-1">
              <View class="flex-row items-center">
                <Label flex weight={500}>终端与监听端口</Label>
                <Action id="worktree-ports" icon="refresh" label="刷新监听端口" onPress={refresh}
                  disabled={p.busy || panes().some(({ pane }) => pane.checking())} />
              </View>
              <Each of={panes()} key={(entry) => entry.owner.id + "/" + entry.pane.id}>
                {(entry) => {
                  const { owner, pane } = entry();
                  return (
                    <Button class={row + " px-2 py-1.5 gap-2 bg-hover"} testID={"worktree-pane-" + owner.id + "-" + pane.id}
                      disabled={p.busy} onPress={() => p.locate(owner, pane)}>
                      <Icon name="terminal" size={15} />
                      <View class="flex-1 min-w-0 gap-1">
                        <Label literal size={12.5}>{(pane.action?.name ?? "终端 " + pane.number) + " · " + displayText(owner.title())}</Label>
                        <Label literal size={11.5} color={muted}>{pane.checking() ? "正在查询…" : pane.portInfo() || displayText(pane.action?.command ?? target.path)}</Label>
                      </View>
                      <View class="max-w-[42%]" tooltip={<Tooltip>{displayText(pane.state())}</Tooltip>}>
                        <Label literal size={12} color={pane.running() ? tones().running : pane.result() === 0 ? muted : tones().error}>{displayText(pane.state())}</Label>
                      </View>
                      <Icon name="right" size={13} />
                    </Button>
                  );
                }}
              </Each>
            </View>
          </If>
          <View class="border-t border-line pt-3 gap-2">
            <Label weight={500}>{loading() ? "正在读取项目配置…" : "选择要运行的命令"}</Label>
            <Each of={inputs}>
              {(step) => (
                <View class="flex-row items-center gap-2">
                  <Toggle testID={"worktree-select-" + step().id} accessibilityLabel={step().name}
                    pressed={step().enabled()} onChange={() => step().enabled.update((value) => !value)}
                    disabled={loading() || p.busy} class={row + " w-[102px] h-8 gap-2 px-1"}>
                    <View class={"size-4 rounded border items-center justify-center " + (step().enabled() ? "bg-selected border-focus" : "border-line-strong")}>
                      <If when={step().enabled()}><Icon name="check" size={12} /></If>
                    </View>
                    <Label>{step().name}</Label>
                  </Toggle>
                  <LiteralInput testID={"worktree-command-" + step().id} accessibilityLabel={step().name + "命令"}
                    class={field + " flex-1 border border-line"} readonly={p.busy || loading()}
                    placeholder={step().hint} value={step().command()} onChange={(e) => step().command.set(e.value)} />
                </View>
              )}
            </Each>
          </View>
          <If when={warning()}><Body color={tones().waiting}>{warning()}</Body></If>
          <If when={invalid()}><Body color={tones().waiting}>所选命令不能为空或超过 16,384 字节。</Body></If>
          <If when={running()}><Body color={tones().waiting}>已有环境命令运行中，可点击上方终端查看或停止。</Body></If>
          <Body>在独立终端按顺序运行，失败即停止。命令与项目脚本会使用本机用户权限，请先确认信任此工作树。</Body>
        </View>
      </Scroll>
      <View class="border-t border-line flex-row items-center gap-2 px-4 h-14">
        <Pill id="worktree-shell" label="新建终端" icon="terminal" disabled={p.busy} onPress={() => p.launch([])} />
        <View class="flex-1" />
        <Pill id="worktree-only-open" label="只打开" disabled={p.busy} onPress={p.open} />
        <Pill id="worktree-run" primary icon="play" label={selected().length ? "运行所选 (" + selected().length + ")" : "运行所选"}
          disabled={blocked()} onPress={launch} />
      </View>
    </>
  );
}

const issueNames: Record<string, string> = {
  modified: "未提交修改", untracked: "未跟踪文件", config: "本地配置", generated: "依赖及构建产物",
  ignored: "其他被忽略的文件", operation: "未完成的 Git 操作", unchecked: "无法核对的文件",
};

export function WorktreeChecks(p: Target & { issues?: Issues; checking: boolean; reveal: () => void }) {
  const usage = computed(() => p.app.worktreeUsage(p.target));
  return (
    <View class="gap-2">
      <View class="flex-row items-center">
        <Label flex weight={500} size={13}>移除前检查</Label>
        <Pill id="worktree-reveal" label="打开目录" icon="folder" onPress={p.reveal} />
      </View>
      <Each of={usage()} key={(entry) => entry.chat.id}>
        {(entry) => (
          <Button class={row + " gap-2 px-2 h-8 bg-hover"} onPress={() => {
            const owner = entry().chat;
            p.locate(owner, owner.terminal.all().find((pane) => pane.running()));
          }} disabled={!p.app.sessions().includes(entry().chat)}>
            <Icon name="chat" size={14} />
            <Label flex literal>{displayText(entry().chat.title())}</Label>
            <Label literal color={tones().waiting} size={12}>{entry().reason}</Label>
            <Icon name="right" size={12} />
          </Button>
        )}
      </Each>
      <If when={p.checking}><Body>正在检查本地文件和 Git 状态…</Body></If>
      <Each of={p.issues ?? []} key={(issue) => issue.kind}>
        {(issue) => (
          <View class="gap-1" selectable>
            <Label color={tones().waiting} size={12}>{issueNames[issue().kind] + " · " + issue().count}</Label>
            <Each of={issue().examples} key="index">
              {(path) => <Label literal middle color={muted} size={12}>{displayText(path())}</Label>}
            </Each>
          </View>
        )}
      </Each>
      <If when={p.issues?.length === 0 && !usage().length}>
        <Body>未发现本地文件或会话占用，移除时将再次检查。</Body>
      </If>
      <If when={p.issues?.length || usage().length}>
        <Body>请先结束占用、备份并处理本地文件，再重新检查。不会自动清理被忽略的文件。</Body>
      </If>
    </View>
  );
}
