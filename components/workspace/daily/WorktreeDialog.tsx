import { cleanup, computed, Scroll, signal, View } from "nsh";
import { Button, Dialog, Tab, Tabs } from "nsh/base";
import { Tooltip } from "../../ui";
import { Action, Icon, Label, muted, row, tones } from "../controls";
import type { Project } from "../contracts";
import type { Chat, Daily } from "../daily";
import { Body, field, Find, LiteralInput, Pill } from "../overlays";
import { WorktreeEnvironment, WorktreeChecks } from "./WorktreeEnvironment";
import type { TreeAction, Pane } from "./terminalState";

type Snapshot = Awaited<ReturnType<Daily["worktrees"]>>;
type Tree = Snapshot["items"][number];
type Destination = Pick<Tree, "path" | "identity">;
const branchLimit = 50;

export function WorktreeDialog(p: {
  app: Daily;
  project: Project;
  create: boolean;
  height: number;
  close: () => void;
  opened: () => void;
}) {
  const { app, project } = p;
  const data = signal<Snapshot>();
  const page = signal<"list" | "create" | "branch" | "remove" | "environment">(p.create ? "create" : "list");
  const busy = signal(false);
  const error = signal("");
  const created = signal<Destination>();
  const remove = signal<Tree>();
  const environment = signal<Tree>();
  const issues = signal<Awaited<ReturnType<Daily["worktreeIssues"]>>>();
  const checking = signal(false);
  let checkId = 0;
  const existing = signal(false);
  const newName = signal("");
  const selected = signal("HEAD");
  const query = signal("");
  const folder = signal<string>();
  const source = () => data()?.items.find((t) => t.identity === project.identity && t.path === project.path);
  const branches = computed(() => (data()?.branches ?? []).map((value) => {
    const i = value.indexOf(" ");
    return { name: value.slice(i + 1), commit: value.slice(0, i) };
  }));
  const available = computed(() => {
    if (!existing()) return [{ name: "HEAD", commit: source()?.commit ?? "" }, ...branches()];
    const taken = new Set(data()?.items.map((t) => t.branch));
    return branches().filter((b) => !taken.has(b.name));
  });
  const base = () => available().find((b) => b.name === selected());
  const matches = computed(() => available().filter((b) => b.name.toLowerCase().includes(query().trim().toLowerCase())));
  const branch = () => existing() ? selected() : newName().trim();
  const directory = () => folder() ?? (branch() ? data()?.name + "-" + branch().replaceAll("/", "-") : "");
  const destination = () => (data()?.parent ?? "").replace(/\/$/, "") + "/" + directory();
  const title = () => page() === "environment" ? "工作树环境" : page() === "remove" ? "移除工作树？" : page() === "branch" ? existing() ? "选择已有分支" : "选择起点"
    : page() === "create" ? created() ? "工作树已创建" : "新建工作树" : "Git 工作树";
  const invalid = () => {
    if (!base() || !base()!.commit || /^0+$/.test(base()!.commit))
      return existing() ? "没有空闲的本地分支，请新建分支或直接打开已有工作树。" : "请先在仓库中创建一次提交，或选择其他起点。";
    if (!existing() && branches().some((b) => b.name === branch())) return "分支已存在，请选择已有分支。";
    if (directory().includes("/") || directory().includes("\\") || [".", "..", ".git"].includes(directory())) return "请输入同级目录名。";
    return "";
  };
  let disposed = false;
  cleanup(() => { disposed = true; });
  function go(next: ReturnType<typeof page>) {
    checkId++;
    checking.set(false);
    error.set("");
    query.set("");
    page.set(next);
  }
  function mode(useExisting: boolean) {
    existing.set(useExisting);
    selected.set(available()[0]?.name ?? "");
    folder.set(undefined);
    error.set("");
  }
  async function perform(action: () => Promise<void>) {
    if (busy() || disposed) return;
    busy.set(true);
    error.set("");
    try {
      await action();
    } catch (e) {
      if (!disposed) error.set(e instanceof Error ? e.message : String(e));
    } finally {
      if (!disposed) busy.set(false);
    }
  }
  async function load() {
    const snapshot = await app.worktrees(project);
    if (disposed) return;
    data.set(snapshot);
    if (!base()) selected.set(available()[0]?.name ?? "");
  }
  void perform(load);
  function back() {
    if (busy()) return;
    if (page() === "list") return p.close();
    if (page() === "branch") return go("create");
    go("list");
    if (created()) {
      created.set(undefined);
      newName.set("");
      folder.set(undefined);
      void perform(load);
    }
  }
  async function open(target: Destination) {
    if (disposed) return;
    await app.openWorktree(project, { path: target.path, identity: target.identity });
    if (!disposed) p.opened();
  }
  function configure(target: Tree) {
    environment.set(target);
    go("environment");
  }
  function locate(owner: Chat, pane?: Pane) {
    if (busy() || !app.sessions().includes(owner)) return;
    app.select(owner);
    if (app.chat() !== owner) return;
    if (pane) {
      owner.terminal.open.set(true);
      owner.terminal.select(pane);
    }
    p.opened();
  }
  async function launch(target: Tree, actions: TreeAction[]) {
    const owner = await app.openWorktree(project, target);
    if (disposed || owner !== app.chat() || app.managing()) return;
    if (actions.length) void owner.terminal.launch(actions);
    else owner.terminal.add();
    p.opened();
  }
  async function create(setup = false) {
    if (created()) return open(created()!);
    const start = base();
    if (!start || !directory() || !branch() || invalid()) return;
    const target = await app.createWorktree(project, destination(), branch(), existing() ? "" : start.name, start.commit);
    if (disposed) return;
    created.set(target);
    if (setup) {
      await load();
      if (disposed) return;
      const tree = data()?.items.find((t) => t.path === target.path && t.identity === target.identity);
      if (!tree || tree.missing) throw new Error("工作树状态已变化，请重新打开。");
      return configure(tree);
    }
    await open(target);
  }
  async function check(target: Tree) {
    const id = ++checkId;
    error.set("");
    issues.set(undefined);
    checking.set(true);
    try {
      const result = await app.worktreeIssues(project, target);
      if (!disposed && checkId === id) issues.set(result);
    } catch (e) {
      if (!disposed && checkId === id) error.set(e instanceof Error ? e.message : String(e));
    } finally {
      if (!disposed && checkId === id) checking.set(false);
    }
  }
  const canRemove = (target: Tree) => !checking() && issues()?.length === 0 && !app.worktreeUsage(target).length;
  async function discard() {
    const target = remove();
    if (!target || !canRemove(target)) return;
    issues.set(undefined);
    await app.removeWorktree(project, target);
    if (disposed) return;
    remove.set(undefined);
    data.set(undefined);
    go("list");
    await load();
  }
  function nameOf(name: string) {
    return name === "HEAD" ? "当前提交" + (source()?.branch ? " · " + source()!.branch : "") : name;
  }
  function itemStatus(item: Tree) {
    if (item.missing) return "目录不可用";
    if (item.locked) return "已锁定" + (item.reason ? " · " + item.reason : "");
    if (item.primary) return "主工作树";
    return "";
  }
  return (
    <Dialog open accessibilityLabel="工作树管理" closeOnEscape={!busy()} closeOnBackdropPress={!busy()}
      onOpenChange={(e) => { if (!e.open && !busy()) p.close(); }}
      class="m-auto w-[504px] max-w-[94%] bg-elevated rounded-[16px] border border-line-strong shadow-xl overflow-hidden"
      backdropClass="bg-black/50">
      <View class="flex-row items-center gap-2 h-[54px] pl-4 pr-3 border-b border-line">
        <If when={page() === "list"} else={<Action label="返回工作树" icon="back" onPress={back} disabled={busy()} />}>
          <Icon name="fork" size={17} />
        </If>
        <Label size={15} weight={600}>{title()}</Label>
        <Label literal middle flex size={12} color={muted}>{project.name}</Label>
        <If when={page() !== "remove" && page() !== "environment" && !created()}>
          <Action label="刷新工作树" icon="refresh" disabled={busy()} onPress={() => void perform(load)} />
        </If>
        <Action label="关闭工作树" icon="close" disabled={busy()} onPress={p.close} />
      </View>
      <If when={page() === "branch"}>
        <Find id="worktree-search" placeholder="搜索分支" value={query()} set={query.set} />
      </If>
      <If when={page() === "environment" ? environment() : undefined}>
        {(target) => <WorktreeEnvironment app={app} target={target()} height={p.height} busy={busy()}
          launch={(actions) => void perform(() => launch(target(), actions))} locate={locate}
          open={() => void perform(() => open(target()))} />}
      </If>
      <If when={page() !== "environment"}>
        <Scroll style={{ maxHeight: Math.max(146, Math.min(426, p.height - 236)) }}>
          <If when={!data() && busy()}><View class="p-5"><Body>正在读取 Git 工作树…</Body></View></If>
          <If when={data() && page() === "list"}>
            <View class="p-2">
              <Each of={data()?.items ?? []} key={(item) => item.path}>
                {(item) => {
                  const current = () => item().identity === app.chat()?.project.identity && item().path === app.chat()?.project.path;
                  const removable = () => !current() && !item().primary && !!item().branch && !item().locked && !item().missing && item().path !== project.path;
                  return (
                    <View class="flex-row items-center gap-2 py-2.5 px-2 rounded-[9px] hover:bg-hover">
                      <Icon name={item().locked ? "lock" : item().branch ? "branch" : "clock"}
                        size={16} color={current() ? tones().running : muted} />
                      <View class="flex-1 min-w-0 gap-1" tooltip={<Tooltip>{item().path}</Tooltip>}>
                        <View class="flex-row items-center gap-2">
                          <View style={{ flexShrink: 1 }}>
                            <Label literal middle weight={500}>{item().branch || "分离的 HEAD"}</Label>
                          </View>
                          <Label literal size={11} color={muted}>{item().commit.slice(0, 8)}</Label>
                          <If when={itemStatus(item())}>
                            <Label literal flex size={11} color={item().missing ? tones().waiting : muted}>{itemStatus(item())}</Label>
                          </If>
                        </View>
                        <Label literal middle size={12} color={muted}>{item().path}</Label>
                      </View>
                      <Button testID={"worktree-environment-" + item().path} accessibilityLabel={"工作树环境 " + (item().branch || item().path)}
                        class={row + " h-7 px-2 gap-1 hover:bg-hover disabled:opacity-40"} disabled={busy() || item().missing}
                        onPress={() => configure(item())}>
                        <Icon name="terminal" size={14} />
                        <Label size={12}>环境</Label>
                      </Button>
                      <If when={current()} else={
                        <Pill id={"worktree-open-" + item().path} label="打开" disabled={busy() || item().missing}
                          onPress={() => void perform(() => open(item()))} />
                      }>
                        <Label size={12} color={tones().running}>当前</Label>
                      </If>
                      <If when={removable()}>
                        <Action id={"worktree-remove-" + item().path} label={"移除工作树 " + item().branch} icon="trash"
                          disabled={busy()} onPress={() => { remove.set(item()); go("remove"); void check(item()); }} />
                      </If>
                    </View>
                  );
                }}
              </Each>
            </View>
          </If>
          <If when={data() && page() === "create" && !created()}>
            <View class="p-4 gap-3">
              <Tabs orientation="horizontal" class="flex-row bg-canvas p-1 rounded-[10px]" accessibilityLabel="检出方式"
                indicatorClass="inset-y-1 bg-elevated rounded-[7px]">
                <Each of={["新建分支", "已有分支"]}>
                  {(name, i) => (
                    <Tab accessibilityLabel={name()} class="h-7 flex-1 items-center justify-center" selected={existing() === !!i()}
                      onPress={() => { if (!busy() && existing() !== !!i()) mode(!!i()); }}>
                      <Label color={existing() === !!i() ? tones().ink : muted}>{name()}</Label>
                    </Tab>
                  )}
                </Each>
              </Tabs>
              <View class="flex-row items-center">
                <View class="w-20"><Label color={muted}>{existing() ? "分支" : "起点"}</Label></View>
                <Button class={row + " flex-1 bg-hover px-2.5 h-8 gap-2"} testID="worktree-base" disabled={busy() || !available().length}
                  onPress={() => go("branch")}>
                  <Icon name="branch" size={14} />
                  <Label literal flex middle>{nameOf(selected()) || "无可用分支"}</Label>
                  <Label literal color={muted} size={12}>{base()?.commit.slice(0, 8) ?? ""}</Label>
                  <Icon name="down" size={12} />
                </Button>
              </View>
              <If when={!existing()}>
                <View class="flex-row items-center">
                  <View class="w-20"><Label color={muted}>分支名</Label></View>
                  <LiteralInput readonly={busy()} testID="worktree-name" autoFocus accessibilityLabel="新分支名" placeholder="feature/login"
                    class={field + " flex-1"} value={newName()} onChange={(e) => { newName.set(e.value); error.set(""); }} />
                </View>
              </If>
              <View class="flex-row items-center">
                <View class="w-20"><Label color={muted}>目录名</Label></View>
                <LiteralInput readonly={busy()} testID="worktree-folder" accessibilityLabel="工作树目录名" placeholder="根据分支名生成"
                  class={field + " flex-1"} value={directory()} onChange={(e) => { folder.set(e.value); error.set(""); }} />
              </View>
              <View class="gap-2" selectable>
                <Body>{destination()}</Body>
                <Body color={invalid() || data()?.dirty ? tones().waiting : muted}>
                  {invalid() || (data()?.dirty ? "当前目录有未提交的修改，这些修改不会带入新工作树。" : "检出所选提交，未提交的文件不会复制。")}
                </Body>
                <Body>在独立项目中打开，原会话和草稿保留在原目录。</Body>
              </View>
            </View>
          </If>
          <If when={created() && page() === "create"}>
            <View class="p-4 gap-2" selectable>
              <Body>{created()!.path}</Body>
              <Body>目录已保留，可重新打开，无需重复创建。</Body>
            </View>
          </If>
          <If when={page() === "branch"}>
            <View class="p-2 gap-0.5">
              <Each of={matches().slice(0, branchLimit)} key="index">
                {(item) => (
                  <Button class={row + " h-8 gap-2 px-2"} testID={"worktree-ref-" + item().name}
                    onPress={() => { selected.set(item().name); go("create"); }}>
                    <Icon name="branch" size={14} />
                    <Label literal middle flex>{nameOf(item().name)}</Label>
                    <Label literal color={muted} size={12}>{item().commit.slice(0, 8)}</Label>
                    <If when={selected() === item().name}><Icon name="check" size={14} /></If>
                  </Button>
                )}
              </Each>
              <If when={!matches().length}><View class="p-3"><Body>没有匹配的分支</Body></View></If>
              <If when={matches().length > branchLimit}>
                <View class="p-3"><Body>{"还有 " + (matches().length - branchLimit) + " 个分支，请搜索名称"}</Body></View>
              </If>
            </View>
          </If>
          <If when={page() === "remove" ? remove() : undefined}>
            {(item) => (
              <View class="p-5 gap-3" selectable>
                <Label literal weight={600}>{item().branch + " · " + item().commit.slice(0, 8)}</Label>
                <Body>{item().path}</Body>
                <Body>将从磁盘删除此工作树目录，保留分支、提交和 Kavo 会话。旧会话将无法继续使用此目录。</Body>
                <WorktreeChecks app={app} target={item()} issues={issues()} checking={checking()} locate={locate}
                  reveal={() => void perform(() => app.revealWorktree(item()))} />
              </View>
            )}
          </If>
        </Scroll>
      </If>
      <If when={error()}>
        <Scroll class="max-h-[72px]"><View class="px-4 pb-3" testID="worktree-error" selectable>
          <Body color={tones().error}>{error()}</Body>
        </View></Scroll>
      </If>
      <If when={page() !== "branch" && page() !== "environment"}>
        <View class="border-t border-line flex-row items-center justify-end gap-2 px-4 h-14">
          <If when={page() === "list"}>
            <Label flex color={muted} size={12}>{data() ? data()!.items.length + " 个工作树" : ""}</Label>
            <Pill id="worktree-new" primary icon="plus" label="新建工作树" disabled={!data() || busy()}
              onPress={() => { mode(false); newName.set(""); go("create"); }} />
          </If>
          <If when={page() === "create"}>
            <Pill label="取消" disabled={busy()} onPress={back} />
            <If when={!created()}>
              <Pill id="worktree-setup" label="创建并配置环境" icon="terminal"
                disabled={busy() || !data() || !directory() || !branch() || !!invalid()}
                onPress={() => void perform(() => create(true))} />
            </If>
            <Pill id="worktree-create" primary label={busy() ? "处理中…" : created() ? "重新打开" : "创建并打开"}
              disabled={busy() || !data() || (!created() && (!directory() || !branch() || !!invalid()))}
              onPress={() => void perform(create)} />
          </If>
          <If when={page() === "remove" ? remove() : undefined}>
            {(item) => (
              <>
                <Pill id="worktree-recheck" label="重新检查" icon="refresh" disabled={busy() || checking()}
                  onPress={() => void check(item())} />
                <View class="flex-1" />
                <Pill id="worktree-cancel" label="取消" disabled={busy()} onPress={back} />
                <Pill id="worktree-confirm" label="移除工作树" danger disabled={busy() || !canRemove(item())}
                  onPress={() => void perform(discard)} />
              </>
            )}
          </If>
        </View>
      </If>
    </Dialog>
  );
}
