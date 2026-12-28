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

收到 `item/tool/requestUserInput` 后，可在输入框上方逐题选择，允许其他答案或没有选项时可以自填。每题最多 4096 字，最后一次性提交。切换会话保留未提交的答案，不占用消息草稿。回答会发给 Codex，Kavo 不把答题表单和回答另存为聊天记录。现阶段不支持要求保密输入的提问。后台提示仅显示有会话等待回答。

[原生处理](../../ext/kavo-native/src/codex/interaction.rs)按原线程、当前轮次、工具条目和请求编号绑定问卷。只读模式也能回答。答题与审批分开校验，答案不能用来授权，审批优先展示。服务端撤销、条目结束、停止、断线或轮次结束都会使表单失效。非阻塞提问不暂停无响应计时。超出 8 题、每题 20 个选项、载荷 64 KiB 或编号重复等无法可靠展示的请求会被拒绝。

用 `sh tests/test.sh Interaction.test.tsx` 检查真实桥接下的多题选择、自填、切换会话、草稿保留和停止。原生测试见 [state_tests.rs](../../ext/kavo-native/src/codex/state_tests.rs)。

## 停止

停止不会撤销已执行的命令。派发前取消应保留草稿，派发后必须等原请求的最终结果。取消回执、按钮复位或子进程退出都不能单独证明已停止。无法确认时按[结果未知](APP-SERVER.md#结果未知)处理。

Codex 的中断期限包括等待轮次编号、写出中断和等待终态。Codex [目标](APP-SERVER.md#目标)的后续轮次只在同一请求内跟随；停止后目标按回暂停，Codex 不会自行续跑。OpenCode 取消后仍可能返回末尾消息，需等原请求的取消结果。Claude Code 见[停止与恢复](APP-SERVER.md#claude-code-发送和停止)。

## 验证

在 780×520 原生窗口核对命令、工作目录、差异和实际答复。用临时目录分别拒绝和允许一次，确认文件变化与授权相符。替身测试不能替代[真实 CLI 验收](../PRODUCT.md#发布检查)。

- 界面请求见 [Decision](../../components/workspace/Conversation.tsx) 和 [Daily](../../Daily.test.tsx)。可跑 `sh tests/test.sh Daily.test.tsx --filter "daily OpenCode approval"`。旧 ApprovalBar 的数字快捷键只用于预览。
- 原生校验用 `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml stale_approval`，按需换成 `writable_modes`、`acp_approval` 或 `acp_slow_consumer`。见 [Codex 测试](../../ext/kavo-native/src/codex/tests.rs)和 [OpenCode 实测](../archive/OPENCODE-RESULTS.md)。
