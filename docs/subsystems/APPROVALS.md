# Codex 审批与停止

[codex.rs](../../ext/kavo-native/src/codex.rs) 的 `Server::launch` 校验只读沙箱、禁用网络和审批策略。只读用 `never`，确认更改用 `untrusted`。

## 一次请求只能答一次

1. `Server::turn` 只接收本线程、本轮次的审批。[Approvals](../../ext/kavo-native/src/codex/approvals.rs) 给每次请求分配独立标识。协议编号可能复用。
2. [ApprovalBar](../../components/workspace/ApprovalBar.tsx) 只显示当前会话队首。每个请求初始无选择，提交时锁定。[answer](../../components/workspace/codex.ts) 复核状态、标识和选项。
3. `Approvals::answer` 先移除匹配记录，再按原编号和类型答复。服务端解决请求、关联工具结束、轮次结束或断线后，旧标识失效。

## 停止

`cancel` 清空待答界面。已启动的轮次向原线程发 `turn/interrupt`，等匹配的 `turn/completed`。超时断开后结果未知，核对文件和原会话再决定下一步。批准、取消回执和输入框恢复都不能证明执行结果。

## 验证

- `nsh test App.test.tsx --filter "each Codex approval"` 用[模拟请求](../../tests/ApprovalFlow.tsx)检查未选回车、连按和下一条重置。预览会话隔离用 `do not cross sessions`。
- 原生窗口缩至 780×520，打开底部终端，检查三选项审批。按数字键或方向键仅选中，Enter 提交。确认[终端](../../App.tsx)没有遮挡选项和工作目录，最后一条审批结束后恢复原高度。
- `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml stale_approval` 验证断线复用编号。[其他用例](../../ext/kavo-native/src/codex/tests.rs)用 `interrupt_is_available` 检查审批中停止，`refuses_an_unexpected_sandbox` 检查沙箱不符。
