# 项目与会话

[Sidebar](../../components/workspace/Sidebar.tsx) 的 `FolderPicker` 经 `Projects.folders` 调用 [`resolve`](../../ext/kavo-native/src/projects.rs) 校验并规范化目录。[preview.ts](../../components/workspace/preview.ts) 的 `addProject` 按路径复用项目。同名不同路径加序号，隐藏项目也参与匹配。会话、筛选和定时任务引用稳定的项目键。改名只改显示名。「全部」与「无项目」有独立的值，同名文件夹在选项中附带路径。

- 示例项目首次加载真实模型或发送前须明确确认路径。确认只记录本次运行中的选择，不会自动执行。主动添加的目录已由 Rust 校验，启动 CLI 前还会核对[会话目录](APP-SERVER.md#连接与轮次)。
- 新对话、侧栏筛选和[草稿项目选择](../../components/workspace/Pickers.tsx)都可按名称或路径搜索，项目改名后仍能用原路径找到。只有侧栏筛选列出已隐藏项目。重复选择同一项目保留分支和检出方式。
- 选择目录时，Enter 打开目录，Cmd/Ctrl + Enter 添加底部显示的目录。搜索框为空时添加当前目录，输入前缀时添加匹配的选中项。打开失败保留输入和上一个有效目录。`notFound` 表示路径不存在或不是目录，`unavailable` 表示其他访问失败。界面只按 `errorKind` 选提示。

## 草稿与可见性

- `session` 保存草稿、消息和执行状态，首次发送才加入 `sessions`。后退并打开其他会话时，`pushHistory` 将离开前进历史的非空草稿放入侧栏「草稿」，包括仅有附件的草稿。它们随项目隐藏，不参加批量操作，退出时不保存。
- 预览队列独立保存文字、路径和图片。手动恢复和自动继续都通过 `resumeQueue` 校验预览模型后发送原条目。模型已停用时保留队列，保留输入区的新草稿。输入区有内容时禁止用排队消息覆盖。真实会话只支持文本。
- `hideProject` 打开确认框时和确认时都拦截运行中或待审批的会话。隐藏时保留导航历史，`showProject` 可在退出前恢复。
- [Pages](../../components/workspace/Pages.tsx) 从 `visibleSessions` 筛选，批量操作只处理当前结果中的选中项。

## 验证

运行 `nsh test App.test.tsx --filter "hidden"`，按场景替换[过滤词](../../App.test.tsx)。

| 场景 | 过滤词 |
| --- | --- |
| 保留字、同名目录和示例路径 | `project identity` |
| 恢复队列、后退后新建其他会话 | `preview sends`、`queue resume`、`drafts remain` |
| 项目搜索、选目录、回退后草稿归属 | `pickers:`、`folder picker`、`drafts with their chats` |
| 重新添加、批量操作、待审批时隐藏 | `hidden`、`background approval` |
| 搜索后删除、归档与恢复 | `search clears bulk selection`、`archive and restore` |
