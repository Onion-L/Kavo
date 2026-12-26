# 界面与交互

[App](../../App.tsx) 管窗口、全局快捷键和主题（`appearance.Provider`）。

| 症状 | 先查 | [用例片段](../../App.test.tsx) |
| --- | --- | --- |
| 菜单回车误发、Esc 关多层 | [menuKeys](../../components/workspace/menu.ts) 绑定与释放 → [Popup](../../components/workspace/overlays.tsx) → [Composer](../../components/workspace/Composer.tsx) 焦点 | `without leaking Enter`、`only the topmost` |
| 输入框挤压正文、窄窗错位 | [Transcript](../../components/workspace/Transcript.tsx) 和 `Composer` 的主列边界 | `compact composer`、`long drafts` |
| 待审批提醒消失、说明串到其他会话 | [Sidebar](../../components/workspace/Sidebar.tsx) 的状态与菜单、[会话](../../components/workspace/preview.ts) 的 `denialNote` | `pending sessions`、`filtered and folded`、`denial notes` |
| 分栏宽度和终端高度未恢复 | [App](../../App.tsx) 按可用空间计算显示尺寸，[Panels](../../components/workspace/Panels.tsx) 从可见分隔线开始拖动 | `narrow split`、`a small split`、`visible divider` |
| Usage 悬浮越界、周期错误 | [Daily](../../components/workspace/Usage.tsx) 的逻辑窗口尺寸和 [usagePreview](../../components/workspace/usagePreview.ts)。年度热图独立于周期 | `Usage` |
| 命令看不清、路径错位或复制按钮遮字 | [Transcript](../../components/workspace/Transcript.tsx)、[controls](../../components/workspace/controls.tsx) 的 `tones()` | `transcript:` |
| 工具状态或展开位置不对 | [Tools](../../components/workspace/Tools.tsx) 按执行结果汇总。审批通过仍等执行回执，未确认的写入提示核对文件 | `tool records:`、`tool details expand` |
| Git 增删行错位、文件数或折叠异常 | [Panels](../../components/workspace/Panels.tsx) 的 `FileDiff` 将前后全文传给原生 `DiffView`，统计和折叠使用同一组可见文件 | `Git diff:` |

## 复用组件

- [controls.tsx](../../components/workspace/controls.tsx) 提供 `row`、`Action`、`Icon`、`Label`。字体 `font.regular`、`font.mono`。自绘用 `foreground(ink)` 或 `foreground(muted)`，`Label` 已映射主题。
- `overlays.tsx` 提供 `Popup`、`Item`、`Body`。[Settings](../../components/workspace/Settings.tsx) 用 `Section`、`Setting`、`Preference`。
- 复用 [components/ui](../../components/ui/index.ts) 和[语义样式](../../components/ui/styles.ts)，在 [UiPreview](../../UiPreview.tsx) 对照不同状态。

## 验证

- 预览会话开启「确认更改」并发送，切到另一会话起草。悬停、折叠项目或侧栏后仍能找到待审批会话。数量按会话统计。点击顶栏提醒再返回，草稿应保留。
- 打开 README.md 和终端后缩至 800×600，再按相反顺序验证。对话列至少 474，终端在审批与输入区放不下时自动让位，放大后恢复。空变更面板默认收起，可从顶栏查看。
- `bun run lint`、`nsh check`，再跑 `nsh test App.test.tsx --filter "Usage"`，按表替换过滤词。
- 通用控件用 `nsh test UiPreview.test.tsx` 和 `nsh run UiPreview.tsx`。输入法、焦点与窗口用 `nsh run` 做[原生验收](../../DESIGN.md#验收方法)。
