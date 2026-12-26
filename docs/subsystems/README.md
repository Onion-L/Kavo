# 当前支持范围

排查聊天先看 [`live()`](../../components/workspace/preview.ts)。只有 `codexModel` 走真实 CLI，预置聊天也会显示 Codex 图标。

| 实现与测试 | 边界 |
| --- | --- |
| [项目、草稿与搜索](PROJECTS.md) | 可选本地目录，恢复隐藏项目。会话和设置只在内存中 |
| [布局、控件与快捷键](WORKSPACE.md) | 定时任务、分支、文件面板、终端和 Usage 为预览 |
| [发送、模型与工具](APP-SERVER.md) | Codex 只接收文本。Kimi Code 为预览，ACP 尚未接入 |
| [审批与停止](APPROVALS.md) | 支持当前 Codex 轮次。关最后一个窗口后的行为与退出提示待原生实测 |

[两天试用目标](../DAILY.md)优先验证 Codex，Gemini 审查单列。上表是当前实现。[完整发布检查](../PRODUCT.md#发布检查)仍缺 AC-05 双端并发、AC-08 重启续聊和 AC-09 崩溃恢复。

[目标架构](../ARCHITECTURE.md) · [决策理由](../ADR.md) · [开发与验证](../DEVELOPMENT.md)
