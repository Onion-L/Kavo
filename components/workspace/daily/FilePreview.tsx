import { Scroll, View, computed } from "nsh";
import { Editor, TextView, type EditorDecoration } from "nsh/base";
import { font, themePalette } from "../controls";
import { withCodeWrap } from "../appearanceTheme";
import { fontSizes, fontWeights } from "../themeBridge";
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

export function FilePreview(p: { path: string; text: string; rendered: boolean; wrap?: boolean; math?: boolean }) {
  const wrap = () => p.wrap ?? true;
  const doc = computed(() => withCodeWrap(
    TextView.parse(p.text, { html: false, images: false, math: p.math ?? true }),
    wrap(),
  ));
  return (
    <View testID="file-preview" class="flex-1 min-h-0">
      <If when={p.text} else={<View class="p-4"><Body>Empty file</Body></View>}>
        <If when={isMarkdown(p.path) && p.rendered} else={
          <Editor
            testID="file-source"
            class="flex-1 min-h-0 bg-canvas text-code-ink"
            accessibilityLabel={p.path}
            value={p.text}
            language={p.path}
            decorations={isMarkdown(p.path) ? markdownMarks(p.text) : undefined}
            readOnly
            highlighting
            lineNumbers
            softWrap={wrap()}
            activeLine={false}
            folding={false}
            scrollBeyondLastLine={false}
            fontFamily={font.code}
            fontSize={fontSizes().code()}
            lineHeight={Math.round(fontSizes().code() * 1.6)}
            classes={{
              gutter: "bg-canvas text-muted-fg",
              lineNumber: "text-muted-fg",
              content: "text-code-ink",
            }}
          />
        }>
          <Scroll class="flex-1" contentClass="w-full px-4 pb-4">
            <TextView
              testID="file-markdown"
              document={doc()}
              selectable
              links="report"
              codeBlockActions={[{ id: "copy", label: "复制代码" }]}
              styles={{
                root: { fontFamily: font.content, fontSize: 14, lineHeight: 23, color: themePalette().codeInk },
                code: { fontFamily: font.code, fontWeight: fontWeights().code(), fontSize: fontSizes().code(), backgroundColor: themePalette().inlineBg },
                codeBlock: { backgroundColor: themePalette().codeBg, borderRadius: 8, padding: 10 },
                codeBlockCode: { fontFamily: font.code, fontWeight: fontWeights().code(), fontSize: fontSizes().code(), lineHeight: Math.round(fontSizes().code() * 1.6), color: themePalette().codeInk },
                link: { color: themePalette().link },
              }}
            />
          </Scroll>
        </If>
      </If>
    </View>
  );
}
