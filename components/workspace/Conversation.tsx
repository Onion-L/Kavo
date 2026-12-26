import { Clipboard, computed, effect, Scroll, signal, Text, View, type ScrollRef } from "nsh";
import { Button, TextView } from "nsh/base";
import { Tooltip } from "../ui";
import { Action, font, Icon, Label, muted, row, tones } from "./controls";
import { effortLabel, modelLabel } from "./daily/modelLabels";
import type { Message } from "./preview";
import type { Chat, Daily } from "./daily";
import type { Approval, ToolGroup } from "./codex";
import { ChangedFiles, Tools } from "./Tools";

type Props = {
  app: Daily;
  chat: Chat;
  height?: number;
  onFile?: (path: string, changes?: boolean) => void;
  onQuote?: () => void;
};

type Turn = {
  start: number;
  user?: Message;
  tools: ToolGroup[];
  body: { index: number; message: Message }[];
  answer: string;
};

// Only group the presentation. Item ids can be reused across different turns.
function turnsOf(messages: Message[]) {
  const turns: Turn[] = [];
  let turn: Turn | undefined;
  for (const [index, message] of messages.entries()) {
    if (!turn || message.kind === "user") {
      turn = { start: index, tools: [], body: [], answer: "" };
      turns.push(turn);
    }
    if (message.kind === "user") turn.user = message;
    else if (message.kind === "tools") turn.tools.push(message);
    else {
      turn.body.push({ index, message });
      if (message.kind === "reply" && message.text.trim()) turn.answer = message.text;
    }
  }
  return turns;
}

function requestLabel(message: Message) {
  if (message.kind !== "user" || !message.requested) return "";
  const { model, effort, mode } = message.requested;
  return [
    message.confirmed ? modelLabel(message.confirmed) : modelLabel(model) + "（已请求）",
    effort ? effortLabel(effort) + "（已请求）" : "",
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

function Answer(p: { text: string; streaming: boolean; onLink: (url: string) => void }) {
  return (
    <TextView
      markdown={p.text}
      selectable
      links="report"
      options={{ html: false, images: false, streaming: p.streaming }}
      onLinkPress={({ url }) => p.onLink(url)}
      codeBlockActions={[{ id: "copy", label: "复制代码" }]}
      styles={{
        root: {
          fontFamily: font.regular,
          fontSize: 15,
          lineHeight: 26,
          color: "#DEDEDE",
        },
        strong: { color: "#F5F5F5", fontWeight: 600 },
        code: { fontFamily: font.mono, fontSize: 13, backgroundColor: "#FFFFFF12" },
        codeBlock: { backgroundColor: "#101010", borderRadius: 10, padding: 12 },
        codeBlockCode: {
          fontFamily: font.mono,
          fontSize: 12.5,
          lineHeight: 19,
          color: "#E9E9E9",
        },
        link: { color: "#ACC3FC" },
      }}
    />
  );
}

export function Conversation(p: Props) {
  const c = p.chat;
  const turns = computed(() => turnsOf(c.messages()));
  const compact = () => (p.height ?? 900) <= 770;
  const narrow = () => (p.height ?? 900) < 680;
  const copied = signal<{ start: number; text: string }>();
  effect(() => {
    if (!copied()) return;
    const timer = setTimeout(() => copied.set(undefined), 1600);
    return () => clearTimeout(timer);
  });
  async function copy(turn: Turn) {
    const result = await Clipboard.writeText(turn.answer).catch(() => "failed");
    copied.set({
      start: turn.start,
      text:
        result === "written"
          ? "回复已复制"
          : result === "requested"
            ? "已请求复制"
            : "请选中正文复制",
    });
  }
  function quote(text: string) {
    if (p.app.chat() !== c) return;
    c.draft.update(
      (draft) => draft + (draft && !draft.endsWith("\n") ? "\n" : "") + "「" + text + "」\n",
    );
    p.onQuote?.();
  }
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
          class="w-full self-center"
          style={{
            maxWidth: narrow() ? 784 : 814,
            paddingHorizontal: narrow() ? 24 : 39,
            paddingTop: compact() ? 10 : 22,
            paddingBottom: compact() ? 15 : 28,
          }}
          onLayout={() => {
            if (c.follow) end();
            else if (restoring) scroll?.scrollTo({ y: c.scrollY, animated: false });
            restoring = false;
          }}
        >
          <Each of={turns()} key="index">
            {(turn, i) => (
              <View style={{ marginTop: i() ? (compact() ? 14 : 29) : 0 }}>
                <If when={turn().user}>
                  {(user) => (
                    <View testID={"message-" + turn().start}>
                      <View
                        class="self-end max-w-[89%] rounded-2xl bg-[#282828]"
                        style={{
                          paddingHorizontal: compact() ? 16 : 17,
                          paddingVertical: compact() ? 10 : 11,
                        }}
                        selectable
                      >
                        <Text
                          style={{
                            fontFamily: font.regular,
                            color: "#F3F3F3",
                            fontSize: 15,
                            lineHeight: 25,
                          }}
                        >
                          {user().text}
                        </Text>
                      </View>
                      <View
                        class="flex-row items-center gap-2 h-5"
                        style={{
                          marginTop: compact() ? 12 : 24,
                          marginBottom: compact() ? 6 : 11,
                        }}
                        tooltip={<Tooltip>{requestLabel(user())}</Tooltip>}
                      >
                        <Icon name="codex" size={17} color="#E6E6E6" />
                        <Label color="#EFEFEF" size={14} weight={500}>
                          Codex
                        </Label>
                        <Label literal flex middle color="#929292" size={12.5}>
                          {requestLabel(user())}
                        </Label>
                      </View>
                    </View>
                  )}
                </If>
                <View class={compact() ? "gap-[7px]" : "gap-[11px]"}>
                  <If when={turn().tools.length}>
                    <Tools group={turn().tools} approvals={c.codex.approvals()} />
                  </If>
                  <Each of={turn().body} key="index">
                    {(item) => (
                      <View testID={"message-" + item().index}>
                        <If when={item().message.kind === "reply"}>
                          <Answer
                            text={item().message.text}
                            streaming={c.codex.busy() && item().index === c.messages().length - 1}
                            onLink={(url) => link(p, url)}
                          />
                        </If>
                        <If
                          when={item().message.kind === "error" || item().message.kind === "status"}
                        >
                          <Text
                            style={{
                              fontFamily: font.regular,
                              fontSize: 13,
                              lineHeight: 21,
                              color:
                                item().message.kind === "error" ? tones().error : tones().muted,
                            }}
                          >
                            {item().message.text === "Stopped"
                              ? "已停止"
                              : item().message.text === "Codex finished without a text reply."
                                ? "Codex 已结束本轮，没有文字回复。"
                                : item().message.text}
                          </Text>
                        </If>
                      </View>
                    )}
                  </Each>
                  <If when={turn().tools.length && p.onFile}>
                    <ChangedFiles
                      groups={turn().tools}
                      root={c.project.path}
                      compact={compact()}
                      onFile={p.onFile!}
                    />
                  </If>
                  <If when={turn().answer && !(c.codex.busy() && i() === turns().length - 1)}>
                    <View class="flex-row gap-px items-center" style={{ marginLeft: -5 }}>
                      <Action
                        label="复制回复"
                        size={26}
                        glyphSize={14}
                        icon="copy"
                        onPress={() => void copy(turn())}
                      />
                      <Action
                        label="引用到输入框"
                        size={26}
                        glyphSize={14}
                        icon="chat"
                        onPress={() => quote(turn().answer)}
                      />
                      <If when={copied()?.start === turn().start}>
                        <Label size={11.5} color="#929292">
                          {copied()?.text}
                        </Label>
                      </If>
                    </View>
                  </If>
                </View>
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
          class="absolute self-center items-center justify-center bottom-2 rounded-full size-8 bg-[#272727] border border-[#444444] shadow-lg"
          accessibilityLabel="回到底部"
          tooltip={<Tooltip>回到底部</Tooltip>}
          onPress={end}
        >
          <Icon name="bottom" size={17} color="#DDDDDD" />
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
      class="bg-[#222222] border border-[#474747] rounded-xl p-3 gap-2 mb-2"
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
          <Text style={{ fontFamily: font.mono, fontSize: 12.5, lineHeight: 19, color: "#E9E9E9" }}>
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
              class="px-3 py-2 bg-[#333333] hover:bg-[#444444] rounded-lg disabled:opacity-40"
              testID={"decide-" + choice()}
              disabled={!!chat.codex.answering()}
              onPress={() => {
                if (chat.codex.approvals()[0] === request) app.answer(chat, request.id, choice());
              }}
            >
              <Label size={13} color={choice() === "allow" ? "#ACC3FC" : "#E9E9E9"}>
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
