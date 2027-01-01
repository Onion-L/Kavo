import { isolatedStore } from "./isolatedStore";
import { mount, signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import { Window } from "nsh/desktop";
import { restoreTools, trackTools } from "../components/workspace/codex";
import { withMessage } from "../components/workspace/turns";
import { Decision } from "../components/workspace/Conversation";
import { ProgressDock } from "../components/workspace/daily/ProgressDock";
import { createDaily, isStandalone } from "../components/workspace/daily";
import { createQuit, QuitDialog } from "../components/workspace/daily/Quit";
import type { Recovery } from "../components/workspace/contracts";

function Flow() {
  const store = isolatedStore();
  let onCommit: (() => void) | undefined;
  const saveChanges = async (json: string): Promise<void> => {
    await store.saveChanges(json);
    if (onCommit && JSON.parse(json).snapshot.sessions[0]?.turns.at(-1)?.status === "pending") {
      onCommit();
      onCommit = undefined;
    }
  };
  const app = createDaily({ isolated: true, saveChanges });
  const quit = createQuit(app);
  const fresh = signal(false);
  let count = 0;
  let soloId = "";
  let projectId = "";
  let previousApproval = "";
  const disk = signal("");
  const path = signal("");
  const c = () => app.chat()!;
  const command = (label: string, action: () => void) => (
    <Button onPress={action}>
      <Text>{label}</Text>
    </Button>
  );
  function send(value: string) {
    c().draft.set(value);
    void app.send(c());
  }
  async function openCode(standalone: boolean) {
    app.setCommand(path() + "/acp.py", "opencode");
    const codex = app.providerCommand("codex")();
    try {
      app.setCommand("/missing-test-codex");
      const project = app.projects().find((p) => p.path === path());
      const created = await (standalone ? app.standalone() : project ? app.create(project) : app.add(path()));
      if (!created) return;
      if (standalone && !soloId) soloId = c().id;
      count = app.sessions().length;
      fresh.set(true);
      await app.loadProvider(c(), "opencode");
      app.apply(c(), "local/basic", "", "opencode");
    } finally {
      app.setCommand(codex);
    }
  }
  const body = () => (
    <View class="flex-1">
      <Input testID="root" class="h-8" value={path()} onChange={(e) => path.set(e.value)} />
      <Text>{app.error() || app.unsaved() || (app.ready() ? "ready" : "loading")}</Text>
      <View class="flex-row gap-2">
        {command("open-existing", () => fresh.set(!!app.chat()))}
        {command("clear-selection", () => app.chat.set(undefined))}
        {command("project-switch", async () => {
          const chat = c();
          chat.codex.quotaPlan.set("Previous");
          chat.codex.quota.set([{ id: "old", label: "Previous limit", percent: 90 }]);
          app.setCommand(path() + "/acp.py", "opencode");
          await app.loadProvider(chat, "opencode");
          if (!app.apply(chat, "local/basic", "", "opencode")) return;
          const transfer = chat.handoff();
          if (!transfer?.context.includes("final3") || transfer.settings.mode !== "confirm") return;
          chat.handoff.set({ ...transfer, context: "edited excerpt" });
          send("new-opencode");
        })}
        {command("acp-project", () => void openCode(false))}
        {command("acp-standalone", () => void openCode(true))}
        {command("acp-check-quit", async () => {
          const { snapshot, receipts }: Recovery = JSON.parse(await store.exportHistory());
          const rows = snapshot!.sessions.slice(0, 2).map((row) => {
            if (receipts.some((r) => r.sessionId === row.id) || row.needsReview || row.turns.length !== 1) return "unsettled";
            const turn = row.turns[0];
            const reply = turn.items.find((item) => item.kind === "reply");
            return [row.bindings[0]?.threadId, turn.status, reply?.kind === "reply" ? reply.text : ""].join("/");
          });
          disk.set("saved=" + rows.join("|"));
        })}
        <Text>{disk() || (c()?.codex.quotaPlan() || c()?.codex.quota().length ? "prior-quota" : "")}</Text>
      </View>
      {command("add", () => {
        app.setCommand(path() + "/app-server.sh");
        const project = app.projects().find((p) => p.path === path());
        void (project ? app.create(project) : app.add(path())).then(() => {
          count = app.sessions().length;
          projectId = c().id;
          fresh.set(true);
        });
      })}
      {command("standalone", async () => {
        app.setCommand(path() + "/app-server.sh");
        if (await app.standalone()) {
          count = app.sessions().length;
          soloId = c().id;
          fresh.set(true);
        }
      })}
      <If when={fresh() && app.chat()}>
        <If when={c().codex.harness() === "opencode"}>
          <If when={isStandalone(c().project)}>
            <View class="flex-row gap-2">
              {command("cut", () => {
                c().codex.mode.set("confirm");
                send("cut-edit");
              })}
              {command("quit-edit", () => {
                c().codex.mode.set("confirm");
                send("quit-edit");
              })}
              {command("quit-stream", async () => {
                await app.loadProvider(c(), "opencode");
                app.apply(c(), "local/basic", "", "opencode");
                send("quit-stream");
              })}
              {command("acp-edit", () => {
                disk.set("");
                c().codex.mode.set("confirm");
                send("edit-flag");
              })}
              {command("acp-forged", () => {
                c().codex.mode.set("confirm");
                send("forged-option");
              })}
              {command("acp-read-flag", async () => {
                disk.set("flag=" + JSON.stringify(await app.read(c(), "flag.txt")));
              })}
              {command("auto", () => {
                c().codex.mode.set("autoEdit");
                send("auto-command");
              })}
              {command("full", () => {
                c().codex.mode.set("fullAccess");
                send("full-access");
              })}
              {command("create", () => {
                c().codex.mode.set("confirm");
                send("create-flag");
              })}
              {command("acp-remember", () => {
                previousApproval = c().codex.approvals()[0].id;
              })}
              {command("acp-late-allow", () => {
                app.answer(c(), previousApproval, "allow");
              })}
              <Text>{"choices=" + (c().codex.approvals()[0]?.choices.slice().sort().join(",") ?? "")}</Text>
            </View>
          </If>
          <View class="flex-row gap-2">
            {command("login-error", async () => {
              if (await app.attach(c(), "acp.py")) send("login-expired");
            })}
            {command("null-error", () => send("null-error"))}
            {command("acp-auto-compact", async () => {
              const chat = c();
              chat.draft.set("auto-compact");
              await app.send(chat);
              const { snapshot }: Recovery = JSON.parse(await store.exportHistory());
              const turn = snapshot!.sessions.find((s) => s.id === chat.id)!.turns.at(-1)!;
              if (turn.items.some((item) => item.nativeId === "summary")) return;
              disk.set([turn.status, ...turn.items.map((i) => i.kind === "reply" ? i.text : i.kind)].join("|"));
            })}
            {command("acp-compact", async () => {
              const chat = c();
              await app.attach(chat, "acp.py");
              chat.draft.set("保留原文");
              await app.send(chat, true);
              const { snapshot }: Recovery = JSON.parse(await store.exportHistory());
              const row = snapshot!.sessions.find((s) => s.id === chat.id)!;
              const last = row.turns.at(-1)!;
              const u = chat.codex.usage();
              disk.set(["compact", last.status, last.items.map((i) => i.kind).join(","),
                u?.used, u?.size, row.draft.text, row.draft.files.join(",")].join("|"));
            })}
            {command("both-results", () => send("both-results"))}
            {command("config-conflict", () => {
              app.apply(c(), "local/conflict", "");
              send("保留原文");
            })}
            <Text>{"refs=" + c().files().join(",")}</Text>
          </View>
          <View class="flex-row gap-2">
            {command("acp-replaced", async () => {
              const chat = c();
              const original = chat.command;
              chat.command = path() + "/no-launch.sh";
              await app.loadProvider(chat, "opencode", true);
              chat.command = original;
              disk.set("replaced=" + chat.modelError());
            })}
            {command("acp-probe", () => send("process-probe"))}
            {command("acp-refuse-close", () => send("refuse-close"))}
            {command("acp-alternate", () => send("alternate-session"))}
            {command("acp-first", () => send("你好"))}
            {command("acp-cancel-before-dispatch", () => {
              const chat = c();
              onCommit = () => app.cancel(chat);
              send("保留原文");
            })}
            {command("acp-next", () => {
              c().codex.mode.set("confirm");
              app.apply(c(), "local/smart", "high");
              send("第二轮");
            })}
            {command("acp-reference", async () => {
              if (await app.attach(c(), "acp.py")) send("读取\n文件");
            })}
            {command("acp-stale", () => {
              app.apply(c(), "local/stale", "");
              send("保留原文");
            })}
            {command("acp-inspect", async () => {
              await app.flush();
              const { snapshot, receipts }: Recovery = JSON.parse(await store.exportHistory());
              const row = snapshot!.sessions.find((s) => s.id === c().id)!;
              const binding = row.bindings[0];
              if (receipts.some((r) => r.sessionId === row.id)) return;
              if (!binding) return disk.set("acp-unbound");
              if (binding.id !== row.activeBindingId || row.turns.some((t) => t.bindingId !== binding.id)) return;
              if (row.turns.at(-1)?.status === "notSent") return disk.set("disk=notSent/" + row.draft.text);
              if (binding.threadId !== c().codex.threadId()) return;
              disk.set("acp=" + [binding.harness, binding.threadId, ...row.turns.map((t) => t.status)].join("|"));
            })}
          </View>
        </If>
        <If when={isStandalone(c().project)}>
          <Text>{app.projects().some(isStandalone) ? "leaked" : "independent"}</Text>
          <Text>{c().codex.threadId() ? "bound" : "unbound"}</Text>
          <Text>{"next=" + c().codex.mode()}</Text>
          <View class="flex-row gap-2">
            {command("same-peer", async () => {
              app.setCommand(path() + "/app-server.sh", "codex");
              const chat = c();
              await app.loadProvider(chat, "codex");
              app.apply(chat, "local/basic", "", "codex");
            })}
            {command("to-acp", async () => {
              const chat = c();
              await app.loadProvider(chat, "opencode", true);
              app.apply(chat, "local/basic", "", "opencode");
            })}
            {command("to-claude", async () => {
              const chat = c();
              const staged = chat.handoff();
              if (staged?.target === "codex") chat.handoff.set({
                ...staged, context: "only for Codex", settings: { ...staged.settings, mode: "confirm" },
              });
              app.setCommand(path() + "/claude.py", "claude");
              await app.loadProvider(chat, "claude");
              if (!app.apply(chat, "local/basic", "high", "claude")) return;
              const transfer = chat.handoff();
              if (transfer?.target !== "claude" || transfer.settings.mode !== "confirm") return;
              send("claude-ask");
            })}
            {command("continue-claude", () => send("follow-up"))}
            {command("resume-codex", () => send("handoff-return"))}
            {command("to-codex", () => send("handoff-codex"))}
            {command("back-acp", () => send("handoff-opencode"))}
            {command("reject-switch", () => send("reject-turn"))}
            {command("cancel-switch", () => app.cancelHandoff(c()))}
            {command("check-switch", async () => {
              await app.flush();
              const { snapshot, receipts }: Recovery = JSON.parse(await store.exportHistory());
              const row = snapshot!.sessions.find((s) => s.id === c().id)!;
              const bindings = row.bindings;
              const active = bindings.find((b) => b.id === row.activeBindingId);
              if (receipts.some((r) => r.sessionId === row.id) || !active || bindings.some((b) => b.threadId !== "a")) return;
              const events = row.turns.map((v) => bindings.find((b) => b.id === v.bindingId)?.harness + "-" + v.status);
              disk.set([active.harness, bindings.length, ...events].join("/"));
            })}
            <Text>{"target=" + (c().handoff()?.target ?? "-")}</Text>
          </View>
          <View class="flex-row gap-2">
            {command("late-other", () => app.answer(c(), previousApproval, "allow"))}
            {command("direct", () => send("expect-low"))}
            {command("edit-default", () => {
              send("expect-low");
              c().codex.selected.set("no-effort");
              c().codex.effort.set("");
              c().codex.mode.set("confirm");
            })}
            {command("removed", () => {
              c().codex.selected.set("removed-model");
              c().codex.effort.set("high");
              send("blocked");
            })}
            {command("switch-cli", async () => {
              app.setCommand("/previous-cli");
              await app.loadModels(c());
              app.apply(c(), "only-here", "high");
              app.setCommand(path() + "/app-server.sh");
              send("blocked");
            })}
            {command("save-draft", () => c().draft.set("first draft"))}
            {command("as-project", () => void app.add(c().project.path))}
            {command("check-roots", async () => {
              await app.flush();
              const { snapshot }: Recovery = JSON.parse(await store.exportHistory());
              if (!snapshot) return;
              const [b, a] = snapshot.sessions;
              const first = snapshot.projects.find((p) => p.id === a.projectId);
              const second = snapshot.projects.find((p) => p.id === b.projectId);
              if (
                first &&
                second &&
                isStandalone(first) &&
                isStandalone(second) &&
                first.path !== second.path &&
                first.identity !== second.identity &&
                a.draft.id !== b.draft.id &&
                a.draft.text === "first draft" &&
                a.bindings[0]?.id === a.activeBindingId &&
                b.bindings[0]?.id === b.activeBindingId &&
                a.activeBindingId !== b.activeBindingId
              )
                disk.set("separate-roots");
            })}
          </View>
        </If>
        <Text>{c().error() || c().modelError() || app.writerConflict(c())?.message}</Text>
        <Text>{c().codex.selected() + "/" + c().codex.effort()}</Text>
        <Text>
          {c()
            .codex.options()
            .map((m) => m.id)
            .join(",")}
        </Text>
        <Text>{c().codex.model() + " requested " + c().codex.appliedEffort()}</Text>
        <Text>{"draft=" + c().draft()}</Text>
        <Text>{c().codex.stopping() ? "stopping" : c().busy() ? "running" : c().codex.needsReview() ? "unknown" : "idle"}</Text>
        <Text>{"goal=" + (c().codex.goal() ? c().codex.goal()!.status + "/" + c().codex.goal()!.objective : "none")}</Text>
        <Text>
          {"messages=" +
            c()
              .messages()
              .map((m) => m.text)
              .join("|")}
        </Text>
        {command("high", () => app.apply(c(), "only-here", "high"))}
        {command("invalid", () => app.apply(c(), "no-effort", "high"))}
        {command("default", () => app.apply(c(), "no-effort", ""))}
        {command("submit", () => send("expect-high"))}
        {command("change-during-send", () => {
          send("expect-high");
          app.apply(c(), "no-effort", "");
          c().codex.mode.set("confirm");
        })}
        {command("during-commit", () => {
          onCommit = () => app.setCommand("/missing-command");
          send("expect-high");
        })}
        {command("change-source", () => {
          send("expect-high");
          app.setCommand("/missing-command");
        })}
        <Text>{"policy=" + c().codex.appliedMode()}</Text>
        {command("again", () => send("expect-default"))}
        {command("disconnect", () => send("drop-before-id"))}
        {command("reviewed", () => void app.acknowledge(c()))}
        <Each of={app.chat() ? [c()] : []}>
          {(current) => (
            <>
              <Decision app={app} chat={current()} />
              <ProgressDock chat={current()} />
            </>
          )}
        </Each>
        <View class="flex-row gap-2">
          {command("prior", () => {
            c().messages.set([{ kind: "user", text: "previous" }]);
            trackTools(c()).item("c", {
              action: "Patch",
              target: "old",
              invocation: "old-diff-42",
              cwd: "/",
              state: "done",
              output: "",
            });
          })}
          {command("ask", () => {
            c().codex.mode.set("confirm");
            send("ask-before-completing");
          })}
          {command("progress-demo", () => {
            c().codex.todos.set([
              { title: "Baseline tests + research Kavo data sources", status: "done" },
              { title: "Implement native usage.rs scanner, pricing, aggregation, limits + Rust tests", status: "done" },
              { title: "Implement TS usageData.ts (pricing cache/loader, merge/format) and wire daily.ts + oxlint", status: "done" },
              { title: "Build Usage.tsx dialog UI and add sidebar entry next to Settings", status: "done" },
              { title: "Write Usage.test.tsx (headless UI + pure logic) and run targeted tests", status: "done" },
              { title: "Update docs, run full bun run check, native visual screenshot verification", status: "done" },
            ]);
            const tools = trackTools(c());
            tools.item("bash-1", {
              action: "Run",
              target: "sleep 30",
              invocation: "sleep 30",
              cwd: "/",
              output: "",
              state: "running",
            });
          })}
          <If when={c().codex.todos().length}>
            {command("progress-text", () => {
              c().messages.update((list) => withMessage(list, list.length, { kind: "reply", text: "working" }));
            })}
            {command("progress-finish", () => {
              const group = c().messages().at(-2);
              if (group?.kind !== "tools") throw new Error("Expected a command before the reply");
              const call = group.calls()[0];
              call.update({ ...call.value(), state: "done" });
            })}
          </If>
          {command("B", () => {
            const existing = app.sessions()[0];
            if (app.sessions().length === count) void app.create(existing.project);
            else app.select(app.sessions()[0]);
          })}
          {command("A", () => app.select(app.sessions()[app.sessions().length - count]))}
          {command("first", () => {
            const project = app.sessions().find((session) => session.id === projectId)
              ?? app.sessions().find((session) => !isStandalone(session.project));
            if (project) app.select(project);
          })}
          {command("last", () => {
            const solo = app.sessions().find((session) => session.id === soloId)
              ?? [...app.sessions()].reverse().find((session) => isStandalone(session.project));
            if (solo) app.select(solo);
          })}
          {command("long", () => send("wait-for-stop"))}
          {command("long-output", () => {
            const output = "x".repeat(65535) + "😀";
            const record = restoreTools([
              {
                id: "id",
                action: "Command",
                target: "",
                cwd: "/",
                invocation: "test",
                state: "done",
                output,
              },
            ])
              .calls()[0]
              .value();
            disk.set("output=" + record.output.length + "/" + record.truncated);
          })}
          {command("unicode", () => send("文".repeat(47) + "😀后续正文"))}
          {command("read-title", async () => {
            const { snapshot } = JSON.parse(await store.exportHistory());
            disk.set("title=" + snapshot.sessions[0].title);
          })}
          {command("hold", () => send("hold-terminal"))}
          {command("inspect", async () => {
            await app.flush();
            const { snapshot }: Recovery = JSON.parse(await store.exportHistory());
            const row = snapshot!.sessions.find((s) => s.id === c().id)!;
            const t = row.turns.at(-1);
            const item = t?.items.at(-1);
            if (!t) disk.set("disk=draft/" + row.draft.text);
            else if (item && "text" in item) disk.set("disk=" + t.status + "/" + item.text);
          })}
          {command("slow", () => send("slow-reply"))}
          {command("stop", () => app.cancel(c()))}
        </View>
        <View class="flex-row gap-2">
          {command("goal", () => send("/goal ship it"))}
          {command("goal-show", () => send("/goal"))}
          {command("goal-draft", async () => {
            const chat = c();
            chat.draft.set("保留原文");
            await app.attach(chat, "app-server.sh");
            await app.sendControl(chat, "/goal");
            const { snapshot }: Recovery = JSON.parse(await store.exportHistory());
            const row = snapshot!.sessions.find((s) => s.id === chat.id)!;
            const turn = row.turns.at(-1)!;
            const item = turn.items[0];
            disk.set([row.draft.text, row.draft.files.join(","), turn.consumed.files.length, item.kind === "user" && item.text].join("|"));
          })}
          {command("goal-pause", () => send("/goal pause"))}
          {command("goal-clear", () => send("/goal clear"))}
        </View>
        <Text>{c().messages().at(-1)?.text ?? "empty"}</Text>
        <Text>{"pending=" + app.sessions().filter((x) => x.codex.approvals().length).length}</Text>
        {command("remove-during-import", async () => {
          const file = (name: string) => ({
            name, type: "text/plain", size: 1, arrayBuffer: async () => new TextEncoder().encode("x").buffer,
          }) as File;
          const chat = c();
          await app.attachFiles(chat, [file("old.txt")]);
          const task = app.attachFiles(chat, [file("new.txt")]);
          chat.attachments.set([]);
          await task;
          disk.set("files=" + chat.attachments().map((item) => item.name).join(","));
        })}
        {command("late-reference", async () => {
          c().draft.set("new draft");
          const ok = await app.attach(c(), "app-server.sh", () => false);
          c().draft.set(String(ok) + "/" + c().files().length + "/" + c().draft());
        })}
        {command("lost", () => {
          c().files.set(["../App.tsx"]);
          send("blocked");
        })}
      </If>
      <If when={quit.pending()}>
        <QuitDialog quit={quit} />
      </If>
    </View>
  );
  return (
    <Window
      id="main"
      title="Local test"
      defaultSize={{ width: 720, height: 640 }}
      open={quit.open()}
      closeOnPress={!quit.pending()}
      onOpenChange={(e) => {
        if (!e.open) void quit.closeWindow();
      }}
    >
      {body}
    </Window>
  );
}
mount(Flow);
