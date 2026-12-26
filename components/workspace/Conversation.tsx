import { Clipboard, Scroll, signal, Text, View, type ScrollRef } from "nsh";
import { Button, TextView } from "nsh/base";
import { Action, font, Label, muted, row, tones } from "./controls";
import type { Message } from "./preview";
import type { Chat, Daily } from "./daily";
import type { Approval } from "./codex";
import { Tools } from "./Tools";

type Props = { app: Daily; chat: Chat; onFile?: (path: string) => void };

function requestLabel(message: Message) {
  if (message.kind !== "user" || !message.requested) return "";
  const { model, effort, mode } = message.requested;
  return [
    message.confirmed || model + "（请求）",
    effort ? effort + "（已请求）" : "",
    mode === "confirm" ? "逐次确认" : "只读",
  ]
    .filter(Boolean)
    .join(" · ");
}

function link(p: Props, url: string) {
  const prefix = p.chat.project.path + "/";
  try {
    const path = decodeURIComponent(url.replace(/^file:\/\//, "").split("#")[0]);
    if (/^[a-z]+:/i.test(path)) {
      void Clipboard.writeText(url);
      p.chat.error.set("外部链接已复制");
      return;
    }
    const file = (path.startsWith(prefix) ? path.slice(prefix.length) : path)
      .replace(/^\.\//, "")
      .replace(/:\d+(:\d+)?$/, "");
    if (file && !file.startsWith("/") && !file.split("/").includes("..")) p.onFile?.(file);
    else p.chat.error.set("请在项目内选择文件");
  } catch {
    p.chat.error.set("无法解析文件路径");
  }
}

export function Conversation(p: Props) {
  const c = p.chat;
  const hover = signal(-1);
  let scroll: ScrollRef;
  const following = signal(c.follow);
  let restoring = true;
  function end() {
    c.follow = true;
    following.set(true);
    scroll?.scrollToEnd({ animated: false });
  }
  return (
    <View class="flex-1 min-h-0">
      <Scroll
        class="flex-1"
        testID="transcript"
        ref={(v) => (scroll = v)}
        onScroll={({ offset, contentSize, size }) => {
          if (restoring) return;
          c.scrollY = offset.y;
          c.follow = contentSize.height - offset.y - size.height < 42;
          following.set(c.follow);
        }}
      >
        <View
          class="w-full max-w-[768px] self-center px-4 pt-[22px] pb-8 gap-5"
          onLayout={() => {
            if (c.follow) end();
            else if (restoring) scroll?.scrollTo({ y: c.scrollY, animated: false });
            restoring = false;
          }}
        >
          <Each of={c.messages()} key="index">
            {(item, i) => (
              <View
                testID={"message-" + i()}
                onMouseEnter={() => hover.set(i())}
                onMouseLeave={() => hover.set(-1)}
              >
                <If when={item().kind === "tools" ? item() : undefined}>
                  {(m) => {
                    const group = m();
                    if (group.kind !== "tools") return null;
                    return <Tools group={group} approvals={c.codex.approvals()} />;
                  }}
                </If>
                <If when={item().kind === "user"}>
                  <View class="items-end gap-1">
                    <View
                      class="self-end max-w-[86%] px-4 py-[10px] rounded-[16px] bg-[#26282B]"
                      selectable
                    >
                      <Text
                        style={{
                          fontFamily: font.regular,
                          color: "#E9EAEC",
                          fontSize: 15,
                          lineHeight: 24,
                        }}
                      >
                        {item().text}
                      </Text>
                    </View>
                    <Label color={muted} literal size={11}>
                      {requestLabel(item())}
                    </Label>
                  </View>
                </If>
                <If when={item().kind === "reply"}>
                  <View class="gap-1">
                    <View class={row + " gap-2 h-7"}>
                      <Label size={12} color={muted}>
                        Codex
                      </Label>
                      <If when={hover() === i()}>
                        <Action
                          label="复制回复"
                          size={24}
                          icon="copy"
                          onPress={() => void Clipboard.writeText(item().text)}
                        />
                      </If>
                    </View>
                    <TextView
                      markdown={item().text}
                      selectable
                      links="report"
                      options={{ html: false, images: false }}
                      onLinkPress={({ url }) => link(p, url)}
                      codeBlockActions={[{ id: "copy", label: "复制代码" }]}
                      styles={{
                        root: {
                          fontFamily: font.regular,
                          fontSize: 15,
                          lineHeight: 24,
                          color: "#E9EAEC",
                        },
                        code: { fontFamily: font.mono, fontSize: 12.5, backgroundColor: "#26282B" },
                        codeBlock: { backgroundColor: "#101113", borderRadius: 10, padding: 12 },
                        codeBlockCode: {
                          fontFamily: font.mono,
                          fontSize: 12.5,
                          lineHeight: 19,
                          color: "#E9EAEC",
                        },
                        link: { color: "#7ADBC3" },
                      }}
                    />
                  </View>
                </If>
                <If when={item().kind === "error" || item().kind === "status"}>
                  <Text
                    style={{
                      fontFamily: font.regular,
                      fontSize: 13,
                      lineHeight: 21,
                      color: item().kind === "error" ? tones().error : tones().muted,
                    }}
                  >
                    {item().text === "Stopped"
                      ? "已停止"
                      : item().text === "Codex finished without a text reply."
                        ? "Codex 已结束本轮，没有文字回复。"
                        : item().text}
                  </Text>
                </If>
              </View>
            )}
          </Each>
          <If when={c.busy()}>
            <Label color={muted} size={12}>
              {c.codex.stopping()
                ? "正在停止…"
                : c.codex.approvals().length
                  ? "等待你确认"
                  : c.codex.status() === "working"
                    ? "Codex 正在处理…"
                    : "正在连接 Codex…"}
            </Label>
          </If>
        </View>
      </Scroll>
      <If when={!following()}>
        <Button
          class="absolute self-center bottom-2 rounded-full px-3 py-2 bg-[#303235]"
          onPress={end}
        >
          <Label size={12}>回到底部</Label>
        </Button>
      </If>
    </View>
  );
}

const labels: Record<string, string> = {
  allow: "允许一次",
  deny: "拒绝",
  cancel: "拒绝并停止",
};

function Request(p: Props & { request: Approval }) {
  const { chat, app, request } = p;
  return (
    <View
      testID="approval-bar"
      class="bg-[#222426] border border-[#494640] rounded-xl p-3 gap-2 mb-2"
    >
      <View class={row + " gap-2"}>
        <Label weight={500} flex>
          {request.title}
        </Label>
        <Label size={12} color={muted}>
          {"Codex · " + chat.codex.approvals().length + " 项待确认"}
        </Label>
        <Action label="停止" icon="stop" onPress={() => app.cancel(chat)} />
      </View>
      <Scroll class="max-h-[125px]">
        <View selectable>
          <Text style={{ fontFamily: font.mono, fontSize: 12.5, lineHeight: 19, color: "#E9EAEC" }}>
            {[request.target, request.patch, request.reason, request.cwd]
              .filter(Boolean)
              .join("\n")}
          </Text>
        </View>
      </Scroll>
      <View class={row + " gap-2 justify-end"}>
        <Each of={request.choices.filter((option) => labels[option])}>
          {(choice) => (
            <Button
              class="px-3 py-2 bg-[#333538] hover:bg-[#444649] rounded-lg disabled:opacity-40"
              testID={"decide-" + choice()}
              disabled={!!chat.codex.answering()}
              onPress={() => {
                if (chat.codex.approvals()[0] === request) app.answer(chat, request.id, choice());
              }}
            >
              <Label size={13} color={choice() === "allow" ? "#7ADBC3" : "#E9EAEC"}>
                {labels[choice()]}
              </Label>
            </Button>
          )}
        </Each>
      </View>
    </View>
  );
}

export function Decision(p: Props) {
  const c = p.chat;
  return (
    <View>
      <Each of={c.codex.approvals().slice(0, 1)}>
        {(request) => <Request app={p.app} chat={c} request={request()} />}
      </Each>
      <If when={c.codex.needsReview()}>
        <View class="bg-[#30291E] rounded-xl px-4 py-3 mb-2 gap-2">
          <Text
            style={{ fontFamily: font.regular, fontSize: 13, lineHeight: 20, color: "#F3CE99" }}
          >
            {"结果未知，已暂停发送。先核对原线程及项目文件，避免重复执行。\n" +
              c.project.path +
              (c.codex.threadId() ? "\nCodex · " + c.codex.threadId() : "")}
          </Text>
          <Button
            testID="acknowledge"
            class="self-start py-1"
            onPress={() => void p.app.acknowledge(c)}
          >
            <Label size={13}>我已核对，解除限制</Label>
          </Button>
        </View>
      </If>
    </View>
  );
}
