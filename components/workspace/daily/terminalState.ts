import { LocalTerminal } from "kavo-native";
import { batch, signal, type Signal } from "nsh";
import type { TerminalRef } from "nsh/base";
import type { Project } from "../contracts";

const queries = new RegExp(String.fromCharCode(27) + "\\[[0-9;:]*[nc]", "g");
const limit = 128 * 1024;
export const maxPanes = 4;
type Direction = "horizontal" | "vertical";
export type Pane = ReturnType<typeof createPane>;
export type TreeAction = { name: string; command: string; branch: string; commit: string };
type Group = { id: number; direction: Direction; panes: Pane[] };

function createPane(project: Project, id: number, number: number, exited: () => void, action?: TreeAction) {
  const running = signal(false);
  const stopping = signal(false);
  const status = signal("");
  const result = signal<number>();
  const portInfo = signal("");
  const checking = signal(false);
  let client: LocalTerminal | undefined;
  let completion: Promise<boolean> | undefined;
  let sink: TerminalRef | undefined;
  let focusView: (() => void) | undefined;
  let focusRequested = false;
  let rows = 11, cols = 90;
  let chunks: string[] = [];
  let length = 0;

  function output(text: string) {
    const last = chunks.length - 1;
    if (last >= 0 && chunks[last].length < 4096) chunks[last] += text;
    else chunks.push(text);
    length += text.length;
    while (length > limit) length -= chunks.shift()!.length;
    sink?.write(text);
  }

  function focus() {
    focusRequested = !focusView;
    focusView?.();
  }

  function attach(view: TerminalRef, requestFocus: () => void) {
    sink = view;
    focusView = requestFocus;
    if (chunks.length) view.write(chunks.join("").replace(queries, ""));
    if (focusRequested) focus();
    return () => {
      if (sink === view) {
        sink = undefined;
        focusView = undefined;
      }
    };
  }

  function resize(nextRows: number, nextCols: number) {
    rows = nextRows;
    cols = nextCols;
    if (client && !client.resize(rows, cols)) status.set("终端繁忙，未调整尺寸。");
  }

  function input(data: string) {
    if (!client || stopping()) return;
    status.set(client.input(data) ? "" : "输入过长或终端繁忙，未发送。");
  }

  async function ports() {
    const current = client;
    if (!current || checking() || stopping()) return;
    checking.set(true);
    try {
      const values = await current.ports();
      if (client === current) portInfo.set(values.length ? "TCP " + values.join(", ") : "未发现监听端口");
    } catch (e) {
      if (client === current) portInfo.set(e instanceof Error ? e.message : String(e));
    } finally {
      if (client === current) checking.set(false);
    }
  }

  async function run() {
    let failed = false;
    try {
      client = new LocalTerminal(project.path, project.identity);
      const code = await client.run(rows, cols, action?.command ?? "", action?.branch ?? "", action?.commit ?? "", output);
      status.set("");
      result.set(code);
      return !stopping() && code === 0;
    } catch (e) {
      if (!stopping()) {
        failed = true;
        status.set(e instanceof Error ? e.message : String(e));
      }
      return false;
    } finally {
      client?.dispose();
      client = undefined;
      batch(() => {
        if (stopping() || (!action && !failed)) exited();
        checking.set(false);
        portInfo.set("");
        stopping.set(false);
        running.set(false);
      });
    }
  }

  function start() {
    if (running()) return;
    status.set("");
    result.set(undefined);
    chunks = [];
    length = 0;
    sink?.reset();
    running.set(true);
    completion = run();
  }

  function stop() {
    if (client && !stopping()) {
      stopping.set(true);
      client.stop();
    }
    return completion;
  }

  function state() {
    if (stopping()) return "正在结束终端…";
    if (status()) return status();
    if (running()) return "运行中";
    const code = result();
    return code === 0 ? "已完成 · 退出码 0" : code === undefined || code < 0 ? "已中断" : "失败 · 退出码 " + code;
  }

  return {
    id, number, action, directory: project.path, running, stopping, status, state, result,
    portInfo, checking, ports, attach, resize, input, start, stop, focus,
    text: () => sink?.text(), finished: () => completion,
  };
}

export function createTerminal(project: Project) {
  return new TerminalState(project);
}

class TerminalState {
  readonly groups = signal<Group[]>([]);
  private controls?: ReturnType<typeof terminalControls>;

  constructor(private readonly project: Project) {}

  private get view() { return this.controls ??= terminalControls(this.project, this.groups, this.all); }
  running = () => this.groups().some((g) => g.panes.some((pane) => pane.running()));
  all = () => this.groups().flatMap((g) => g.panes);
  stop = () => Promise.all(this.all().map((pane) => pane.stop()));
  get open() { return this.view.open; }
  get height() { return this.view.height; }
  get group() { return this.view.group; }
  get active() { return this.view.active; }
  get focused() { return this.view.focused; }
  get focusChanged() { return this.view.focusChanged; }
  get canSplit() { return this.view.canSplit; }
  get add() { return this.view.add; }
  get select() { return this.view.select; }
  get cycle() { return this.view.cycle; }
  get close() { return this.view.close; }
  get toggle() { return this.view.toggle; }
  get execute() { return this.view.execute; }
  get launch() { return this.view.launch; }
}

function terminalControls(project: Project, groups: Signal<Group[]>, all: () => Pane[]) {
  const open = signal(false);
  const height = signal(242);
  const active = signal<Pane | undefined>(undefined);
  const focusedPane = signal<Pane | undefined>(undefined);
  const focused = () => !!focusedPane();
  const groupOf = (pane = active()) => pane && groups().find((g) => g.panes.includes(pane));
  const group = () => groupOf(active());
  const canSplit = () => (group()?.panes.length ?? 0) < maxPanes;
  let sequence = 0;

  function select(pane: Pane) {
    if (!groupOf(pane)) return;
    active.set(pane);
    if (open()) pane.focus();
  }

  function focusChanged(pane: Pane, hasFocus: boolean) {
    if (hasFocus && open() && group()?.panes.includes(pane)) {
      active.set(pane);
      focusedPane.set(pane);
    } else if (focusedPane() === pane) {
      focusedPane.set(undefined);
    }
  }

  function cycle(step: number) {
    const panes = all();
    const index = panes.findIndex((pane) => pane === active());
    if (index >= 0) select(panes[(index + step + panes.length) % panes.length]);
  }

  function remove(pane: Pane) {
    const group = groupOf(pane);
    if (!group) return;
    const index = group.panes.indexOf(pane);
    const panes = group.panes.filter((other) => other !== pane);
    const remaining = groups().map((g) => g === group ? { ...g, panes } : g).filter((g) => g.panes.length);
    const refocus = focusedPane() === pane || pane.stopping();
    focusChanged(pane, false);
    groups.set(remaining);
    if (pane !== active()) return;
    const others = all().sort((a, b) => a.id - b.id);
    const next = panes[index] ?? panes[index - 1] ?? others.find((other) => other.id > pane.id) ?? others.at(-1);
    active.set(next);
    if (!next) {
      open.set(false);
    } else if (open() && refocus) next.focus();
  }

  function add(direction?: Direction, action?: TreeAction, reveal = true) {
    const current = group();
    if (direction && (!current || !canSplit())) return;
    const taken = new Set(all().map((p) => p.number));
    let number = 1;
    while (taken.has(number)) number++;
    const pane = createPane(project, ++sequence, number, () => remove(pane), action);
    batch(() => {
      if (direction && current) {
        const panes = [...current.panes];
        panes.splice(panes.indexOf(active()!) + 1, 0, pane);
        groups.set(groups().map((g) => g === current ? { ...g, direction, panes } : g));
      } else {
        groups.set([...groups(), { id: pane.id, direction: "horizontal", panes: [pane] }]);
      }
      pane.start();
      if (reveal) {
        open.set(true);
        select(pane);
      }
    });
    return pane;
  }

  async function launch(actions: TreeAction[]) {
    let previous: Pane | undefined;
    for (const action of actions) {
      const pane = add(undefined, action, !previous || (open() && active() === previous));
      if (!pane || !await pane.finished() || !groupOf(pane)) return;
      previous = pane;
    }
  }

  function toggle() {
    if (!active()) {
      add();
      return;
    }
    open.update((show) => !show);
    if (open()) active()?.focus();
    else focusedPane.set(undefined);
  }

  function execute(command: string) {
    const pane = active();
    if (!pane || pane.stopping() || pane.action) {
      add()?.input(command + "\r");
      return;
    }
    if (!pane.running()) pane.start();
    open.set(true);
    select(pane);
    pane.input(command + "\r");
  }

  function close(pane: Pane) {
    if (!groupOf(pane)) return;
    if (pane.running()) void pane.stop();
    else batch(() => remove(pane));
  }

  return { open, height, group, active, focused, focusChanged, canSplit, add, select, cycle, close, toggle, execute, launch };
}
