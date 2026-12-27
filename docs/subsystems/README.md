# 当前支持范围

[正式入口](../../App.tsx) 支持本机 Codex、OpenCode 1.19.6 和 Claude Code 2.1.358 试用。[旧工作区](../../tests/WorkspacePreview.tsx) 与其示例数据留作回归测试。

| 入口 | 可用行为与限制 |
| --- | --- |
| [项目与会话](PROJECTS.md) | 选择本地目录，按路径或标题搜索，保存草稿和历史，归档、恢复或删除会话，移除项目。目录被替换时禁止继续旧会话 |
| [布局与快捷键](WORKSPACE.md) | 对话、侧栏和右侧项目文件与 Git 审查，支持 `@` 文件引用、图片与文本附件、`/` 指令和 `$` 技能。可在[本机终端](TERMINAL.md)运行命令。无群聊、远程连接或无限画布 |
| [模型与工具](APP-SERVER.md) | 三端可在同一会话内交接，各端独立缓存模型。项目引用只传相对路径，本机附件会传内容。绑定原 CLI 与原线程 |
| [审批与停止](APPROVALS.md) | Claude Code 支持只读、逐次确认。其他端按会话选择只读、逐次确认、自动编辑或完全访问。审批只回原请求。结果未知时保留记录并暂停发送，重开不恢复旧按钮 |
| [本地存储](../MAINTENANCE.md#历史数据的寿命) | 本机 SQLite，支持离线浏览。备份和清理见[试用说明](../../README.md#本地记录) |

[Codex 试用记录](../DAILY-RESULTS.md)、[OpenCode 实测记录](../OPENCODE-RESULTS.md)、[双向交接实测](../HANDOFF-RESULTS.md)和 [Claude Code 实测记录](../CLAUDE-RESULTS.md)列出证据和空缺。临时委托与其他 Harness 尚未开放。[完整发布检查](../PRODUCT.md#发布检查)另含跨端协作等长期目标。

[目标架构](../ARCHITECTURE.md) · [决策理由](../ADR.md) · [开发与验证](../DEVELOPMENT.md)
