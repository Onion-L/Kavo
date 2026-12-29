# Kavo 项目维护规则

当前实现以工作区源码、配置和可执行测试为准。发现冲突时，分别说明预期、实际行为和证据，先核实再改。

**禁止在代码中写注释。** 用命名、类型和结构说明意图，用测试保留反例。禁止用文档字符串、空注解或关闭检查绕过规则。解释器声明、编译指令和授权声明按各自用途保留。

## 开工前

先看工作区差异，保护已有改动。从实际入口核对调用方、执行处和测试。跨模块、换依赖或改数据格式前先查[开发与维护](docs/DEVELOPMENT.md#当前分工)。

- [项目与会话](docs/subsystems/PROJECTS.md) · [工作区交互](docs/subsystems/WORKSPACE.md) · [本机终端](docs/subsystems/WORKSPACE.md#本机终端)
- [执行与交接](docs/subsystems/APP-SERVER.md) · [审批与停止](docs/subsystems/APPROVALS.md)
- [产品验收](docs/PRODUCT.md) · [设计](DESIGN.md) · [架构约束](docs/ARCHITECTURE.md)

默认跳过归档、研究、历史实验、工作流临时目录和构建产物。历史证据保留原貌，不能据此判断当前能力。

## 交付前

- 行为变化补测试。[修复缺陷](docs/DEVELOPMENT.md#修复缺陷)先复现，用同一检查验证改前失败、改后通过。
- 涉及跨层、授权、写文件、启动外部程序或恢复时运行 `bun run check`，其余按改动范围验证。
- 涉及性能或内存时遵守[评测规则](docs/perf/EVALUATION.md)。
- 需求、取舍或规则变化时更新归属文档。交付时说明验证结果、未验项和风险。
