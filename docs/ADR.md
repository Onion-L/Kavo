# 架构决策记录

ADR-001 至 007 于 2026-12-26 采纳。参见[目标架构](ARCHITECTURE.md)和[当前实现](subsystems/README.md)。新决定追加编号、日期、状态、理由和代价，旧条目标明替代关系。

## ADR-001 界面与业务

任务要跨窗口存活，真实会话归 Rust Core。焦点与输入留在 NSH / TSX，减少跨层调用。代价是维护类型转换、快照与订阅一致性。进程内按模块划分，暂不拆 crate。

## ADR-002 进程模型

应用持有 Core，关窗继续，完全退出时处理活动任务。暂不采用 [Zeron 的独立服务](https://github.com/zeronsh/zeron/blob/1b961e6398c3ed952794c395682431f7bb188429/crates/launch/src/lib.rs#L72-L101)，省去服务发现和版本协调，代价是应用崩溃影响全部会话。独立 CLI 隔离故障但增加启动和内存开销，先测双会话再考虑共享。需退出后执行或多客户端接入时重审。

## ADR-003 会话归属

只管理 Kavo 创建的会话。本地 ID 供离线查看，原生 ID 供续聊。放弃自动导入可避免重复、分叉与隐私问题，代价是外部历史不可见。确有需求且身份可核对时再支持手动关联。

## ADR-004 SQLite

SQLite 支持列表、分页与原子写入。只存原生 ID 无法离线查看，JSONL 需另管索引和事务。参考 [T3 Code 的事件事务](https://github.com/pingdotgg/t3code/blob/d883ddc6873ed8e673bff51be60294823f03334f/apps/server/src/orchestration-v2/EventSink.ts#L452-L469)与 [Lody 的协作文档](https://github.com/LodyAI/Lody/blob/62584af085d37a3b8565326e6c636079c168f599/apps/cli/src/lib/loro/sqlite-repo-store.ts#L593-L609)，单机只存可见记录与映射，暂不引入全量事件或 CRDT。需处理迁移、留存与历史分歧。

## ADR-005 双协议

执行端优先级由 ADR-009 更新，按能力验证协议的原则保留。

Codex App Server 与 Kimi Code ACP 的轮次返回时机、审批语义不同。统一转 ACP 会多一层转换，按厂商实现会重复。按协议共享适配器，逐端验证能力差异，尤其是 [带回放的 load](https://github.com/anomalyco/opencode/blob/990ce89a6a615c017e76714a9612e4e5ae9bcf53/packages/cli/src/acp/service.ts#L174-L190) 和 [无回放的 resume](https://github.com/anomalyco/opencode/blob/990ce89a6a615c017e76714a9612e4e5ae9bcf53/packages/cli/src/acp/service.ts#L241-L248)。

## ADR-006 审批归属

同一工具可多次请求授权，重连后还可能复用协议编号。维护[一次性本地 ID 映射](subsystems/APPROVALS.md)，避免迟到点击误批新请求。代价是需要跟踪请求寿命，重启后只能查看摘要。拒绝单项与取消整轮必须分开。

## ADR-007 未知结果

本地事务无法覆盖外部命令。掉线前可能已写文件。未知时只允许重新查询，需人工核对，禁止自动重发。执行端明确保证幂等重试时才重审。

## ADR-008 长期兼容范围

2026-12-26 采纳，持久化部分待实现。应用内接口随同一构建演进，外部执行能力按实测版本声明，已保存的可见记录保留独立于 CLI 的读取和迁移路径。执行端可能停服，原生上下文也可能失效，历史可读与原线程可续聊要分别验证。代价是维护[旧格式样本、转换工具与恢复演练](MAINTENANCE.md#历史数据的寿命)。若原生模块改为独立分发，需重审进程内接口的版本协商。

## ADR-009 会话与原生绑定分离

2026-12-26 采纳产品方向，接口待实施。用户希望在同一条对话中委托审查并随时切换主 Agent。Kavo 管理可见时间线和当前主绑定，每个执行端独立持有自己的线程与原生上下文。不能把一个端的线程交给另一个端恢复。代价是需要记录分端配置、共享范围、审查来源和跨端回传状态。

首个日常版本优先 Codex，第二端优先验证 Gemini 的临时只读审查。取代原先首版要求 Kimi 与 Codex 同步交付的排序。保留 ADR-003 的会话归属、ADR-004 的本地事务、ADR-006 与 ADR-007 的审批和断线约束。见[协作与失败处理](ARCHITECTURE.md#跨端上下文)。
