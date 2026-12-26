# 界面与交互

[App](../../App.tsx) 管窗口、全局快捷键和主题（`appearance.Provider`）。

| 症状 | 先查 | [用例片段](../../App.test.tsx) |
| --- | --- | --- |
| 菜单回车误发、Esc 关多层 | [menuKeys](../../components/workspace/menu.ts) 绑定与释放 → [Popup](../../components/workspace/overlays.tsx) → [Composer](../../components/workspace/Composer.tsx) 焦点 | `without leaking Enter`、`only the topmost` |
| 输入框挤压正文、窄窗错位 | [Transcript](../../components/workspace/Transcript.tsx) 和 `Composer` 的主列边界 | `compact composer`、`long drafts` |
| Usage 悬浮越界、周期错误 | [Daily](../../components/workspace/Usage.tsx) 的逻辑窗口尺寸和 [usagePreview](../../components/workspace/usagePreview.ts)。年度热图独立于周期 | `Usage` |
| 工具详情无法展开 | [Tools](../../components/workspace/Tools.tsx) 的展开状态 | `tool details expand` |

## 复用组件

- [controls.tsx](../../components/workspace/controls.tsx) 提供 `row`、`Action`、`Icon`、`Label`。字体 `font.regular`、`font.mono`。自绘用 `foreground(ink)` 或 `foreground(muted)`，`Label` 已映射主题。
- `overlays.tsx` 提供 `Popup`、`Item`、`Body`。[Settings](../../components/workspace/Settings.tsx) 用 `Section`、`Setting`、`Preference`。
- 复用 [components/ui](../../components/ui/index.ts) 和[语义样式](../../components/ui/styles.ts)，在 [UiPreview](../../UiPreview.tsx) 对照不同状态。

## 验证

- `bun run lint`、`nsh check`，再跑 `nsh test App.test.tsx --filter "Usage"`，按表替换过滤词。
- 通用控件用 `nsh test UiPreview.test.tsx` 和 `nsh run UiPreview.tsx`。输入法、焦点与窗口用 `nsh run` 做[原生验收](../../DESIGN.md#验收方法)。
