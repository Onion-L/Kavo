# 界面与交互

[常用操作](../../README.md#常用操作) · [设计与手测](../../DESIGN.md) · [输入与附件](#输入与附件) · [模型与交接](#选择模型与交接) · [阅读](#对话阅读) · [Git 审查](#git-审查) · [终端](#本机终端) · [验证](#验证)

## 正式工作区

[窗口](../../App.tsx)负责全局快捷键和焦点。调分栏时一起检查[对话列宽](../../components/workspace/daily/layout.ts)、[拖动预览](../../components/workspace/daily/Resize.tsx)和[首次发送](../../Layout.test.tsx)。原生窗口另验弹层、输入法和抽屉打开时是否抢焦点。

### 新建与查找会话

从顶部新建可以按项目名或路径查找。⌘N 优先复用[项目空白页](PROJECTS.md#会话可见性与删除)，⌘⌥N 总是从独立空目录开始。左栏收起时也可从会话菜单新建独立对话。

[侧栏](../../components/workspace/daily/Navigation.tsx)的状态筛选不影响项目卡片的统计。⌘K 查本地项目、标题、正文、草稿和引用，忽略筛选，排除归档。看不到会话时检查「已归档」和「空白会话」。

### 设置与通知

⌘, 打开[设置](../../components/workspace/daily/Settings.tsx)，⌘F 跨页查找。恢复本页默认值只重置[本机偏好](../../components/workspace/daily/preferences.ts)（「外观」页同时重置主题选择与配色模式），不会重置 CLI 路径、收藏、其他页偏好或会话权限。

[系统通知](../../components/workspace/daily/SessionNotices.tsx)需要受支持的 macOS 应用包和授权。默认关闭，用户开启后才申请权限。后台通知只发状态，避免在锁屏上暴露项目、标题或正文。

### 外观与主题

「设置 → 外观」由[外观面板](../../components/workspace/daily/AppearanceSettings.tsx)渲染，采用扁平行式布局（行标题 + 说明在左，紧凑控件在右，细线分隔）：顶部「视觉风格」区提供颜色模式、高对比度模式、主题预设与强调色/背景/前景/字体快速调整，下方「高级」区默认展开并可在标题行右侧一键重置为默认设置。所有选项实时作用于整个工作区与设置弹窗本身，并保存在本机。

- **色板与生效方式**　可编辑色板有 11 个角色（`THEME_ROLES`：画布、侧边栏、卡片、浮起控件、正文、次要文字、边框、强调色、主按钮底色、气泡、代码背景）。[主题运行时](../../components/workspace/daily/appearance.ts)把解析后的[调色板](../../components/workspace/appearanceTheme.ts)映射为 `nsh.json` `theme.cssVars` 里声明的语义 token 和 shadcn token，经 `setTheme` 下发，同时调用 `setColorScheme` 与 `setFontScale`。类名颜色用 token 类，内联背景/边框用 `themeBridge.ts` 的 `tc()`，文字/图标色用 `foreground()`（只映射已知文字字面量并放行当前色板值，避免把文字 hex 误映射成按钮前景色）。新增界面颜色沿用这些入口，不写死深色 hex。
- **颜色模式与高对比度**　`appearanceMode` 支持 `system`、`light`、`dark`（默认 `dark`），用右侧行内三枚小缩略图切换。色板按 `lightTheme` 与 `darkTheme` 分别存储主题，双模式预设同时应用到明暗两套配色。单模式预设只更新对应的一套。`applyPreset` 只清空本次更新的配色覆盖。`highContrast`（默认 `false`）开启时把次要文字对比度求到 ≥ 10.5∶1、次级说明文字 ≥ 7∶1 并增强边框，再叠加 `contrast` 滑块（50–200，<100 向画布混色，>100 向白/黑混色且边框按 1/4 幅度）。
- **预设库与颜色微调**　内置 35 套主题，默认使用 Graphite。「预设主题」按名称排序，统一列出当前颜色模式可用的预设，浅色 26 套，深色 34 套。「自定义主题」单独列出。Ayu、Dracula、Nord、Tokyo Night 保留原有浅色版本，与[深色版本](../../components/workspace/codexThemes.ts)分别设置。原有 8 个同名预设沿用旧 ID，新增预设使用 `codex:` 前缀，避免覆盖同名自定义主题。预设采用 Codex 的画布、强调色和差异颜色，按 Kavo 的可读性要求调整文字、派生其余界面颜色，不更改字体或窗口材质。所有内置色板都满足正文 ≥ 7∶1、次要文字 ≥ 4.5∶1，下拉中的 `Aa` 徽章前景对徽章底也 ≥ 4.5∶1（`presetBadgeColors`）。「强调色」「背景」「前景」分别把当前显示 half 的 `accent`、`canvas`、`ink` 写入稀疏覆盖 `lightOverrides` 或 `darkOverrides`（只存改过的角色；当主题的 `primary` 原本等于 `accent` 时，`accent` 覆盖同步带动 `primary`）；非法键值由 `sanitizeOverrides` 过滤。标量偏好存 `Storage` 键 `kavo.device.v1`，自定义主题库存 `kavo.themes.v1`（旧 `wideChat: true` 迁移为 `chatWidth: "wide"`，旧 `systemFont: true` 迁移为 `uiFont: "System"`，旧字符串 `textSize` 和百分比 `uiScale` 分别迁移为数值 px 与 `uiFontSize`）。删除正在使用的自定义主题时对应明暗 half 回退 Graphite。
- **主题创建、导入与导出**　「主题」行的下载图标打开导入面板，复制图标把当前预设复制为新草稿，下拉底部菜单项可新建、编辑/基于当前主题新建、导出当前主题 JSON 或删除当前自定义主题（删除走确认弹窗）。[主题工作台](../../components/workspace/daily/ThemeStudio.tsx)的简单模式用背景与强调两个种子色经 `deriveThemeColors` 派生 11 角色（WCAG 亮度二分求对比度，中间调背景达不到 7∶1 时取可达最大值）；高级模式用原生 `ColorPicker`（色域、色相、Hex、屏幕取色器、预设色板）逐项改 11 角色并显示关键对比度读数。预览经 `startPreview` 实时作用于整窗，保存才写 `kavo.themes.v1` 并应用；取消/返回/Esc 关闭经 `stopPreview` 恢复原主题。`parseThemeImport` 支持 Kavo `version: 1`（含 `light`/`dark` 或 t3code `appearance`/`colors`/`variants` 角色映射）、t3code `oklch()` 色值和 VS Code JSONC（注释、尾逗号、`editor.background` 等映射，按 `type` 或画布亮度 `0.179` 判明暗），单文件上限 256 KB；重名/同 `id` 可选「保留两者」（自动分配唯一 `id` 与名称）或「覆盖已有」（只覆盖自定义主题）。导出可复制 JSON 或经 `FileDialog.saveFile` 保存为 `.json` 文件。
- **字体与排版**　[原生字体枚举](../../ext/kavo-native/src/fonts.rs) `Fonts.installed()` 在后台线程只读解析系统 TTF/OTF/TTC/OTC 表头（`name` 表取 `nameID 16` 回退 `1`，跳过 `.` 开头与 `LastResort`，`post.isFixedPitch` 判等宽），进程内缓存一次，不启动外部进程，隔离测试也可读；原生调用只经 `daily.ts` 的 `Fonts` 入口。「字体」行设置界面字体 `uiFont`（`""` 为 Geist，`"System"` 为系统字体），支持搜索、等宽过滤和手输。`uiFontSize`（12–20，默认 13 px）换算为 `setFontScale(uiFontSize / 13)` 缩放全部文字；`textSize`（12–22，默认 15 px）是消息与回复正文字号；`codeFontSize`（10–18，默认 12 px）作用于代码块、工具代码、差异与文件预览。`uiFontWeight`、`contentFontWeight`、`codeFontWeight` 经桥接 `fontWeights()` 作用于对应文字字重；`contentFont` 非空时覆盖聊天与 Markdown 预览字体，为空则跟随界面字体；`monoFont` 为代码/等宽字体。`separateFonts` 开启后可单独设置提示词与终端字体字号（未设置时提示词跟随界面、终端跟随代码）。
- **高级区的其他选项**　`sidebarTranslucent`（默认 `false`）只让侧边栏/底层背景半透明并给窗口设置系统材质，主画布保持不透明；与 `glassEnabled`（全窗口毛玻璃）共用 `glassOpacity`（40–100，默认 85）和 `windowMaterial`，不透明度为 100 或两者都关时恢复不透明窗口与 `backdrop: "none"`。`smartPunctuation`（默认 `true`）直接绑定输入框与 `RichEditor` 的原生 `autoCorrect`（系统引号、破折号与文本替换），不改写草稿字符串。`chatWidth` 取 `comfortable`（736）/`wide`（960）/`full`，界面用「页面全宽显示」Switch 在 `full` 与 `comfortable` 间切换。`streamerMode`（默认 `false`）隐藏「提供商」页的 CLI 路径与配置输入框，并在渲染消息正文、Markdown 文档（在 `TextView.parse` 之前遮蔽，避免链接地址泄露）和工具文本时用[遮蔽函数](../../components/workspace/redaction.ts) `maskSensitiveText` 替换私钥块、`sk-`/`ghp_` 等令牌、Bearer、`password`/密码/密钥等键值、邮箱、合法 IPv4 与手机号；会话标题、搜索摘要、引用预览与任务清单也会遮蔽。复制整条回复时使用遮蔽后的文本。遮蔽按规则匹配，不改写草稿或已存历史，也不覆盖编辑框、终端、图片和文件预览。`diffMarkers`（`color` / `signs`）切换 `DiffView` 的 `indicators`（`"none"` / `"classic"`）。`pointerCursor` 在根容器设置 `cursor: "pointer"`。`fontSmoothing`（默认 `true`）给文字加 `antialiased` 灰度平滑。另保留自动换行 `wordWrap`、LaTeX 公式 `mathRendering`、推理强度 `effortDisplay`、侧栏紧凑/状态文字和面板动画时长 `panelDurationMs`。
- **未提供的参考项**　Codex 外观页的「拼写检查」下划线开关和「Dock 图标」切换在 NSH 0.11.1 中没有对应的原生接口（`Input` 只有 `autoCorrect`，desktop API 只有 `setDockMenu` 与角标），因此没有做成假开关。t3code 的 `HTML 预览宽度` 与 `16 项会话详情` 在 Kavo 中也没有对应载体。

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
- `/goal 目标` 给 Codex 设置[目标](APP-SERVER.md#目标)，`/goal resume` 让它继续，这两个会开一轮；`/goal`、`/goal edit` 查看和 `/goal pause`、`/goal clear` 只调 RPC，不经过模型。其他执行端发送 `/goal` 直接提示「只有 Codex 支持目标命令。」，不启动 CLI。

### 下一轮发送与立即补充

任务进行中，点「下一轮发送」或使用配置的发送键。输入框清空后可以继续排队，每条消息单独保留文件引用、批注、附件和技能，队列里正文单独成行，引用、附件和设置变化以标记显示。斜杠指令不排队。待发列表收在输入框卡片顶部的同一面板内，超过三条时默认显示前两条，可展开滚动查看。小窗口等待审批或回答时会收紧列表，为操作按钮留出空间。

- 用上下箭头调序，点叉号移除单条。点铅笔在输入框编辑，按发送键保存到原位置。取消编辑或按 Esc 可放弃修改。两种操作都会恢复编辑前的草稿和附件。编辑期间上一轮结束，队列保持暂停。
- 「暂停队列」让当前轮继续执行，后续消息等你点「继续队列」。空闲时可点「加入队列」追加到已有队列，或点某行的右箭头只发送这一条。普通发送不会解开暂停。
- Codex 正在生成且能接收补充时，可点「立即补充」发送输入框的纯文字，也可点待发消息的右箭头，直接补充到[当前轮](APP-SERVER.md#在-codex-当前轮补充)。明确拒绝时暂停队列。待发消息放回原位，从输入框补充的文字排在原有消息之后，不覆盖后来输入的草稿。确认状态未知时只在原轮提示，不加入待发列表。答题卡只用于[回答原问题](APPROVALS.md#回答-codex-的问题)。

点每条消息右侧的执行端图标，可以单独指定模型和推理强度，正在执行的任务和输入框的选择都不变。跨端时，选择器中的「切换时交接摘要」默认沿用设备偏好，允许单条关闭。未单独选择的消息按入队时的执行端和模型发送，若中间切换过执行端，返回原线程时不自动附带其他端的历史。打开选择器时上一轮结束，队列暂停。

输入框聚焦时，按 ⌥↑ 编辑最后一条，按 ⌘⇧Enter 或 Ctrl+Enter 立即发送队首消息。当前轮不能接收补充时，快捷键会保留队列和草稿。

每轮成功且结果写入本地后才会自动发下一条。停止、失败、结果未知、补充未确认、保存失败、变更执行设置或重启后暂停。权限不一致时，切回原权限或编辑对应消息，按当前权限保存后再继续。切换会话不会转移待发消息。见[队列交互测试](../../Daily.test.tsx)、[附件测试](../../Attachments.test.tsx)和[恢复测试](../../Recovery.test.tsx)。

### 选择模型与交接

⌥M 打开[模型选择器](../../components/workspace/daily/ModelPicker.tsx)。⌥←、⌥→、⌥C 分别浏览 Codex、OpenCode 和 Claude Code。⌥1–9 选当前结果，Enter 进入档位。Esc 返回草稿，已确认的选择仍用于下一轮。图标见[资源说明](../../assets/NOTICE.md#提供商标志)。

首次使用还没有模型时，可从空白页点「配置本机 CLI」或直接输入。主播模式会隐藏此入口。「设置 → 提供商」可展开「登录与权限」，查看登录命令、可选权限和当前绑定最近一次回复的模型。尚未绑定的新对话可以点模型数量展开列表，点「选用」按模型默认强度返回原草稿，不发送消息。切换执行端仍按原规则保留只读或回到逐次确认。改 CLI 路径后点「应用」，新路径不接管已有绑定。遇到空列表、登录或刷新失败时先查[模型来源](APP-SERVER.md#模型来源)。

切换到另一端前点「查看交接内容」，核对摘录和权限。上框可以直接编辑，下方按要求、回执、回复或原文与路径筛选，逐段加入或移除。手动改写过的段落请直接在上框里删除。「固定」把要求置于这次交接开头。选择「完成」后只保留编辑框中的文字，最多 16,000 个 UTF-16 单元。新目标默认逐次确认，并发或原本只读时保持只读，换目标会重新生成摘录。点 × 取消交接并恢复原权限。见[交接规则](APP-SERVER.md#跨端交接)。

### 菜单与审批

⌥P 打开[权限菜单](APPROVALS.md)。区分切换权限的确认框与正在等待的审批请求。工作区被占用时用「查看占用会话」核对原任务，同名会话也不要靠标题判断归属。

输入框工具栏的权限、附件和模型菜单各自锚定触发按钮，间距 6 点：权限与附件菜单左缘对齐按钮，模型菜单右缘对齐按钮，贴边时收在窗口安全边距内。从待发消息行打开模型选择器时锚定该行的模型按钮。输入 `@` 的文件补全和 `/` 指令补全仍跟随输入框。

### 进度

执行端报告计划或待办时，[输入框](../../components/workspace/daily/Composer.tsx)上方显示「当前进度」卡片和胶囊：完成项用绿色圆勾，计数为已完成/总数。点胶囊可收起或展开卡片。正在运行的命令另外显示「后台 Bash」计数。Codex 读 `turn/plan/updated`，OpenCode 读 ACP `plan` / `plan_update`，Claude Code 读 `TodoWrite`。没有这些事件时不占位。

### 对话阅读

[对话](../../components/workspace/Conversation.tsx)禁用 HTML 与图片自动加载，避免显示消息时访问外部内容。文件链接交给[右栏](../../components/workspace/daily/Inspector.tsx)在原目录核对。

排查切换会话时的滚动问题，先看两条会话是否都在跟随底部。此时复用列表能减少[堆碎片](../archive/perf/BASELINE-87B2300E4.md#切换时的堆碎片)。用户上翻后应恢复原来的轮次和轮内位置，按估算行高恢复会错位。排查时对照[轮次分组](../../components/workspace/turns.ts)、[工具摘要](../../components/workspace/Tools.tsx)和 [`daily reading`](../../Daily.test.tsx)。

悬停用户消息，气泡下方出现本地发送时间、[从这里编辑](PROJECTS.md#从这里编辑)、复制消息和复制提示词链接。离开后隐藏，正文位置不动。

[提示词链接](../../components/workspace/daily/timeline.ts)使用 `kavo://prompt?text=…`，只编码可见文本，最长 8,000 个 UTF-16 单元。链接中可能含有路径或引用原文，分享前请核对。粘贴到空输入框可还原文字。系统打开链接时先预览，确认后填入独立对话，不替换已有草稿，不自动发送。附件、技能绑定和授权不会随链接转移。

任务运行时显示已用时间，结束后在最终答复上方显示本轮耗时。有前台工具或多段答复时，可点耗时和箭头展开或收起过程，初始状态沿用工具展开偏好。失败提示、文件变更、后台任务和最后一条非空回复仍可见。旧记录缺少计时数据时保留原样。对照 [timeline 用例](../../Recovery.test.tsx)和[跨重启测试](../../Daily.test.tsx)。

鼠标移到有回答的轮次上，末尾显示操作和最后一条非空回复的本地时间。跨日补日期，悬停可看完整日期。旧记录没有回复时间时留空。

- 「复制回复」保留这条回复的 Markdown。
- 「从这条回复分叉」仅在已完成且无需核对结果时可用。新会话保留到该回答为止的已完成对话，草稿为空，沿用工作目录和所选轮次的模型。默认逐次确认，原来只读或工作区被占用时保持只读。保存成功才切换，首次发送才[创建独立线程](APP-SERVER.md#续聊与回放)。
- 「回复这条回答」取正文开头约 300 个字符，在输入框上方预览并聚焦输入框。点预览可跳回原回复。再次选择只替换这条摘录，保留草稿和划词引用。重开后仍可取消，发送时按引用格式附上。

每份草稿最多保留 64 条引用。单条原文和评论分别限制为 64,000 和 16,000 个 UTF-8 字节。超限时保留已保存的内容并提示缩短。仅含引用的草稿也能通过草稿筛选和搜索找到。导入附件期间移除旧附件，导入结束后不会重新加入。

任务进度最多显示 32 项，超出面板高度可滚动。队列拥堵时可能跳过进度快照，为审批和结束消息预留空间。切换执行端会清空上一个执行端的用量、额度和任务清单。重启仅恢复当前 Claude 绑定最后一轮成功完成的 TodoWrite 清单，空清单也会覆盖旧记录。

在[对话](../../components/workspace/Conversation.tsx)正文选中文字（支持 Markdown、代码块、用户气泡及跨轮次拖选），松手后选区上方浮出「添加到对话」。点它会在原处保留蓝色高亮与编号角标（`1`、`2`…），在上方弹出「添加可选评论...」胶囊输入框（`Enter`／`↑` 或点外部保存，`Esc` 关闭且保留引用），并在[输入框](../../components/workspace/daily/Composer.tsx)上方显示引用标签与 `⋯` 菜单（见 [Quotes.tsx](../../components/workspace/daily/Quotes.tsx) 与 [quoteState.ts](../../components/workspace/daily/quoteState.ts)），不改写草稿正文。点击角标或标签可再次编辑评论；未发送引用随草稿保存在 SQLite v7（含可选评论及 `prefix`/`suffix`/`start`/`end` 上下文锚点），重开或崩溃未发送恢复后继续还原高亮和角标；发送时把引用和可选评论一并格式化为 `> …` 随消息发出并清空标签。`selectable` 放在 `<List>` 外的 `<View>` 上（NSH 0.11.1 的 `<List>` 不接收该属性），复制操作栏、交接分割线、「上下文已压缩」与运行进度等非正文用 `select-none` 排除在选择外。用例见 [Daily.test.tsx](../../Daily.test.tsx) 的 `daily quote`、[Recovery.test.tsx](../../Recovery.test.tsx) 的恢复引用用例与 [migration.rs](../../ext/kavo-native/src/store/tests/migration.rs) 的 v6→v7 迁移用例。

对话达到两轮后，左缘留白处有[迷你图](../../components/workspace/daily/Minimap.tsx)。指针进入距对话边缘 32 点的命中区时淡入：每条刻度对应一轮，整列按窗口垂直居中、间距 8 点，视口内的轮次提亮；轮次多于轨道容量时邻近的合并成一条。悬停的刻度变长变亮，相邻两条依次变宽，右侧浮出该轮请求的首行和最后一条回复的三行预览（去掉 Markdown 标记）。点击跳到该轮，请求停在列表顶部下方 24 点；键盘聚焦后 ↑ ↓ Home End 移动，Enter 跳转，Esc 收起。留白不足 46 点时命中区收到边缘 8 点宽。预览只遮显示，不拦截下面的正文操作。用例见 [Daily.test.tsx](../../Daily.test.tsx) 的 `minimap` 用例。

Claude 的后台命令（Bash 的 `run_in_background`）不在[工具摘要](../../components/workspace/Tools.tsx)里占行，而是在所属轮次末尾显示[后台 Bash 卡片](../../components/workspace/daily/BackgroundTasks.tsx)（和 T3 Code 的时间线一样：卡片收尾一轮，比输入框两侧各缩进 4 点，其下不再显示复制回复等操作）：标题行写「后台 Bash」和仍在运行的数量，每行列出描述、`$ 命令` 和时长（运行中每秒刷新，结束后是总时长），失败红字。点一行在[右栏](../../components/workspace/daily/Inspector.tsx)打开该任务的标签页（[TaskPanel.tsx](../../components/workspace/daily/TaskPanel.tsx)）：命令、输出末尾和状态；多个任务并列为标签页，关掉最后一个回到文件视图。输入框上方的状态胶囊显示「后台 Bash ● 运行数」：卡片下方 4 点、输入框上方 5 点，只有第一枚是浅色。卡片随对话滚到末尾时才紧贴胶囊。任务清单仍由[进度面板](#进度)展示。同一条后台命令只在任务胶囊计数一次。记录随轮次保存在 SQLite v8（`StoredTool.background`）。协议和限制见[Claude Code 发送和停止](APP-SERVER.md#claude-code-发送和停止)，用例见 [Daily.test.tsx](../../Daily.test.tsx) 的 `daily tasks` 用例。

Codex 线程有[目标](APP-SERVER.md#目标)时，输入框上方先显示[目标卡片](../../components/workspace/daily/GoalCard.tsx)：图标、「目标」和用量（`1k tokens`，有预算时 `1k / 10k tokens`，满一分钟再加时长），右侧依次是编辑、暂停、继续、清除四个按钮，下一行是目标原文。编辑只在输入框为空且没有附件和引用时把 `/goal 目标` 放回草稿；暂停只在目标进行中可用，继续只在对话空闲且目标未完成、未进行中时可用，其余置灰（[goal.ts](../../components/workspace/daily/goal.ts)）。按钮和 T3 Code 一样发送 `/goal pause` 等消息：对话忙时先停止，确认中断后再发，不排队。胶囊行因此多一枚排在前面的「◎ 目标 进行中」（浅色那枚），进行中为绿色，其余状态灰色。卡片和胶囊只反映当前连接报告的目标，不写入历史。用例见 [Daily.test.tsx](../../Daily.test.tsx) 的 `daily goal` 用例。

「停止任务」向代理发送停止请求，不直接结束进程。空闲时，停止请求和目标控制命令单独发送，保留已有草稿，不带走文件、附件、引用或技能。忙时若有草稿，停止任务按钮会提示先处理草稿。目标卡片、后台命令卡片、胶囊、任务面板和迷你图使用工作区的主题色。主播模式下，预览、目标、命令、任务名称和输出沿用正文的敏感信息遮蔽规则。

### 工作区卡片

[工作区卡片](../../components/workspace/daily/WorkspaceCard.tsx)默认常驻对话区右上角，与顶边、右边各留 12 点。点顶栏列表图标可以收起或重新展开，当前窗口按会话记住这个选择。正文和输入框优先居中，靠近卡片时一起向左让出至少 32 点。空间不足以保留 640 点正文或 160 点卡片高度时，改用顶栏弹层，点击外部或按 Esc 收起。

卡片不读取或显示设备名。打开卡片、窗口重新获得焦点时刷新已安装应用和 [Git 状态](../../ext/kavo-native/src/projects/workspace.rs)，项目会话结束一轮后也刷新。独立对话不显示脚本和 Git。

- **打开方式**　列出已安装的 Zed、Cursor、VS Code 和访达，主按钮与列表使用[应用原版图标](../../assets/NOTICE.md#工作区打开方式)。成功后记住选择，常驻卡片只收起应用列表。
- **项目脚本**　名称和命令存在[本机偏好](../../components/workspace/daily/preferences.ts)，不写入项目。点击后送入当前会话选中的[终端](#本机终端)。终端里有前台程序时，命令会成为它的输入，先按 Ctrl+C。
- **分支**　只切换到已有的本地分支，会执行仓库的 Git hook。若 hook 在切换后失败，显示警告并重新读取实际分支，不自动重试。同一仓库有任务运行或结果待核对时拒绝切换，其他情况由 Git 决定是否保留未提交的改动。
- **更改**　合计从与远端默认分支的共同祖先算起，含已提交、未提交和未跟踪的文本文件（单个不超过 1 MiB）。没有远端分支时只算未提交的改动。点击打开右栏，右栏只列未提交的文件。
- **会话关系**　来自 Codex 的[子智能体工具记录](../../components/workspace/daily/agents.ts)，OpenCode 和 Claude Code 暂无此数据。本轮结束后仍未报告终态的显示「状态未知」。

## 右栏与文件

有后台任务标签页打开时，右栏显示任务而不是文件；关掉最后一个标签页回到文件。

在「文件」里点目录行就地展开或收起[文件树](../../components/workspace/daily/FileTree.tsx)。方向键上下选行、左右展开或收起，Enter 预览文件。文件名显示不全时悬停可看完整相对路径。预览返回后仍选中原文件。刷新会重读根目录和已展开的目录，子目录读取失败时可收起再展开重试。

[文件预览](../../components/workspace/daily/FilePreview.tsx)只读，按文件名识别语法，长行自动换行。Markdown 默认显示源码，点路径右侧的眼睛切换到排版预览，点 `</>` 返回源码。切换时沿用已读取的内容，预览禁用 HTML 和图片加载。

回复下方列出当轮确认的文件变更，右栏显示文件现在的内容。两次读取之间文件可能又被修改。刷新同一目标时保留旧内容，换目标或读取失败时清空，以免把旧文件当成当前文件。

### Git 审查

同一文件可同时有暂存和未暂存改动，先核对[比较的两个版本](PROJECTS.md#git-补丁来源)。在 [DiffReview](../../components/workspace/daily/DiffReview.tsx) 中用前后箭头切文件、上下箭头跳变更。审查不写工作区或索引。

右栏的 Changes 显示当前变更。「逐轮」按时间倒序选择[历史快照](PROJECTS.md#逐轮差异)，也可悬停在已结束的用户消息上，点「查看本轮差异」。历史记录只显示发送前到结果落库时的版本差异，可能包含手动编辑。缺少快照时不会改用当前文件。文件列表注明新增、删除、修改和未收录原因。

点行号、拖动行号或按住 Shift 选择同侧连续多行。链条图标只引用位置，铅笔图标可写批注。每次最多选 80 行，摘录限 4096 字，跨过补丁省略行时先展开完整上下文。点「加入草稿」保留选中版本、文件、侧别、行号、原文和反馈，切换文件后可以继续添加。每份草稿最多保留 64 条差异批注，每条反馈限 16,000 个 UTF-8 字节。

点[批注卡片](../../components/workspace/daily/ReviewCards.tsx)可核对摘录和修改反馈，点叉号单独移除。重开对应差异时，行号和原文吻合的批注会在行下显示。点面板上方的批注可跳到原位置。看到「版本已变」或「无法定位」时，可先展开完整上下文，再选中目标行，点「用选区更新批注」并确认。未更新的批注始终发送原摘录。

只有批注也可以发送或排队。发送时从已保存的批注生成请求，历史消息中的卡片只读。复制提示词链接不包含卡片，交接时[原文需手动选择](#选择模型与交接)。

## 本机终端

每条会话有自己的[终端面板](../../components/workspace/daily/Terminal.tsx)。点顶栏终端按钮或按 Ctrl + `` ` `` 打开或收起，拖动面板上边缘调高。单个终端时，[工具栏](../../components/workspace/daily/TerminalTools.tsx)浮在右上角。多开时工具栏移到右侧列表上方，点击组名切组，点击终端名称或窗格选择输入目标。

| 从左到右 | 终端聚焦时的快捷键（macOS） | 行为 |
| --- | --- | --- |
| 左右分屏 | ⌘D | 在当前窗格后插入独立 shell，整组左右等分 |
| 上下分屏 | ⇧⌘D | 在当前窗格后插入独立 shell，整组上下等分 |
| 新建终端（＋） | ⌘N | 新开一组。每组最多 4 个终端，满组仍可新建组 |
| 结束终端（垃圾桶） | ⌘W | 确认后停止所选进程并清除该窗格的输出。悬停列表行可单独关闭该行 |
| 收起终端（×） | Ctrl + `` ` `` | 隐藏整个面板，所有 shell 继续运行 |

按 ⇧⌘[ 或 ⇧⌘] 沿列表循环切换，Ctrl+C 中断前台程序，⇧⌘C 复制当前窗格的输出。输入 `exit` 后移除该窗格，优先选中同组相邻终端。最后一个终端退出后面板自动收起。切换会话或关窗不会结束进程，隐藏的终端仍会阻止删除会话。重开应用不会重放命令。

终端字体默认以 `Geist Mono` 为主并随包回退至 `Symbols Nerd Font Mono`（见[资源说明](../../assets/NOTICE.md#通用图标和字体)），避免 Powerline / Nerd Font 分支图标显示为缺失字形。

**终端以你的系统权限执行。** 对话的只读设置和写入限制不适用。shell 可读取启动文件、保存历史、联网或访问项目外文件。未开启括号粘贴时，粘贴换行可能立即执行命令。不要与正在修改同一文件的任务并发写入。

启动失败先核对[项目身份](PROJECTS.md#正式路径)和 `$SHELL`。切组或重建面板时只恢复[内存中的尾部输出](../../components/workspace/daily/terminalState.ts)（每个终端最多 128 Ki 个 UTF-16 码元），早先的颜色或全屏状态可能丢失。停止只能回收[仍归原终端的进程](../../ext/kavo-native/src/terminal/pty.rs)，脱离终端的服务需单独停用。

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
| Git 审查 | [DiffReview.test.tsx](../../DiffReview.test.tsx) 与[临时仓库](../../tests/diff-fixture.sh)，历史版本另跑 `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml turn_diff` |
| 终端 | [Terminal.test.tsx](../../Terminal.test.tsx) 用固定回显脚本检查分屏、切组、焦点和关闭。真实 shell 的并发输出、窗口大小与进程回收另跑 `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml terminal::`，见[原生测试](../../ext/kavo-native/src/terminal.rs) |
| 用量统计 | [Usage.test.tsx](../../Usage.test.tsx) 与 [原生解析单测](../../ext/kavo-native/src/usage/tests.rs) |
| 外观与主题 | [Appearance.test.tsx](../../Appearance.test.tsx)、[DailyUI.test.tsx](../../DailyUI.test.tsx) 设置用例与[字体解析单测](../../ext/kavo-native/src/fonts.rs)。原生窗口可用隔离环境加 `nsh test --target macos` 跑临时截图用例核对浅色、毛玻璃和取色弹层 |

## 旧工作区测试夹具

[旧工作区](../../tests/WorkspacePreview.tsx)的 Usage、模拟终端、队列和定时任务只用于回归。用 `sh tests/test.sh App.test.tsx --filter "Usage"`，按 [App.test.tsx](../../App.test.tsx) 的用例名替换过滤词。
