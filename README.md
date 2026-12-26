# Kavo

Kavo 按项目管理桌面会话，支持用本地 Codex CLI 发送文本。其他执行端仅供[预览](docs/subsystems/README.md)。

## 本地试用

准备 Bun、Rust、Native Shell 0.8.1 和已登录的 Codex CLI（开发验证版本 0.180.0）。

```sh
bun install --frozen-lockfile
codex login status
nsh run
```

1. 在侧栏选「筛选项目 → 新建项目」，进入目标目录，按 ⌘Enter 添加。已有项目按 ⌘N 新建会话。
2. 选择 Codex，核对目录和输入区的 **Codex CLI** 标识。「预览 · 不执行」只会模拟回复。
3. 保持「只读」，发送「只回复 OK」。真实请求消耗 CLI 账号额度。用「加载 Codex 模型」切换模型，下一轮连接确认后生效。

使用示例项目时，首次加载模型或发送前需确认本机目录。断线后若提示「结果未知」，先核对原线程与项目文件，再点「核对上一轮」。确认不会自动发送消息。

找不到 CLI 时，在「设置 → 提供商 → Codex」填可执行文件绝对路径，不带参数，再新建会话。「上次连接成功」只代表历史状态。

## 权限与退出

两种模式都请求禁用网络的只读沙箱，Codex 自身仍连接模型服务。「只读」禁止提权。「确认更改」下，受信任的读取可直接执行，获批命令可能在沙箱外运行。用方向键或数字键选中，再按 Enter 提交。

同目录会话共享文件。关掉浮层后按 Esc 停止当前轮次，已执行的操作不会回滚。**退出前保存重要内容，重启后暂时无法续聊。**

⌘B 切换侧栏 · ⌘, 打开设置 · ⌘J 切换终端预览 · ⌘⌥B 切换右栏

[开发与测试](docs/DEVELOPMENT.md) · [长期维护](docs/MAINTENANCE.md) · [Agent 入口](AGENTS.md) · [验收](docs/PRODUCT.md) · [设计](DESIGN.md) · [架构](docs/ARCHITECTURE.md) · [决策](docs/ADR.md) · [路线图](docs/PRODUCT-ROADMAP.md) · [专题研究](docs/research/)
