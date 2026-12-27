# 界面与交互

[App](../../App.tsx) 管窗口、全局快捷键和主题（`appearance.Provider`）。

## 正式工作区

macOS 的窗口按钮、会话标题和右栏操作共用距顶部 30 点的中心线，右栏标签上下各留 8 点。正文、审批和输入框共用[同一列宽和左右留白](../../components/workspace/daily/layout.ts)。模型与文件菜单按输入框上方的实际空间限制高度，内容超出时在菜单内滚动。

[App](../../App.tsx) 的左栏用 ⌘B 打开，右栏用 ⌘⌥B 打开，拖分隔线可调宽。悬停时仅改变鼠标指针，分隔线保持原色。窄窗下左侧改为抽屉，打开时关闭右栏，保留至少 474 点宽的对话区。⌘, 打开设置。

[拖动分隔线](../../components/workspace/daily/Resize.tsx)时在当前窗口预览宽度。松手后才保存最终宽度，取消时恢复原值。左栏开关固定在窗口左上角，调宽、收起和切换到抽屉时位置不变。宽窗收放左栏时，会话列表原位渐隐或显现，边缘与正文同步移动。窄窗抽屉和右栏沿窗口边缘滑入滑出。点击开关的动画持续 200 ms，可在原位再次点击左栏开关反向切换。面板开始收起时即停止响应点击。快捷键、Esc 和系统减少动态效果时立即切换。验证见 [Layout](../../Layout.test.tsx)。

第一次打开即可直接输入。首条消息在本地保存后，欢迎文字在原位淡出 120 ms，输入框用 200 ms 移至底部，保持原焦点。减少动态效果时输入框直接就位。切回历史会话时不重播。主窗口激活时恢复输入焦点，弹窗、抽屉、模型选择和引用操作期间不抢焦点。

点顶部新建按钮可选「No project」或按名称、路径查找已有项目。默认高亮当前项目，回车新建，Esc 取消并保留原草稿。左栏收起后入口移到左栏开关旁。

点击项目名展开或折叠。悬停或键盘聚焦时，行尾显示「…」和新建会话按钮。停留在项目名上，右侧显示路径、常规列表中的会话数和运行中的会话数，统计不受侧栏筛选影响。移入卡片可打开所有项目共用的导航设置。点「…」可复制完整路径或[移除项目](PROJECTS.md#会话可见性与删除)。会话标题被截断时，悬停可在右侧查看全文。右键会话或点行尾「…」可重命名、归档或删除该条会话。验证见 [DailyUI](../../DailyUI.test.tsx) 的 `daily: project row` 和 `daily: new session`。

⌘N 在当前项目中新建会话。项目行、顶部新建和 ⌘N 优先复用[同项目中符合条件的空白页](PROJECTS.md#会话可见性与删除)。未选项目时 ⌘N 在 No project 下新建会话。点 No project 行上的新建按钮或按 ⌘⌥N，从新的空目录开始，沿用[原有的发送与恢复规则](APP-SERVER.md#续聊与回放)。左栏收起时也可在项目的会话菜单中选择「在 No project 新建会话」。

[左栏与搜索](../../components/workspace/daily/Navigation.tsx) 将未关联项目的会话归在项目列表的 No project 下，用虚线文件夹标记。点击名称可展开或折叠，空组可直接新建。搜索跳转和新建时自动展开。只列出有草稿、引用、名称或消息的会话，自动分配的目录不出现在项目列表和搜索中。未命名的会话以草稿前 36 个字符或首个引用路径作预览。⌘K 搜项目名、项目目录、会话标题、正文、草稿和引用。搜索和浏览本地历史不启动 Codex、OpenCode 或 Git。待审批入口会切回原会话。

搜索结果优先列出标题以关键词开头的会话。仅在内容中匹配时，第二行显示草稿、引用或正文的命中片段，项目路径移到标题右侧。文件引用候选把子目录排在文件名下方，悬停可核对完整相对路径。

切换会话时保留工作区外框和标题栏，标题及菜单跟随当前会话。正文在跟随底部时复用列表，上翻阅读时按[会话锚点](READING.md)恢复。输入框、审批和右栏按会话重新创建，避免沿用上一条会话的输入状态、文件预览和分支。

频繁重建的按钮用可复用的样式类表示固定的按下和选中状态，避免 NSH 每次合并新规则。按下缩放至 97%，减少动态效果时不缩放。分配对照见[打包客户端内存](../perf/BASELINE-87B2300E4.md#打包客户端内存)。

左栏顶部的筛选同时作用于独立对话和项目会话，可按执行状态或草稿筛选。点筛选结果上方的 × 清除。搜索忽略筛选条件，排除已归档会话。同一项目的空白页默认只显示一条，筛选「空白会话」可查看全部。新建会话或从搜索跳到筛选范围外的会话会清除筛选。

左下角的齿轮或 ⌘, 打开[设置](../../components/workspace/daily/Settings.tsx)的「通用」页。用 ⌘F 聚焦设置搜索，可跨页查找选项和快捷键。Esc 先清空搜索，再返回原草稿。会话标题旁的下拉菜单可重命名、搜索或打开设置。工作区右上角的按钮与 ⌘⌥B 一样切换右侧面板。验证见 [DailyUI](../../DailyUI.test.tsx) 的 `toolbar filters` 和 `toolbar actions`。

[本机偏好](../../components/workspace/daily/preferences.ts)即时生效，保存在 NSH Storage 的 `kavo.device.v1`，与会话数据分开。缺失或无效的字段使用默认值。「恢复本页默认设置」只重置当前页，不改 CLI 路径、收藏或会话权限。验证见 [DailyUI](../../DailyUI.test.tsx) 的 `daily settings:`。

- 通用控制会话提醒、项目排序、执行中会话的位置、时间和新会话的默认提供商。默认沿用上次选择，已有会话保留原绑定。
- [会话通知](../../components/workspace/daily/SessionNotices.tsx)默认关闭。应用内通知显示其他会话的完成、出错或待审批提醒。主动开启系统通知时才请求授权，在后台只发送状态，不包含项目、标题或正文。系统通知需受支持的 macOS 应用包和系统授权。
- 外观控制系统字体、对话字号、对话宽度与侧栏行高。聊天可调整发送键、输入提示、工具详情的初始展开状态、用量圆环和切换提供商时是否预填摘录。项目可显示目录、优先打开变更、隐藏输入框下方的 Git 分支。

首次发送前，点输入框上方的「No project」或含项目名的标题，可切到另一个项目的已有会话，草稿留在原会话。尚未添加项目时直接打开文件夹选择器。项目标题下的「或不使用项目开始」会新建独立对话。首次发送后，点「No project」或「本地工作副本」打开[右栏](../../components/workspace/daily/Inspector.tsx)。独立对话只预览自己的文件。普通项目还可用「变更」查看 Git 状态。验证用 `sh tests/test.sh DailyUI.test.tsx --filter "daily standalone:"`。

[输入框](../../components/workspace/daily/Composer.tsx) 空白时居中，首次发送后靠底。默认 Enter 发送、Shift+Enter 换行。开启 ⌘Enter 发送后，Enter 换行。输入法组词、选择候选及其确认键不发送。

粘贴截图、按 ⇧⌘O 或点回形针 →「添加本机附件」，可发送 PNG、JPEG、WebP 和 UTF-8 文本的实际内容。文件管理器若只提供文件地址，请用选择器添加。手输 `@` 仍只引用项目内的相对路径。每轮最多 4 个本机附件，原图不超过 12 MiB，处理后长边至多 1920 像素，单图至多 300 KiB。文本单个至多 32 KiB。处理后合计不超过 600 KiB。超限或格式错误时，本次选择整组取消，既有草稿保留。

添加图片后，模型菜单会标出支持图片的选项。点击缩略图或文件名预览实际发送的内容，点 × 移除。允许单独发送附件，此时正文为「请查看附件。」。发送后的附件可在原消息中查看，搜索只匹配附件名称。历史附件不随交接摘录自动转发。详见[本机附件派发](APP-SERVER.md#本机附件派发)和[跨层测试](../../Attachments.test.tsx)。

切换会话保留各自草稿，撤销和重做不能带回其他会话的内容。两个草稿相同或都为空时也要隔离。macOS 用 `bun run perf:native editor` 验证[原生输入行为](../../tests/perf/editor.ts)，其中组字由 NSH 在原生文本框中模拟。

从模型选择器配置 CLI 时直达「设置 → 提供商」。点模型数量可展开列表并切换收藏，点「刷新模型」更新当前会话所用的列表。编辑 CLI 路径后点「应用」保存，取消或关闭会丢弃未应用的路径。已绑定的会话仍使用原路径。列表的共享范围与错误处理见[模型来源](APP-SERVER.md#模型来源)。

提供商设置、三栏联选、搜索与收藏中的图标标识对应的执行端。输入框显示当前已选的执行端，仅浏览其他端时保持不变。标志使用[随包官方 SVG](../../assets/NOTICE.md#提供商标志)，按原比例和原色显示。

[模型选择器](../../components/workspace/daily/ModelPicker.tsx) 从输入框右下角或 ⌥M 打开。左栏选择收藏、Codex、OpenCode 或 Claude Code。⌥←、⌥→、⌥C 分别浏览三个提供商。中栏可搜索当前来源的显示名或原始 ID。搜索与 ↑↓ 高亮只更新右栏预览，空结果不显示档位。切换分组或点星标不改模型。小窗内各栏可独立滚动。

已有对话中选另一端的模型会在输入框上方显示交接方向。再换到不同目标端时按该端重新生成摘录并恢复只读，避免沿用给上一目标的编辑或权限。点「查看交接内容」可编辑或清空摘录，点 × 取消交接并恢复原权限。待交接草稿可重开，只有发送时才切换线程。已发送的轮次上方显示一次方向。见[交接规则](APP-SERVER.md#跨端交接)和[重启测试](../../Recovery.test.tsx)。

会话、项目、文件夹和引用列表沿用模型选择器的键盘滚动方式。方向键只把刚出界的候选行移回视口，鼠标经过时列表保持原位。搜索词改变后重新定位高亮行。

独立图标、确认按钮、附件和发送或停止按钮按下时缩至 97%，移出或松开恢复。禁用时不响应，减少动态效果时保留原有颜色反馈。

[权限菜单](APPROVALS.md)每档一行，悬停显示执行端对应的说明。需要确认时默认选中取消，Esc 关闭且保留当前权限。

会话标题、筛选和权限菜单在窗口内打开，可用方向键、回车和 Esc 操作。⌥P 打开权限菜单。点击输入框的模型和附件入口时，弹层从靠近按钮的一角淡入并轻微放大。小窗翻转后原点随之调整。⌥M 和手输 `@` 即时显示候选，Esc 即时退出。开启减少动态效果后只保留淡入。

同一工作区已有可能写文件的任务时，第二次写入请求保留草稿。点「查看占用会话」按编号跳转，即使重名也能找到正确的任务。原任务完成或核对结果后仍需手动发送。

- 点模型或按 ⌥1–9 选择当前结果中对应的模型。Enter 或搜索光标在末尾时按 → 选模型并进入推理强度，↑↓ 浏览档位，Enter 确认，← 返回模型列表。点右栏档位会同时选中预览中的模型。
- 选择立即更新当前会话的下次发送配置，菜单保持打开。Esc 关闭并回到草稿，不撤销选择、不发送。在途轮次和历史配置保持原值。
- 返回同一模型时优先沿用仍有效的上次强度，否则取目录默认值。无档位不附加强度。显示名只用于界面，执行端使用原始 ID。加载中与查询失败时禁止使用旧目录，可手动重试。

[对话](../../components/workspace/Conversation.tsx) 使用 TextView 流式 Markdown，禁用 HTML 与图片自动加载。代码块可复制，文件链接交由[右栏](../../components/workspace/daily/Inspector.tsx)在原工作目录核对。工具按实际执行记录展示。上翻后不强制跟随，按回到底部恢复。长会话、流式跟随和复制引用的规则见[对话阅读](READING.md)。测试见 [DailyUI](../../DailyUI.test.tsx) 和 [Daily](../../Daily.test.tsx)。

审批卡片先展示请求对象和原因，补丁单独滚动。工作目录与操作按钮同排，悬停可查看完整目录。审批选项与请求归属见[审批与停止](APPROVALS.md)。

右栏刷新同一个目录、文件或变更列表时，标题栏显示“刷新中”，正文保留到请求完成。目标改变或刷新失败后立即隐藏旧内容，迟到的响应不会覆盖当前结果。变更列表中有同名文件时，子目录单独显示在文件名下方。悬停可查看完整相对路径。

右上角的终端按钮和 Ctrl + `` ` `` 切换[本机终端](TERMINAL.md)。进程跟随会话，收起时继续运行。命令使用当前用户权限，独立于对话的权限选择。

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

## Git 审查

右侧「变更」按未暂存、未跟踪、冲突与已暂存列出[实际 Git 补丁](PROJECTS.md)。同一文件两处都有修改时可分别查看。点文件进入 [DiffReview](../../components/workspace/daily/DiffReview.tsx)，前后箭头切文件，上下箭头跳变更。可并排、放大、显示完整上下文或复制补丁。切换上下文时保留放大和并排状态。点击行号后可将路径、版本和行号追加到草稿，自行补充意见后发送。二进制和仅改名、改权限等条目显示补丁说明。刷新重新读取当前目标。审查不会写入工作区或索引。验证见 [DailyUI](../../DailyUI.test.tsx) 的 `inspector reads`。

跳转到首尾后继续按箭头可循环查看，底栏显示上次跳到的变更序号和总数。序号由 NSH 实际定位的变更块决定，切换补丁后重置。

运行 `sh tests/test.sh DiffReview.test.tsx`，由[隔离夹具](../../tests/diff-fixture.sh)在临时主目录创建 Git 仓库。通过正式入口检查双方修改、本方删除、对方删除、二进制文件、超限回退和 5000 行文件的双向跳转。测试结束自动清理仓库。

## 技能和斜杠指令

在消息开头输入 `/`，或在空白后输入 `$` 单独查技能。↑↓ 选择，Enter 或 Tab 应用，Esc 关闭并保留输入，若有任务在运行会继续执行。点击候选前可悬停核对来源。`/model`、`/permissions` 打开菜单，`/plan`、`/review`、`/test` 插入提示，完整的 `/compact` 沿用压缩操作。

从 `$` 或 `/` 选中技能后，[输入框](../../components/workspace/daily/SkillEditor.tsx)在光标位置插入技能标签和空格。可以继续输入或添加多个技能，悬停查看说明和来源，光标紧贴标签右侧时按退格整块移除。草稿、[用户消息](../../components/workspace/Conversation.tsx)和交接摘录只显示 `$技能名` 和你输入的文字。重开会话后保留选择。重复引用同名技能只加载一次，采用最后选中的来源。

Codex 直接接收名称。OpenCode 和 Claude Code 会在[发送时附带所选技能正文](APP-SERVER.md#技能正文)。手打后关闭候选、粘贴普通文字或打开旧版草稿都不会自动选择技能。若切换执行端后所选来源不可用，移除标签或重新选择再发送。

[候选](../../components/workspace/daily/Commands.tsx)还包含[本地 Markdown 指令](PROJECTS.md#本地指令)。例如输入 `/explain 参数` 选中同名模板时，参数替换正文里的 `$ARGUMENTS`，没有占位符时追加到末尾。普通指令模板展开为可编辑文字，确认后再发送。发出后与消息一起存入历史，也可能被选入交接摘录。不会运行插件、导入工具权限或启动模板脚本。验证见 [DailyUI](../../DailyUI.test.tsx) 和 [Daily](../../Daily.test.tsx) 的 `daily commands`。
