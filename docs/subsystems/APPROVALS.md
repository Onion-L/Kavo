# Codex 审批与停止

Codex 请求只读沙箱、禁网。只读使用 never，逐次确认使用 untrusted。Codex 自身仍连接模型服务。程序只提供经验证的单次决定，不提供会话、目录或整轮授权。带额外权限或缺少明确补丁时不得批准。拒绝写入以后，即使整轮 completed，文件也可能没有改变。以磁盘结果为准。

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

## OpenCode 单文件编辑

[请求校验](../../ext/kavo-native/src/acp/tools.rs) 仅对已核对的 OpenCode 1.19.6 生效。只读禁止编辑，逐次确认只接受已开始的项目内单文件修改。要求路径、文件原文、差异、选项 ID 与该工具一致。文件必须存在，禁止链接及超出预览上限的修改。确认时重查目录与文件内容。拒绝和允许一次均回原请求，永久选项不显示。工具实际状态单独记录，收到允许不能推断写入已完成。禁止执行命令。此规则由 CLI 权限与客户端复核共同执行，不能隔离不可信的可执行文件。

用 `sh tests/test.sh Daily.test.tsx --filter 'daily OpenCode approval'` 检查跨会话、重复编号和伪造选项。用 `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml acp_approval` 验证过期文件、权限和链接。真实模型与本地替身的验证边界见 [OpenCode 实测记录](../OPENCODE-RESULTS.md)。

### OpenCode 停止

派发前收到停止时保留原草稿。派发后先取消待答审批，再向该连接发送一次 `session/cancel`，继续读取本轮尾部消息。只把原 prompt 的 `cancelled` 记为已停止。等待超过 8 秒仍无终态时标记结果未知，检查线程和文件后才能继续。正常流空闲上限为 180 秒，等待用户确认时暂停空闲计时。进程关闭后才上报终态，退出时等待保存。用 `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml acp_slow_consumer` 检查慢消费、长输出与取消超时。
