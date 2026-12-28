# 会话权限、审批与停止

[权限菜单](../../components/workspace/daily/Composer.tsx)只设置当前会话的下一轮。菜单提供逐次确认、自动编辑与完全访问。新会话默认逐次确认。同项目已有任务运行或等待核对时，新开的空会话为只读。写入冲突时也可手动选只读。切换执行端和重启保留只读选择，不会在任务结束后自动升级权限。完全访问在重启后回到逐次确认。

每次开启「完全访问」，或在 Codex 中从逐次确认、只读提升到「自动编辑」时，菜单收起，窗口中央弹出确认框，说明执行端和下一轮起生效的权限。焦点默认落在「取消」。直接按回车、按 Esc、点遮罩或点「取消」都保留原权限。仅明确选择「允许」才更改当前会话或待交接的设置。确认和取消都保留草稿，不发送消息，也不处理已有审批。

| 档位 | Codex 沙箱和审批策略 | OpenCode 1.19.6 |
| --- | --- | --- |
| 只读 | `read-only` + `never`，不能提权 | 可读和搜索，禁用编辑与命令 |
| 逐次确认 | `read-only` + `untrusted`，编辑和非可信命令需确认 | 单个文件的新建或修改、命令分别询问 |
| 自动编辑 | `workspace-write` + `on-request`，可写项目和执行沙箱内命令，禁网，排除临时目录 | 自动编辑项目文件，执行命令前询问 |
| 完全访问 | `danger-full-access` + `never`，关闭沙箱 | 允许编辑、命令和访问外部目录 |

[Claude Code 2.1.358](APP-SERVER.md#claude-code-发送和停止) 默认逐次确认，也支持只读。每次 Write、Edit、Bash 都通过 stdio 请求确认，不能记住允许。`TodoWrite` 只更新进度列表，不写项目文件。命令以本机用户身份执行，可以访问项目外文件和网络。

所有可能写入的档位共用[工作区写入限制](../ARCHITECTURE.md#工作区写入)。Codex 前三档限制工具联网，CLI 自身仍需连接模型服务，获批的命令可能在沙箱外运行。OpenCode 的工具规则无法隔离不可信程序。使用完全访问前要考虑联网和项目外写入。

## 一次请求只能答一次

同一个协议编号可能在重连后再次出现，一个工具也可能多次请求授权。每次点击只对应当时那条请求。切换会话、断线或工具结束后，旧按钮不能批准新操作。即使工具结果缺少明细，也要撤销已结束条目的待答请求。

**批准只说明允许尝试。** 整轮结束也不能证明文件已写入。核对[工具回执](APP-SERVER.md#工具回执)和实际差异。

| 执行端 | 审批时特别核对 |
| --- | --- |
| [Codex](../../ext/kavo-native/src/codex/approvals.rs) | [实际沙箱和策略](../../ext/kavo-native/src/codex.rs)要与会话选择一致。逐次确认和自动编辑不能改为自动审批，自动编辑不能多出额外可写目录 |
| [OpenCode](../../ext/kavo-native/src/acp/tools.rs) | 命令按原文和工作目录确认，不能凭标题授权。编辑只接受项目内单文件，确认时复查原文。新建时父目录必须存在且目标仍不存在 |
| [Claude Code](../../ext/kavo-native/src/claude/approvals.rs) | 只预览项目内普通 UTF-8 文件，修改前后合计不超过 64 KiB；链接和歧义替换拒绝。`run_in_background` 的 Bash 和其他命令一样按原文审批，标题写「后台执行命令」并说明本轮结束后仍会继续、停止对话不会结束它；`run_in_background` 不是布尔值或 `description` 不是字符串时拒绝 |

## 回答 Codex 的问题

[问题面板](../../components/workspace/daily/Questions.tsx)支持单选、多选和自填。多选题可再次点选撤销，开放自填时也可以追加文字。用 ⌥1 至 ⌥9 切换选项，⌥← 返回上一题，⌥Enter 进入下一题或提交。自填框按 Enter 也能继续。切换会话保留未提交的答案，不占用消息草稿。审批优先展示，后台通知不显示题目内容。

- **同步请求**　收到 `item/tool/requestUserInput` 后，按原线程、当前轮次、工具条目和请求编号返回答案。只读模式也能回答。跳过整份问卷会返回空的 `answers`。撤销请求、条目结束、停止、断线或轮次结束都会使表单失效。非阻塞提问不暂停无响应计时。
- **异步问题**　当 `item/completed` 的 `agentMessage` 带有 `delivery: "async"` 和有效的 `questions` 时，轮次成功后在原会话保留待答问题。重开后仍可选择「发送为消息」或「关闭」。发送会在同一绑定的原线程新开一轮，保留草稿、附件和队列。关闭只修改本地记录。交接到其他执行端时不能从那里回答，回退到旧消息会解除原线程绑定并移除待答问题。
- **保存与恢复**　[会话记录](../../components/workspace/history.ts)只保留异步问题的展示字段和来源，每会话最多保留 32 份。未提交的答案不落盘。异步回答和普通消息一样进入历史。派发前把回答轮次与问题关联，确认未派发时重新显示问题，可能已发时暂停发送并提示核对，绝不自动重发。

## Claude Code 和 ACP 的问题

[Claude Code](../../ext/kavo-native/src/claude/approvals.rs) 在只读和逐次确认模式下均可通过 `AskUserQuestion` 提问。请求的工具名、调用编号和输入必须与同一进程内已观察到的调用相符。确认后按原问题文本返回答案，多选项以逗号和空格连接。跳过只拒绝本次提问，不会为命令或文件修改授权。

[ACP 表单](../../ext/kavo-native/src/acp/elicitation.rs)只响应当前会话的 `elicitation/create` 表单，支持文本、枚举、多选、数字和布尔值。跳过返回 `cancel`。外部登录、审批标记或无法校验的表单会收到 `decline`。`session/request_permission` 始终走审批流程。OpenCode 1.19.6 在 [ACP 模式](https://github.com/anomalyco/opencode/blob/v1.19.6/packages/opencode/src/cli/cmd/acp.ts) 下没有默认开启[内置提问工具](https://github.com/anomalyco/opencode/blob/v1.19.6/packages/opencode/src/tool/registry.ts#L207)，[ACP 事件处理](https://github.com/anomalyco/opencode/blob/v1.19.6/packages/opencode/src/acp/event.ts)也没有转发它。该版本的普通文本提问仍用消息回复。标准表单通过协议替身验证。

[原生校验](../../ext/kavo-native/src/codex/interaction.rs)拒绝要求保密输入、编号或选项重复等无法安全展示的请求。每份表单最多 8 题、每题最多 20 个选项、表单上限 64 KiB，自填内容每题最多 4096 字。同步请求与答案不另存为聊天记录。

用 `sh tests/test.sh Interaction.test.tsx` 检查选择、自填、快捷键、跳过、切换会话、停止、重开和原协议回包。用 `sh tests/test.sh Recovery.test.tsx --filter "message question recovery"` 检查派发回执的两种恢复结果。用 `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml --lib question` 验证原生请求绑定、答案和存储校验。

## 停止

停止不会撤销已执行的命令。派发前取消应保留草稿，派发后必须等原请求的最终结果。取消回执、按钮复位或子进程退出都不能单独证明已停止。无法确认时按[结果未知](APP-SERVER.md#结果未知)处理。

Codex 的中断期限包括等待轮次编号、写出中断和等待终态。Codex [目标](APP-SERVER.md#目标)的后续轮次只在同一请求内跟随；停止后目标按回暂停，Codex 不会自行续跑。OpenCode 取消后仍可能返回末尾消息，需等原请求的取消结果。Claude Code 见[停止与恢复](APP-SERVER.md#claude-code-发送和停止)。

## 验证

在 780×520 原生窗口核对命令、工作目录、差异和实际答复。用临时目录分别拒绝和允许一次，确认文件变化与授权相符。替身测试不能替代[真实 CLI 验收](../PRODUCT.md#发布检查)。

- 界面请求见 [Decision](../../components/workspace/Conversation.tsx) 和 [Daily](../../Daily.test.tsx)。可跑 `sh tests/test.sh Daily.test.tsx --filter "daily OpenCode approval"`。旧 ApprovalBar 的数字快捷键只用于预览。
- 原生校验用 `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml stale_approval`，按需换成 `writable_modes`、`acp_approval` 或 `acp_slow_consumer`。见 [Codex 测试](../../ext/kavo-native/src/codex/tests.rs)和 [OpenCode 实测](../archive/OPENCODE-RESULTS.md)。
