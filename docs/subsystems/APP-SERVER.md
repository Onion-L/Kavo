# Codex 发送与输出

[preview.ts](../../components/workspace/preview.ts) 的 `send` 用 `target.live()` 区分执行与预览。真实会话忙碌、缺目录或带附件时保留草稿。同目录两个「确认更改」会话并发时仅提示写入风险。

`respond` 先记录用户消息，再调用[原会话的 `codex.send`](../../components/workspace/codex.ts)。切换页面不改变回调归属。

## 连接与轮次

1. 首次发送创建 `CodexSession`，固定目录和 CLI 命令。[`begin`](../../ext/kavo-native/src/lib.rs) 拦截重复发送。[codex.rs](../../ext/kavo-native/src/codex.rs) 的 `executable` 解析路径，`list_models` 另起进程查询。
2. `serve` 持有内存中的线程 ID。切换模型或权限后，下一轮重连原线程。`Server::launch` 核对线程、目录、模型与[策略](APPROVALS.md)，不符则报错。选中模型不代表已生效，以 `connected` 为准。
3. `Server::turn` 按线程和轮次过滤事件。TS 按条目追加分片、用终稿替换。[tools.rs](../../ext/kavo-native/src/codex/tools.rs) 解析工具，`trackTools` 原位更新。断线清除忙碌状态，未完成工具标为未知。

## 验证

- `nsh test App.test.tsx --filter "missing Codex"` 验证启动失败不退回模拟回复。用 `preview identity` 查[预览标识](../../App.test.tsx)。
- `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml streams_only_the_bound_turn` 验证乱序事件，改用 `tools_keep_output` 验证[工具增量与终稿](../../ext/kavo-native/src/codex/tests.rs)。
