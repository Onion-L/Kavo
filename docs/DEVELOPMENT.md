# 开发与验证

## 验证

面向 `main` 的 PR 和合并后的提交都会在 macOS 上运行 [GitHub Actions CI](../.github/workflows/ci.yml)。合并前分支须与 `main` 同步，并通过 `bun run check` 必需检查。该检查还会核对三个锁文件没有被改写。若调整任务名，同步更新 `main` 的分支保护规则。

仓库根目录按[子系统](subsystems/README.md)选测，核对用例名，零命中算未测。全量用 [`bun run check`](../package.json)，其中 [tests/test.sh](../tests/test.sh) 运行的 `nsh test` 已含 Rust 测试。`check` 首先运行 `cargo tree --locked`，避免 NSH 先改写过期锁。其中的 `sh tests/check-lock.sh` 在临时目录用[过期锁用例](../tests/check-lock.sh)确认启动 NSH 之前已失败且锁文件原样保留。

验证启动次数用 `sh tests/test.sh App.test.tsx --filter Scheduled`。脚本使用临时 HOME、XDG 目录、CLI 配置和 SQLite 库，保留构建工具目录。无界面测试按进程隔离临时库，同一进程内重开窗口可读原库。桌面性能测试使用单独预填的库。[原生测试入口](../ext/kavo-native/src/isolation.rs)跳过系统与应用内的自动查找，只允许本地替身。直接运行 Rust 或无界面测试时，缺少隔离目录就拒绝使用日常库。

全量运行要求 [Codex](../tests/app-server.sh)、[ACP](../tests/acp.py) 和 [Claude Code](../tests/claude.py) 替身各启动至少一次，意外启动为零。ACP 和 Claude Code 替身使用 Python 3 标准库，分别验证握手、配置、流式响应和停止。单跑 `sh tests/check-isolation.sh` 验证默认名和用户目录备用路径被误调时，即使调用方忽略退出码，外层检查仍会失败。用 `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml isolation::` 核对原生拦截和握手。

| 范围 | 自动检查 | 手动验证 |
| --- | --- | --- |
| 界面与键盘 | [正式入口](../DailyUI.test.tsx)、[跨层测试](../Daily.test.tsx)、[旧夹具](../App.test.tsx)、[控件测试](../UiPreview.test.tsx) | `nsh run` 实测输入法、焦点和窗口生命周期 |
| 事件、审批与中断 | [协议测试](../ext/kavo-native/src/codex/tests.rs) 在 Unix 用 `/bin/sh` 模拟服务端。[状态测试](../ext/kavo-native/src/codex/state_tests.rs)和工具解析测试不依赖 shell | [发布检查](PRODUCT.md#发布检查)用可丢弃目录和真实 CLI，可能消耗额度或改动文件 |

## 试用版数据与退出

- [会话恢复](../Recovery.test.tsx) 覆盖未派发、可能派发、恢复失败和离线浏览。[窗口退出](../Quit.test.tsx) 覆盖关窗重开、活动时确认、保存失败和重复退出。
- 跨层验证用 `sh tests/test.sh Daily.test.tsx`。夹具拒绝使用日常库。手工试用可在新临时目录设置 `KAVO_DATA_DIR`。这个变量只隔离 Kavo 数据，真实 CLI 仍可能写入自己的线程历史，获批修改也会落到实际项目。
- [两天试用记录](DAILY-RESULTS.md) 区分原生操作、协议替身和外部核对。版本回退前先读[历史数据约定](MAINTENANCE.md#历史数据的寿命)。

## 依赖检查

首次在新副本里运行 `nsh check` 生成 [tsconfig.json](../tsconfig.json) 依赖的 `.nsh/tsconfig.json`。缺少它时，单跑 `bun run lint` 可能漏掉循环依赖。`bun run check` 已按此顺序执行。

改[模块分工](MAINTENANCE.md#当前分工)、[导入规则](../.oxlintrc.json)或升级 Oxlint 时，在临时副本里跑 `bun run lint`。逐项试下面的反例，确认命中指定规则，撤销样例后再跑一次。只报未使用变量或找不到模块不算通过。

| 在临时副本中添加 | 应命中 |
| --- | --- |
| 在 `App.tsx` 末尾加 `export { CodexSession } from "kavo-native";` | `no-restricted-imports` |
| 分别在 `Sidebar.tsx` 与 `daily.ts` 引入 `CodexSession`、在 `codex.ts` 引入 `Projects` | 三处都报 `no-restricted-imports` |
| 在 `components/ui/index.ts` 加 `export { step } from "../workspace/menu";` | `no-restricted-imports` |
| 新建相邻的 `a.ts` 与 `b.ts`，各导出一个函数，在函数体内调用从对方导入的函数 | `import/no-cycle` |

## 前后对比

改前复现，改后同条件复测，再试一个相邻反例。记录入口、前后结果、风险与未验项，注明缺失的基线。

- 界面固定内容、窗口、语言、缩放和主题，按需并排对比脱敏截图。
- 性能固定环境和负载，列指标、单位、次数、前后值与差值。波动大时报范围。用 `bun run perf docs/perf/SESSION-SELECTION.md` 对比[单独保存当前会话后的基线](perf/SESSION-SELECTION.md)，改前数据见 [NSH 0.11.1 基线](perf/NSH-0.11.1.md)。macOS 用 `bun run perf:native` 测发送、滚动和内存，用 `bun run perf:memory` 复测[打包客户端内存](perf/BASELINE-87B2300E4.md#打包客户端内存)。按[客户端评测](perf/EVALUATION.md)区分本地性能、功能正确性与外部等待。

## 记录标准

- **测试**　优先补现有用例，断言结果与禁止的副作用。只在顺序属于契约时检查顺序。纯重构且覆盖充分时重跑即可。
- **注释**　只解释命名难以表达的时序、协议例外、兼容原因与违反后果。约束消失就删。
- **文档**　文件名大写，扩展名 `.md`。每条规则只写一处，核对链接、锚点、源码符号和用例名。手测写操作与预期，实测结果留在交付记录。

## 随代码更新

职责、路径、状态、兼容性或失败行为变化时，同步更新子系统页，链接源码和测试。重构只修失效引用。

试用步骤改 [README](../README.md)，验收条件改 [PRODUCT](PRODUCT.md)，目标契约改[架构](ARCHITECTURE.md)，模块分工和兼容策略改[长期维护规则](MAINTENANCE.md)，长期取舍追加 [ADR](ADR.md)。普通修复留在测试和 Git 历史，重复根因见[踩坑记录](LESSON.md)。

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

## 依赖与发布

新增依赖先说明现有工具缺什么、引入成本和退出办法。升级时核对来源、许可和锁文件，区分 Bun 工具、NSH 与 `nsh-core`、Rust crate 和用户安装的 CLI。字体、图标等随包资源同步更新[来源与许可](../assets/NOTICE.md)。全量检查含 [资源校验](../tests/check-assets.sh)，校验目录与清单一致、内容未变，并在临时副本验证多余文件和篡改声明会被拒绝。

按需跑 `bun audit`（向注册表发送包清单）、在 `ext/kavo-native` 跑 `cargo audit`（需另装），或用 Gitleaks 脱敏检查凭据。审计与真实发布验收均需单独执行。归档和恢复演练见[发布与交接](MAINTENANCE.md#发布与交接)。
