# OpenCode 实测记录

2026-12-26 · macOS arm64 · OpenCode 1.19.6 · [验收口径](PRODUCT.md#opencode-首批必验)。协议试验在新的临时目录进行，工作目录、配置和数据库与日常会话分开。下列 CLI 结果不能代替 Kavo 窗口验收。

## O02 模型发现

- **操作**　使用空 HOME 与独立 XDG 目录，禁用自动更新、模型网络更新、项目配置和外部插件。先以 ACP v1 握手，比较执行 `opencode models --pure --verbose` 前后的 `session/list` 和工作目录内容，尚不发 prompt。再用一条一次性空会话比对真实配置选项。
- **结果**　握手成功。目录返回 12 个可选模型，ID 集合与 `session/new` 一致。查询前后线程数均为 0，工作目录均为空。CLI 仍会在自己的数据目录写缓存。该版本没有声明删除能力，目录查询不用新建线程。
- **最小样例**　每个模型由单行 `provider/model` 与一个可跨行的 JSON 对象组成。只读取 `providerID`、`id`、`name` 和 `variants` 的键，忽略其余配置，禁止缓存完整原文。Big Pickle 的 variants 为空，ACP 无 effort。切至 DeepSeek V4.1 Flash 后，variants 为 low、high、max，ACP 另有 default。显式 default 返回成功，无效档位被拒绝，切回后 effort 消失。
- **约束**　列表不能证明账户可用，也不声明当前默认模型。仅把名称与档位用于候选，未选模型需明确选择。发送前按[配置与恢复](ARCHITECTURE.md#opencode-配置与恢复)在实际绑定上核对。真实认证只交给本地 CLI。
- **清理与认证**　查询和对照共发 0 次正文，无效档位返回 -32602。独立配置未登录仍可建空会话。该能力不代表可以推理。退出子进程后只删除本次对照专用的临时 HOME（含隔离数据库），核对已不存在。日常会话和配置未参与。
