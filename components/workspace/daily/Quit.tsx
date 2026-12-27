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
  flush(): Promise<boolean>;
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
    if (app.ready() && !(await app.flush()) && !pending()) reopen();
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
    // A failed load never enabled editing. Leave the original store untouched.
    if (!app.ready()) return Application.quit();
    if (app.active() && !stop) {
      phase.set("confirm");
      reopen();
      return;
    }
    // stopAll waits for each original task and commits its final state.
    const saved = await (stop && app.active() ? app.stopAll() : app.flush()).catch(() => false);
    if (saved && !app.unsaved() && !app.active()) return Application.quit();
    phase.set(app.active() ? "confirm" : "failed");
    reopen();
  }
  function confirm() {
    if (pending()) void finish(app.active());
  }
  Application.setQuitMode("explicit");
  cleanup(Application.on("reopen", reopen));
  cleanup(
    Application.on("quitRequest", () => {
      if (!pending()) void finish(false);
    }),
  );
  Application.setQuitRequestOptions({ system: true });
  return { open, closeWindow, pending, phase, waiting, back, confirm, app };
}

export function QuitDialog(p: { quit: ReturnType<typeof createQuit> }) {
  const { app, phase, waiting, back, confirm } = p.quit;
  keymap.bind("escape", back, { when: "always", overFocused: true });
  const title = () => {
    if (phase() === "stopping") return "正在停止任务并保存…";
    if (phase() === "saving") return "正在保存…";
    if (phase() === "failed") return "保存失败，尚未退出";
    return app.active() ? "停止所有任务并退出 Kavo？" : "任务已结束，退出 Kavo？";
  };
  const message = () => {
    if (waiting()) return "保存完成后将自动退出。";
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
      class="m-auto w-[400px] p-5 gap-4 rounded-[14px] bg-[#1E1E1E] border border-[#FFFFFF24] shadow-xl"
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
            app.active() ? "停止并退出" : phase() === "failed" ? "重试保存并退出" : "保存并退出"
          }
          danger={app.active()}
          primary
          disabled={waiting()}
          onPress={confirm}
        />
      </View>
    </Dialog>
  );
}
