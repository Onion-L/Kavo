import { cleanup, computed, effect, linkedSignal, Scroll, signal, View } from "nsh";
import { Button } from "nsh/base";
import { Tooltip } from "../../ui";
import { Action, Label, muted, row, tones } from "../controls";
import type { Chat, Daily } from "../daily";
import { Body, Pill } from "../overlays";
import { displayText } from "../themeBridge";
import { DiffReview } from "./DiffReview";
import type { Finder } from "./FindBar";

type File = {
  path: string;
  oldMode: number | null;
  newMode: number | null;
  before?: string;
  after?: string;
  reason?: "binary" | "large" | "limit";
};
type Review = { files: File[]; omitted: number };

function readReview(raw: string): Review | null {
  const value = JSON.parse(raw) as Review | null;
  if (value === null) return null;
  if (!Array.isArray(value.files) || !Number.isInteger(value.omitted) || value.omitted < 0 ||
      !value.files.every((f) => typeof f.path === "string" &&
        [f.oldMode, f.newMode].every((mode) => mode === null || Number.isInteger(mode)) &&
        (f.reason ? ["binary", "large", "limit"].includes(f.reason)
          : typeof f.before === "string" && typeof f.after === "string"))) {
    throw new Error("无法解析本轮差异。");
  }
  return value;
}

function status(file: File) {
  return file.oldMode === null ? "新增" : file.newMode === null ? "删除" : "修改";
}

function details(file: File) {
  const modes = file.oldMode !== file.newMode && file.oldMode !== null && file.newMode !== null
    ? "权限 " + file.oldMode.toString(8) + " → " + file.newMode.toString(8) : "";
  switch (file.reason) {
    case "binary": return "二进制文件，无法逐行比较";
    case "large": return "单侧超过 256 KiB，未保留正文。";
    case "limit": return "本轮正文已达 1 MiB 上限。";
    default: return file.before === file.after ? modes || status(file) + "空文件" : "";
  }
}

export function TurnReview(p: { app: Daily; chat: Chat; initial?: string; finder?: Finder }) {
  const { app, chat } = p;
  const turns = computed(() => {
    void chat.busy();
    void chat.updated();
    void chat.messages();
    const earlier = chat.log.before();
    return chat.log.turns.map((turn, i) => ({
      key: turn.key, title: "第 " + (earlier + i + 1) + " 轮", prompt: turn.consumed.text,
      eligible: turn.sentAt !== undefined && turn.request.mode !== "readOnly" &&
        ["completed", "interrupted", "failed"].includes(turn.status),
    })).reverse();
  });
  const key = linkedSignal(() => p.initial);
  const turn = () => turns().find((t) => t.key === key());
  const data = signal<Review>();
  const message = signal("");
  const retry = signal(0);
  const index = signal(-1);
  const file = () => data()?.files[index()];
  const full = signal(false);
  function review(i: number) {
    full.set(false);
    index.set(i);
  }
  const target = computed(() => turn()?.eligible ? turn()?.key : undefined);
  effect(() => {
    void retry();
    const id = target();
    review(-1);
    data.set(undefined);
    if (!id) return;
    let cancelled = false;
    cleanup(() => { cancelled = true; });
    message.set("读取历史差异…");
    void app.turnDiff(chat, id).then((raw) => {
      if (cancelled) return;
      const result = readReview(raw);
      if (result) data.set(result);
      message.set(!result ? "本轮没有可用的历史快照。" :
        result.files.length ? "" : "本轮工作区内容没有变化。");
    }).catch(() => {
      if (!cancelled) message.set("读取本轮差异失败。");
    });
  });
  return (
    <View class="flex-1 min-h-0">
      <If when={!turn()} else={
        <View class="flex-1 min-h-0">
          <View class="flex-row items-center gap-1 px-3 h-[38px]">
            <Action label="Back" icon="back" onPress={() => file() ? review(-1) : key.set(undefined)} />
            <View class="flex-1 min-w-0" tooltip={<Tooltip>{file()?.path ?? turn()?.title ?? ""}</Tooltip>}>
              <Label literal middle color={muted} size={12}>{file()?.path ?? turn()?.title}</Label>
            </View>
            <If when={file()}>
              <Action label="上一个文件" icon="left" disabled={index() <= 0} onPress={() => review(index() - 1)} />
              <Action label="下一个文件" icon="right" disabled={index() + 1 >= (data()?.files.length ?? 0)}
                onPress={() => review(index() + 1)} />
            </If>
          </View>
          <If when={file()} else={
            <Scroll class="flex-1">
              <View class="px-3 gap-2 pb-4">
                <Body>只读 · 发送前至结果保存时，可能包含手动或其他工具的更改。</Body>
                <If when={!target()} else={
                  <If when={message()}>
                    <Body>{message()}</Body>
                    <If when={!data() && message() !== "读取历史差异…"}>
                      <View class="items-start">
                        <Pill label="重新读取" onPress={() => retry.update((n) => n + 1)} />
                      </View>
                    </If>
                  </If>
                }>
                  <Body>仅可查看有快照且结果已确认的可写轮次。</Body>
                </If>
                <Each of={data()?.files ?? []}>
                  {(entry, i) => (
                    <Button class={row + " px-2 h-9 gap-2"} testID={"history-file-" + entry().path}
                      accessibilityLabel={status(entry()) + " " + entry().path}
                      tooltip={<Tooltip>{entry().path}</Tooltip>} onPress={() => review(i())}>
                      <Label size={12} color={entry().oldMode === null ? tones().added :
                        entry().newMode === null ? tones().removed : muted}>{status(entry())}</Label>
                      <Label literal flex middle size={12.5}>{entry().path}</Label>
                      <If when={entry().reason}><Label size={12} color={muted}>仅信息</Label></If>
                    </Button>
                  )}
                </Each>
                <If when={data()?.omitted}>
                  <Body>{"仅保留前 128 个文件，另有 " + data()?.omitted + " 个文件未收录。"}</Body>
                </If>
              </View>
            </Scroll>
          }>
            {(item) => (
              <If when={details(item())} else={
                <DiffReview chat={chat} finder={p.finder} markers={app.device.values().diffMarkers} wrap={app.device.values().wordWrap}
                  path={item().path} patch="" stage={turn()?.title + " · " + status(item())}
                  saved={{ key: turn()!.key, before: item().before!, after: item().after! }}
                  full={full()} context={() => full.update((v) => !v)} />
              }>
                <View class="p-3"><Body>{details(item())}</Body></View>
              </If>
            )}
          </If>
        </View>
      }>
        <Scroll class="flex-1">
          <View class="px-3 pt-2 pb-4 gap-1">
            <Body>逐轮查看工作区差异</Body>
            <If when={!turns().length}><Body>还没有已保存的轮次。</Body></If>
            <Each of={turns()} key={(t) => t.key}>
              {(t) => (
                <Button testID={"turn-diff-" + t().key} accessibilityLabel={"查看" + t().title + "差异"}
                  class={row + " px-2 h-10 gap-2"} onPress={() => key.set(t().key)}>
                  <Label size={12} color={muted}>{t().title}</Label>
                  <Label literal flex size={12.5}>{displayText(t().prompt)}</Label>
                  <If when={!t().eligible}><Label color={muted} size={12}>不可用</Label></If>
                </Button>
              )}
            </Each>
          </View>
        </Scroll>
      </If>
    </View>
  );
}
