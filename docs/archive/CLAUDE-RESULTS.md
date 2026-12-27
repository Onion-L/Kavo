# Claude Code 实测记录

2026-12-27 · macOS arm64 · Claude Code 2.1.358 · [P04](../PRODUCT.md#后续执行端)。本节直接启动真实 CLI。独立 HOME、CLAUDE_CONFIG_DIR、临时项目与合成输入。ANTHROPIC_BASE_URL 只指向本机回环服务，由它返回可控的文本或工具调用。未发送到云端，未验证订阅或真实模型推理。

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

选用独立的 stream-json 适配器。这组测试只覆盖只读模式。组织托管的策略或钩子仍由 CLI 管理。认证通过原 CLI 的登录或环境配置，凭据与原始帧不进入 Kavo 模型缓存。

## 通过 Kavo 复验

[P05](../PRODUCT.md#后续执行端) · 同版本 CLI、同一台 Mac。使用空的 KAVO_DATA_DIR、临时 HOME 和只返回合成内容的本机消息服务。用 `nsh run --headless` 启动 macOS 开发宿主，再用 `nsh test --attach` 驱动界面。

1. 在独立对话中打开模型选择器，选择 Claude Code、`claude-sonnet-5-6` 和 low。发送首轮，窗口显示合成回复。退出整个开发宿主，保留数据目录。
2. 重新启动，原回复可见。发送未包含上一轮内容的追问，收到第二条回复。第三轮让本机服务延迟响应，点击停止。三轮分别收到 2、4、6 条上下文消息，使用同一线程。
3. 暂时移走隔离的 Claude 线程目录，再次发送。窗口提示无法恢复原线程，输入框保留正文，服务没有收到第四次请求。
4. 只读核对 SQLite。一个绑定，依次为 completed、completed、interrupted、notSent。无待处理回执，完整性检查通过。

`sh tests/test.sh Daily.test.tsx --filter 'daily Claude:'` 另用替身覆盖三端来回交接、编辑摘录隔离、重启续聊、窄窗模型收藏、只读权限和手动压缩被拒。原生协议替身用 `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml claude` 覆盖缺失终态、错误轮次、登录失败与停止。

## 云端技能调用

2026-12-27 · Kavo `be3b67c` · Claude Code 2.1.358。用独立的 Kavo 数据目录和临时项目启动原生窗口，直接运行 PATH 中的 Claude Code，沿用本机[个人配置](../subsystems/APP-SERVER.md#claude-code-模型来源)。未额外设置认证变量，未修改用户配置。保留旧版生成的模型缓存后启动新版，选择器自动显示配置中的三个 5.5 模型。

在项目 `.agents/skills` 下为每轮生成独立技能。随机校验值只写入对应的 `SKILL.md` 正文，要求模型原样返回。每轮只从候选选中一个技能并发送，不附加提示。

| CLI 确认的模型 | 会话 | 校验值 | 工具调用 |
| --- | --- | --- | --- |
| `claude-opus-5-5` | 新建 | 完全匹配 | 0 |
| `claude-haiku-5-5` | 另建 | 完全匹配 | 0 |
| `claude-sonnet-5-5` | 退出并重启 Kavo，在 Haiku 的原线程切换模型 | 完全匹配 | 0 |

三轮均完成，Kavo 保存的用户消息只含技能标签。重启前后核对了原生线程 ID。隔离的 Kavo 数据库和启动日志中未发现明文凭据或服务地址。模型名以 CLI 回报为准，未独立核实云服务内部路由。

`sh tests/test.sh Daily.test.tsx --filter 'daily commands: claude'` 用替身检查列模型、发送和续聊读取个人配置，忽略项目同名配置和无关环境变量。

本组只验证只读技能调用。写入见[逐次确认](#macos-窗口的逐次确认)，停用见[试用说明](../../README.md#权限与中断)。

## 云端图片识别

2026-12-27 · Claude Code 2.1.358。在空白临时项目里直接运行真实 CLI，按 Kavo 的[个人配置规则](../subsystems/APP-SERVER.md#claude-code-模型来源)读取已有连接和模型别名，沿用只读参数，加 `--no-session-persistence`。每个模型使用新的会话 ID，先核对版本、权限、空闲状态和解析后的模型 ID，再通过 stream-json 发送一条消息。

每轮生成不同的 620×170 PNG，白底黑字，随机六位数只出现在像素中。正文仅要求返回图中数字、不要调用工具、没有图片时返回指定标记。三轮的助手消息和最终返回均精确匹配各自的图片，成功结束，工具调用均为 0。CLI 确认的模型分别为 `claude-opus-5-5`、`claude-sonnet-5-5`、`claude-haiku-5-5`。未独立核实云服务内部路由。此前 `claude-sonnet-5-6` 的本机传输验证仍保留，没有对这一型号作云端识图结论。

用 `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml claude` 检查解析模型、重复别名、相近但未验证的 ID、旧缓存失效与会话校验。若能力变化，更新 [IMAGE_MODELS](../../ext/kavo-native/src/claude.rs) 和[列表缓存标签](../../ext/kavo-native/src/claude/settings.rs)，保持绑定来源不变。

## macOS 窗口的逐次确认

2026-12-27 · Claude Code 2.1.358 · Sonnet 5.5。用 Skydive 操作 Kavo 独立验收包。临时数据目录和空白 Git 项目，沿用个人 CLI 的云端配置。通过输入区的权限菜单选「逐次确认」，⌥P 再次打开后选中项保持。以下三轮使用同一条会话。

| 操作 | 实际结果 |
| --- | --- |
| ⇧⌘O 选择一张合成 PNG，要求识别图片代码并用 Write 新建文件 | 消息中没有答案。审批显示正确路径和图片中的十字符代码。允许一次后，回复和磁盘内容均与图片一致，没有额外换行 |
| Read 后 Edit 替换前缀 | 审批预览含完整的旧行和新行。拒绝后没有再次申请，模型确认被拒。外部复核文件逐字节未变 |
| 请求执行 pwd，待审批时点停止 | 显示命令和访问范围。停止后按钮消失，收到已停止状态 |

只读核对本次临时库，三轮依次为 completed、completed、interrupted，待处理回执 0，完整性检查通过。第二轮的 completed 指对话正常结束，工具仍为拒绝。归档再恢复、移除项目再添加后会话编号和记录保持一致。离线用 `sh tests/test.sh Daily.test.tsx --filter "daily Claude"` 验证并发请求按各自的原编号应答。
