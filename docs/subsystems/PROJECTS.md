# 项目与会话

[Sidebar](../../components/workspace/Sidebar.tsx) 的 `FolderPicker` 经 `Projects.folders` 调用 [`directory`](../../ext/kavo-native/src/projects.rs) 校验并规范化目录。[preview.ts](../../components/workspace/preview.ts) 的 `addProject` 按路径复用项目。同名不同路径加序号，隐藏项目也参与匹配。

## 草稿与可见性

- `session` 保存草稿、消息和执行状态。`newChat` 创建的会话只在导航历史 `history` 中，首次发送才加入 `sessions`。
- `hideProject` 打开确认框时和确认时都拦截运行中或待审批的会话。隐藏时保留导航历史，`showProject` 可在退出前恢复。
- [Pages](../../components/workspace/Pages.tsx) 从 `visibleSessions` 筛选，批量操作只处理当前结果中的选中项。

## 验证

运行 `nsh test App.test.tsx --filter "hidden"`，按场景替换[过滤词](../../App.test.tsx)。

| 场景 | 过滤词 |
| --- | --- |
| 选目录、回退后草稿归属 | `folder picker`、`drafts with their chats` |
| 重新添加、批量操作、待审批时隐藏 | `hidden`、`background approval` |
| 搜索后删除、归档与恢复 | `search clears bulk selection`、`archive and restore` |
