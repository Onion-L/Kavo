# Kavo 代码审查与重构计划

2026-12-26 · 源码基线 `992dff2`，含工作区的[长期维护规则](MAINTENANCE.md)和检查配置。范围覆盖应用入口、通用控件、工作区、Rust 原生模块、测试、依赖和发布资料。独立原型不参与应用运行。

**先修真实执行路径。** 4 项 P0 涉及目录、派发、审批和写入结果。7 项 P1 涉及会话、资源与构建流程。4 项 P2 随相关模块调整或发布准备处理。先在现有模块修复并保留回归测试，再移动职责。

**进度**　R1–R15 已完成。下表保留审查时的复现结果，源码链接指向当前对应位置。按[发送与工具](subsystems/APP-SERVER.md#验证)、[审批与停止](subsystems/APPROVALS.md#验证)、[项目与草稿](subsystems/PROJECTS.md#验证)和[开发与验证](DEVELOPMENT.md#验证)复测。独立恢复步骤见[归档验证](DEVELOPMENT.md#从独立归档恢复)。

**基线**　macOS arm64，Bun 1.3.11、NSH 0.8.1、Rust 1.97.1。工作区和干净源码副本各通过 94 项检查，包括 77 项工作区、5 项通用控件和 12 项 Rust 协议测试。另在副本中验证 6 个 Rust 场景、7 个 NSH 界面场景和 1 个过期锁文件场景。临时用例断言的是当前异常表现，不计入仓库回归测试。

**证据说明**　“复现”指在临时副本中用合成数据观察到当前行为。协议测试使用本地 stdio 替身，不能据此推定真实 CLI 一定会产生这些异常事件。“静查”指代码路径可见，影响或触发频率未经实测。每项最后一列是重构后的验收条件。

## P0 真实执行前必须守住的约束

| 编号 | 不符合之处与证据 | 最小修复与验收 |
| --- | --- | --- |
| R1 目录绑定 | **复现**　[serve](../ext/kavo-native/src/codex.rs) 保存线程 ID，[open](../ext/kavo-native/src/codex.rs) 重连时重新解析路径，[launch](../ext/kavo-native/src/codex.rs) 只和这次解析结果比较。首轮结束后移走目录 A，在原路径建指向 B 的符号链接，改模型触发重连。替身返回原线程和 B，第二轮在 B 启动 | 在 Rust 会话保留首次核实的规范目录。复用连接及重连前校验，发生变化或目录失效就停止，提示用户核对。A 不变时续聊成功，换到 B 时替身收到 0 次恢复和发送 |
| R2 派发前停止 | **复现**　[serve](../ext/kavo-native/src/codex.rs) 只在建连时抢先检查取消。[turn](../ext/kavo-native/src/codex.rs) 先发 `turn/start`，取得轮次 ID 后才读取消。已连接时预先排入取消仍收到 `started`。原停止测试将这种顺序当成正常中断 | 在写出请求前检查本轮取消和通道关闭。[派发前取消](../ext/kavo-native/src/codex/tests.rs)时启动次数为 0，[确认启动后停止](../ext/kavo-native/src/codex/tests.rs)只中断原轮一次并等终态。可能已写出请求时按 R5 处理 |
| R3 审批过期 | **复现**　[finish_item](../ext/kavo-native/src/codex/approvals.rs) 依赖[工具解析](../ext/kavo-native/src/codex/tools.rs)成功。文件工具已结束但缺 `changes` 时，旧令牌仍可传回拒绝决定。另一组中，正常结束的命令又收到同项审批，[enqueue](../ext/kavo-native/src/codex/approvals.rs) 仍将其入队 | 校验线程、轮次和条目 ID 后先使审批失效，再解析展示内容。轮内记住已结束的条目，拒绝迟到请求。两种情况下旧点击均产生 0 次决定，新请求不得弹出。保留同一活动工具多次请求和跨连接复用编号测试 |
| R4 写入误报成功 | **复现**　[工具状态判断](../ext/kavo-native/src/codex/tools.rs) 对未匹配的结束状态默认返回 `done`。文件变更缺状态或携带陌生状态时都落入这一分支。[工具摘要](../components/workspace/Tools.tsx) 实测显示 `Edited 1 file` | Rust 按工具类型识别明确的成功、失败、拒绝和未知。退出码、执行结果和审批选择分开。无可靠写入回执时展开和折叠都提示核对文件，即使整轮成功。正常成功、非零退出、拒绝和未知各有用例 |

这四项对应[模块分工](MAINTENANCE.md#当前分工)、[接口与兼容](MAINTENANCE.md#接口与兼容)及[审批与停止](subsystems/APPROVALS.md)。R3 只向替身提交拒绝，未批准任何命令或写入。

## P1 修复现有会话和构建流程

| 编号 | 不符合之处与证据 | 最小修复与验收 |
| --- | --- | --- |
| R5 断线后仍可发送 | **复现**　替身确认启动后断线，界面报错。手动提交新消息后原线程收到第二轮。[原生返回值](../ext/kavo-native/src/lib.rs)把未启动、明确失败和派发后失联都交给错误分支。[send](../components/workspace/codex.ts) 清除忙碌，[下一次提交](../components/workspace/preview.ts)没有核对上轮。未发现自动重发，但用户可直接继续 | 由 Rust 区分未派发、已确认终态、可能已派发。最后一种保留草稿和记录，提示核对原线程与文件，核对前禁止继续发送。分别断在写出前、收到轮次 ID 前、收到 ID 后。后两种均不新增启动请求 |
| R6 终稿可被改写 | **复现**　[消息处理](../ext/kavo-native/src/codex/turn.rs)收到终稿后仍转发相同 ID 的增量，[TS 合并](../components/workspace/codex.ts)实测将 `final` 显示为 `finaltail`。静查还发现[工具更新](../components/workspace/codex.ts)允许迟到的开始事件覆盖终态 | 在轮次内按条目保存是否结束，完成后拒绝迟到增量、重复开始和重复完成。测试乱序、重复、跨轮复用 ID，验证终稿唯一，已结束工具不回到运行中 |
| R7 模型与连接归属 | **复现**　[模型列表](../components/workspace/codex.ts)未记录来源，草稿[换项目](../components/workspace/Pickers.tsx)后仍能选到只在原目录查到的模型。另据静查，[提供商状态](../components/workspace/Settings.tsx)取列表首个匹配会话，[拖动排序](../components/workspace/Sidebar.tsx)就能改变候选项 | 按目录与实际 CLI 标记模型查询，切换来源时使旧结果失效。已绑定会话继续用原命令。连接状态记录事件顺序或分会话展示。A 慢 B 快、设置改路径、重排列表都不应改变 B 的有效结果 |
| R8 名称与身份混用 | **复现**　[改名](../components/workspace/preview.ts)允许 `All projects`，[侧栏](../components/workspace/preview.ts)和[批量管理](../components/workspace/Pages.tsx)却把它当全部项目。实测选中同名项目后侧栏仍列出其他项目，批量选择范围也可能扩大。另据静查，[示例路径](../components/workspace/preview.ts)能直接进入新建真实会话 | 先把“全部”和“无项目”从名称中分离。项目、会话与任务用稳定引用，目录由 Rust 确认。示例路径首次用于真实操作前明确核对。用保留字、同名不同目录、改名、隐藏再恢复测试，批量操作只作用于目标项目 |
| R9 草稿与队列 | **复现**　[恢复队列](../components/workspace/Composer.tsx)临时替换草稿文字，再调用读取当前附件的 [send](../components/workspace/preview.ts)，实测新草稿的路径被拼进旧排队消息。另有未发送草稿只存在[导航历史](../components/workspace/preview.ts)，后退再新建会截断它 | 队列保存独立消息内容，恢复时显式传入目标和附件。非空草稿独立于历史保存，或丢弃前确认。验证停止、添加新附件、恢复旧消息后新草稿完整，后退再新建仍能找回旧草稿。只改预览行为，不扩展真实附件支持 |
| R10 流量和停止时限 | **静查**　[通道](../ext/kavo-native/src/lib.rs)无界，消费者逐条等 [JS 回调](../ext/kavo-native/src/lib.rs)。[逐行读取和写入](../ext/kavo-native/src/codex.rs)无单帧上限，输出到 [TS](../components/workspace/codex.ts) 才截断。中断请求写完才开始计时，审批答复写入也可能阻塞事件循环 | 先测慢消费者、大输出、对端不读和退出场景。限制帧与积压字节，为写入设期限，控制消息不被输出占满。只合并可合并的增量，截断可见。验收记录内存峰值、停止耗时和残留进程，确认审批、终态没有静默丢失 |
| R11 锁文件漂移 | **复现**　在副本中只把锁文件中本地 crate 的版本调低，`cargo tree --locked` 拒绝，随后 [check](../package.json) 的第一步 `nsh check` 会先重写锁文件，后置 `cargo clippy --locked` 通过。[干净重建](DEVELOPMENT.md#干净重建)已有前置校验，日常检查未采用 | 在 `nsh check` 前运行同一条 Cargo 锁校验，保持生成 NSH 配置后再 lint。过期锁应在任何改写前失败。干净检出全量检查后，三份锁文件与输入一致 |

### R10 验收记录

在 macOS arm64 上单独运行[协议测试](../ext/kavo-native/src/codex/tests.rs)，用 `/usr/bin/time -l` 测试进程，输入为 2,048 段各 4,096 字节的合成输出。消费者等轮次结束后再开始读取。以下是单次观测，不代表整机或产品内存上限。

| 场景 | 修复前 | 修复后 |
| --- | --- | --- |
| 输出排队 | 8 MiB | 64 KiB，另有可见截断提示。审批、失效、工具结束和轮次完成全部到达 |
| 测试进程峰值常驻内存 | 13,762,560 字节 | 4,276,224 字节 |
| 对端不读取 512 KiB 请求时停止 | 约 3 秒外层测试超时，未返回 | 约 1.98 秒返回，结果未知 |
| 对端读取后不返回轮次 ID 时停止 | 未单独计时 | 约 8.00 秒返回，结果未知 |

两个停止场景均检查直接子进程已退出，残留 0 个。另测了审批写入阻塞、积压超过控制队列容量、超大帧和多条目文本。具体上限见[流量限制](subsystems/APP-SERVER.md#流量限制)。

## P2 降低修改和交接成本

| 编号 | 审查时的问题与证据 | 何时处理及验收 |
| --- | --- | --- |
| R12 状态依赖文案 | **静查**　[审批与停止](../components/workspace/codex.ts)比较 `Working…` 和 `Stopping…`，[输入区](../components/workspace/Composer.tsx)重复判断。[目录错误](../components/workspace/Sidebar.tsx)靠匹配 Rust 英文句子分类 | 随 R5 把状态和错误种类改为稳定标识，显示层负责文案。改提示文本、切换语言后，可用操作和错误分类保持不变 |
| R13 预览与真实发送耦合 | **复现**　从 Codex 草稿新建[定时任务](../components/workspace/Pages.tsx)，表单显示 Codex，运行时因找不到模型而选取[首个示例](../components/workspace/preview.ts) Kimi K3.2 Flash，仍为预览。队列、定时任务和真实会话共用[发送分支](../components/workspace/preview.ts) | 随 R9 分出仅接受预览模型的入口，任务创建时明确显示可用选项。模型失效时要求重新选择。预览、计时器、恢复队列测试都断言真实进程启动次数为 0 |
| R14 原生接口与测试耦合 | **静查**　[协议层](../ext/kavo-native/src/codex.rs)直接构造 [NSH 对象](../ext/kavo-native/src/lib.rs)。[协议用例](../ext/kavo-native/src/codex/tests.rs)直接测 Server、依赖 Unix shell，审查时未穿过 `serve` 的复用与恢复，R1 已补[目录回归测试](../ext/kavo-native/src/codex/tests.rs)。[目录用例](../App.test.tsx)依赖本机目录结构 | 先为 R1–R6 补足覆盖。抽 Core 时把 JS 转换留在入口，普通 Rust 值能驱动状态测试，保留少量真实管道测试。声明支持新平台前改用临时目录，按平台核对测试实际执行数 |
| R15 发布资料缺口 | **静查**　[依赖与发布](DEVELOPMENT.md#依赖与发布)要求核对来源。[资源说明](../assets/NOTICE.md)中部分手绘图标、编辑器及提供商标志只追溯到本地 Holt 集合，未逐组说明许可依据。仓库也不足以证明独立归档可恢复 | 首次分发前补来源、版本和使用依据，无法核实的资源替换或移除。按[发布与交接](MAINTENANCE.md#发布与交接)从独立副本重建，记录归档校验结果。此项不构成对授权状态的判断 |

### P2 回归入口

| 编号 | 验证 |
| --- | --- |
| R12 | [界面用例](../App.test.tsx)检查超长路径、切换语言后答复原请求及等待停止时禁止重复点击。目录提示不解析英文错误信息 |
| R13 | 用 `sh tests/test.sh App.test.tsx` 跑 `Scheduled:`、`preview sends` 和 `queue resume` 所在套件。核对可用模型、模型停用后重选以及 CLI 意外启动次数 |
| R14 | [状态用例](../ext/kavo-native/src/codex/state_tests.rs)直接传入 Rust 值，[管道测试](../ext/kavo-native/src/codex/tests.rs)覆盖连接复用、恢复与阻塞写入。[临时目录用例](../ext/kavo-native/src/projects.rs)验证目录列表和错误分类 |
| R15 | [资源清单](../assets/SHA256SUMS)和[反例](../tests/check-assets.sh)纳入全量检查。源码归档和恢复记录另存，分发前仍须对实际发布提交和安装包复验 |

## 建议实施顺序

每个编号可单独提交。先把复现场景转成期望正确行为的失败测试，确认修复后通过，再跑相邻反例和 [`bun run check`](DEVELOPMENT.md#验证)。涉及真实 CLI 的验收单列，不能用替身通过代替。

| 批次 | 顺序与依赖 | 退出条件与回退 |
| --- | --- | --- |
| 1 · 原目录与派发 | R1 → R2。先扩展[协议替身](../ext/kavo-native/src/codex/tests.rs)覆盖复用连接及重连，再把“派发前停止”和“已启动后中断”分开 | 比较替身收到的请求数、目录和线程。失败时禁止受影响的恢复或发送，保留草稿和原会话 |
| 2 · 审批与工具 | R3 → R4 → R6。先把审批失效从展示解析中移出，再统一终态判断。沿用[审批](../tests/ApprovalFlow.tsx)和[工具](../tests/ToolFlow.tsx)界面用例 | 旧请求无决定，未知写入无成功文案，迟到事件不改终稿。无法判断时停用相应操作，已发出的决定不重放 |
| 3 · 断线与资源 | R5 与 R12 共用状态定义，随后做 R10。测量前后使用相同输入速率和消费延迟 | 先保证不重复派发，再限制资源。回退时保留未知状态，缩小并发，禁止自动补发 |
| 4 · 工作区 | R8 → R7，R9 → R13。先稳定项目和消息的归属，再改查询和预览入口 | 改名、切换、乱序回调、停止后恢复均不串会话。失败时停用受影响的批量操作或队列恢复，保留用户输入 |
| 独立工作 | R11 可在首批一起处理。R14 的回归用例随各批进入，框架解耦留到抽取 Core。R15 在分发前完成 | 在全新副本验证锁文件与平台覆盖。归档无法重建或来源未核实的版本暂缓分发 |

## 范围与未验项

- [通用控件](../components/ui/index.ts)未发现直接依赖工作区或原生业务模块。现有[审批测试](../ext/kavo-native/src/codex/tests.rs)已覆盖跨连接复用协议编号，R3 针对同一轮内条目结束后的情况。
- [窗口生命周期](../components/workspace/preview.ts)、[应用标识](../nsh.json)、SQLite 迁移、离线导出与 ACP 按[对应触发条件](MAINTENANCE.md#什么时候拆模块)验收。缺少尚未承诺的功能不计作当前回归。
- 本次没有用真实 CLI 账号发送请求或让执行端写入文件。未验收安装包、原生关窗及其他平台。未测真实 CLI 长时间内存峰值和子进程树。本次另存源码快照做恢复演练，未检查既有发布档案。
