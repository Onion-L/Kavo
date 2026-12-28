import { LocalTerminal } from "kavo-native";
import { signal } from "nsh";
import type { TerminalRef } from "nsh/base";
import type { Project } from "../contracts";

// Reopening a view must not answer old device status/attributes queries.
const queries = new RegExp(String.fromCharCode(27) + "\\[[0-9;:]*[nc]", "g");
const limit = 128 * 1024;

export function createTerminal(project: Project) {
  const open = signal(false);
  const running = signal(false);
  const focused = signal(false);
  const stopping = signal(false);
  const status = signal("");
  const height = signal(242);
  let client: LocalTerminal | undefined;
  let completion: Promise<void> | undefined;
  let sink: TerminalRef | undefined;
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

  function attach(view: TerminalRef, focus: () => void) {
    sink = view;
    if (chunks.length) view.write(chunks.join("").replace(queries, ""));
    // Returning to a conversation or reopening the window keeps typing in
    // the composer until the user deliberately focuses the terminal.
    if (focusRequested) focus();
    focusRequested = false;
    return () => {
      if (sink === view) {
        sink = undefined;
        focused.set(false);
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

  async function run() {
    try {
      client = new LocalTerminal(project.path, project.identity);
      status.set(await client.run(rows, cols, output));
    } catch (e) {
      status.set(e instanceof Error ? e.message : String(e));
    } finally {
      client?.dispose();
      client = undefined;
      stopping.set(false);
      running.set(false);
    }
  }

  function start() {
    if (running()) return;
    status.set("");
    chunks = [];
    length = 0;
    sink?.reset();
    running.set(true);
    completion = run();
  }

  function toggle() {
    focusRequested = !open();
    if (focusRequested && !status() && !running()) start();
    open.update((show) => !show);
  }

  // Type a saved command into this chat's shell. The PTY queues it until the
  // shell is ready, and its output and lifetime follow the terminal.
  function execute(command: string) {
    if (stopping()) return;
    if (!running()) start();
    focusRequested = !open();
    open.set(true);
    input(command + "\r");
  }

  function stop() {
    if (client && !stopping()) {
      stopping.set(true);
      client.stop();
    }
    return completion;
  }

  return { open, running, focused, stopping, status, height, attach, resize, input, start, toggle, execute, stop };
}
