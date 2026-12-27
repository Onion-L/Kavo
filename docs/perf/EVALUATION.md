# Kavo 客户端评测

先核对操作结果，再测各步耗时。用户等了 5 秒才看到回答，时间可能花在发送前写库、启动 CLI、等待模型或更新窗口。只记总耗时无法区分这几种情况。

## 分开看三类结果

| 类别 | 评什么 | 怎样判断 |
| --- | --- | --- |
| 客户端性能 | 窗口启动、输入反馈、滚动卡顿、空闲 CPU、内存与退出清理 | 固定机器、刷新率和内容，在 macOS Release 窗口测。无界面测试只比较代码路径 |
| 功能表现 | 搜索、引用、切会话、保存、流式输出、审批、停止、恢复 | 固定数据和对端行为，同时核对耗时、结果和副作用。漏消息、错会话、误授权等单独判失败 |
| 外部与混合耗时 | CLI 启动和握手、Git 扫描、工具执行、网络、模型排队和推理、用户思考 | 记录真实等待并按条件分组。Kavo 负责请求内容、调用次数、等待时能否操作和失败后的处理。模型答案质量、服务可用性和用户决策速度另记 |

例如用户拒绝修改，文件没有变化且仅答复原请求，审批功能通过。真实任务仍按[产品验收](../PRODUCT.md)逐项报告，替身通过和实机受阻可以同时成立。

### 怎样定位外部影响

1. **固定 CLI 替身。** 让两个版本接收相同的正文、工具事件、审批请求和断线通知，检查 Kavo 做了多少次查询、写库和界面更新，以及每步用了多久。
2. **真实 CLI 接本地模型替身。** 在执行端支持时，固定回答和发送节奏，观察启动、恢复、工具调度与协议转换。按端、版本、模型和缓存分组。对比上一组能缩小排查范围，两组直接相减无法得到纯 CLI 耗时。
3. **真实服务。** 单列登录、限流、网络、服务等待、任务完成率和成本。模型没答对时，先核对工作目录、文件引用、模型与原生线程，确认请求正确后再分析模型表现。只有拿到执行端用量回执才报告 token 数，不能按界面字数估费用。

[已有的 OpenCode 实机记录](../archive/OPENCODE-RESULTS.md#o15-原生窗口验收)里，真实模型排队时有一次取消未获确认。对端没及时确认和 Kavo 重启后保留“结果未知”、没有重发，要分开判定。

## 现在能测什么

| 入口 | 能回答的问题 | 边界 |
| --- | --- | --- |
| [性能基线](../archive/perf/BASELINE-87B2300E4.md)的 `empty`、`restore`、`scroll`、`input` | 相同工作区在 NSH 测试引擎里打开、滚动、输入是否变慢 | 没有真实绘制。不能由 `scroll` 换算帧率，也不能把 `empty` 当进程启动时间 |
| [工作区样本](../../tests/perf/workspace.ts)的 `search`、`filter`、`switch`、`flush` | 打开结果列表、正文过滤、切换长会话、生成并交出快照各花多久 | 纯切换只交出会话 ID 和工作区版本。定时保存只计到内存替身收到完整快照，跳过 120 ms 等待 |
| [切换保存对照](SESSION-SELECTION.md)的 `full200`、`select200` | 同一份 200 会话历史，只改变当前会话时，两种写法各耗时多久 | 同一版本的 Rust 与 SQLite，含开库和事务，排除界面生成 JSON 与绘制 |
| [Rust 样本](../../ext/kavo-native/src/store/tests/perf.rs)的 `load1/200`、`save1/200` | 只改一份草稿，历史增大后本地读写成本怎样变化 | 真实临时 SQLite，含开库与事务。与界面样本规模不同，不能把两组分位数相加 |
| [原生发送](../archive/perf/BASELINE-87B2300E4.md#发送链路) `bun run perf:native send` | 同一轮的本地准备、收尾、替身处理和混合耗时，延迟正文和终态对首段的不同影响 | 已选模型，真实协议、SQLite 和替身进程。计到界面状态与保存完成，无真实模型与正文绘制 |
| [原生窗口](../archive/perf/BASELINE-87B2300E4.md#原生窗口滚动) `bun run perf:native desktop` | 长会话滚动和[会话切换](../archive/perf/BASELINE-87B2300E4.md#会话切换复测)的主线程帧耗时、挂载操作量，150 次切换前后的进程内存、JS 堆和节点数 | 同一 macOS Release 宿主，离线，无执行端。进程内存含测试驱动。NSH 每秒给出滚动统计，无法推算屏幕呈现卡顿率 |
| [打包客户端](../archive/perf/BASELINE-87B2300E4.md#切换-6000-次) `bun run perf:memory long` 和 `long-idle` | 6,000 次切换后已分配堆、进程占用和 AppKit 依赖对象是否还在增长 | macOS 辅助功能点击，逐次核对 SQLite。跳过前 600 次预热，分别算前后两段每千次增量，再静置一分钟。对照组只等待。仍有引用的分配要查持有路径，不能只看 `leaks` |
| [隔离测试](../../tests/test.sh)和 [Rust 协议测试](../../ext/kavo-native/src/codex/tests.rs) | 消息、草稿、文件、线程和授权是否正确，出错时会不会误发 | 用例包含等待、造数和验证。测试文件运行时间不代表用户操作耗时 |

### 常驻输入框怎么验收

先跑 `bun run perf:native editor` 检查 macOS 草稿、选区、撤销、重做和组字隔离。再用 `bun run perf:memory editor` 在打包客户端连续切换 1,800 次，比较 600 次以后每段的依赖对象数量和已分配堆，同时核对原生文本框和滚动视图的地址。单独记录堆碎片和进程占用。见[原型与现有版本的对比](../archive/perf/BASELINE-87B2300E4.md#常驻输入框实验)。

### 同一个停止操作为什么会等不同时长

2026-12-26 UTC，在[基线机器](../archive/perf/BASELINE-87B2300E4.md)上，向 [Codex 管道替身](../../ext/kavo-native/src/codex/tests.rs)发送 512 KiB 文本，约 30 ms 后请求取消。每种情况跑 3 次，计时从测试发出取消信号到 Rust 轮次函数返回。测试期间两个提交 `c4e67b293` 和 `c12c0fea0` 的原生代码相同。

| 对端行为 | 实测范围 | 解释 |
| --- | ---: | --- |
| 不读请求 | 1.971–1.974 s | 大请求写入阻塞，已消耗部分 2 秒写入期限 |
| 读完请求但不给轮次 ID | 8.002–8.003 s | 等待原轮次编号，耗尽 8 秒中断期限 |

两种情况都验证了可能已派发、返回错误、随后回收子进程。计时不含回收。这里的 2 秒和 8 秒是[故障处理期限](../subsystems/APPROVALS.md#停止)，不能作为按钮响应目标。点击后应尽快看到“停止中”，只有匹配的终态才能确认停止。OpenCode 的 [ACP 取消协议](https://agentclientprotocol.com/protocol/v1/prompt-turn#cancellation)也区分发出取消和原请求返回 `cancelled`。

## 测量标准与待补项

### 1. 发送到首段正文

[当前实测](../archive/perf/BASELINE-87B2300E4.md#发送链路)已覆盖发送入口、适配器调用与返回、轮次编号和首段正文到达界面状态、最终保存，以及对端处理。要继续细分混合耗时，需要在 [Codex](../../ext/kavo-native/src/codex.rs) 和 [OpenCode](../../ext/kavo-native/src/acp/turn.rs) 的管道读写、[事件桥接](../../ext/kavo-native/src/lib.rs)和[正文显示](../../components/workspace/Conversation.tsx)增加观测点。

| 起点 → 终点 | 如何解释 |
| --- | --- |
| 确认发送 → 第一帧出现等待状态 | 客户端反馈。单独计，可能与预检重叠 |
| 确认发送 → 正文请求写出完成 | 混合耗时。分记目录与引用校验、模型缓存或刷新、待发送记录提交、启动与握手、管道写入。CLI 不读时写入也会受阻 |
| 写出 `turn/start` 或 `session/prompt` → Rust 读到本轮首段非空助手正文 | 对端等待、管道与本地读取共同影响。工具调用、审批和连接事件不算正文。仅工具或失败轮次单列，不填 0 |
| Rust 收到这段正文 → 界面状态更新 → 第一帧出现相同正文 | 分别看解析、队列、跨语言传递和绘制。后台会话只测到状态更新，切回可见另计 |
| 收到匹配终态 → 最终快照提交成功 | 客户端收尾。区分进程清理、写入排队和事务，失败时检查“未保存”与重试行为 |

[两组对照](../../tests/perf/peer.py)分别延迟首段和终态 1.5 秒。前者应推迟首段，后者应允许先读到正文并推迟最终提交。两种情况都要保留发送反馈。当前测到状态更新，后续还要从用户确认发送量到第一帧反馈、第一帧正文可见。

Kavo 读到的是 CLI 消息。一个分片可能包含多个 token，工具也可能先执行。不要据此反推模型首 token 时间或 tokens/s。可对照 [OpenTelemetry 对推理分片和总耗时的定义](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/client-inference.md#metrics)。跨进程用同一时间线和临时轮次编号，不能直接相减不同进程的计时器读数。macOS 可用 [Instruments 时间区间标记](https://developer.apple.com/documentation/os/ossignposter)核对。

### 2. 真实窗口与资源

下表是 **Kavo 试行目标**，不作为合并条件。已测[离线滚动与切换](../archive/perf/BASELINE-87B2300E4.md#原生窗口滚动)。固定机器、分辨率、缩放和刷新率，后续分开跑前台流式回复、后台另一会话持续输出两组。

| 场景 | 测法与试行判据 |
| --- | --- |
| 启动与重开 | 已构建应用从启动请求分别量到首个内容帧、首字输入回显。完全退出重启与只关窗重开分组，空库和固定历史库分组。先建立各组范围。[Apple 启动测量](https://developer.apple.com/documentation/xcode/reducing-your-app-s-launch-time) |
| 输入、发送、停止、打开搜索 | 输入事件到第一帧可见反馈，每项 30 次，试行 p95 ≤100 ms。记录主循环超过 250 ms 的次数与最长时长，出现一次就查时间线。100 ms 参考 [Apple 响应建议](https://developer.apple.com/documentation/xcode/improving-app-responsiveness)，250 ms 是[常见挂起报告线](https://developer.apple.com/documentation/xcode/understanding-hangs-in-your-app)，分位数由本项目建议 |
| 长会话滚动 | 用 200 条消息连续往返滚动 30 秒，重复 3 次。帧额外迟到总毫秒 ÷ 有效滚动秒数，参考 [Apple 卡顿率](https://developer.apple.com/videos/play/wwdc2020/10076/)以 <5 ms/s 为目标，5–10 排查，>10 优先处理。拿不到帧呈现时间就标未测 |
| 资源与退出 | 静置 60 秒，两个已有会话往返切换 50 次，再静置 60 秒，重复 3 轮。分别记录 Kavo 与 CLI 的 CPU、内存峰值和静置末尾占用。相同负载下持续增长再查分配。完全退出后核对本次启动的子进程残留数，目标 0。关窗保留任务另验 |

NSH 0.8.1 的 `nsh test --help` 和本机生成的 `.nsh/types/nsh/test.d.ts` 说明了测量边界。无界面工作区用了 `modules` 替身，不能直接加 `--target macos`。[原生场景](../../tests/perf/desktop.ts)使用临时数据库和合成项目。原生模式的 `--fps -v` 每秒采样可辅助定位，空闲低 FPS 不代表卡顿。

[打包客户端内存](../archive/perf/BASELINE-87B2300E4.md#打包客户端内存)用外部进程操作真实侧栏。比较同一累计次数下的静置占用、已分配堆和分配器碎片，另跑等时空闲对照。必要时用独立进程跟踪分配栈，区分应用对象、框架缓存和系统控件。比较 `leaks` 的增量与根对象，仍有引用的持续增长也要排查。

### 3. 功能压力与正确性

固定相同输入，先跑单会话，再加一个后台会话。每组记录成功数、失败数、超时数和未知数。下表的负载梯度为建议，已有行为约束沿用[项目与会话](../subsystems/PROJECTS.md)、[发送与输出](../subsystems/APP-SERVER.md)和[审批与停止](../subsystems/APPROVALS.md)。

| 场景 | 性能指标 | 必须同时验证 |
| --- | --- | --- |
| 流式与工具输出 | [慢消费者](../../ext/kavo-native/src/codex/tests.rs)回放 2,048 × 4 KiB 工具输出，[ACP](../../ext/kavo-native/src/acp/turn.rs)回放 400 × 256 个汉字。测队列峰值、收到正文至显示的延迟、另一会话输入和停止反馈 | 核对最终文本与顺序，不按分片数判丢失。截断有提示，审批和终态可追踪，过载不能静默成功 |
| 搜索与文件引用 | [正文搜索](../../components/workspace/daily/Navigation.tsx)测零命中、唯一命中、多命中。[@ 引用](../../ext/kavo-native/src/projects.rs)固定 64 个目录各 64 个文件，分首次扫描和同次打开内继续筛选 | 结果与预期 ID、顺序和路径一致。重名、目录替换、越界引用不误选或误发。重复筛选不重复扫盘 |
| 模型列表与 Git 面板 | [模型缓存](../../ext/kavo-native/src/codex/catalog.rs)分命中、缺失、主动刷新，计实际查询次数。固定仓库与变更文件数，分开测 [Git 命令](../../ext/kavo-native/src/projects.rs)和[结果展示](../../components/workspace/daily/Inspector.tsx) | 只读缓存不启动 CLI，切换来源后迟到结果不覆盖新选择。Git 失败不能显示为工作区干净 |
| 审批和停止 | 交错两条会话并复用协议编号。分别计收到审批到可操作、点击到答复写出、取消到对端确认。人工阅读时间单列 | 只回复原请求一次，旧点击无效，拒绝后检查文件未变。停止一侧不影响另一侧，结果未知禁止自动补发 |
| 落库、恢复和退出 | 相同历史分别测正常、写入失败、派发后断开、终态前中断。记录等待写入与重启到可编辑时间 | 用[恢复](../../Recovery.test.tsx)和[退出](../../Quit.test.tsx)用例核对草稿、线程、终态和实际派发次数。离线浏览零启动，不恢复旧审批，重试保存不重发 |

## 如何判读一次评测

1. **先核对结果。** 固定用例中误发、错误授权、串会话、已提交数据丢失或把未知报成成功，任一例都应阻止相关功能通过验收。外部登录失效可记为真实任务受阻，同时独立判断草稿保留和错误提示是否通过。
2. **再判断变慢。** 用[相同脚本](../archive/perf/BASELINE-87B2300E4.md#如何对比)在同机交替跑旧版和新版各 3 轮，分别取三轮 p50 的中位数。试行排查条件为三对均变慢、中位数上升至少 10%、增加的毫秒数超过旧版三轮 p50 最大值与最小值之差。每轮仅 20 个样本，p95 是第二慢的值，单次异常需复测。交替运行参考 [Google Benchmark](https://google.github.io/benchmark/user_guide.html#random-interleaving)。
3. **最后看人能否完成任务。** 给定同一合成项目，让试用者找回一份草稿、引用同名文件中的指定一份、拒绝一次编辑、退出重开并核对原记录。逐项记独立完成数 / 尝试数、误以为完成数、求助次数、耗时和需要切到别的客户端的步骤。成功标准以路径、磁盘和线程绑定核验。方法参考 [GOV.UK 可用性评测](https://www.gov.uk/service-manual/measuring-success/usability-benchmarking-a-website-or-whole-service)。

记录版本、设备、负载、缓存、样本数、计时起止、p50/p95、失败分类与未测项。失败与超时单列，不能只报告成功样本的延迟。只保存合成数据的汇总，不存对话、私人路径、密钥或原始协议。

## 本次验证范围

以下检查使用 `--release`，Rust 选测 10 项，工作区 34 项，跨层 37 项，恢复 15 项，退出 5 项，均通过。NSH 0.8.1 无界面宿主在本机仍以 dev 配置构建。停止场景另复跑两次。执行端均为本地替身，意外 CLI 启动为零。原生补测另见[基线](../archive/perf/BASELINE-87B2300E4.md#发送链路)。未测逐帧呈现、真实模型或用户任务完成率。

```sh
cargo test --release --locked --manifest-path ext/kavo-native/Cargo.toml -- \
  --test-threads=1 --nocapture slow_consumer control_overload oversized_frame \
  stale_approval stop_when_peer blocked_approval_write cancelled_or_abandoned acp_approval
sh tests/test.sh DailyUI.test.tsx --release
sh tests/test.sh Daily.test.tsx --release
sh tests/test.sh Recovery.test.tsx --release
sh tests/test.sh Quit.test.tsx --release
```
