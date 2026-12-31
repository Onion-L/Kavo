import { cleanup, keymap, signal, View } from "nsh";
import { Dialog } from "nsh/base";
import { Application, Window } from "nsh/desktop";
import { Label, tones } from "../controls";
import { Body, Pill } from "../overlays";

type ExitWorkspace = {
  ready(): boolean;
  initialized: Promise<void>;
  unsaved(): string;
  active(): boolean;
  saveOnClose(): Promise<boolean>;
  saveConflict(): boolean;
  stopAll(): Promise<boolean>;
};

export function createQuit(app: ExitWorkspace) {
  const open = signal(true);
  const phase = signal<"idle" | "confirm" | "stopping" | "saving" | "failed">("idle");
  const pending = () => phase() !== "idle";
  const waiting = () => phase() === "stopping" || phase() === "saving";
  function reopen() {
    open.set(true);
    Window.get("main")?.focus();
  }
  async function closeWindow() {
    open.set(false);
    if (app.ready() && !(await app.saveOnClose()) && !pending()) reopen();
  }
  function back() {
    if (waiting() || !pending()) return;
    phase.set("idle");
    Application.cancelQuitRequest();
  }
  async function finish(stop: boolean) {
    if (waiting()) return;
    phase.set(stop ? "stopping" : "saving");
    await app.initialized;
    if (!app.ready()) return Application.quit();
    if (app.active() && !stop) {
      phase.set("confirm");
      reopen();
      return;
    }
    const saved = await (stop && app.active() ? app.stopAll() : app.saveOnClose()).catch(() => false);
    if (saved && !app.unsaved() && !app.active()) return Application.quit();
    phase.set(app.active() ? "confirm" : "failed");
    reopen();
  }
  const conflict = () => phase() === "failed" && app.saveConflict() && !app.active();
  function confirm() {
    if (conflict()) return Application.quit();
    if (pending()) void finish(app.active());
  }
  function request() {
    if (!pending()) void finish(false);
  }
  Application.setQuitMode("explicit");
  cleanup(Application.on("reopen", reopen));
  cleanup(Application.on("quitRequest", request));
  Application.setQuitRequestOptions({ system: true });
  return { open, closeWindow, pending, phase, waiting, conflict, request, back, confirm, app };
}

export function QuitDialog(p: { quit: ReturnType<typeof createQuit> }) {
  const { app, phase, waiting, conflict, back, confirm } = p.quit;
  keymap.bind("escape", back, { when: "always", overFocused: true });
  const title = () => {
    if (phase() === "stopping") return "正在停止任务并保存…";
    if (phase() === "saving") return "正在保存…";
    if (phase() === "failed") return "保存失败，尚未退出";
    return app.active() ? "停止所有任务并退出 Kavo？" : "任务已结束，退出 Kavo？";
  };
  const message = () => {
    if (waiting()) return "保存完成后将自动退出。";
    if (conflict()) return "本地记录已在别处更新。退出会丢弃本窗口未保存的草稿和更改，已保存的记录不受影响。可返回复制草稿。";
    if (phase() === "failed") return app.unsaved() || "请重试保存或返回工作区检查。";
    return app.active()
      ? "退出会结束本机终端并中断所有会话中的任务，待审批请求也将失效。返回可让任务继续运行。"
      : "保存当前会话和草稿后退出。";
  };
  return (
    <Dialog
      open
      testID="quit-dialog"
      role="alertdialog"
      animation="none"
      accessibilityLabel={title()}
      accessibilityDescription={message()}
      closeOnEscape={!waiting()}
      closeOnBackdropPress={false}
      onOpenChange={(e) => {
        if (!e.open) back();
      }}
      backdropClass="bg-black/60"
      class="m-auto w-[400px] p-5 gap-4 rounded-[14px] bg-elevated border border-line-strong shadow-xl"
    >
      <Label size={16} weight={500}>
        {title()}
      </Label>
      <Body size={13} color={phase() === "failed" ? tones().error : undefined}>
        {message()}
      </Body>
      <View class="flex-row gap-2 justify-end mt-1">
        <Pill id="quit-return" label="返回" disabled={waiting()} onPress={back} />
        <Pill
          id="quit-confirm"
          label={
            conflict() ? "放弃更改并退出" : app.active() ? "停止并退出" : phase() === "failed" ? "重试保存并退出" : "保存并退出"
          }
          danger={app.active() || conflict()}
          primary
          disabled={waiting()}
          onPress={confirm}
        />
      </View>
    </Dialog>
  );
}
