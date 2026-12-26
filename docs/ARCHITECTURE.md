# Kavo 目标架构

首版目标，含尚未接入的 SQLite 与 ACP。[现有实现](subsystems/README.md) · [决策理由](ADR.md)

## 运行时

```mermaid
flowchart LR
  subgraph App["Kavo 桌面进程"]
    UI["NSH / TSX"] <--> Bridge["原生模块"] <--> Core["Rust Core"]
    Core <--> Store["本地存储"]
    Core <--> M["Harness Manager"]
    M <--> C["App Server Adapter"]
    M <--> A["ACP Adapter"]
  end
  Store <--> DB[("SQLite")]
  C <-->|stdio| AS["Codex"]
  A <-->|stdio| ACP["Kimi Code"]
```

| 归属 | 职责 |
| --- | --- |
| NSH / TSX | 管理草稿、焦点、滚动和展开。经原生模块提交命令、订阅增量，重开窗口时查快照 |
| Rust Core | 应用持有，独立于 NSH。管项目、会话、轮次、审批有效性和持久化。数据库和进程 I/O 离开 UI 线程 |
| Manager | 按协议选适配器，管理子进程、连接和会话路由 |
| Adapter | 检测、握手、订阅和释放。管理能力与原生 ID，把事件和错误映射到 Core 的会话与条目 |
| Harness | 用户选定的执行端。管认证、计费、模型上下文、执行循环、工具、MCP 和沙箱。Kavo 只展示已确认的配置和用量 |

- **执行**　每个活跃会话独占子进程，跨轮复用，轮次串行。会话可并发，同目录共享文件。按发送时的会话、轮次和连接代次归并事件，丢弃旧回调。
- **窗口**　关窗只解除订阅，重开时订阅仍有效的请求。完全退出按[窗口验收](PRODUCT.md#发布检查)处理，等终态或超时标记未知，再写入并释放进程。崩溃后旧请求失效。

## 存储与恢复

SQLite 只存 Kavo 创建的会话与可见记录，原生上下文归 Harness。浏览历史不启动 CLI。驱动、迁移、留存周期和批量写入间隔待定。

| 实体 | 关键字段 |
| --- | --- |
| Project | 本地 ID、规范路径、显示名、隐藏状态 |
| Session | 本地 ID、项目 ID、工作目录、固定 Harness、可空原生会话 ID、标题、置顶与归档、配置选择和确认值 |
| Turn | 本地 ID、会话 ID、顺序、可空原生轮次 ID、实际配置、派发阶段、状态、停止原因、用量、起止时间 |
| Item | 本地 ID、轮次 ID、顺序、可空原生条目 ID、类型和内容。保存提问、路径引用、回复、工具结果、交互摘要与错误 |

1. **发送前**　核对目录、引用、权限、忙碌状态及原生绑定。会话、轮次和用户条目在同一事务写入，失败则保留草稿、取消发送。新原生 ID 先保存再派发。
2. **执行中**　按父级顺序和条目 ID 合并。文本追加分片，终稿替换。工具只更新返回的字段，长输出截断并标注。文本分批保存，最后一批和终态原子提交，失败只重试写入。
3. **重启后**　先读本地历史。续聊核对原执行端、原生 ID、目录、可确认的身份、模型和权限。缓冲回放，只按稳定 ID 对齐，匹配失败保留本地记录并提示差异。
4. **恢复失败**　登录或目录失效先修复再查，缺线程保留只读历史。即使没收到 ID 或回复，只要可能已派发就冻结发送，待用户核对执行端和文件后决定。

本地库放应用私有目录。只留必要摘要，避免保存凭据、环境变量、私有推理、活动令牌和原始协议流。日志默认不含正文与文件内容。

## Harness

App Server 指 Codex App Server，ACP 指 Agent Client Protocol。

- **接入**　按执行端配置命令、参数、登录提示和扩展。先核对协议、版本和能力，同名服务也要验证。只有语义不兼容才新增适配器。
- **绑定**　即使协议和原生 ID 相同，也只能向原端恢复。断开保留历史，换端需新建会话。
- **订阅**　会话订阅独立于单轮请求。缺原生轮次 ID 时按本地轮次关联。

| 阶段 | App Server | ACP |
| --- | --- | --- |
| 初始化与创建 | `initialize` → `initialized` → `thread/start` | `initialize` 协商版本与能力，再 `session/new` |
| 恢复 | `thread/resume`，按需 `thread/read` | 优先用已验证的 `session/resume`，不回放。仅支持 `loadSession` 时用 `session/load`，在请求返回前接收回放 |
| 发送与增量 | `turn/start` 先返回轮次，后续处理 `item/started`、文本与工具增量、`item/completed` | `session/prompt` 持续等待，期间处理 `session/update`、工具局部更新和审批 |
| 交互 | 分别映射命令、文件、权限请求，处理 `serverRequest/resolved` | `session/request_permission` 用原选项 ID，区分提问与授权 |
| 停止与结果 | `turn/interrupt` 后以 `turn/completed` 的实际状态为准 | 发 `session/cancel`，待决权限回复 cancelled，接收尾部更新。检查原 prompt 停止原因，区分取消、限制、拒绝与正常结束 |
| 配置 | `model/list` 和线程或轮次配置 | 按能力读取 `configOptions`，通过 `session/set_config_option` 更新 |

交互沿用[一次性审批标识](subsystems/APPROVALS.md)，逐条绑定连接、会话、轮次、原请求 ID 及类型、选项与关联工具。取消或失效后禁用按钮。无法识别的授权请求一律拒绝。

握手、会话或模型变化时刷新配置。模型和权限经执行端确认才生效。首版不声明 ACP 客户端文件或终端执行能力。

**ACP 接入验证**　`kimi acp` 0.43.1 声明支持恢复。逐版本实测发送、审批、取消和续聊。接入第二端时让两个替身返回相同会话 ID，原端离线后续聊，另一端应收到零次恢复或发送请求。

协议参考 [App Server](https://developers.openai.com/codex/app-server/) · [ACP 会话](https://agentclientprotocol.com/protocol/v1/session-setup) · [轮次](https://agentclientprotocol.com/protocol/v1/prompt-turn) · [工具](https://agentclientprotocol.com/protocol/v1/tool-calls) · [配置](https://agentclientprotocol.com/protocol/v1/session-config-options) · [Kimi Code 的 ACP 实现](https://www.kimi.com/code/docs/en/kimi-code-cli/reference/kimi-acp)
