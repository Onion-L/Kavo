# Kavo · NSH + Rust

改代码先看工作区差异，按任务选一页核对源码和测试。跨模块、换依赖或改数据格式时先查[开发与维护](docs/DEVELOPMENT.md#当前分工)。

[项目与草稿](docs/subsystems/PROJECTS.md) · [界面、阅读、快捷键与用量](docs/subsystems/WORKSPACE.md) · [发送、模型与工具](docs/subsystems/APP-SERVER.md) · [审批与停止](docs/subsystems/APPROVALS.md) · [本机终端](docs/subsystems/WORKSPACE.md#本机终端)

- 改前留[基线](docs/DEVELOPMENT.md#前后对比)，改后按页验证。涉及跨层、授权、写文件、启动 CLI 或恢复时跑 `bun run check`。
- [修 Bug](docs/DEVELOPMENT.md#修复缺陷)先复现，找出最早能可靠拦住同类错误的检查。交付时给出同一检查在修复前失败、修复后通过的证据。
- 审批只回原请求。结果未知时禁止自动重发、代批或换线程。
- 行为变化同步补[测试和文档](docs/DEVELOPMENT.md#记录标准)。密钥、私人会话和原始日志不进文档。

[设计](DESIGN.md) · [支持范围与验收](docs/PRODUCT.md) · [架构](docs/ARCHITECTURE.md)。默认跳过 `docs/archive/`、`docs/research/`、`.workflow/` 和构建产物。
