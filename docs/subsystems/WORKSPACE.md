# 界面与交互

[App](../../App.tsx) 管窗口、全局快捷键和主题（`appearance.Provider`）。

## 正式工作区

[App](../../App.tsx) 的左栏用 ⌘B 打开，右栏用 ⌘⌥B 打开，拖分隔线可调宽。窄窗下左侧改为抽屉，打开时关闭右栏，保留至少 474 点宽的对话区。⌘, 可设置 Codex 命令和查看快捷键。

[项目导航](../../components/workspace/daily/Navigation.tsx) 用项目名和目录区分同名项目。⌘N 在当前项目新建会话。未命名的空白会话以草稿前 36 个字符或引用路径作预览，已有标题保持不变。⌘K 搜项目名、路径、会话标题、正文、草稿和引用。搜索与浏览本地历史不启动 Codex 或 Git。待审批入口会切回原会话。

新建页点击标题中的项目名或输入框下方的项目名可切到另一个项目已有的会话，原稿留在原会话。也可从选择器添加项目。开始对话后，下方「本地工作副本」打开当前项目的[右栏](../../components/workspace/daily/Inspector.tsx)。点文件或变更记录可查看项目内文件的当前内容，点「变更」才查询 Git 状态。

[输入框](../../components/workspace/daily/Composer.tsx) 空白时居中，首次发送后靠底。Enter 发送，Shift+Enter 换行，输入法组词、选择候选及其确认键不发送。

[模型选择器](../../components/workspace/daily/ModelPicker.tsx) 从输入框右下角或 ⌥M 打开。左栏切换收藏和 Codex，中栏可跨组搜索显示名或原始 ID。搜索与 ↑↓ 高亮只更新右栏预览，空结果不显示档位。切换分组或点星标不改模型。小窗内各栏可独立滚动。

- 点模型或按 ⌥1–9 选择当前结果中对应的模型。Enter 或搜索光标在末尾时按 → 选模型并进入推理强度，↑↓ 浏览档位，Enter 确认，← 返回模型列表。点右栏档位会同时选中预览中的模型。
- 选择立即更新当前会话的下次发送配置，菜单保持打开。Esc 关闭并回到草稿，不撤销选择、不发送。在途轮次和历史配置保持原值。
- 返回同一模型时优先沿用仍有效的上次强度，否则取目录默认值。无档位不附加强度。显示名只用于界面，执行端使用原始 ID。加载中与查询失败时禁止使用旧目录，可手动重试。

[对话](../../components/workspace/Conversation.tsx) 使用 TextView 流式 Markdown，禁用 HTML 与图片自动加载。代码块可复制，文件链接交由[右栏](../../components/workspace/daily/Inspector.tsx)在原项目核对。工具按实际执行记录展示。上翻后不强制跟随，按回到底部恢复。测试见 [DailyUI](../../DailyUI.test.tsx) 和 [Daily](../../Daily.test.tsx)。

## 关闭和退出

[应用生命周期](../../components/workspace/daily/Quit.tsx) 保留窗口外的会话。关窗后工作仍可继续。⌘Q 在有活动任务时提示「返回」或「停止并退出」。停止只针对原任务，等到结果或超时后写库。保存失败可以返回工作区或重试保存。强制结束进程无法保证最后一次编辑已落盘，重开时以最后一次已提交的快照和回执为准。

## 旧工作区测试夹具

以下入口保留在 [WorkspacePreview](../../tests/WorkspacePreview.tsx)，仅用于旧组件回归。正式窗口不加载样例数据、模拟终端、Usage 或队列。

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
