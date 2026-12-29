import { Scroll, View, computed, effect, linkedSignal, type ScrollRef } from "nsh";
import { Editor, TextView, type EditorDecoration, type EditorRange, type EditorRef, type EditorSelection, type TextViewRange, type TextViewRef } from "nsh/base";
import { font, themePalette } from "../controls";
import { withCodeWrap } from "../appearanceTheme";
import { fontSizes, fontWeights } from "../themeBridge";
import { Body } from "../overlays";
import { FindBar, findIn, panelSearch, type Finder } from "./FindBar";
import { lineHits, literal, matchStyle, textHits, type FileLocation } from "./findText";
import { editorExcerpts, hasRange, type Excerpt } from "./excerpts";
import { AddSelection } from "./Quotes";

export const isMarkdown = (path: string) => /\.(md|mdx|markdown|mdown|mkd|mkdn)$/i.test(path);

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

export function FilePreview(p: {
  path: string; text: string; rendered: boolean; wrap?: boolean; math?: boolean; location?: FileLocation; finder?: Finder;
  active: boolean; onExcerpt: (parts: Excerpt[]) => boolean;
}) {
  const wrap = () => p.wrap ?? true;
  const rendered = () => isMarkdown(p.path) && p.rendered;
  let editor: EditorRef;
  let markdown: TextViewRef;
  let scroll: ScrollRef;
  const selection = linkedSignal<string | EditorSelection[] | undefined>(() => {
    void p.active;
    void p.path;
    void p.text;
    rendered();
    return undefined;
  });
  function add() {
    const value = selection();
    if (!p.active || !value) return;
    if (typeof value === "string") {
      if (!p.onExcerpt([{ source: { kind: "markdown", path: p.path }, text: value }])) return;
      markdown.node.clearSelection();
    } else {
      const parts = editorExcerpts({ kind: "file", path: p.path, line: 1 }, p.text, value);
      if (!p.onExcerpt(parts)) return;
      const head = value[0].head;
      editor.setSelections([{ anchor: head, head }]);
    }
    selection.set(undefined);
  }
  const track = panelSearch(p.finder, () => true, (point) => {
    if (rendered()) scroll?.scrollTo({ ...point, animated: false });
    else editor?.setScrollOffset(point);
  });
  const doc = computed(() => withCodeWrap(
    TextView.parse(p.text, { html: false, images: false, math: p.math ?? true }),
    wrap(),
  ));
  const plain = computed(() => TextView.plainText(doc()));
  const search = findIn<EditorRange | TextViewRange>(() => p.finder, "panel", (query) => {
    const pattern = literal(query);
    if (rendered()) return textHits(plain(), pattern);
    const ranges: EditorRange[] = [];
    lineHits(p.text, pattern, (range) => ranges.push(range));
    return ranges;
  });
  const target = computed(() => {
    const loc = p.location;
    if (!loc || !p.text) return;
    const lines = p.text.split(/\r?\n/);
    if (loc.line > lines.length) return;
    const line = loc.line - 1;
    const column = Math.min((loc.column ?? 1) - 1, lines[line].length);
    const last = Math.min(loc.end, lines.length) - 1;
    return { start: { line, column }, end: { line: last, column: loc.column ? column + 1 : lines[last].length } };
  });
  const syntax = computed(() => isMarkdown(p.path) ? markdownMarks(p.text) : []);
  const marks = computed(() => {
    const result = syntax().slice();
    const range = target();
    if (range) result.push({ range, lineStyle: { backgroundColor: "#6897FA28" }, style: { backgroundColor: "#6897FA46" } });
    if (!rendered()) {
      const hits = search.hits() as EditorRange[];
      const at = search.at();
      for (let i = Math.max(0, at - 500); i < Math.min(hits.length, at + 501); i++) {
        result.push({ range: hits[i], style: matchStyle(i === at) });
      }
    }
    return result;
  });
  effect(() => {
    const hit = search.current();
    if (!hit) return;
    const frame = requestAnimationFrame(() => {
      if (typeof hit.start === "number") markdown?.revealRange({ start: hit.start, end: Number(hit.end) });
      else editor?.revealPosition(hit.start, true);
    });
    return () => cancelAnimationFrame(frame);
  });
  effect(() => {
    const range = target();
    if (!range || rendered()) return;
    const frame = requestAnimationFrame(() => editor?.revealPosition(range.start, true));
    return () => cancelAnimationFrame(frame);
  });
  return (
    <View testID="file-preview" class="flex-1 min-h-0">
      <If when={search.request()}><FindBar search={search} label="查找文件内容" /></If>
      <If when={p.location && !target()}><View class="px-3 py-1"><Body>目标行超出文件范围</Body></View></If>
      <If when={p.text} else={<View class="p-4"><Body>Empty file</Body></View>}>
        <If when={rendered()} else={
          <Editor
            testID="file-source"
            ref={(node) => (editor = node)}
            onSelectionChange={({ selections }) => selection.set(selections.some(hasRange) ? selections : undefined)}
            onScroll={track}
            class="flex-1 min-h-0 bg-canvas text-code-ink"
            accessibilityLabel={p.path}
            value={p.text}
            language={p.path}
            decorations={marks()}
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
          <Scroll ref={(node) => (scroll = node)} onScroll={track} class="flex-1" contentClass="w-full px-4 pb-4">
            <TextView
              testID="file-markdown"
              ref={(node) => (markdown = node)}
              onSelectionChange={({ text, dragging }) => selection.set(!dragging && text.trim() ? text : undefined)}
              searchMatches={rendered() ? search.hits() as TextViewRange[] : []}
              currentSearchMatch={search.at() < 0 ? undefined : search.at()}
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
      <If when={p.active && selection()}><AddSelection id="file-quote" onPress={add} /></If>
    </View>
  );
}
