# 界面与交互

[常用操作](../../README.md#常用操作) · [设计与手测](../../DESIGN.md) · [输入与附件](#输入与附件) · [模型与交接](#选择模型与交接) · [阅读](#对话阅读) · [Git 审查](#git-审查) · [终端](#本机终端) · [验证](#验证)

## 正式工作区

[窗口](../../App.tsx)负责全局快捷键和焦点。调分栏时一起检查[对话列宽](../../components/workspace/daily/layout.ts)、[拖动预览](../../components/workspace/daily/Resize.tsx)和[首次发送](../../Layout.test.tsx)。原生窗口另验弹层、输入法和抽屉打开时是否抢焦点。

### 新建与查找会话

从顶部新建可以按项目名或路径查找。⌘N 优先复用[项目空白页](PROJECTS.md#会话可见性与删除)，⌘⌥N 总是从独立空目录开始。左栏收起时也可从会话菜单新建独立对话。

[侧栏](../../components/workspace/daily/Navigation.tsx)的状态筛选不影响项目卡片的统计。⌘K 查本地项目、标题、正文、草稿和引用，忽略筛选，排除归档。看不到会话时检查「已归档」和「空白会话」。

### 设置与通知

⌘, 打开[设置](../../components/workspace/daily/Settings.tsx)，⌘F 跨页查找。恢复本页默认值只影响[本机偏好](../../components/workspace/daily/preferences.ts)，不会重置 CLI 路径、收藏或会话权限。

[系统通知](../../components/workspace/daily/SessionNotices.tsx)需要受支持的 macOS 应用包和授权。默认关闭，用户开启后才申请权限。后台通知只发状态，避免在锁屏上暴露项目、标题或正文。

### 用量统计

侧栏底部设置右侧的饼图按钮打开[用量弹窗](../../components/workspace/daily/Usage.tsx)。它只读本机文件，在后台线程扫描，不启动 CLI、不读取账号凭据。[用量聚合与价格缓存](../../components/workspace/daily/usageData.ts)经 `daily.ts` 调用[原生扫描器](../../ext/kavo-native/src/usage.rs)。旧预览工作区的 `Usage` 页只作回归夹具。

- **来源**　Codex 读 `CODEX_HOME`（默认 `~/.codex`）下 `sessions` 与 `archived_sessions` 的 `.jsonl`；Claude Code 读 `CLAUDE_CONFIG_DIR`（默认 `~/.claude`）下 `projects` 的 `.jsonl`；OpenCode 以只读方式查询 Kavo 数据目录的 `opencode/threads.sqlite3` 和本机 OpenCode 数据库。时间按本机时区归入本地日或小时。
- **token 口径**　处理的 token = 未缓存输入 + 缓存读取 + 缓存写入 + 输出（思考已含在输出内，按类型条再拆出「正在思考」）。Claude 同一 `message.id + requestId` 的重复上报按各通道最大值合并；Codex 优先取累计计数增量，计数回退或重启时取当次 `last`，并跳过分叉会话开头复制的计数。会话数在各执行端内按会话 ID 去重。缓存命中率 = 缓存读取 ÷（未缓存输入 + 缓存读取 + 缓存写入），分母为 0 时显示 `—`；左侧每个提供方块显示自己的命中条与比例（悬停看分子分母），「总计」区另列整体命中率。
- **费用与缓存节省**　优先使用 LiteLLM 价格表（缓存到 Kavo 数据目录的 `usage-pricing-v1.json`，24 小时有效；联网超过 150 毫秒时先用缓存或内置价目展示统计，后台更新成功后下次查询使用新价格）。OpenCode 消息带正数 `cost` 时按上报金额计价；无费率且无上报金额的记录标「未定价」，不计入费用并在未定价占比提示中说明。缓存节省为缓存读取 token 按输入与缓存读取价差折算的金额，部分未知时标「（部分）」，完全未知显示「不可用」。
- **限制页**　只显示 Codex 转录中最近一次 `rate_limits` 快照（注明快照时间，非实时查询）。Claude Code 和 OpenCode 的实时额度窗口未落盘，显示原因而不估算。
- **交互**　默认 7 天、`token` 指标。提供方筛选菜单支持多选且点选项不关菜单。切范围时保留旧数字并降低透明度，加载完成后再替换。测试运行 `sh tests/test.sh Usage.test.tsx`；解析与计价单测在 `ext/kavo-native/src/usage/tests.rs`。手测用新的 `KAVO_DATA_DIR` 跑 `nsh run`，核对四档周期、三种指标、模型/天切换、提供方筛选、图表悬停和窄窗堆叠。

### 输入与附件

首次发送前切换项目，草稿仍在原会话。切换后撤销或重做不能带回另一会话的文字。macOS 用 `bun run perf:native editor` 验证[原生输入](../../tests/perf/editor.ts)，另用真实输入法试一次选词和回车。

手输 [`@`](PROJECTS.md#正式路径)引用项目相对路径。粘贴截图、按 ⇧⌘O 或选「添加本机附件」会发送实际内容。剪贴板只有文件地址时请用选择器。发送前点缩略图或文件名核对[处理后的附件](PROJECTS.md#本机附件)。

支持 PNG、JPEG、WebP 和 UTF-8 文本，不再限制单轮附件数量；相同图片按内容摘要（SHA-256）自动去重，不同图片保留。受协议帧上限保护，处理后合计不超过 600 KiB。原图上限 12 MiB，处理后每图至多 300 KiB、长边至多 1920 像素，单份文本至多 32 KiB。附件不能发送时查[执行端能力](APP-SERVER.md#本机附件派发)。

### 技能和斜杠指令

在消息开头输入 `/` 查[指令或技能](../../components/workspace/daily/Commands.tsx)，空白后输入 `$` 只查技能。来源见[本地指令](PROJECTS.md#本地指令)。

- 从候选中选定才会插入[技能标签](../../components/workspace/daily/SkillEditor.tsx)。粘贴同名文字不会加载技能。同名多选以最后一次来源为准，换端后失效需重选。发送内容因[执行端](APP-SERVER.md#技能正文)而异。
- 普通模板展开成可编辑文字。参数替换 `$ARGUMENTS`，无占位符时追加到末尾。发出后进入历史，也可能出现在交接摘录里。
- `/model`、`/permissions` 打开菜单，`/plan`、`/review`、`/test` 插入提示。单独发送 `/compact` 会[压缩上下文](APP-SERVER.md#上下文与压缩)。

### 选择模型与交接

⌥M 打开[模型选择器](../../components/workspace/daily/ModelPicker.tsx)。⌥←、⌥→、⌥C 分别浏览 Codex、OpenCode 和 Claude Code。⌥1–9 选当前结果，Enter 进入档位。Esc 返回草稿，已确认的选择仍用于下一轮。图标见[资源说明](../../assets/NOTICE.md#提供商标志)。

「设置 → 提供商」中改 CLI 路径后点「应用」。新路径不接管已有绑定。遇到空列表、登录或刷新失败时先查[模型来源](APP-SERVER.md#模型来源)。

切换到另一端前点「查看交接内容」，核对摘录和权限。新目标默认逐次确认，并发或原本只读时保持只读，换目标会重新生成摘录。点 × 取消交接并恢复原权限。见[交接规则](APP-SERVER.md#跨端交接)。

### 菜单与审批

⌥P 打开[权限菜单](APPROVALS.md)。区分切换权限的确认框与正在等待的审批请求。工作区被占用时用「查看占用会话」核对原任务，同名会话也不要靠标题判断归属。

### 进度

执行端报告计划或待办时，[输入框](../../components/workspace/daily/Composer.tsx)上方显示「当前进度」卡片和胶囊：完成项用绿色圆勾，计数为已完成/总数。点胶囊可收起或展开卡片。正在运行的命令另外显示「后台 Bash」计数。Codex 读 `turn/plan/updated`，OpenCode 读 ACP `plan` / `plan_update`，Claude Code 读 `TodoWrite`。没有这些事件时不占位。

### 对话阅读

[对话](../../components/workspace/Conversation.tsx)禁用 HTML 与图片自动加载，避免显示消息时访问外部内容。文件链接交给[右栏](../../components/workspace/daily/Inspector.tsx)在原目录核对。

排查切换会话时的滚动问题，先看两条会话是否都在跟随底部。此时复用列表能减少[堆碎片](../archive/perf/BASELINE-87B2300E4.md#切换时的堆碎片)。用户上翻后应恢复原来的轮次和轮内位置，按估算行高恢复会错位。排查时对照[轮次分组](../../components/workspace/turns.ts)、[工具摘要](../../components/workspace/Tools.tsx)和 [`daily reading`](../../Daily.test.tsx)。

「复制回复」保留本轮最后一条非空回复的 Markdown。

每份草稿最多保留 64 条引用。单条原文和评论分别限制为 64,000 和 16,000 个 UTF-8 字节。超限时保留已保存的内容并提示缩短。仅含引用的草稿也能通过草稿筛选和搜索找到。导入附件期间移除旧附件，导入结束后不会重新加入。

切换执行端会清空上一个执行端的用量、额度和任务清单。重启仅恢复当前 Claude 绑定最后一轮成功完成的 TodoWrite 清单，空清单也会覆盖旧记录。

在[对话](../../components/workspace/Conversation.tsx)正文选中文字（支持 Markdown、代码块、用户气泡及跨轮次拖选），松手后选区上方浮出「添加到对话」。点它会在原处保留蓝色高亮与编号角标（`1`、`2`…），在上方弹出「添加可选评论...」胶囊输入框（`Enter`／`↑` 或点外部保存，`Esc` 关闭且保留引用），并在[输入框](../../components/workspace/daily/Composer.tsx)上方显示引用标签与 `⋯` 菜单（见 [Quotes.tsx](../../components/workspace/daily/Quotes.tsx) 与 [quoteState.ts](../../components/workspace/daily/quoteState.ts)），不改写草稿正文。点击角标或标签可再次编辑评论；未发送引用随草稿保存在 SQLite v7（含可选评论及 `prefix`/`suffix`/`start`/`end` 上下文锚点），重开或崩溃未发送恢复后继续还原高亮和角标；发送时把引用和可选评论一并格式化为 `> …` 随消息发出并清空标签。`selectable` 放在 `<List>` 外的 `<View>` 上（NSH 0.11.1 的 `<List>` 不接收该属性），复制操作栏、交接分割线、「上下文已压缩」与运行进度等非正文用 `select-none` 排除在选择外。用例见 [Daily.test.tsx](../../Daily.test.tsx) 的 `daily quote`、[Recovery.test.tsx](../../Recovery.test.tsx) 的恢复引用用例与 [migration.rs](../../ext/kavo-native/src/store/tests/migration.rs) 的 v6→v7 迁移用例。

### 工作区卡片

顶栏右侧的列表图标打开[工作区卡片](../../components/workspace/daily/WorkspaceCard.tsx)。每次打开重新读取本机与 [Git 状态](../../ext/kavo-native/src/projects/workspace.rs)。独立对话不显示脚本和 Git。

- **打开方式**　列出已安装的 Zed、Cursor、VS Code 和访达，记住上次选择。
- **项目脚本**　名称和命令存在[本机偏好](../../components/workspace/daily/preferences.ts)，不写入项目。点击后送入当前会话的[终端](#本机终端)。终端里有前台程序时，命令会成为它的输入，先按 Ctrl+C。
- **分支**　只切换到已有的本地分支，会执行仓库的 Git hook。若 hook 在切换后失败，显示警告并重新读取实际分支，不自动重试。同一仓库有任务运行或结果待核对时拒绝切换，其他情况由 Git 决定是否保留未提交的改动。
- **更改**　合计从与远端默认分支的共同祖先算起，含已提交、未提交和未跟踪的文本文件（单个不超过 1 MiB）。没有远端分支时只算未提交的改动。点击打开右栏，右栏只列未提交的文件。
- **会话关系**　来自 Codex 的[子智能体工具记录](../../components/workspace/daily/agents.ts)，OpenCode 和 Claude Code 暂无此数据。本轮结束后仍未报告终态的显示「状态未知」。

## 右栏与文件

在「文件」里点目录行就地展开或收起[文件树](../../components/workspace/daily/FileTree.tsx)。方向键上下选行、左右展开或收起，Enter 预览文件。文件名显示不全时悬停可看完整相对路径。预览返回后仍选中原文件。刷新会重读根目录和已展开的目录，子目录读取失败时可收起再展开重试。

[文件预览](../../components/workspace/daily/FilePreview.tsx)只读，按文件名识别语法，长行自动换行。Markdown 默认显示源码，点路径右侧的眼睛切换到排版预览，点 `</>` 返回源码。切换时沿用已读取的内容，预览禁用 HTML 和图片加载。

回复下方列出当轮确认的文件变更，右栏显示文件现在的内容。两次读取之间文件可能又被修改。刷新同一目标时保留旧内容，换目标或读取失败时清空，以免把旧文件当成当前文件。

### Git 审查

同一文件可同时有暂存和未暂存改动，先核对[比较的两个版本](PROJECTS.md#git-补丁来源)。在 [DiffReview](../../components/workspace/daily/DiffReview.tsx) 中用前后箭头切文件、上下箭头跳变更。点行号把路径、版本和行号加到草稿。审查不写工作区或索引。

## 本机终端

每条会话最多开一个[终端](../../components/workspace/daily/Terminal.tsx)。Ctrl+C 中断前台程序。收起、换会话或关窗都不会结束进程，隐藏的终端仍会阻止删除会话。要结束请退出 shell 或确认「结束终端」。重开应用不会重放命令。终端字体默认以 `Geist Mono` 为主并随包回退至 `Symbols Nerd Font Mono`（见[资源说明](../../assets/NOTICE.md#通用图标和字体)），避免 Powerline / Nerd Font 分支图标显示为缺失字形。

**终端以你的系统权限执行。** 对话的只读设置和写入限制不适用。shell 可读取启动文件、保存历史、联网或访问项目外文件。未开启括号粘贴时，粘贴换行可能立即执行命令。不要与正在修改同一文件的任务并发写入。

启动失败先核对[项目身份](PROJECTS.md#正式路径)和 `$SHELL`。重建面板时只恢复[内存中的尾部输出](../../components/workspace/daily/terminalState.ts)，早先的颜色或全屏状态可能丢失。停止只能回收[仍归原终端的进程](../../ext/kavo-native/src/terminal/pty.rs)，脱离终端的服务需单独停用。

## 关闭和退出

[关窗](../../components/workspace/daily/Quit.tsx)后任务仍可继续。按 ⌘Q 时若有活动任务，提示「返回」或「停止并退出」。停止只针对原任务，等到结果或超时后写库。保存失败可以返回工作区或重试保存。强制结束进程可能丢失最后一次编辑，重开时以最后一次已提交的快照和回执为准。

## 复用组件

先查[通用控件](../../components/ui/index.ts)、[语义样式](../../components/ui/styles.ts)、[工作区控件](../../components/workspace/controls.tsx)和[弹层](../../components/workspace/overlays.tsx)。跨页面复用时补 [UiPreview](../../UiPreview.tsx)。按钮样式反复合并有[内存成本](../archive/perf/BASELINE-87B2300E4.md#打包客户端内存)。

## 验证

在仓库根目录运行 `sh tests/test.sh DailyUI.test.tsx`，按下表替换文件。原生窗口再试输入法、焦点和窄窗下同时出现审批与终端的情况。

| 改动 | 用例 |
| --- | --- |
| 布局与交互 | [Layout.test.tsx](../../Layout.test.tsx)、[DailyUI.test.tsx](../../DailyUI.test.tsx)、[UiPreview.test.tsx](../../UiPreview.test.tsx) |
| 对话、附件、恢复与退出 | [Daily.test.tsx](../../Daily.test.tsx)、[Attachments.test.tsx](../../Attachments.test.tsx)、[Recovery.test.tsx](../../Recovery.test.tsx)、[Quit.test.tsx](../../Quit.test.tsx) |
| 工作区卡片 | [WorkspaceCard.test.tsx](../../WorkspaceCard.test.tsx)，Git 部分另跑 `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml projects::workspace` |
| Git 审查 | [DiffReview.test.tsx](../../DiffReview.test.tsx) 与[临时仓库](../../tests/diff-fixture.sh) |
| 终端 | [Terminal.test.tsx](../../Terminal.test.tsx) 用固定回显脚本。真实 PTY 另跑 `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml terminal::`，见[原生测试](../../ext/kavo-native/src/terminal.rs) |
| 用量统计 | [Usage.test.tsx](../../Usage.test.tsx) 与 [原生解析单测](../../ext/kavo-native/src/usage/tests.rs) |

## 旧工作区测试夹具

[旧工作区](../../tests/WorkspacePreview.tsx)的 Usage、模拟终端、队列和定时任务只用于回归。用 `sh tests/test.sh App.test.tsx --filter "Usage"`，按 [App.test.tsx](../../App.test.tsx) 的用例名替换过滤词。
