# Codex 发送与输出

正式入口由 [daily.ts](../../components/workspace/daily.ts) 调用[会话的 codex.send](../../components/workspace/codex.ts)。每条记录拥有独立的 worker 和审批令牌。发送操作在第一次异步校验前固定项目、引用、CLI 来源、权限和已选的模型与强度。预检期间换 CLI 或改正文会取消旧请求，切换会话不改变回调归属。已分离的预览夹具仅用于测试。

## 本机附件派发

[本机附件](PROJECTS.md#本机附件)只引用本轮确认的内容。派发时校验已落库的文件顺序、名称、类型及摘要，文本作为标有文件名的 JSON 引文，图片单独编码。Codex 使用 image.url 数据地址，OpenCode 使用 ACP image.data 和 mimeType。两端继续沿用 1 MiB 帧限制。输入过大、模型未声明图像输入或打开附件失败时不会只发正文。旧模型缓存可能没有图像能力字段，请手动刷新。OpenCode 还需握手确认图片能力和 session/resume，不能用仅回放文本的 load 验证带附件的历史。

本机 Codex 0.180.0 的 model/list 和请求 schema、OpenCode 1.19.6 的 models --pure --verbose 及 ACP 握手均以空配置核对。另在临时 HOME 下，用本地回环端点检查合成 1×1 PNG 的字节。Codex Responses 和 OpenCode Chat Completions 请求均包含图像块及完整原图。端点主动返回 HTTP 400，未验证视觉推理。跨层派发见 [附件测试](../../Attachments.test.tsx)，回执校验见 [attachment_mismatch](../../ext/kavo-native/src/store/tests/receipts.rs)。

## 连接与轮次

1. 首次发送创建 `CodexSession`，固定目录和 CLI 命令。[`begin`](../../ext/kavo-native/src/lib.rs) 拦截重复发送。[codex.rs](../../ext/kavo-native/src/codex.rs) 的 `executable` 解析路径，`list_models` 另起进程查询。仅默认命令 `codex` 自动查找。macOS 先看 PATH 与常见安装目录，再查 Codex 和 ChatGPT 客户端内置的 CLI。手动指定的绝对路径不可用时直接报错。
2. `serve` 保存首次解析的规范路径和线程 ID。Unix 上还记录设备号与 inode。启动进程、创建或恢复线程、每轮发送前都核对原目录，包括复用连接时。目录消失或被替换会报错。核对并恢复原目录后可继续原线程。
3. 切换模型或权限后，下一轮重连原线程。`Server::launch` 核对线程、目录、模型与[策略](APPROVALS.md)，不符则报错。生效配置以 `connected` 为准。
4. `Server::turn` 负责读写和超时。[Turn::receive](../../ext/kavo-native/src/codex/turn.rs) 按线程和轮次过滤事件。同一轮只接受首次开始和首次完成，完成后忽略该条目的分片、输出和重复事件。下一轮可复用条目 ID。TS 按条目追加分片、用终稿替换。

## 结果未知

[TurnOutcome](../../ext/kavo-native/src/codex/events.rs) 区分派发前失败 `notSent`、明确失败 `failed`、完成 `completed`、中断 `interrupted` 和结果未知 `unknown`。从开始写出 `turn/start` 起，没有收到确定回执就断开，哪怕还没有轮次 ID，也要按未知处理。明确的请求格式、方法或参数拒绝按失败处理。

断线保留记录，未完成工具标为未知。原生会话和输入区都拦截再次发送。用户核对原线程和文件后手动确认，确认仅解除限制。不会自动重发、补交审批或改用新线程。

## 续聊与回放

独立对话各自持有空工作目录、草稿和线程。新建时不查询 CLI，切换时保留原绑定。工作目录与线程分开，仍沿用机器上的 Codex 全局设置和现有权限策略。

启动时离线加载本地记录。首次发送前校验原目录、CLI 规范路径及持久化绑定。只恢复原线程，缺失或被其他客户端占用时保留输入。关闭占用该线程的客户端后再手动尝试，不会自动改用新线程。

对端返回完整的已完成轮次时，按原轮次编号和回复编号核对可比较的正文，冲突时提示并停止。不导入旧回放，不用缺失的历史、摘要或中断内容覆盖本地记录。若执行端把已用过的轮次编号退回给新请求，则视作结果未知。

Codex 重连请求 `excludeTurns: true`。存在可比对的历史回复时，按 `thread/turns/list` 的 `nextCursor` 每页读取 8 轮完整条目，逐页核对后释放。旧端直接返回历史时仍核对该响应。重复游标、超限和冲突会在发送前停止，保留原线程及草稿。见[长历史和第二页冲突测试](../../ext/kavo-native/src/codex/tests.rs)。

## 上下文与压缩

[输入框下的圆环](../../components/workspace/daily/ContextMeter.tsx)显示当前线程和模型最近一次报告的用量。Codex 取 `thread/tokenUsage/updated` 的 `last.totalTokens` 与 `modelContextWindow`，OpenCode 取 `usage_update` 的 `used` 与 `size`。单位是 token，不累加历轮费用。只在内存中保存读数，切换到其他模型、离线重开或缺少窗口大小时不猜测百分比。用量事件在队列拥塞时可省略。

手动压缩只作用于已绑定线程。按钮保留草稿和附件，单独发送 `/compact` 也可触发。操作沿用发送前持久化、停止和结果未知时的核对流程。Codex 发送 [`thread/compact/start`](https://developers.openai.com/codex/app-server/)，按原线程的 `turn/started` 绑定轮次，收到 `contextCompaction` 完成事件及成功终态才显示手动压缩成功。自动压缩以该条目的完成事件为准。

[OpenCode 1.19.6 的手动压缩](https://github.com/anomalyco/opencode/blob/v1.19.6/packages/opencode/src/acp/service.ts#L570-L588)只生成摘要。Kavo 忽略该轮的回复文本，等 `end_turn` 确认完成。自动压缩和正常回复共用 [ACP 文本事件](https://github.com/anomalyco/opencode/blob/v1.19.6/packages/opencode/src/acp/event.ts#L214-L245)。[原生适配器](../../ext/kavo-native/src/acp/summary.rs)按线程和消息 ID 只读查询 Kavo 专用的 `opencode/threads.sqlite3`，在首个分片过滤 [`summary: true` 的助手消息](https://github.com/anomalyco/opencode/blob/v1.19.6/packages/opencode/src/session/compaction.ts#L395-L419)，确认正常结束后才标记压缩。缺少 ID 或无法读取元数据时保留普通回复，不按文本或用量猜测。

旧记录在加载时按相同标记或独立的手动压缩指令隐藏摘要，不参与搜索或后续交接。原始历史和回放校验保持不变。打开历史不启动 CLI。

已确认的压缩在现有 `status` 条目中记录 `Context compacted at` 和 UTC ISO 时间，仅用于时间线与上次压缩时间。不会覆盖原消息。用 [Daily](../../Daily.test.tsx) 的 `daily context:`、`daily OpenCode: compact` 和[离线恢复测试](../../Recovery.test.tsx) 核对。

## 模型来源

[模型查询](../../ext/kavo-native/src/codex/models.rs) 分页读取 Codex 可见模型、默认值和推理档位。[本地列表](../../ext/kavo-native/src/codex/catalog.rs)按 CLI 真实路径、`CODEX_HOME` 和配置范围区分。标准 Codex 的独立对话和普通项目共享列表。项目或上级目录有独立的 `.codex/config.toml` 时按目录身份隔离。自定义启动脚本也按项目隔离，独立对话之间可共享。

打开历史只读本地数据。没有本地列表时，在普通项目新建会话、打开选择器或发送时按需查询。相同来源的并发首次请求共用结果。列表不会定时更新。用户可在「设置 → 提供商 → Codex → 刷新模型」或选择器内手动刷新。更换 CLI 时丢弃旧响应，未绑定草稿保留所选模型与强度，按新列表重新校验。已有线程使用绑定的 CLI 绝对路径。

列表存放于 Kavo 数据目录下的 `codex-models-v1.sqlite3`，与会话库分开。最多保留最近写入的 32 份，每份不超过 1 MiB。只在成功取得非空列表后覆盖。失败时当前选择保留供核对，本次会话需重试，磁盘上次成功的结果仍在。缓存缺失或格式不符时按首次使用处理。

独立对话未选模型时只采用标为 `isDefault` 的模型及其默认强度。普通项目在没有默认标记时取首项。缺少可用默认值、已选模型或强度失效时保留草稿，等待手动选择。准备期间改动模型、强度或权限只影响下一轮。

发送时用本地列表复核模型及推理档位，不再为每轮请求 `model/list`。向 `turn/start` 传模型和可选 effort，没有档位时省略。用替身断言帧内容，实际模型取自线程回执，未提供逐轮强度回执时只保存请求值。见 [Daily.test.tsx](../../Daily.test.tsx)。

## 阅读与引用

[对话正文](../../components/workspace/Conversation.tsx)按每条已提交的用户消息分轮。用户气泡下直接显示正文、工具或处理状态，省去每轮的 Codex 标识和配置行。输入框显示下一轮配置，切换模型不改变已保存的请求与回执。

同一轮的工具合成一条摘要，点击可展开各次调用、输出和补丁。审批、失败和未知结果会留在摘要或独立提示中。已确认的项目内文件变更列在回复下方，点击后在右栏核对当前项目文件。列表不推算行数，也不代表当前 Git 状态。

悬停在已完成的回复上时，仅该轮显示操作按钮。鼠标移到按钮上时保持显示，离开回复区域后隐藏，后续消息不移动。「复制回复」保留本轮最后一条非空文字回复的 Markdown。「引用到输入框」将这条回复用「」括起，追加到当前草稿并换行，保留文件引用，不发送。

## 流量限制

- Codex 请求与实时响应每帧上限 1 MiB，包含换行。仅恢复线程和读取历史分页期间允许读取至多 16 MiB 的帧，大缓冲区解析后释放。每轮至多排队 32 条事件，每条字符串内容合计不超过 1 MiB，末位留给轮次结果。队列剩 8 位时，连续同项文本合并，工具输出停止追加。待合并文本至多 1 MiB。控制事件超过容量则断开并报告错误，禁止静默丢弃。
- 每项工具的输出分片最多保留前 64 KiB。发生截断时显示提示，完整终稿可替换分片。上述限制不涵盖已显示的会话历史或 CLI 子进程自身内存。
- 写入期限和中断等待见[审批与停止](APPROVALS.md#停止)。

## 工具回执

[tools.rs](../../ext/kavo-native/src/codex/tools.rs) 按工具类型解释结束事件。命令非零退出判为失败。文件变更要有明确的 `completed` 和有效路径才显示成功。缺失或陌生状态、成功回执缺少变更明细时，写入结果未知。明确失败或拒绝仍按原结果显示。当前协议的网页搜索和图片查看没有状态字段，可按结束事件确认。

审批通过或整轮完成都不能证明写入成功。[trackTools](../../components/workspace/codex.ts) 保留此前已知的补丁路径和差异，方便用户核对。[工具记录](../../components/workspace/Tools.tsx)展开和折叠时都显示未知写入提示。

## 验证

- `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml provider_catalog` 检查并发复用、手动更新、失败保留和配置隔离。`sh tests/test.sh DailyUI.test.tsx --filter "use saved options"` 检查刷新入口、新会话复用和草稿。

- `sh tests/test.sh Daily.test.tsx --filter "daily standalone:"` 检查独立目录和草稿、首次发送、切换 CLI 和模型失效。
- `nsh test Daily.test.tsx --filter "daily reading"` 核对跨回复工具汇总、变更定位和滚动。用 `nsh test Recovery.test.tsx --filter "quoting"` 检查离线复制、引用和继续输入。
- `nsh test App.test.tsx --filter "Codex"` 用[本地替身](../../tests/app-server.sh)验证断线、手动核对、终稿、模型来源、连接排序和输出截断。
- [原生测试](../../ext/kavo-native/src/codex/tests.rs)用 `slow_consumer`、`oversized_frame`、`control_overload` 和 `stop_when_peer` 验证积压、帧长、控制事件和超时。
- `nsh test App.test.tsx --filter "missing Codex"` 验证启动失败不退回模拟回复。用 `preview identity` 查[预览标识](../../App.test.tsx)。
- `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml streams_only_the_bound_turn` 验证乱序事件，改用 `tools_keep_output` 验证[工具增量与终稿](../../ext/kavo-native/src/codex/state_tests.rs)。
- 同一命令用 `session_checks_the_original_directory` 检查目录替换、恢复和复用，用 `completed_turn_does_not_confirm` 检查整轮成功但写入未知。用 `nsh test App.test.tsx --filter "tool records:"` 核对展开和折叠结果。

## OpenCode 模型来源

[模型发现](../../ext/kavo-native/src/acp/models.rs) 先握手，再执行 `models --pure --verbose`。只允许通过权限试验的 OpenCode 1.19.6。读取模型不创建对话。登录由原 CLI 管理，列出模型不能证明密钥或余额可用。Kavo 使用独立配置与线程库，忽略项目和全局自定义 Agent、插件与模型覆盖。

缓存按 OpenCode、规范命令路径、CLI 数据目录及项目身份分开，独立对话复用同一份。容量沿用上面的限制，同一来源的并发刷新只执行一次。旧列表未保留档位顺序，升级后按需重读，原线程来源标识保持不变。原始提供商配置和认证信息不进入缓存。用 `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml acp` 核对配置、握手、缓存和协议异常。

依照 [OpenCode 1.19.6 的模型切换规则](https://github.com/anomalyco/opencode/blob/v1.19.6/packages/opencode/src/acp/service.ts#L909-L932)，没有具名 `default` 时，按提供商原始顺序取首个可用档位，再按强度排列。用锁文件已有的 `indexmap` 在读取 `variants` 时保留顺序，避免改变其他 JSON 的处理方式。ACP 的 `default` 不单列，无法对应具体档位时不标注。旧草稿的 `default` 在已知具体等级时解析为下一轮的请求值，已发送记录保持原样。无档位时省略强度。见 [模型选择](../../Daily.test.tsx) 和[草稿恢复](../../Recovery.test.tsx)。

首次使用 OpenCode 需手动选模型。[新会话](../../components/workspace/daily.ts)沿用同一项目内上次明确选择的模型和强度，独立对话之间也可沿用。重启后从该范围内最近更新且已选模型的会话读取。只有当前来源的本地列表仍支持这组选择时才填入，否则显示「选择模型」。新会话始终从只读开始，不继承线程。见[新建对话测试](../../Daily.test.tsx)和[重启后的项目测试](../../Recovery.test.tsx)。

## 跨端交接

[双向验收记录](../HANDOFF-RESULTS.md)覆盖真实 CLI、编辑摘录、切回、离线、重启和停止。

同一项目或独立对话可在 Codex、OpenCode 和 Claude Code 间交接。每端最多一个绑定，分别保存 CLI、原生线程和已用模型。浏览另一端不改变当前绑定。空闲时选择另一端模型，下一轮默认只读。执行、审批或等待核对期间禁止交接。

[本地摘录](../../components/workspace/handoff.ts)只取本会话已完成轮次的用户正文与回答，保留早期请求和近期内容，长文本会截断。切回时排除目标端自己的轮次及上次已交接的范围。不会附加工具记录、附件或原生线程数据。用户编辑后的原文随草稿保存，发送时作为引用文本放在新消息之前。清空后只发送新消息，目标端已有线程的记忆仍在。

[发送与恢复](../../components/workspace/history.ts)先在同一事务保存目标绑定、原草稿与交接内容，再派发。每次仅恢复目标端原线程，失败保留原端和草稿，已有新输入则不覆盖。结果未知时保留目标绑定并等待核对，不自动重试。[回执和历史校验](../../ext/kavo-native/src/store/records/receipts.rs)按绑定隔离，ACP 回放按当轮实际发送的摘录比对。

运行 `sh tests/test.sh Daily.test.tsx --filter 'daily handoff:'` 检查双向切换、同名线程、重启和失败，`sh tests/test.sh Recovery.test.tsx --filter 'handoff:'` 检查编辑、取消和异常恢复。使用隔离的本地协议替身。

## OpenCode 发送

[ACP 发送](../../ext/kavo-native/src/acp/turn.rs) 只接受当前会话的持久化派发记录。先检查目录、文件引用、模型和授权来源，再建连并应用配置。每轮一条独立管道，释放后由下次主动发送恢复。原生线程写入 bound 后，发送前提交 possible。没有原生轮次编号时只用本地轮次键。界面可立即显示正文，最后一次增量与终态共同持久化。无回执的断线须人工核对，不自动重发。

运行 `sh tests/test.sh Daily.test.tsx --filter 'daily OpenCode:'` 检查跨层问答、文件引用、配置失效和延迟终态。协议替身不会启动模型服务。

### 续聊与异常恢复

第一次绑定时，把程序来源和线程、绑定编号与 bound 回执写入同一事务。来源包含程序路径、macOS 设备号与 inode、修改时间、文件大小、配置和工作区范围。缓存用同一来源区分。发送前若程序被替换、原绑定来源缺失或不同，保留输入。恢复原程序和环境后手动重试，或另开会话。不能用更新缓存接管旧线程。这项检查针对常规升级和误换程序，不验证程序签名或包装脚本背后的依赖。

优先按原 ID 请求 `session/resume`，失败不换方法。只声明 load 的端需要[逐段核对回放](../../ext/kavo-native/src/acp/replay.rs)。用户原文、回复顺序、回复编号和正文须全部匹配，历史工具不执行，旧审批取消，缺失或冲突时不发正文。恢复后再次确认模型、档位与 build 模式。配置阶段收到的配置更新必须与返回的完整选项一致，冲突时保留草稿并阻止派发。派发后配置不符、断线、结果与错误并存、错误格式异常或终态缺失均需核对。若模型在生成回复或调用工具前明确拒绝登录，保留这条失败记录。输入框还是空的才恢复原文和引用，重新登录之后由用户决定是否发送。

用 `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml load_only` 验证回放，`cargo test --locked --manifest-path ext/kavo-native/Cargo.toml opencode_source` 检查首次保存失败和旧绑定。运行 `sh tests/test.sh Recovery.test.tsx` 和上面的 Daily 测试，核对离线草稿、待核对状态和审批失效。

## 技能正文

用户从候选中选择的技能随草稿保存名称和来源键。派发时 [核对本轮记录](../../ext/kavo-native/src/store/records/receipts.rs)，再由 [append_skills](../../ext/kavo-native/src/projects/prompts.rs) 按目标端、项目和原始来源重新读取。OpenCode 和 Claude Code 只在发给 CLI 的当前消息中追加去掉头部元数据的指令，Codex 仍接收名称。不会解析附件、交接摘录或技能正文里的其他技能引用。单文件最多 64 KiB，附加指令总计最多 256 KiB。文件失效或超限会在派发前停止。

Kavo 的聊天记录不保存注入正文，CLI 自己的线程和模型服务会收到正文。OpenCode 需要支持 `session/resume`，仅支持 `session/load` 时无法从本地记录核对原文，禁止重新读取可能已经变化的文件拼接历史。见[三端实测](../SKILL-RESULTS.md)及 `selected_skills_are_read_only_for_the_bound_provider_and_current_message`。

## Claude Code 模型来源

[Claude Code 2.1.358](../CLAUDE-RESULTS.md) 使用 stream-json，查询模型时只发 initialize，禁用会话持久化。模型和强度取自握手，按解析后的模型 ID 合并默认别名。没有默认强度时省略参数。列出模型不能证明账户可用。未确认版本、权限或空闲状态时拒绝使用。

模型查询、发送和续聊共用[个人配置](../../ext/kavo-native/src/claude/settings.rs)。Kavo 读取 `CLAUDE_CONFIG_DIR/settings.json`，未指定目录时使用 `~/.claude/settings.json`。只从 `env` 取以下字符串，传给 Claude Code 子进程。项目配置、脚本和其余变量不参与。

- 连接使用 `ANTHROPIC_BASE_URL`、`ANTHROPIC_AUTH_TOKEN`、`ANTHROPIC_API_KEY` 和 `CLAUDE_CODE_OAUTH_TOKEN`。启动 Kavo 的环境中有任一非空连接项时，整组只取启动环境，避免将其他来源的凭据发给不同的服务。
- 模型使用 `ANTHROPIC_MODEL` 和 Opus、Sonnet、Haiku、Fable 对应的 `ANTHROPIC_DEFAULT_*_MODEL`。启动环境逐项优先。

没有配置文件时沿用 CLI 自身的登录。配置文件无法读取、格式有误或大于 1 MiB 时停止启动，不回显文件内容。模型缓存按 CLI、配置目录和项目分隔，另用服务地址和模型配置的摘要区分列表。凭据不参与摘要，变更模型映射不改变既有线程绑定。修改配置后可刷新模型列表。验证用 `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml claude`。

### Claude Code 发送和停止

[Claude 适配器](../../ext/kavo-native/src/claude/turn.rs)每轮独立启动进程。新线程用独立 UUID，恢复时只传原 UUID。项目、文件引用、CLI 文件身份、模型与强度通过校验后，先写绑定和可能派发回执，再写出唯一的 user 消息。只读模式仅允许 Read、Glob、Grep。[逐次确认](APPROVALS.md)另开放 Write、Edit、Bash。原生斜杠命令、手动压缩和外部 MCP 均关闭。受组织管理的策略和钩子仍由 CLI 决定。

[流式输出](../../ext/kavo-native/src/claude/stream.rs)校验会话 ID、用户消息 ID、目录、模型和本轮权限。分片按消息 ID 追加，完整文本替换分片，工具结果按调用 ID 关联。控制响应不能证明停止，最多发一次 interrupt，在 8 秒内收到同一轮的中断结果才显示已停止。启动等待 20 秒，写入 2 秒，消息帧上限 1 MiB，等待审批期间暂停 180 秒空闲计时，关闭 stdin 后等待 2 秒再强制回收。派发后中断失联、线程冲突和缺失结果需要核对。登录明确被拒且无模型活动时恢复原稿，不自动重发。

用 `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml claude_turn` 验证[本地替身](../../tests/claude.py)的停止、错号、配置冲突、退出和工具回执。

Claude Code 2.1.358 的模型目录未声明图片能力。按[图片实测](../CLAUDE-RESULTS.md#云端图片识别)开放 `claude-opus-5-5`、`claude-sonnet-5-5`、`claude-haiku-5-5` 和 `claude-sonnet-5-6`。前三者通过云端识图，最后一项仅验证本机传输。仅匹配 CLI 返回的完整 resolvedModel，发送前再次核对版本和模型。旧列表自动失效，原线程绑定保留。其他型号仍可接收 UTF-8 文本附件。CLI 可能另存图片副本。
