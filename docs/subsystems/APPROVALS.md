# 会话权限、审批与停止

[权限菜单](../../components/workspace/daily/Composer.tsx)只设置当前会话的下一轮。新会话和更换执行端后的草稿从只读开始。每次开启完全访问都要确认，重启后回到只读。Codex 开启自动编辑时会提示沙箱内命令也可直接运行。

| 档位 | Codex 沙箱和审批策略 | OpenCode 1.19.6 |
| --- | --- | --- |
| 只读 | `read-only` + `never`，不能提权 | 可读和搜索，禁用编辑与命令 |
| 逐次确认 | `read-only` + `untrusted`，编辑和非可信命令需确认 | 单个文件的新建或修改、命令分别询问 |
| 自动编辑 | `workspace-write` + `on-request`，可写项目和执行沙箱内命令，禁网，排除临时目录 | 自动编辑项目文件，执行命令前询问 |
| 完全访问 | `danger-full-access` + `never`，关闭沙箱 | 允许编辑、命令和访问外部目录 |

[Claude Code 2.1.358](APP-SERVER.md#claude-code-发送和停止) 默认只读，另可选逐次确认。每次 Write、Edit、Bash 都通过 stdio 请求确认，不能记住允许。命令以本机用户身份执行，可以访问项目外文件和网络。

[Claude 审批](../../ext/kavo-native/src/claude/approvals.rs)按本轮令牌匹配原始请求号、工具调用号和参数。只预览项目内已有目录下的普通 UTF-8 文件，修改前后合计不超过 64 KiB。拒绝链接、歧义替换和显式后台命令。允许前复查项目身份与原文，成功回执还要核对写入内容。遇到不一致请检查原线程与磁盘。等待期间可以停止，控制消息本身不能证明已停止。

发送时固定档位，Rust 对照本地待发送记录核验。三个可写档位共用工作区写入限制。[Codex](../../ext/kavo-native/src/codex.rs) 在建线程和恢复时验证沙箱及审批策略，逐次确认和自动编辑指定由用户审批，拒绝返回自动审批的执行端。自动编辑拒绝额外可写目录。每轮再次指定策略。[OpenCode](../../ext/kavo-native/src/acp.rs) 按本轮选择启动，模型发现和历史核对仍用只读。自动放行由执行端策略决定，Kavo 不代答审批。收到审批时只提供经验证的单次决定。拒绝写入后，即使整轮 completed，文件也可能没有改变。

Codex 前三档限制工具联网，CLI 自身仍连接模型服务。获批的命令可能在沙箱外运行。OpenCode 使用 CLI 工具规则，无法隔离不可信程序，批准的命令也可能影响项目外文件。完全访问允许直接执行命令、联网、修改项目外文件。

[Decision](../../components/workspace/Conversation.tsx) 只展示当前会话的队首和本轮绑定的补丁快照。切后台、重复点击或复用工具编号均不能改换审批对象。旧 ApprovalBar 的数字快捷键仅用于预览夹具。跨会话验证见 [Daily.test.tsx](../../Daily.test.tsx)。

## 一次请求只能答一次

1. [Turn::receive](../../ext/kavo-native/src/codex/turn.rs) 只接收本线程、本轮次的审批。[Approvals](../../ext/kavo-native/src/codex/approvals.rs) 给每次请求分配独立标识。协议编号可能复用。
2. [Decision](../../components/workspace/Conversation.tsx) 只显示当前会话队首。每个请求初始无选择，提交时锁定。[answer](../../components/workspace/codex.ts) 复核状态、标识和选项。
3. `Approvals::reply` 先移除匹配记录，按原编号和类型生成答复。`Server::turn` 成功写出后才通知界面。服务端解决请求、关联工具结束、轮次结束或断线后，旧标识失效。
4. 收到本轮 `item/completed` 后，先按条目 ID 撤销全部待答请求，再解析展示内容。即使缺少变更明细也要撤销。本轮内同一条目迟到的请求只返回协议错误，不再弹窗。仍在运行的条目可以多次请求授权。

## 停止

`cancel` 切换为 `stopping` 并清空待答界面。仅 `working` 可审批，等待停止期间禁用重复停止，切换语言不影响判断。派发前已取消、取消通道关闭或事件接收端退出时，不发 `turn/start`。派发后等到原轮次 ID，向原线程发一次 `turn/interrupt`，等匹配的 `turn/completed`。所有写入（包括审批答复）限时 2 秒。开始处理中断后共用 8 秒期限，覆盖等待轮次 ID、写出中断和等终态。超时断开后按[结果未知](APP-SERVER.md#结果未知)处理。批准、取消回执和输入框恢复都不能证明执行结果。

## 验证

- `nsh test App.test.tsx --filter "each Codex approval"` 用[模拟请求](../../tests/ApprovalFlow.tsx)检查未选回车、连按和下一条重置。用 `keeps the pending request` 检查中途切换语言后只回复原请求，`Codex stop stays` 检查停止按钮。预览会话隔离用 `do not cross sessions`。
- 原生窗口缩至 780×520，核对命令、目录、差异及单次选择，停止后不能再次操作旧请求。
- `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml stale_approval` 验证断线复用编号。[其他用例](../../ext/kavo-native/src/codex/tests.rs)用 `interrupt_is_available` 检查审批中停止，`refuses_an_unexpected_sandbox` 检查沙箱不符。
- 同一命令用 `cancelled_or_abandoned` 和 `interrupt_targets` 区分派发前后停止，用 `incomplete_file_completion` 和 `only_active_items` 检查旧点击与迟到请求。`blocked_approval_write` 验证对端不读答复时不会误报已提交。

## OpenCode 编辑与命令

[请求校验](../../ext/kavo-native/src/acp/tools.rs) 要求工具已开始，审批携带相同的工具编号。编辑须提供单个项目内文件的路径、原文和差异。新建时父目录必须存在，目标在确认前仍须不存在。已有文件需核对原文，拒绝链接和超出预览上限的修改。命令按原始输入核对完整命令和项目内工作目录，标题不能作为授权依据。确认时重查目录与文件。批准或拒绝只回原请求，永久选项不显示。工具结果单独记录。

用 `sh tests/test.sh DailyUI.test.tsx --filter 'daily permissions'` 检查菜单和确认。用 `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml writable_modes` 检查 Codex 握手、每轮策略和过宽授权。新档位使用本地协议替身验证，未使用真实账号或实际开放完全访问。

用 `sh tests/test.sh Daily.test.tsx --filter 'daily OpenCode approval'` 检查跨会话、重复编号和伪造选项。用 `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml acp_approval` 验证过期文件、权限和链接。真实模型与本地替身的验证边界见 [OpenCode 实测记录](../OPENCODE-RESULTS.md)。

### OpenCode 停止

派发前收到停止时保留原草稿。派发后先取消待答审批，再向该连接发送一次 `session/cancel`，继续读取本轮尾部消息。只把原 prompt 的 `cancelled` 记为已停止。等待超过 8 秒仍无终态时标记结果未知，检查线程和文件后才能继续。正常流空闲上限为 180 秒，等待用户确认时暂停空闲计时。进程关闭后才上报终态，退出时等待保存。用 `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml acp_slow_consumer` 检查慢消费、长输出与取消超时。

用 `sh tests/test.sh Daily.test.tsx --filter 'quit: OpenCode'` 验证退出和重开。[ACP 替身](../../tests/acp.py)发出尾部消息后，等[测试](../../Daily.test.tsx)核对停止状态或确认应用仍在等待退出，再由 `finishAcpCancel` 放行本轮终态。等待期间仍检查是否收到重复取消或迟到的审批答复。
