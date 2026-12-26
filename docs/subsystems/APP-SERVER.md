# Codex 发送与输出

[preview.ts](../../components/workspace/preview.ts) 的 `send` 只在所选对象是 `codexModel` 时进入真实发送分支。真实会话忙碌、缺目录或带附件时保留草稿。同目录两个「确认更改」会话并发时仅提示写入风险。

真实发送先用 `record` 记录用户消息，再调用[原会话的 `codex.send`](../../components/workspace/codex.ts)。切换页面不改变回调归属。预览消息、定时任务和队列恢复仅调用 `respondPreview`，不经真实发送分支。

## 连接与轮次

1. 首次发送创建 `CodexSession`，固定目录和 CLI 命令。[`begin`](../../ext/kavo-native/src/lib.rs) 拦截重复发送。[codex.rs](../../ext/kavo-native/src/codex.rs) 的 `executable` 解析路径，`list_models` 另起进程查询。
2. `serve` 保存首次解析的规范路径和线程 ID。Unix 上还记录设备号与 inode。启动进程、创建或恢复线程、每轮发送前都核对原目录，包括复用连接时。目录消失或被替换会报错。核对并恢复原目录后可继续原线程。
3. 切换模型或权限后，下一轮重连原线程。`Server::launch` 核对线程、目录、模型与[策略](APPROVALS.md)，不符则报错。生效配置以 `connected` 为准。
4. `Server::turn` 负责读写和超时。[Turn::receive](../../ext/kavo-native/src/codex/turn.rs) 按线程和轮次过滤事件。同一轮只接受首次开始和首次完成，完成后忽略该条目的分片、输出和重复事件。下一轮可复用条目 ID。TS 按条目追加分片、用终稿替换。

## 结果未知

[TurnOutcome](../../ext/kavo-native/src/codex/events.rs) 区分派发前失败 `notSent`、明确失败 `failed`、完成 `completed`、中断 `interrupted` 和结果未知 `unknown`。从开始写出 `turn/start` 起，没有收到确定回执就断开，哪怕还没有轮次 ID，也要按未知处理。明确的请求格式、方法或参数拒绝按失败处理。

断线保留记录，未完成工具标为未知。结果未知时，输入区为空才恢复上次文字。原生会话和[输入区](../../components/workspace/Composer.tsx)都拦截再次发送。用户核对原线程和文件后手动确认，确认仅解除限制。不会自动重发、补交审批或改用新线程。

## 模型来源

[模型查询](../../components/workspace/codex.ts)记录目录和实际 CLI，仅当前请求可以更新结果。草稿切换项目或更换 CLI 时清除旧列表、选择和加载状态。已绑定会话沿用原 CLI。[设置页](../../components/workspace/Settings.tsx)按同一命令最近一次连接事件显示状态，侧栏排序不参与判断。

## 流量限制

- 每帧上限 1 MiB，包含换行。每轮至多排队 32 条事件，每条字符串内容合计不超过 1 MiB，末位留给轮次结果。队列剩 8 位时，连续同项文本合并，工具输出停止追加。待合并文本至多 1 MiB。控制事件超过容量则断开并报告错误，禁止静默丢弃。
- 每项工具的输出分片最多保留前 64 KiB。发生截断时显示提示，完整终稿可替换分片。上述限制不涵盖已显示的会话历史或 CLI 子进程自身内存。
- 写入期限和中断等待见[审批与停止](APPROVALS.md#停止)。

## 工具回执

[tools.rs](../../ext/kavo-native/src/codex/tools.rs) 按工具类型解释结束事件。命令非零退出判为失败。文件变更要有明确的 `completed` 和有效路径才显示成功。缺失或陌生状态、成功回执缺少变更明细时，写入结果未知。明确失败或拒绝仍按原结果显示。当前协议的网页搜索和图片查看没有状态字段，可按结束事件确认。

审批通过或整轮完成都不能证明写入成功。[trackTools](../../components/workspace/codex.ts) 保留此前已知的补丁路径和差异，方便用户核对。[工具记录](../../components/workspace/Tools.tsx)展开和折叠时都显示未知写入提示。

## 验证

- `nsh test App.test.tsx --filter "Codex"` 用[本地替身](../../tests/app-server.sh)验证断线、手动核对、终稿、模型来源、连接排序和输出截断。
- [原生测试](../../ext/kavo-native/src/codex/tests.rs)用 `slow_consumer`、`oversized_frame`、`control_overload` 和 `stop_when_peer` 验证积压、帧长、控制事件和超时。
- `nsh test App.test.tsx --filter "missing Codex"` 验证启动失败不退回模拟回复。用 `preview identity` 查[预览标识](../../App.test.tsx)。
- `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml streams_only_the_bound_turn` 验证乱序事件，改用 `tools_keep_output` 验证[工具增量与终稿](../../ext/kavo-native/src/codex/state_tests.rs)。
- 同一命令用 `session_checks_the_original_directory` 检查目录替换、恢复和复用，用 `completed_turn_does_not_confirm` 检查整轮成功但写入未知。用 `nsh test App.test.tsx --filter "tool records:"` 核对展开和折叠结果。
