# 项目与会话

[Sidebar](../../components/workspace/Sidebar.tsx) 的 `FolderPicker` 经 `Projects.folders` 调用 [`directory`](../../ext/kavo-native/src/projects.rs) 校验并规范化目录。[preview.ts](../../components/workspace/preview.ts) 的 `addProject` 按路径复用项目。同名不同路径加序号，隐藏项目也参与匹配。

- 新对话、侧栏筛选和[草稿项目选择](../../components/workspace/Pickers.tsx)都可按名称或路径搜索，项目改名后仍能用原路径找到。只有侧栏筛选列出已隐藏项目。重复选择同一项目保留分支和检出方式。
- 选择目录时，Enter 打开目录，Cmd/Ctrl + Enter 添加底部显示的目录。搜索框为空时添加当前目录，输入前缀时添加匹配的选中项。打开失败保留输入和上一个有效目录。

## 草稿与可见性

- `session` 保存草稿、消息和执行状态。`newChat` 创建的会话只在导航历史 `history` 中，首次发送才加入 `sessions`。
- `hideProject` 打开确认框时和确认时都拦截运行中或待审批的会话。隐藏时保留导航历史，`showProject` 可在退出前恢复。
- [Pages](../../components/workspace/Pages.tsx) 从 `visibleSessions` 筛选，批量操作只处理当前结果中的选中项。

## 验证

运行 `nsh test App.test.tsx --filter "hidden"`，按场景替换[过滤词](../../App.test.tsx)。

| 场景 | 过滤词 |
| --- | --- |
| 项目搜索、选目录、回退后草稿归属 | `pickers:`、`folder picker`、`drafts with their chats` |
| 重新添加、批量操作、待审批时隐藏 | `hidden`、`background approval` |
| 搜索后删除、归档与恢复 | `search clears bulk selection`、`archive and restore` |
