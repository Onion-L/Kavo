# Kavo · NSH + Rust

改代码先看工作区差异，选一页核对源码和测试。跨模块、换依赖或改数据格式时先查[长期维护规则](docs/MAINTENANCE.md)。

[项目与草稿](docs/subsystems/PROJECTS.md) · [界面、快捷键与 Usage](docs/subsystems/WORKSPACE.md) · [Codex 发送、模型与工具](docs/subsystems/APP-SERVER.md) · [审批与停止](docs/subsystems/APPROVALS.md)

- 改前留基线，改后按页验证。涉及跨层、授权、写文件、启动 CLI 或恢复时跑 `bun run check`。
- 审批只回原请求。结果未知时禁止自动重发、代批或换线程。
- 行为变化同步补[测试和文档](docs/DEVELOPMENT.md#记录标准)。密钥、私人会话和原始日志不进文档。

[设计](DESIGN.md) · [支持范围](docs/subsystems/README.md)。默认跳过路线图、`docs/research/`、`.workflow/` 和构建产物。
