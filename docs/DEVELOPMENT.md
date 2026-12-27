# 开发与维护

[验证](#验证) · [模块分工](#当前分工) · [拆文件](#什么时候拆模块) · [兼容](#接口与兼容) · [测试与文档](#记录标准) · [发布](#依赖与发布)

## 验证

1. 先确认用户要完成什么、怎样算成功、哪些操作不能发生。找一个正常例子，只改一个条件，看预期结果有何不同。选择能验证两种结果的最小改动。交互拿不准时先让人试一次[最小原型](https://www.gov.uk/service-manual/agile-delivery/how-the-alpha-phase-works)，观察卡在哪一步。
2. 修缺陷先用测试复现，确认失败原因。加功能先在决定结果的模块写用例。涉及授权、写文件、启动进程或恢复时，先确认谁能对哪个目标做什么，再测拒绝和结果未知。例如，派发前取消要检查文件没变、命令启动次数为零。
3. 每改完一处能单独验证的代码，就跑相关测试、类型检查和静态检查。改依赖时同步核对[来源与风险](#依赖与发布)。按[改动范围](../AGENTS.md)决定何时跑全量检查。

按[模块](../AGENTS.md)选测，核对用例名，零命中算未测。全量跑 [`bun run check`](../package.json)，已含 Rust 测试。改构建流程时单跑 [`sh tests/check-lock.sh`](../tests/check-lock.sh)，确保过期锁在启动 NSH 前被拒绝。

界面和输入法另用 `nsh run` 做[原生验收](../DESIGN.md#验收方法)。手工试用请用临时项目和新的 `KAVO_DATA_DIR`。它只隔离 Kavo 数据，真实 CLI 仍可能写入自己的历史和项目文件。

### 测试隔离

从仓库根目录用 [`sh tests/test.sh Daily.test.tsx`](../tests/test.sh) 选测，按需替换文件名，避免使用日常库和真实账号。测试中重开窗口可沿用原临时库，跨进程要另备样本。

全量检查中 [Codex](../tests/app-server.sh)、[ACP](../tests/acp.py)、[Claude Code](../tests/claude.py) 替身都应实际启动，意外启动为零。改 CLI 查找或测试环境时，单跑 [`sh tests/check-isolation.sh`](../tests/check-isolation.sh) 和 `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml isolation::`，见[原生隔离](../ext/kavo-native/src/isolation.rs)。

### 合并前复查

- 从实际写文件、发命令或答复审批的位置往回查。谁在最后一步核对目标和权限？哪条断言能发现误操作？例如，旧审批按钮消失后，还要用[替身](subsystems/APPROVALS.md#验证)确认旧点击没有发出答复。
- 看完整差异，尤其是删掉的测试、放宽的断言、新增的替身和 CI 权限。改授权或恢复时，重点核对关键代码，可请未参与实现的人[按原需求复测](https://resources.anthropic.com/hubfs/The%20AI-native%20SDLC%20playbook.pdf?hsLang=en#page=31)。独立开发时可另开只读会话找反例，自己核实结果。无法确认权限或数据安全时先停用受影响的功能。
- AI 评审用只读权限。外部网页、工单和工具输出不能扩大授权。不可信代码在隔离环境运行，隔开个人凭据、生产数据和发布权限。见[审批复查实例](archive/AI-SECURITY-REVIEW.md#一次改动如何经过五道检查)。

面向 `main` 的 PR 和合并后的提交都会在 macOS 上运行 [GitHub Actions CI](../.github/workflows/ci.yml)。合并前分支须与 `main` 同步，并通过 `bun run check` 必需检查。该检查还会核对三个锁文件没有被改写。若调整任务名，同步更新 `main` 的分支保护规则。

## 前后对比

改前复现，改后同条件复测，再试一个相邻反例。记录入口、前后结果、风险与未验项，注明缺失的基线。

- 界面固定内容、窗口、语言、缩放和主题，按需并排对比脱敏截图。
- 性能固定环境和负载，列指标、单位、次数、前后值与差值。波动大时报范围。用 `bun run perf docs/perf/SESSION-SELECTION.md` 对比[单独保存当前会话后的基线](perf/SESSION-SELECTION.md)，改前数据见 [NSH 0.11.1 基线](archive/perf/NSH-0.11.1.md)。macOS 用 `bun run perf:native` 测发送、滚动和内存，用 `bun run perf:memory` 复测[打包客户端内存](archive/perf/BASELINE-87B2300E4.md#打包客户端内存)。按[客户端评测](perf/EVALUATION.md)区分本地性能、功能正确性与外部等待。

## 当前分工

先按要改的行为找入口。数据如何跨模块传递见[运行时](ARCHITECTURE.md#运行时)。

| 要改的行为 | 入口 | 修改时注意 |
| --- | --- | --- |
| 窗口、焦点、快捷键 | [App](../App.tsx)、[工作区](subsystems/WORKSPACE.md) | [通用控件](../components/ui/index.ts)不依赖业务页面或原生模块。卸载时释放监听和定时器 |
| 项目与草稿 | [正式会话](../components/workspace/daily.ts)、[目录选择](../components/workspace/daily/Folders.tsx)、[项目核对](../ext/kavo-native/src/projects.rs) | 预览只用测试夹具。改名或更换目录后核对[项目归属](subsystems/PROJECTS.md) |
| 发送、模型和消息 | [会话操作](../components/workspace/codex.ts)、[原生入口](../ext/kavo-native/src/lib.rs) | 生效值取自[执行端回执](subsystems/APP-SERVER.md)，不能从界面选项推断 |
| [本机终端](subsystems/WORKSPACE.md#本机终端) | [会话状态](../components/workspace/daily/terminalState.ts)、[LocalTerminal](../ext/kavo-native/src/terminal.rs) | 检查目录被替换、收起和退出时的进程状态 |
| [外观与主题](subsystems/WORKSPACE.md#外观与主题) | [外观面板](../components/workspace/daily/AppearanceSettings.tsx)、[主题运行时](../components/workspace/daily/appearance.ts)、[纯色彩模型](../components/workspace/appearanceTheme.ts)、[字体扫描](../ext/kavo-native/src/fonts.rs) | 标量偏好在 `kavo.device.v1`，自定义主题库在 `kavo.themes.v1`；原生 `Fonts` 只经 `daily.ts` 调用；新增语义 token 同时写 `nsh.json` `theme.cssVars` 与 `appearanceCssVars` |
| 连接、轮次、审批与停止 | [Codex](../ext/kavo-native/src/codex.rs)、[审批记录](../ext/kavo-native/src/codex/approvals.rs)、[工具事件](../ext/kavo-native/src/codex/tools.rs) | 协议字段留在 Rust，按[审批与停止](subsystems/APPROVALS.md)核对请求归属和终态 |

生产界面不直接访问存储。[DailyFlow](../tests/DailyFlow.tsx) 只在隔离库中读取真实写入结果。移动入口时同步检查[导入规则](#依赖检查)，间接转发、动态加载和执行时序仍需人工核对。

## 什么时候拆模块

要不要拆大文件，先看最近几次改动。共用一份状态、经常一起改和一起测的代码留在一起。不按行数批量拆文件，也不为将来可能出现的第二种实现提前拆包。

- 两项功能各自变化，改一项却总要读懂另一项的内部状态。先在文件内分清各自用到的数据和操作，能独立修改和测试时再分文件。
- 两处代码重复判断同一规则，或协议一变就得改多个页面。把判断放到能直接核实结果的模块，页面只用判断结果。
- 测一条规则还得打开窗口或启动真实 CLI。把判断逻辑单独提出来，用固定输入测试，保留原入口的集成测试。

多个大文件都需要拆时，先改最常变或出错代价最高的部分。一次只拆一项功能，保留原入口。调用方只需知道能做什么、会返回什么、失败时怎么办。重跑原用例，再看同类改动能否少改几处或单独验证。若拆后仍总要一起改，还多了跨文件转发，就合回去。

拆分涉及实际执行时，先分清[预览夹具](subsystems/WORKSPACE.md#旧工作区测试夹具)和正式入口。改变窗口或存储职责时复测[关窗](subsystems/WORKSPACE.md#关闭和退出)和[派发中断](ARCHITECTURE.md#存储与恢复)。接新执行端时只提取两端共用的约束，能力差异留在[协议适配器](ARCHITECTURE.md#harness)。

迁移时先用同一组输入比较新旧实现的输出。真实命令只能由一个入口发出。分步切换时记录如何停用新路径、在途请求由谁处理、何时删除旧路径。回退不得重新派发在途操作。

## 接口与兼容

- **进程内接口**　TS 和原生模块随应用一起构建。变更事件要一起核对 Rust 产生处、TS 消费处和两侧测试，说明 ID 的作用域、事件顺序、缺字段和重复事件的处理。新增状态用稳定标识，翻译只用于显示。
- **更换界面框架**　[协议事件](../ext/kavo-native/src/codex/events.rs)使用普通 Rust 类型。[原生入口](../ext/kavo-native/src/lib.rs)负责转换为 NSH 对象。[状态测试](../ext/kavo-native/src/codex/state_tests.rs)用协议值验证轮次、审批、停止和断线，不需要窗口或子进程。
- **外部协议**　按执行端和实测版本记录能力。升级先用本地替身重放新旧样例，再按[发布检查](PRODUCT.md#发布检查)验证真实行为。普通未知字段可忽略，涉及身份、权限或结果的歧义必须阻止相应动作。停止支持时写明最后可用版本和已有会话的处理方式。
- **资源与负载**　新增进程、队列、缓存或订阅要明确创建者、释放时机和超限行为。原生事件队列、帧大小和输出截断见[流量限制](subsystems/APP-SERVER.md#流量限制)。扩大并发或输出量前，用慢消费者和长输出测峰值内存、停止延迟、退出后存活进程，确认审批与终态不丢失。

## 历史数据的寿命

应用标识见 [nsh.json](../nsh.json)，库位置、保存范围和备份步骤见[本地记录](../README.md#本地记录)。更改标识或库位置前，验证旧库仍能找到。用户决定记录保留多久。

1. **可识别**　库和导出格式分别标版本。记录字段含义、单位、时区、排序、空值与截断语义。每个发布过的格式保留最小合成样本和预期结果，覆盖中文、重名、缺失关联、未知结果和失效审批。
2. **可升级**　已发布的迁移只追加。升级前验证来源版本并做可恢复的一致性副本。在副本上逐版升级，核对完整性、记录数量、父子关系、顺序和终态。测试中途退出、空间不足、重复打开和更高版本的库。失败保留原件，禁止自动清库或降级写入。
3. **可回退**　旧程序只打开兼容的库。升级后已有新写入时保留新库，先导出差异或前向修复，禁止用旧备份直接覆盖。恢复旧副本后，无法核实的外部执行一律按未知处理，历史授权永不生效。
4. **可带走**　提供带格式说明的 UTF-8 结构化导出，离线核对可见内容、关联和顺序。禁止携带凭据、活动令牌或原始协议流。导出不能触发执行。移除旧读取路径前，先用旧样本证明有可用的转换路径，并随版本归档转换工具和说明。

## 依赖检查

首次在新副本里运行 `nsh check` 生成 [tsconfig.json](../tsconfig.json) 依赖的 `.nsh/tsconfig.json`。缺少它时，单跑 `bun run lint` 可能漏掉循环依赖。`bun run check` 已按此顺序执行。

改[导入规则](../.oxlintrc.json)、模块入口或 Oxlint 版本时，在临时副本逐项试错。让通用控件依赖工作区，或让页面直接导入受限的原生接口，应报 `no-restricted-imports`。两个模块互相调用应报 `import/no-cycle`。只报未使用变量或找不到模块不算通过。移除反例后重跑 `bun run lint`。

## 记录标准

- **测试**　优先补现有用例。既检查预期结果，也检查哪些操作没有发生。只有顺序会影响正确性时才核对先后。纯重构且覆盖充分时重跑即可。
- **注释**　默认不写。先用命名、类型和函数结构说清代码做什么。遇到特殊的执行顺序、协议例外或兼容要求，只有从代码看不出原因时，才解释为什么这样做、改了会出什么问题。限制消失就删。
- **文档**　直接写遇到什么情况、该怎么做、为什么。用链接指向源码和测试，不复述实现和断言。每条规则只写一处，核对链接、锚点、源码符号和用例名。文件名大写，扩展名 `.md`。手测写操作与预期，实测结果留在交付记录。
- **重复问题**　同一根因第 3 次独立出现时，在本节记一行现象、原因和预防办法，有回归测试就链接。复发只更新原行。重复反馈、复现和测试不另计，次数不明先不记。

职责、路径、状态、兼容性或失败行为变化时，更新对应的[模块说明](../AGENTS.md)。纯重构只修失效引用。

[README](../README.md) 写试用步骤，[产品页](PRODUCT.md) 写支持范围与验收条件，[架构页](ARCHITECTURE.md) 写模块间怎样传数据、按什么顺序调用。影响后续版本的取舍记在[架构决策](ARCHITECTURE.md#架构决策)，普通修复留在测试和 Git 历史。

## 依赖与发布

新增依赖先说明现有工具缺什么、引入成本和退出办法。升级时核对来源、许可和锁文件，区分 Bun、NSH、Rust 和用户安装的 CLI。随包资源同步更新[来源与许可](../assets/NOTICE.md)并运行[资源校验](../tests/check-assets.sh)。

按需跑 `bun audit`（向注册表发送包清单）、在 `ext/kavo-native` 跑 `cargo audit`（需另装），或用 Gitleaks 脱敏检查凭据。审计与真实发布验收均需单独执行。

## 发布与交接

项目的维护目标是 100 年。每次发布都要验证接手人能否重建应用、核对一次操作的结果、读出旧记录、停用或回退变更。

| 时机 | 负责人要留下的证据 |
| --- | --- |
| 每次改动 | 按[前后对比](#前后对比)记录结果。跨模块时说明谁决定状态、失败后哪些操作可能已经执行、如何停用或回退 |
| 每次发布 | 发布者从指定提交[干净重建](#干净重建)，随版本保存源码快照、提交号、平台与工具版本、锁文件、产物校验值、资源来源、支持范围、迁移和回退步骤。记录各项验收结果和已知限制 |
| 每年至少一次，或更换维护者、关键依赖停止维护时 | 接手人从归档副本独立重建，断开真实 CLI 跑替身。已有持久化时再读最老受支持样本、升级并恢复备份。核对源码与构建所需依赖仍可取得，缺失项写明替代方案和复验时间 |
| 停止发布或上游消失时 | 维护者保留最后可验证的源码、可合法留存的构建依赖、格式说明、离线读取或转换办法及校验值。说明哪些功能停止工作，关闭无法核实的执行路径 |

锁文件只记录依赖选择。对构建所需的工具链、包和 NSH 运行时，在许可范围内保留可校验副本，无法留存时记录获取方式和替代方案。发布资料另存到独立位置，交接时校验并在介质或格式淘汰前转存。验证材料只用合成数据和脱敏结论。

[小范围发布](https://sre.google/workbook/canarying-releases/)前选定一项能复测的指标和回退条件，发布后用同一任务比较新旧版本。重建失败、意外扩大权限或数据不可恢复时，暂停受影响版本的发布，修复后重跑失败场景。

## 干净重建

用新检出的发布提交，不带 `.nsh/`、`node_modules/` 或任何 `target/`。按该版本的 [README](../README.md) 准备工具，记录操作系统、架构和以下结果。首次运行可能下载依赖和 NSH 使用的类型检查器。自动检查无需登录真实 CLI。

```sh
git rev-parse HEAD
bun --version
nsh --version
rustc -vV
cargo --version
bun install --frozen-lockfile
cargo tree --locked --manifest-path ext/kavo-native/Cargo.toml --depth 1
bun run check
git diff --exit-code HEAD -- bun.lock nsh.lock ext/kavo-native/Cargo.lock
```

逐步检查退出码。缺少 `check` 脚本的旧版依次跑 `nsh check`、`bun run lint`、`cargo clippy --locked --manifest-path ext/kavo-native/Cargo.toml --all-targets -- -D warnings`、`nsh test`。核对工作区、控件和 Rust 协议测试均实际执行，锁文件无变化。界面导航用固定目录树，原生列目录和路径替换测试使用临时目录。本地替身从副本的 `tests` 和 `ext` 目录启动。按平台核对实际执行数，单列仅 Unix 编译的管道测试。发布还要核对安装包和[原生窗口](PRODUCT.md#发布检查)。

### 从独立归档恢复

1. 核对归档来源和外存的 SHA-256。在空目录解包，检查含三个锁文件、测试替身、资源及许可，脚本执行位未丢失。禁止带入原副本的构建产物、依赖目录、会话或凭据。
2. 用 `shasum -a 256 bun.lock nsh.lock ext/kavo-native/Cargo.lock` 记录初值。在解包目录按上节安装和检查。没有 Git 元数据时，用 `shasum -a 256 -c` 核对记录的锁文件摘要，单独保存提交号与未提交差异的快照说明。
3. 记录归档摘要、环境、用到的缓存与网络、各套件实跑数和未验项。恢复失败时保留上一个已验证的归档。回退前完全退出并备份 Kavo 数据目录，在副本验证库版本和历史恢复，不能用旧版覆盖新库，已发出的任务按[未知结果](subsystems/APP-SERVER.md#结果未知)处理。
