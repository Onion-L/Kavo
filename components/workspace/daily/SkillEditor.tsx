import { cleanup, effect, keymap, View } from "nsh";
import {
  baseKeymap, createRichEditor, defineExtension, Document, HardBreak, History, Paragraph, richExtension,
  RichEditor, type RichEditorPastedFiles, type RichNodeJSON,
} from "nsh/base";
import { Tooltip } from "../../ui";
import { font, Icon, Label } from "../controls";
import type { Daily } from "../daily";

export type Skill = Awaited<ReturnType<Daily["prompts"]>>[number];
export type ComposerRef = { focus(): void; setSelection(offset: number): void };

// The disk and CLI representation is plain "$name". The editor alone treats
// a selected mention as a single unit when moving the caret or deleting.
function documentOf(text: string, skills: Skill[], caret = text.length) {
  let position = 1, offset = 0;
  const content = text.split("\n").map((line) => {
    const nodes: RichNodeJSON[] = [];
    let start = 0;
    function plain(end: number) {
      if (end > start) nodes.push({ type: "text", text: line.slice(start, end) });
    }
    for (const match of line.matchAll(/(?:^|\s)\$/g)) {
      const at = match.index + match[0].length - 1;
      if (at < start) continue;
      const skill = skills.find((s) => line.startsWith(s.name, at + 1) &&
        !/[\p{L}\p{N}_.:-]/u.test(line[at + 1 + s.name.length] ?? ""));
      if (!skill) continue;
      plain(at);
      nodes.push({ type: "skill", attrs: { name: skill.name } });
      start = at + skill.name.length + 1;
      if (offset + at < caret) position -= Math.min(skill.name.length, caret - offset - at - 1);
    }
    plain(line.length);
    offset += line.length + 1;
    if (offset <= caret) position++;
    return { type: "paragraph", content: nodes };
  });
  return { doc: { type: "doc", content }, position: position + caret };
}

export function SkillEditor(p: {
  value: string; skills: Skill[]; height: number; maxSize: number;
  ref: (node: ComposerRef) => void; edit: (value: string) => void;
  size: (height: number) => void; paste: (paste: RichEditorPastedFiles) => void;
  focus: (focused: boolean) => void; compose: (composing: boolean) => void;
  submit: () => void; enter: boolean;
}) {
  const skill = defineExtension({
    name: "skill",
    node: {
      group: "inline", inline: true, atom: true, selectable: false,
      attrs: { name: {} }, renderText: "${name}",
      toDOM: ["span", { attr: "name" }],
    },
    addNodeView: () => (node) => {
      const name = String(node.node.attrs.name);
      const item = p.skills.find((s) => s.name === name);
      return (
        <View testID={"skill-" + name} class="flex-row items-center px-1.5 gap-1 rounded-md h-[21px] bg-[#27374A]"
          tooltip={<Tooltip>{[item?.description, item?.key].filter(Boolean).join("\n")}</Tooltip>}>
          <Icon name="prompt" size={13} color="#9BC9FF" />
          <Label literal size={13} weight={500} color="#B8D9FF">{name}</Label>
        </View>
      );
    },
  });
  const initial = documentOf(p.value, p.skills);
  const editor = createRichEditor({
    extensions: [Document, Paragraph, richExtension("text"), HardBreak, History, skill],
    plugins: [baseKeymap()],
    doc: initial.doc,
    selection: { type: "text", anchor: initial.position, head: initial.position },
  });
  let value = p.value;
  cleanup(() => editor.dispose());
  effect(() => {
    if (p.value === value) return;
    value = p.value;
    editor.setContent(documentOf(value, p.skills).doc);
  });
  effect(() => {
    if (p.enter) return keymap.bind("enter", p.submit, { when: "always", overFocused: true });
  });
  return (
    <RichEditor
      testID="message"
      accessibilityLabel="Message"
      editor={editor}
      autoFocus
      ref={(view) => p.ref({
        focus: () => view.focus(),
        setSelection: (offset) => {
          const { position } = documentOf(p.value, p.skills, offset);
          view.setSelection(position, position);
        },
      })}
      class="mx-2"
      style={{ height: p.height }}
      styles={{
        content: { fontFamily: font.regular, fontSize: 14, lineHeight: 24, color: "#FAFAFA" },
        nodes: { paragraph: { margin: 0 } },
      }}
      pasteMaxSize={p.maxSize}
      onPasteFiles={(e) => {
        if (e.paste.text) editor.pasteText(e.paste.text);
        p.paste(e.paste);
      }}
      onContentSizeChange={(e) => p.size(e.contentSize.height)}
      onCompositionChange={(e) => p.compose(e.composing)}
      onFocus={() => p.focus(true)}
      onBlur={() => p.focus(false)}
      onChange={() => {
        const text = editor.getText();
        if (text === value) return;
        value = text;
        p.edit(text);
      }}
    />
  );
}
