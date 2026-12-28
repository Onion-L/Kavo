# 消息发送、模型与工具

[Codex](#连接与轮次) · [OpenCode](#opencode-模型来源) · [Claude Code](#claude-code-模型来源) · [跨端交接](#跨端交接) · [验证](#验证)

排查一次发送，先找到[原会话](../../components/workspace/daily.ts)和[发送时的选择](../../components/workspace/codex.ts)。预检中改正文或换 CLI 会取消旧请求，切换到另一会话不会改变回复和审批的归属。

## 本机附件派发

[附件](PROJECTS.md#本机附件)与正文是同一次请求。图片能力未确认、附件读取失败或整条请求超限时，不能悄悄只发正文。旧列表缺少图片能力时，先手动刷新模型。OpenCode 还需支持 `session/resume`，因为纯文本回放无法核对图片。

本机用 Codex 0.180.0 和 OpenCode 1.19.6 向回环端点发送过合成 PNG。端点收到完整原图后主动返回 HTTP 400，只验证了传输。另见[附件测试](../../Attachments.test.tsx)、[回执校验](../../ext/kavo-native/src/store/tests/receipts.rs)与 [Claude 图片实测](#claude-code-发送和停止)。

## 连接与轮次

只有默认命令 `codex` 会自动查找。macOS 依次查 PATH、常见安装目录和 Codex、ChatGPT 客户端内置的 CLI。手动指定的路径失效时，修复原路径或另开对话，避免把旧线程交给其他程序。

复用[连接](../../ext/kavo-native/src/codex.rs)不能跳过目录身份校验。模型或权限变化后，下一轮重连原线程。核对[实际策略](APPROVALS.md)和[轮次事件](../../ext/kavo-native/src/codex/turn.rs)时，以本轮回执为准。

## 结果未知

从开始向 CLI 写出请求起，即使还没收到轮次编号，命令也可能执行过。明确的格式或参数拒绝属于失败，断线且没有确定回执则按[结果未知](../../README.md#权限与中断)处理。核对原线程、工作目录和磁盘后由用户解除限制，不自动重发、补交审批或换线程。见[结果类型](../../ext/kavo-native/src/codex/events.rs)。

## 在 Codex 当前轮补充

Codex 已报告轮次编号且正在生成时，可用 `turn/steer` 补充纯文本。压缩、等待[审批或答题](APPROVALS.md#回答-codex-的问题)、正在停止或上条补充尚未确认时不可补充。请求带当前线程编号、`expectedTurnId` 和独立的 `clientUserMessageId`。目标由 Codex 接续到下一轮时，旧轮的补充和问题不会转交。

只有同一线程、同一轮次的 `item/started` 或 `item/completed` 返回匹配 `clientId` 的 `userMessage`，才在历史标记「已补充到本轮」。RPC 成功只表示请求被接收。明确拒绝时显示原文，结束或断线仍未确认时保留原文并提示核对原线程。两种情况都不会自动重发。见[替身测试](../../ext/kavo-native/src/codex/tests.rs)中的 `steer_needs_a_matching_user_item_not_only_an_rpc_ack`。

## 续聊与回放

打开历史不启动 CLI。原线程被其他客户端占用时，先关闭占用方再手动尝试。缺少历史、摘要或中断的回复都不能覆盖本地记录。

Codex 的长历史可能分页返回。要核对所有可比较的已完成回复，第二页也可能有冲突。遇到重复游标、超限或冲突时保留原线程和草稿。若新请求收到已用过的轮次编号，按结果未知处理。见[回放测试](../../ext/kavo-native/src/codex/tests.rs)。

分叉首次发送时，从原会话已保存的绑定和轮次中查找 Codex 线程。目录身份、CLI 路径与已完成轮次可核对且原会话没有未决结果时，使用 `thread/fork` 的 `lastTurnId`。核对新线程独立、工作目录与权限一致，再通过 `thread/turns/list` 确认最后一轮正是所选轮次。分叉失败或位置不符时保留草稿，不向原线程发送或自动重试。

OpenCode、Claude Code 或发送前找不到可用的原生分叉位置时，首轮把分叉记录中最近至多 64,000 个 UTF-8 字节的对话文本作为引用上下文交给新线程。[回退后保留的历史](PROJECTS.md#从这里编辑)属于旧线程，只能通过文本分叉。不会重放工具、审批或附件。后续发送沿用分叉自己的绑定。

## 上下文与压缩

[上下文卡片](../../components/workspace/daily/ContextMeter.tsx)显示当前模型最近一次报告的上下文窗口占比及订阅套餐用量限额，不拆解或保存系统提示、工具定义、规则、技能等细项，也不累计费用。Codex 通过 `account/rateLimits/updated` 更新额度，Claude Code 通过 `rate_limit_event` 增量更新；OpenCode 1.19.6 ACP 未上报套餐限额时如实提示未上报。离线重开、换模型或缺少窗口大小时没有可靠百分比。消息积压时读数也可能滞后。

OpenCode 用量为空时仍能请求压缩，但生成摘要需要可用的模型。若明确提示模型不可用，请切换模型或稍后再试。若只有空回复，先核对工具记录和模型状态，不能据此认定请求失败。见[用量与压缩测试](../../ContextMeter.test.tsx)。

手动压缩通过单独发送 `/compact` 触发，仅作用于已绑定线程，不带走草稿或附件。Codex 的 [`thread/compact/start`](https://developers.openai.com/codex/app-server/) 需要压缩完成事件和成功终态，不能凭命令已接收显示成功。

[OpenCode 1.19.6 手动压缩](https://github.com/anomalyco/opencode/blob/v1.19.6/packages/opencode/src/acp/service.ts#L570-L588)只生成摘要。自动压缩和普通回复共用 [ACP 文本事件](https://github.com/anomalyco/opencode/blob/v1.19.6/packages/opencode/src/acp/event.ts#L214-L245)，所以[适配器](../../ext/kavo-native/src/acp/summary.rs)用专用线程库中的 [`summary` 标记](https://github.com/anomalyco/opencode/blob/v1.19.6/packages/opencode/src/session/compaction.ts#L395-L419)区分。无法核实时保留普通回复，不能根据内容或用量猜测。已识别的摘要不参加搜索和交接，原始历史仍可用于回放核对。

## 目标

目标（goal）是 Codex 线程自己的状态：[`thread/goal/get`、`thread/goal/set`、`thread/goal/clear`](https://developers.openai.com/codex/app-server/) 读写，`thread/goal/updated`、`thread/goal/cleared` 通知变化（本机 Codex 0.180.0 的协议）。Codex 会在一轮完成后自己接着开下一轮去追求目标，所以 Kavo 只在[自己的请求](../../ext/kavo-native/src/codex.rs)内放行它：

- `/goal 文本` 和 `/goal resume` 按 Codex 客户端的做法启动：先用 RPC 把目标设为 `paused`（设定新目标前清掉旧的），`turn/start` 的首条输入是「目标已设定，不要调用 create_goal」加目标原文（恢复时输入为空），轮次开始后再设为 `active`。若激活失败，仍接收这轮的回复和审批。确认本轮结束后显示激活错误，不重发，也不自动接着跑。暂停后仍收到进行中状态时提示核对原线程。
- 一轮完成时，若目标仍是 `active`，Kavo 在同一请求内等 Codex 的下一个 `turn/started`（宽限 [`GOAL_GRACE`](../../ext/kavo-native/src/codex.rs)，默认 15 秒）并跟随它，直到目标不再是 `active`、用户停止或没有下一轮。
- 一轮结束返回前把 `active` 的目标按回 `paused`；恢复线程后也先按回。空闲时收到不是 Kavo 开的 `turn/started`，先打断它再按回目标。没有 Kavo 的审批和展示的轮次不会运行。
- `/goal`、`/goal clear`、`/goal pause` 不开模型轮次，只调 RPC：查看用一条消息报告「目标（状态）：原文」，没有目标时报告「没有设置目标。」。它们和其他轮次一样先写派发回执。

Codex 回复目标功能被关闭或方法未知时按不支持处理（「当前 Codex 不支持目标。」），其他 RPC 错误按失败报告。Claude Code（禁用了斜杠命令）和 OpenCode 1.19.6 没有这个协议。命令解析和报告解析见 [goal.rs](../../ext/kavo-native/src/codex/goal.rs)，行为见 [codex 测试](../../ext/kavo-native/src/codex/tests.rs) 的 `goal_control_words_…`、`a_goal_turn_…`、`an_active_goal_…`，界面见[对话阅读](WORKSPACE.md#对话阅读)。

## 模型来源

Codex 的[模型列表](../../ext/kavo-native/src/codex/catalog.rs)按真实 CLI 路径、`CODEX_HOME` 和配置范围隔离。项目或上级目录存在 `.codex/config.toml`，或使用自定义启动脚本时，不能直接套用其他项目的列表。

模型不会定时刷新。改过 CLI、登录或配置后，在「设置 → 提供商」刷新。查询失败时保留旧选择供核对，等新列表确认后才能发送。独立对话缺少默认模型时需要手动选择。

[提供商设置](../../components/workspace/daily/Settings.tsx)区分缓存与实际查询。命中缓存时只返回模型数组，实际查询将模型、规范化的可执行文件路径和版本一同返回。路径与版本只在内存中展示，模型缓存和会话格式保持原样。打开设置不启动 CLI。刷新不发送对话或额外调用登录命令。

- Codex 从初始化返回的 `userAgent` 提取版本。0.180.0 是验证基线，其他版本显示差异，继续按原有协议核对实际权限。无法识别版本时不推测。
- OpenCode 与 Claude Code 继续分别通过已有的 `--version` 和会话初始化核对准确版本。不匹配时仍拒绝启动后续操作。[版本诊断](../../ext/kavo-native/src/cli_version.rs)只回显长度受限、由三段数字组成的版本号。
- 列出模型只证明 CLI 返回了目录。明确拒绝认证时提示重新登录，其余情况标为「登录未核实」。会话收到过的回复只在原绑定下展示，不能证明当前登录、额度或新路径可用。

用 `sh tests/test.sh DailyUI.test.tsx --filter "daily providers:"` 核对初次设置、认证失败、恢复、路径切换和草稿。用 `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml --lib -- catalog cli_version claude_models_use_concrete_ids errors_are_bounded` 核对版本门槛、错误脱敏和缓存隔离。

排查强度不符时，区分[目录中的默认值](../../ext/kavo-native/src/codex/models.rs)、本轮请求值和实际回执。Extra High 对应 `xhigh`。执行端没有返回逐轮强度时，只能确认请求值。

## 流量限制

历史恢复可能单次返回大量内容，不能把历史帧上限用于实时输出。调大[协议限制](../../ext/kavo-native/src/codex.rs)之前，用慢消费者复测峰值内存、停止延迟和子进程回收。队列拥塞时允许合并正文或截断工具输出，不能静默丢弃审批和终态。历史与子进程自身内存另测。

## 工具回执

批准操作或整轮完成都不能证明写入成功。缺少明确状态或变更明细时，应保留已有的补丁和路径供核对。网页搜索和图片查看没有同样的状态字段，不能套用写入规则。见[事件判定](../../ext/kavo-native/src/codex/tools.rs)和[工具记录](../../components/workspace/Tools.tsx)。

计划快照只用于[进度展示](WORKSPACE.md#进度)。Codex 以 `turn/plan/updated` 整表替换；OpenCode 以 ACP `plan` 或 `plan_update` 整表替换；Claude Code 在逐次确认下允许 `TodoWrite`，用当次输入更新列表。缺字段或未知状态的条目丢弃，不据此批准命令或改文件。

## OpenCode 模型来源

[OpenCode 1.19.6](../../ext/kavo-native/src/acp/models.rs) 能列出模型不代表已登录或有额度。Kavo 使用独立配置和线程库，忽略项目和全局自定义 Agent、插件及模型覆盖。模型缓存按命令、数据目录和项目身份隔离，独立对话可共享。

首次使用需手选模型。新会话只沿用同一范围内仍有效的选择。按 [1.19.6 的规则](https://github.com/anomalyco/opencode/blob/v1.19.6/packages/opencode/src/acp/service.ts#L909-L932)，缺少具名 `default` 时要保留提供商的原始顺序来确定默认项。先按强度排序会改变默认值。旧记录不改写。

## 跨端交接

[交接摘录](../../components/workspace/handoff.ts)只从本会话已完成、已失败和已中断的轮次生成。未发送、进行中、结果未知的请求和压缩命令不出现在候选里。失败与中断会标明轮次和状态，保留用户要求、已确认的补充及批注。未确认的补充和错误原文不进入摘录，未完成的回复由用户手动加入。

自动摘录优先保留最早与最近的要求、用户批注、补充和最近的执行回执，剩余额度用于其他要求、回执和可见回答。超限时提示内容已截短，可在[交接编辑框](WORKSPACE.md#选择模型与交接)中分段补入。只发送上框中的文字。自动生成和手动候选都对可识别的密钥等敏感内容做遮盖，发送前仍应核对正文和手动输入。

[执行回执](../../components/workspace/handoffEvidence.ts)只列命令类型、已识别的测试或构建命令名、状态与可用的退出码，文件修改只列工具报告的状态与项数。回执不代表工作区的最终差异。缺少回执或退出码时明确提示，不能据此判断测试通过。原始命令参数、输出、补丁、附件、隐藏摘要和原生线程数据不进入候选。文件引用、工具报告的项目内路径、划词与差异批注的原文需手动加入，不读取磁盘文件。旧草稿中仍符合原批注格式的引用代码也按原文处理。

切回时排除目标端自己的轮次和上次已交接的范围。上次交接失败或明确未派发时，重试只能沿用该次核准的摘录并附加之后的新轮次，不能重新生成已排除的历史。清空摘录不会清除目标端已有的记忆。排查[交接中断](../../components/workspace/history.ts)要区分已确认未派发和可能已发。前者可保留原端和草稿，后者须按目标绑定核对。ACP 回放以实际发送的摘录为准。见[交接实测](../archive/HANDOFF-RESULTS.md)。

## OpenCode 发送

[ACP](../../ext/kavo-native/src/acp/turn.rs) 每轮独立连接，发送前按[配置顺序](../ARCHITECTURE.md#opencode-配置与恢复)重新确认模型和档位。缺少原生轮次编号时用本地轮次关联请求。

### 续聊与异常恢复

更新或替换 OpenCode 后，命令路径相同也可能被判为不同来源。刷新列表不能接管旧绑定。可恢复原程序和环境后手动重试，或另开会话。来源核对不验证程序签名或包装脚本背后的依赖。

原线程恢复失败不能改用另一方法试发。仅支持 `session/load` 时须[核对回放](../../ext/kavo-native/src/acp/replay.rs)，缺少或冲突的历史会阻止派发。派发后出现配置冲突、矛盾终态或断线时需要核对。明确拒绝登录且没有模型活动时，重新登录后由用户决定是否再发。

## 技能正文

Codex 接收技能名。OpenCode 和 Claude Code 在发送前[重新读取所选来源](../../ext/kavo-native/src/projects/prompts.rs)，只给本轮附加正文。Kavo 历史只保存名称和来源，CLI 线程和模型服务仍会收到正文。来源失效或超限时停止发送。

技能文件可能已变化，无法靠重读文件还原过去发出的内容。因此 OpenCode 需要 `session/resume`，不能用 `session/load` 拼接历史。见[三端实测](../archive/SKILL-RESULTS.md)。

## Claude Code 模型来源

[Claude Code 2.1.358](../archive/CLAUDE-RESULTS.md) 的模型和强度取自握手。模型查询不验证账号是否可用。

模型查询、发送和续聊共用[个人配置](../../ext/kavo-native/src/claude/settings.rs)。Kavo 读取 `CLAUDE_CONFIG_DIR/settings.json`，未指定目录时使用 `~/.claude/settings.json`。只从 `env` 取以下字符串，传给 Claude Code 子进程。项目配置、脚本和其余变量不参与。

- 连接使用 `ANTHROPIC_BASE_URL`、`ANTHROPIC_AUTH_TOKEN`、`ANTHROPIC_API_KEY` 和 `CLAUDE_CODE_OAUTH_TOKEN`。启动 Kavo 的环境中有任一非空连接项时，整组只取启动环境，避免将其他来源的凭据发给不同的服务。
- 模型使用 `ANTHROPIC_MODEL` 和 Opus、Sonnet、Haiku、Fable 对应的 `ANTHROPIC_DEFAULT_*_MODEL`。启动环境逐项优先。

没有配置文件时沿用 CLI 自身的登录。文件无法读取、格式有误或超过 1 MiB 时停止启动，不回显文件内容。修改服务地址或模型映射后刷新列表，已有线程仍归原绑定。

### Claude Code 发送和停止

[Claude 适配器](../../ext/kavo-native/src/claude/turn.rs)每轮使用独立进程，续聊靠原线程 ID。原生斜杠指令、手动压缩和外部 MCP 均关闭，组织策略和钩子仍由 CLI 决定。权限见[审批与停止](APPROVALS.md)。

[控制响应](../../ext/kavo-native/src/claude/stream.rs)只能确认中断请求已被接收。只有收到本轮的中断结果才能显示已停止。派发后失联、线程冲突或缺失结果都需要核对。

后台命令：Bash 的 `run_in_background` 经[审批](APPROVALS.md#一次请求只能答一次)放行后，由工具结果「Command running in background with ID: …」确认启动；[流](../../ext/kavo-native/src/claude/stream.rs)把随后的 `task_started`、`task_updated`、`task_notification` 系统消息按任务 ID 写回同一条工具记录（状态、起止时间、输出文件末尾 64 KiB）。无关的系统通知不参与任务匹配。收到本轮结果后，若还有待确认的任务，关闭标准输入并最多等待 2 秒，只接收同一会话和轮次内已登记任务的通知。流关闭或超时后，未确认结束的任务显示「状态未知」，不再计入运行数。两轮之间没有常驻监听，后续轮次不会自动补齐旧任务的状态。停止对话不结束后台命令，「停止任务」按钮只是请代理停它，见[对话阅读](WORKSPACE.md#对话阅读)。

Claude Code 2.1.358 的模型目录未声明图片能力。按[图片实测](../archive/CLAUDE-RESULTS.md#云端图片识别)开放 `claude-opus-5-5`、`claude-sonnet-5-5`、`claude-haiku-5-5` 和 `claude-sonnet-5-6`。前三者通过云端识图，最后一项仅验证本机传输。其他型号仍可接收 UTF-8 文本附件。CLI 可能另存图片副本。

## 验证

| 范围 | 入口 |
| --- | --- |
| 发送与回复 | `sh tests/test.sh Daily.test.tsx`，按[用例名](../../Daily.test.tsx) 加 `--filter`，如 `"daily handoff:"`、`"daily OpenCode:"` 或 `"daily Claude:"` |
| 重启与回放 | `sh tests/test.sh Recovery.test.tsx`，见[恢复场景](../../Recovery.test.tsx) |
| 协议与异常 | `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml slow_consumer`，按需换成 `oversized_frame`、`load_only`、`opencode_source` 或 `claude_turn` |
| 真实 CLI | [产品验收](../PRODUCT.md)按端记录，区分[本地替身](../DEVELOPMENT.md#测试隔离)与真实模型 |
