import { Scroll, View } from "nsh";
import { Editor, TextView, type EditorDecoration } from "nsh/base";
import { font } from "../controls";
import { Body } from "../overlays";

export const isMarkdown = (path: string) => /\.(md|mdx|markdown|mdown|mkd|mkdn)$/i.test(path);

// NSH colors headings, but leaves list markers, inline code and links as plain text.
function markdownMarks(text: string) {
  const marks: EditorDecoration[] = [];
  let fence = "";
  for (const [line, source] of text.split("\n").entries()) {
    const delimiter = /^ {0,3}(`{3,}|~{3,})/.exec(source)?.[1];
    if (fence) {
      if (delimiter?.startsWith(fence) && source.trim() === delimiter) fence = "";
      continue;
    }
    if (delimiter) {
      fence = delimiter;
      continue;
    }
    const inline = /(`[^`]+`)|(\[[^[\]]*\]\([^()]+\))|^ {0,3}(?:[-+*]|\d{1,9}\.)(?=\s)/g;
    for (const match of source.matchAll(inline)) {
      const [value, code, link] = match;
      const start = { line, column: match.index };
      const end = { line, column: match.index + value.length };
      marks.push({ range: { start, end }, token: code ? "string" : link ? "title" : "attr" });
    }
  }
  return marks;
}

export function FilePreview(p: { path: string; text: string; rendered: boolean }) {
  return (
    <View testID="file-preview" class="flex-1 min-h-0">
      <If when={p.text} else={<View class="p-4"><Body>Empty file</Body></View>}>
        <If when={isMarkdown(p.path) && p.rendered} else={
          <Editor
            testID="file-source"
            class="flex-1 min-h-0 bg-[#161616] text-[#DEDEDE]"
            accessibilityLabel={p.path}
            value={p.text}
            language={p.path}
            decorations={isMarkdown(p.path) ? markdownMarks(p.text) : undefined}
            readOnly
            highlighting
            lineNumbers
            softWrap
            activeLine={false}
            folding={false}
            scrollBeyondLastLine={false}
            fontFamily={font.mono}
            fontSize={12.5}
            lineHeight={20}
            classes={{
              gutter: "bg-[#161616]",
              lineNumber: "text-[#858585]",
              content: "text-[#DEDEDE]",
            }}
          />
        }>
          <Scroll class="flex-1" contentClass="w-full px-4 pb-4">
            <TextView
              testID="file-markdown"
              markdown={p.text}
              selectable
              links="report"
              options={{ html: false, images: false }}
              codeBlockActions={[{ id: "copy", label: "复制代码" }]}
              styles={{
                root: { fontFamily: font.regular, fontSize: 14, lineHeight: 23, color: "#DEDEDE" },
                code: { fontFamily: font.mono, fontSize: 12, backgroundColor: "#FFFFFF12" },
                codeBlock: { backgroundColor: "#101010", borderRadius: 8, padding: 10 },
                codeBlockCode: { fontFamily: font.mono, fontSize: 12, lineHeight: 19 },
                link: { color: "#ACC3FC" },
              }}
            />
          </Scroll>
        </If>
      </If>
    </View>
  );
}
