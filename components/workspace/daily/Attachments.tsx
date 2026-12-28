import { effect, Image, keymap, linkedSignal, Scroll, signal, Text, View } from "nsh";
import { Button, Dialog } from "nsh/base";
import { Tooltip } from "../../ui";
import type { Attachment } from "../contracts";
import type { Daily } from "../daily";
import { Action, font, Icon, Label, muted, foreground } from "../controls";

function Preview(p: { file: Attachment; src: string; close: () => void }) {
  keymap.bind("escape", p.close, { when: "always", overFocused: true });
  return (
    <Dialog
      open
      accessibilityLabel="附件预览"
      onOpenChange={(e) => { if (!e.open) p.close(); }}
      class="m-auto w-[88%] h-[86%] p-3 gap-3 rounded-xl bg-elevated border border-line-strong"
      backdropClass="bg-black/70"
    >
      <View class="flex-row items-center gap-2">
        <Label literal middle flex>{p.file.name}</Label>
        <Label color={muted} size={12}>{Math.ceil(p.file.size / 1024) + " KiB"}</Label>
        <Action label="关闭附件预览" icon="close" onPress={p.close} />
      </View>
      <If when={p.file.mime === "text/plain"} else={
        <Image src={p.src} class="flex-1" style={{ objectFit: "contain" }} />
      }>
        <Scroll class="flex-1 px-2">
          <View selectable>
            <Text style={{ fontFamily: font.mono, fontSize: 13, lineHeight: 21, color: foreground("#EEEEEE") }}>
              {p.src}
            </Text>
          </View>
        </Scroll>
      </If>
    </Dialog>
  );
}

function FileButton(p: { app: Daily; file: Attachment; index: number; remove?: (file: Attachment) => void }) {
  const src = linkedSignal<string>(() => { void p.file; return ""; });
  const error = linkedSignal<boolean>(() => { void p.file; return false; });
  const open = linkedSignal<boolean>(() => { void p.file; return false; });
  const hovered = signal(false);
  const image = () => p.file.mime !== "text/plain";
  effect(() => {
    const file = p.file;
    let current = true;
    void p.app.previewAttachment(file).then(
      (value) => { if (current) src.set(value); },
      () => { if (current) error.set(true); },
    );
    return () => { current = false; };
  });
  return (
    <View
      class="relative"
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
    >
      <Button
        testID={(p.remove ? "attachment-draft-" : "attachment-sent-") + p.index}
        tooltip={<Tooltip>{p.file.name}</Tooltip>}
        accessibilityLabel={p.file.name}
        disabled={error() || !src()}
        class={image() && !error()
          ? "w-[104px] h-[82px] rounded-[10px] border border-[#FFFFFF1F] overflow-hidden bg-[#181818] hover:border-[#FFFFFF38]"
          : "rounded-[10px] border border-[#FFFFFF14] bg-[#FFFFFF0B] hover:bg-[#FFFFFF12]"}
        onPress={() => open.set(true)}
      >
        <If when={image() && !error()} else={
          <View class="flex-row gap-1.5 items-center h-10 max-w-[152px] px-2.5">
            <Icon name={error() ? "info" : "document"} size={15} />
            <View class="shrink">
              <Label literal middle size={12}>{error() ? "附件不可用" : p.file.name}</Label>
            </View>
          </View>
        }>
          <If when={src()}>
            <Image src={src()} class="size-full" style={{ objectFit: "cover" }} onError={() => error.set(true)} />
          </If>
        </If>
      </Button>
      <If when={p.remove}>
        <Button
          class="absolute items-center justify-center rounded-full shadow"
          style={{
            top: -6,
            right: -6,
            width: 22,
            height: 22,
            backgroundColor: hovered() ? "#A6A6A6" : "#808080",
          }}
          accessibilityLabel={"移除 " + p.file.name}
          testID={"remove-attachment-" + p.index}
          onPress={() => p.remove?.(p.file)}
        >
          <Icon name="close" size={12} color="#161616" />
        </Button>
      </If>
      <If when={open()}>
        <Preview file={p.file} src={src()} close={() => open.set(false)} />
      </If>
    </View>
  );
}

export function Attachments(p: { app: Daily; files: Attachment[]; remove?: (file: Attachment) => void }) {
  const row = () => (
    <View class={"flex-row gap-3 items-center " + (p.remove ? "px-2 pt-2 pb-1 pr-3" : "flex-wrap mb-2")}>
      <Each of={p.files}>
        {(file, i) => <FileButton file={file()} index={i()} app={p.app} remove={p.remove} />}
      </Each>
    </View>
  );
  return (
    <If when={p.files.length}>
      <If when={p.remove} else={row()}>
        <Scroll horizontal class="mb-2">{row()}</Scroll>
      </If>
    </If>
  );
}
