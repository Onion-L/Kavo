# Claude Code 实测记录

2026-12-27 · macOS arm64 · Claude Code 2.1.358 · [P04](HARNESS.md#第二批-更多执行端)。本节直接启动真实 CLI。独立 HOME、CLAUDE_CONFIG_DIR、临时项目与合成输入。ANTHROPIC_BASE_URL 只指向本机回环服务，由它返回可控的文本或工具调用。未发送到云端，未验证订阅或真实模型推理。

## 结构化输入输出

执行 `claude -p --verbose --input-format stream-json --output-format stream-json --include-partial-messages --replay-user-messages --safe-mode --restricted --strict-mcp-config --disable-slash-commands --tools Read,Glob,Grep --permission-mode dontAsk --permission-prompts none`，每次另起进程。独立给出参数，正文作为 JSON 消息从 stdin 传入。

| 操作 | 观察 |
| --- | --- |
| 只查模型 | 加 `--no-session-persistence`，发 initialize 控制请求。响应含版本、当前权限、模型、解析后的 ID 和支持的强度。关闭输入，退出 0，模型服务未收正文 |
| 发送与恢复 | 首轮指定 `--session-id` 和 UUID，模型使用 Sonnet 的解析 ID。收到 system/init、文本分片、完整助手消息、成功结果。关闭进程，以 `--resume` 加同一 ID 重开，模型收到的消息由 2 条增至 4 条，历史未在标准输出重复回放。两轮结果都带自己的用户消息 UUID 和同一会话 ID |
| 缺失线程 | 随机新 UUID 恢复在 initialize 成功前返回错误，退出 1，未发正文 |
| 只读 | CLI 只报告 Read、Glob、Grep。请求 Read 读到项目文件，另开会话请求 Edit，收到明确的工具错误，文件保持原值。该轮最后仍可成功结束 |
| 图片输入 | 直接向 CLI 发送 32×32 合成 PNG 的 base64 image 块，服务端收到 image。CLI 另写临时副本。损坏文件会改发处理失败说明，整轮仍可成功。本项只验证 CLI 输入格式 |
| 登录失败 | 空 HOME 取消临时认证后，助手报告 authentication_failed，终态的 subtype 为 success 但 is_error 为 true，terminal_reason 为 api_error |
| 取消 | 在服务端延迟响应时发一次 interrupt。控制响应成功，随后同一轮 result 为 error_during_execution，terminal_reason 为 aborted_streaming，进程退出 1。不能仅凭控制响应判定已停止 |

选用独立的 stream-json 适配器。只开放通过验证的只读模式。组织托管的策略或钩子仍由 CLI 管理。认证通过原 CLI 的登录或环境配置，凭据与原始帧不进入 Kavo 模型缓存。
