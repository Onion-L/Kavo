# OpenCode 实测记录

2026-12-26 · macOS arm64 · OpenCode 1.19.6 · [验收口径](PRODUCT.md#opencode-首批必验)。协议试验在新的临时目录进行，工作目录、配置和数据库与日常会话分开。下列 CLI 结果不能代替 Kavo 窗口验收。

## O02 模型发现

- **操作**　使用空 HOME 与独立 XDG 目录，禁用自动更新、模型网络更新、项目配置和外部插件。先以 ACP v1 握手，比较执行 `opencode models --pure --verbose` 前后的 `session/list` 和工作目录内容，尚不发 prompt。再用一条一次性空会话比对真实配置选项。
- **结果**　握手成功。目录返回 12 个可选模型，ID 集合与 `session/new` 一致。查询前后线程数均为 0，工作目录均为空。CLI 仍会在自己的数据目录写缓存。该版本没有声明删除能力，目录查询不用新建线程。
- **最小样例**　每个模型由单行 `provider/model` 与一个可跨行的 JSON 对象组成。只读取 `providerID`、`id`、`name` 和 `variants` 的键，忽略其余配置，禁止缓存完整原文。Big Pickle 的 variants 为空，ACP 无 effort。切至 DeepSeek V4.1 Flash 后，variants 为 low、high、max，ACP 另有 default。显式 default 返回成功，无效档位被拒绝，切回后 effort 消失。
- **约束**　列表不能证明账户可用，也不声明当前默认模型。仅把名称与档位用于候选，未选模型需明确选择。发送前按[配置与恢复](ARCHITECTURE.md#opencode-配置与恢复)在实际绑定上核对。真实认证只交给本地 CLI。
- **清理与认证**　查询和对照共发 0 次正文，无效档位返回 -32602。独立配置未登录仍可建空会话。该能力不代表可以推理。退出子进程后只删除本次对照专用的临时 HOME（含隔离数据库），核对已不存在。日常会话和配置未参与。

## O03 权限试验

**真实 OpenCode 进程与本地模型替身。** 免费模型返回额度限制，OpenCode Go 返回凭据过期。下面的工具请求由回环地址的可控服务生成。实际 CLI 解析请求、选择权限、发送审批并操作临时文件。本轮无真实模型成功结果。

1. 在独立 HOME、XDG 目录、空库和一次性项目里启动 `opencode acp --pure`。设置 `OPENCODE_DISABLE_PROJECT_CONFIG=true`，关闭默认插件。通过 `OPENCODE_PERMISSION` 及临时配置的 permission 拒绝通配动作，允许 read、glob、grep、list，显式禁止 bash 和 external_directory。只读时 edit 为 deny，逐次确认为 ask。项目放置允许全部动作的 opencode.json 作为反例。未声明客户端文件或终端能力。
2. 模型替身依次请求写项目内文件、命令写文件、写上级目录，再读取项目文件。只读没有审批或修改。逐次确认仅收到项目内编辑审批，命令和目录外文件均未创建。审批包含 toolCallId、路径、oldText、newText、原选项编号。按 reject_once 拒绝后原文不变。新请求按 allow_once 批准，磁盘由 orange 变为 apple。恢复测试输入，再次请求仍需确认，不能选择永久允许。
3. 在待审批时发一次 session/cancel 并取消待答请求，原 prompt 返回 cancelled，文件未变，关闭后子进程已退出。拒绝工具时整轮仍可能以 end_turn 结束，不能当作写入成功。

首批权限只限可核对的项目内单文件编辑。路径越界、链接逃逸、旧内容不符、缺少明确差异、未知或永久授权一律不批准。命令写入、自动运行测试、扩展和其他未验证路径保持禁用，测试结果由独立命令核对。此验证不代表任意用户配置或其他版本安全。
