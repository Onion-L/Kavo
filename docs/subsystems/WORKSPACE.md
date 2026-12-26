# 界面与交互

[App](../../App.tsx) 管窗口、全局快捷键和主题（`appearance.Provider`）。

| 症状 | 先查 | [用例片段](../../App.test.tsx) |
| --- | --- | --- |
| 菜单回车误发、Esc 关多层 | [menuKeys](../../components/workspace/menu.ts) 绑定与释放 → [Popup](../../components/workspace/overlays.tsx) → [Composer](../../components/workspace/Composer.tsx) 焦点 | `without leaking Enter`、`only the topmost` |
| 清空搜索后选错项目、模型或分支 | [menuCursor](../../components/workspace/menu.ts) 有查询时定位第一条匹配，清空后回到当前项。无匹配时回车不执行菜单操作。[分支创建](../../components/workspace/Pickers.tsx)只影响预览，Esc 返回原查询 | `pickers:`、`branch creation` |
| 输入框挤压正文、窄窗错位 | [Transcript](../../components/workspace/Transcript.tsx) 和 `Composer` 的主列边界 | `compact composer`、`long drafts` |
| 待审批提醒消失、说明串到其他会话 | [Sidebar](../../components/workspace/Sidebar.tsx) 的状态与菜单、[会话](../../components/workspace/preview.ts) 的 `denialNote` | `pending sessions`、`filtered and folded`、`denial notes` |
| 分栏宽度和终端高度未恢复 | [App](../../App.tsx) 按可用空间计算显示尺寸，[Panels](../../components/workspace/Panels.tsx) 从可见分隔线开始拖动 | `narrow split`、`a small split`、`visible divider` |
| 设置范围不清或移除主题后显示错误 | [Settings](../../components/workspace/Settings.tsx) 的预览说明、默认智能体和主题库。移除使用中的自定义主题后回到对应的 Kavo 默认主题 | `Settings:` |
| Usage 悬浮越界、月份重叠或统计周期错误 | [Usage](../../components/workspace/Usage.tsx) 固定显示示例标记与周期。总量、每日图和明细按所选周期计算，热图始终显示[示例数据](../../components/workspace/usagePreview.ts)的最后 365 天 | `Usage` |
| 定时任务模型选错或归档提示混用语言 | [Pages](../../components/workspace/Pages.tsx) 只提供已启用的预览模型。从真实草稿创建时必须手选。[runRoutine](../../components/workspace/preview.ts) 运行前复核，失效则重新打开原表单，保留任务内容且不新建会话。归档见同文件的 `archive` | `Scheduled:`、`Chat manager:` |
| 窄窗文件路径被截断 | [Panels](../../components/workspace/Panels.tsx) 的标签显示文件名，悬停可核对完整相对路径 | `File panel:` |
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
- 依次跑 `nsh check`、[`bun run lint`](../DEVELOPMENT.md#依赖检查) 和 `nsh test App.test.tsx --filter "Usage"`，按表替换过滤词。
- 通用控件用 `nsh test UiPreview.test.tsx` 和 `nsh run UiPreview.tsx`。输入法、焦点与窗口用 `nsh run` 做[原生验收](../../DESIGN.md#验收方法)。
