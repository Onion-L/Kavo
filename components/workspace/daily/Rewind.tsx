import { signal, View } from "nsh";
import { Dialog } from "nsh/base";
import type { Turn } from "../contracts";
import type { Chat, Daily } from "../daily";
import { Label, muted, tones } from "../controls";
import { Body, Pill } from "../overlays";
import { displayText } from "../themeBridge";

export type RewindTarget = { chat: Chat; rewind: Turn };

export function RewindDialog(p: { app: Daily; target: RewindTarget; close: () => void }) {
  const { app, target: { chat, rewind } } = p;
  const available = signal<boolean>();
  const error = signal("");
  const waiting = app.managing;
  const first = rewind.items[0];
  const draft = () => chat.draft() || chat.files().length || chat.quotes().length || chat.reviews().length || chat.attachments().length;
  const disabled = () => waiting() || app.rewindBlocked(chat);
  const files = () => !!available() && !app.filesBusy(chat);
  void app.canRestore(chat, rewind).then(available.set, () => available.set(false));
  async function confirm(restore: boolean) {
    if (disabled() || (restore && !files())) return;
    error.set("");
    if (await app.rewind(chat, rewind, restore)) p.close();
    else error.set(app.unsaved() || "无法回退，请核对会话和工作区状态。");
  }
  return (
    <Dialog open role="alertdialog" accessibilityLabel="从这里编辑？"
      closeOnEscape={!waiting()} closeOnBackdropPress={!waiting()}
      onOpenChange={(e) => { if (!e.open && !waiting()) p.close(); }}
      class="m-auto w-[440px] max-w-[94%] p-5 gap-3 rounded-[14px] bg-elevated border border-line-strong shadow-xl"
      backdropClass="bg-black/60">
      <Label size={16} weight={500}>从这里编辑？</Label>
      <Label literal color={muted} size={13}>{first.kind === "user" ? displayText(first.text).split("\n")[0] : ""}</Label>
      <Body size={13}>
        {"将删除这条消息和之后的对话，把原文和附件放回输入框" +
          (draft() ? "，替换当前草稿。" : "。") + "再次发送时将使用新线程，带上此前同一执行端的对话摘录。"}
      </Body>
      <Body size={13} color={files() ? tones().waiting : muted}>
        {available() === undefined ? "正在检查文件恢复点…" : !available() ? "没有可用的文件恢复点，只能回退对话。" :
          !files() ? "请先结束工作区的任务和终端并核对未知结果，再回退文件。" :
          "同时回退文件会撤销你自己的修改，并删除此后新增的未忽略文件。"}
      </Body>
      <If when={error()}><Body size={13} color={tones().error}>{error()}</Body></If>
      <View class="flex-row flex-wrap justify-end gap-2 mt-1">
        <Pill id="rewind-cancel" label="取消" disabled={waiting()} onPress={p.close} />
        <Pill id="rewind-files" label="同时回退文件" danger disabled={disabled() || !files()} onPress={() => void confirm(true)} />
        <Pill id="rewind-keep" label="回退并保留更改" primary disabled={disabled()} onPress={() => void confirm(false)} />
      </View>
    </Dialog>
  );
}
