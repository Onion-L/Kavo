# Kavo 目标架构

[模块分工](DEVELOPMENT.md#当前分工) · [存储与恢复](#存储与恢复) · [工作区写入](#工作区写入) · [跨端上下文](#跨端上下文) · [协议](#harness) · [架构决策](#架构决策)

## 运行时

[原生模块](../ext/kavo-native/src/lib.rs)按执行端分派请求，对应图中的 Manager。实线表示[已接入的执行端](PRODUCT.md#当前支持范围)，虚线表示[后续目标](PRODUCT.md#多个执行端的验收)。

```mermaid
flowchart LR
  subgraph App["Kavo 桌面进程"]
    UI["NSH / TSX"] <--> Bridge["原生模块"] <--> Core["Rust Core"]
    Core <--> Store["本地存储"]
    Core <--> M["Harness Manager"]
    M <--> C["App Server Adapter"]
    M <--> A["ACP 适配器"]
    M <--> G["Claude Code 适配器"]
  end
  Store <--> DB[("SQLite")]
  C <-->|stdio| AS["Codex"]
  A <-->|stdio| OC["OpenCode"]
  A -.-> ACP["Gemini / Kimi / Qwen / 自定义 ACP"]
  G <-->|stream-json| CC["Claude Code"]
```

同一会话串行发送，不同会话可并发，写入受[工作区占用](#工作区写入)限制。Codex 可跨轮复用连接，[OpenCode](subsystems/APP-SERVER.md#opencode-发送) 和 [Claude Code](subsystems/APP-SERVER.md#claude-code-发送和停止) 每轮独立启动。

应用管理任务和连接。切换会话或[关窗](subsystems/WORKSPACE.md#关闭和退出)不应中断任务。重开窗口只订阅仍有效的请求，崩溃重启后旧审批失效。

## 界面与原生接口

窗口负责交互，按本地会话 ID 读取快照和增量。[原生模块](../ext/kavo-native/src/lib.rs)核对目录、权限和请求归属，再把操作交给执行端。执行端负责认证、计费、工具和沙箱。切换窗口或当前选中行不能改变回调目标。

## 存储与恢复

一个本地会话可有多个执行端绑定。每轮保留发出时的绑定，原生线程编号只有在原执行端和来源下才有意义。换模型、换端或重开应用都不能改写旧轮次的归属。字段见[会话类型](../components/workspace/contracts.ts)和[存储校验](../ext/kavo-native/src/store/records.rs)。

外部命令无法参加本地事务。[回执](../ext/kavo-native/src/store/records/receipts.rs)用来区分以下情况，不能从按钮状态或最后一条消息推断结果。

| 中断位置 | 恢复依据 |
| --- | --- |
| 确认尚未派发 | 恢复输入和引用，保留用户后来写的新稿 |
| 可能已经写入 CLI，终态未提交 | 保存失败时只能重试写库。若此时崩溃，重启后按[结果未知](subsystems/APP-SERVER.md#结果未知)处理，不补发命令 |
| 终态与最后一批内容已共同提交 | 离线展示本地记录。用户主动续聊时才核对原目录和原线程。遇到[回放冲突](subsystems/APP-SERVER.md#续聊与回放)保留本地版本 |

备份、清理见[本地记录](../README.md#本地记录)，升级与导出见[兼容要求](DEVELOPMENT.md#历史数据的寿命)。不保存凭据、环境变量、私有推理、活动令牌或原始协议流，日志默认不含正文和文件内容。

### 从单绑定升级

旧库没有足够信息证明来源时，禁止推测绑定。尤其是 v1 的 Gemini 枚举没有可核实的执行路径，不能转成 Codex。旧草稿中的 `$` 文字也不代表用户选过技能。v7 在 `Draft` 上保存可选的划词引用（摘录、评论及 `prefix`/`suffix`/`start`/`end` 定位锚点），不改写 `draft.text`，也不从未发送的旧文本中反推引用。v8 在 `StoredTool` 上保存可选的 `background`（Claude 后台命令的任务 ID、描述、起止时间和输出文件），旧库不含该字段。见[逐版迁移](../ext/kavo-native/src/store/migration.rs)和[旧库用例](../ext/kavo-native/src/store/tests/migration.rs)。

v9 为每轮增加可选的 `sentAt`（提交待发记录时的本地 Unix 毫秒时间戳）和 `durationMs`（从开始派发至收到终态的单调计时，含等待审批）。未发出或结果未知时不写耗时，旧记录不补估算值。

v10 兼容两种开发版 v9 库，升级前保留原库副本。助手回复保存可选的 `updatedAt`（本机收到最后一次更新时的 Unix 毫秒数），旧回复不补时间。`Draft.quotes` 中最多一项带 `reply: true`。`Session.fork` 保存来源会话、可选轮次键和截至所选回答的对话文本，保存后不可改写。删除原会话不会移除这份副本。首次发送时再[核对分叉位置](subsystems/APP-SERVER.md#续聊与回放)。

v11 增加可选的单条 `queued` 草稿。v12 仍能读取该字段，写入时转成有序的 `queue`。每项有稳定的键和完整草稿。编辑时 `queueEdit` 保存目标键和原输入框内容，队列保留原项，当前输入框保存修改中的内容。所有草稿的附件都参与引用计数。

v13 将差异批注作为独立的 `Draft.reviews`，保存选中的代码、反馈、文件版本和行范围。发送时从已提交的草稿生成上下文，交接默认只提取反馈。已完成轮次的异步问题保存在 `Session.pendingQuestions`，绑定原回复、原执行端和线程。提交时记录新轮次，可能已派发时不会恢复为可重发的问题。同步表单、审批凭据和未提交的答案不写库。

v13 支持队列消息的独立执行端、模型、推理强度、命令来源和摘要选择。只有前一轮写入成功后才生成交接摘录。切换时最多沿用逐次确认，只读任务继续只读。待发记录保存原绑定和目标选择，明确未派发时恢复原绑定和队列位置，编辑中的独立草稿不参与派发。

[自动发送条件](../components/workspace/daily/followUp.ts)只保留在当前进程。每轮成功并写库后，复核目录、执行端、绑定、线程、模型、强度和权限。移除选中项、写入 `queuePending` 的键和位置、创建待发轮次在同一事务内提交。恢复时只有确认未派发的消息才放回队列，可能已派发的消息留在原轮等待核对。对当前轮的补充另用原轮记录保留未确认文本。重启一律暂停。

可写轮次结算时，在有派发回执和文件恢复点的情况下，按会话和轮次另存[有限的历史差异](subsystems/PROJECTS.md#逐轮差异)。恢复点失效不影响已保存的差异。

[显式回退](../ext/kavo-native/src/store/records/rewind.rs)是截短已完成对话的唯一入口。`rewind` 只用于本次提交，核对目标轮次、保留前缀和原草稿后清空原生线程绑定。保留下来的 `retained` 轮供阅读，`retainedSummaries` 记录需要继续隐藏的 OpenCode 摘要。新线程首轮可附带同一执行端此前已完成的用户消息和最终答复摘录，最多 16,000 个字符。工具输出和附件内容不参与摘录。旧线程的回执、原生轮次 ID 与回放记录不得混入新线程。文件范围见[从这里编辑](subsystems/PROJECTS.md#从这里编辑)。

### 当前会话与快照

为避免切一次会话就重写整份历史，当前选择与[完整快照](../ext/kavo-native/src/store.rs)分开保存，共用版本号。直接读 `workspace.snapshot` 只能看到上次完整保存时的选择。排查恢复问题要看 `LocalStore.load` 合并后的结果。见[切换实测](perf/SESSION-SELECTION.md)。

## 工作区写入

同一数据目录下，可能写入的任务按规范目录和目录身份互斥。别名与父子目录算重叠。占用持续到确认未派发或终态已保存。结果未知时跨重启保留，人工核对后才能解除。外部编辑器和使用其他数据目录的进程不受此限制。

只读、审查或汇总任务不能中途升级为可写。OpenCode 的工作模式不能证明工具只读。开放写入前按 [D05](PRODUCT.md#codex-回归) 和 [OC04](PRODUCT.md#opencode-首批必验)实测，不能通过修改用户全局授权让用例通过。

## 跨端上下文

交接只在下一次明确发送时生效，生成[摘录](subsystems/APP-SERVER.md#跨端交接)不调用模型。进度属于目标绑定，只有交接轮确认完成后才推进。普通续聊、失败和回放都不算交接，用户排除的片段不能自动补入。

**临时委托（计划中）**　只从已绑定的空闲会话发起，受邀端用一次性独立上下文。按[委托预览](../DESIGN.md#切换执行端与临时委托)冻结本地会话、原执行端的绑定、父请求、目标、共享材料与权限。审查和规划只传核准文本，在隔离目录禁用工具、项目及扩展的隐式读取。实现限定在用户确认的原工作区，按单写与逐次审批执行。无法验证边界就隐藏对应操作。禁止自动携带其他会话、工具日志、密钥和隐藏推理。

**交回委托结果**　分别保存受邀端执行和原执行端复核的派发记录与最终状态，用父请求关联。保存完整结果和来源后，只向发起委托的原线程回传一次引用。复核必须只读，无法保证时不开放自动委托。禁止转交写权限、循环委托或改发当前页面。复核失败时保留结果，标明未交回。停止、退出、崩溃、结果不全或不确定时，重启只恢复记录，不补发。

## Harness

Codex 保留 App Server，OpenCode 通过 Agent Client Protocol（ACP）接入，Claude Code 使用 stream-json。协议适配器负责把事件关联到[同一条本地请求](../components/workspace/contracts.ts)。端间复用协议不代表能互换原生线程或审批。

关键差异在于何时能确认一轮结束。Codex 可在开始时取得轮次 ID，ACP 可能直到请求返回才给出结果。中途停止时要等原请求的终态，见[停止](subsystems/APPROVALS.md#停止)。

### OpenCode 配置与恢复

[OpenCode ACP](https://opencode.ai/docs/cli/acp/) 仅使用核对过的工作目录，不追加额外目录或 MCP 服务，不声明客户端文件与终端执行能力。只为[列模型](subsystems/APP-SERVER.md#opencode-模型来源)不能创建真实对话。

恢复原线程时模型可能重置。先核对模型，再根据新选项确认推理强度，显式 `default` 和缺少档位不能混用。配置不符时保留草稿。详见[续聊与异常恢复](subsystems/APP-SERVER.md#续聊与异常恢复)。

### 后续执行端

Gemini CLI、Kimi Code、Qwen Code 分别验证 ACP 版本及真实行为。Claude Code 的独立适配器见[发送和停止](subsystems/APP-SERVER.md#claude-code-发送和停止)。自定义 ACP 仅接受用户显式添加的本地可执行文件绝对路径与分项参数，展示实际目标，禁止 shell 拼接和仓库自动注册。提示命令会以本机用户权限运行。保存不启动，明确检测才运行，检测不发正文。参数不得存放密钥。修改来源视作新配置，停用后保留历史，不重定向已有绑定。无法证明权限边界的命令仅显示检测结果。

协议参考 [App Server](https://developers.openai.com/codex/app-server/) · [ACP 会话](https://agentclientprotocol.com/protocol/v1/session-setup) · [轮次](https://agentclientprotocol.com/protocol/v1/prompt-turn) · [工具](https://agentclientprotocol.com/protocol/v1/tool-calls) · [配置](https://agentclientprotocol.com/protocol/v1/session-config-options) · [Kimi Code 的 ACP 实现](https://www.kimi.com/code/docs/en/kimi-code-cli/reference/kimi-acp)

## 架构决策

ADR-001 至 007 于 2026-12-26 采纳。新决定追加编号、日期、状态、理由和代价，旧条目标明替代关系。

### ADR-001 界面与业务

任务要跨窗口存活，真实会话归 Rust Core。焦点与输入留在 NSH / TSX，减少跨层调用。代价是维护类型转换、快照与订阅一致性。进程内按模块划分，暂不拆 crate。

### ADR-002 进程模型

应用持有 Core，关窗继续，完全退出时处理活动任务。暂不采用 [Zeron 的独立服务](https://github.com/zeronsh/zeron/blob/1b961e6398c3ed952794c395682431f7bb188429/crates/launch/src/lib.rs#L72-L101)，省去服务发现和版本协调，代价是应用崩溃影响全部会话。独立 CLI 隔离故障但增加启动和内存开销，先测双会话再考虑共享。需退出后执行或多客户端接入时重审。

### ADR-003 会话归属

只管理 Kavo 创建的会话。本地 ID 供离线查看，原生 ID 供续聊。放弃自动导入可避免重复、分叉与隐私问题，代价是外部历史不可见。确有需求且身份可核对时再支持手动关联。

### ADR-004 SQLite

SQLite 支持列表、分页与原子写入。只存原生 ID 无法离线查看，JSONL 需另管索引和事务。参考 [T3 Code 的事件事务](https://github.com/pingdotgg/t3code/blob/d883ddc6873ed8e673bff51be60294823f03334f/apps/server/src/orchestration-v2/EventSink.ts#L452-L469)与 [Lody 的协作文档](https://github.com/LodyAI/Lody/blob/62584af085d37a3b8565326e6c636079c168f599/apps/cli/src/lib/loro/sqlite-repo-store.ts#L593-L609)，单机只存可见记录与映射，暂不引入全量事件或 CRDT。需处理迁移、留存与历史分歧。

### ADR-005 双协议

接入顺序先后由 ADR-009 和 ADR-010 调整。每个执行端仍要单独验证协议支持的功能。

Codex App Server 与 Kimi Code ACP 的轮次返回时机、审批语义不同。统一转 ACP 会多一层转换，按厂商实现会重复。按协议共享适配器，逐端验证能力差异，尤其是 [带回放的 load](https://github.com/anomalyco/opencode/blob/990ce89a6a615c017e76714a9612e4e5ae9bcf53/packages/cli/src/acp/service.ts#L174-L190) 和 [无回放的 resume](https://github.com/anomalyco/opencode/blob/990ce89a6a615c017e76714a9612e4e5ae9bcf53/packages/cli/src/acp/service.ts#L241-L248)。

### ADR-006 审批归属

同一工具可多次请求授权，重连后还可能复用协议编号。维护[一次性本地 ID 映射](subsystems/APPROVALS.md)，避免迟到点击误批新请求。代价是需要跟踪请求寿命，重启后只能查看摘要。拒绝单项与取消整轮必须分开。

### ADR-007 未知结果

本地事务无法覆盖外部命令。掉线前可能已写文件。未知时只允许重新查询，需人工核对，禁止自动重发。执行端明确保证幂等重试时才重审。

### ADR-008 长期兼容范围

2026-12-26 采纳，当时尚未实现本地存储。应用内接口随应用一起发布，外部执行能力按实测版本声明，已保存的可见记录保留独立于 CLI 的读取和迁移路径。执行端可能停服，原生上下文也可能失效，历史可读与原线程可续聊要分别验证。代价是维护[旧格式样本、转换工具与恢复演练](DEVELOPMENT.md#历史数据的寿命)。若原生模块改为独立分发，需重审进程内接口的版本协商。

### ADR-009 会话与原生绑定分离

2026-12-26 采纳，当时尚未实现接口。用户希望在同一条对话中委托审查并随时切换主 Agent。Kavo 管理可见时间线和当前主绑定，每个执行端独立持有自己的线程与原生上下文。不能把一个端的线程交给另一个端恢复。代价是需要记录分端配置、共享范围、审查来源和跨端回传状态。

首个日常版本优先 Codex，第二端优先验证 Gemini 的临时只读审查。取代原先首版要求 Kimi 与 Codex 同步交付的排序。后续优先级由 ADR-010 更新。保留 ADR-003 的会话归属、ADR-004 的本地事务、ADR-006 与 ADR-007 的审批和断线约束。见[协作与失败处理](#跨端上下文)。

### ADR-010 OpenCode 优先

2026-12-26 确认接入顺序。OpenCode 是 Codex 之后第一个按完整主 Agent 验收的端。其 ACP 接口已能在本机返回随模型变化的推理选项，适合验证三栏联选、权限与恢复。Gemini 的 G01 仍保留，移到后续协作阶段。

- **接入**　保留 Codex App Server，按 ADR-005 共享 ACP，预置常用端并允许用户显式配置本地 ACP 命令。按版本和能力分别验收。代价是要维护来源身份、登录差异和兼容记录。
- **上下文**　优先恢复目标端的原线程，只补缺失的可见内容。首次交接提供摘要和必要原文，用户可核对。代价是需记录各端已收到的范围，并处理摘要遗漏与交接中断。
- **委托**　允许一次性审查、规划与实现。一个工作区同时只允许一个可能写入的任务。放弃同目录并行写入，避免审批交叉和相互覆盖。遇到结果未知须先核对。
