# 项目与会话

[目录和引用](#正式路径) · [保存与重开](#保存与重开) · [归档和删除](#会话可见性与删除) · [Git 补丁](#git-补丁来源) · [指令](#本地指令)

## 正式路径

[正式会话](../../components/workspace/daily.ts)使用[原生模块](../../ext/kavo-native/src/projects.rs)核对过的规范路径和目录身份。

同名目录靠路径区分，同一路径也可能指向新目录。历史记录必须保留原身份。目录被替换时先找回原件，不能让旧草稿或线程自动接手新目录。

独立对话在 Kavo 的 `Workspaces` 下各用一个空目录。重启沿用原目录，丢失后不补建。可以在独立目录中新建仓库。若上级目录已有 Git 仓库、路径被符号链接重定向或目录身份变化，发送会被拦截。独立目录仍会使用 CLI 的用户级配置。

[选择目录](../../components/workspace/daily/Folders.tsx)时，以底部预览的路径为准。主目录和根目录只可浏览。`@` [文件候选](../../components/workspace/daily/References.tsx)会跳过隐藏项、符号链接和常见依赖或构建目录。搜索有数量上限，找不到时可逐级浏览。项目引用只传相对路径，越界或失效时保留草稿。

### 本机附件

[本机附件](../../ext/kavo-native/src/store/attachments.rs)随草稿或消息保存在本地库，预览按保存的内容读取。图片经转码并去除元数据后入库。删除会话只清理已无本地引用的内容，不会删除 CLI、模型服务或备份中的副本。

停用图片导入时仍需保留已有附件的读取和校验。见[支持格式和大小](WORKSPACE.md#输入与附件)、[派发限制](APP-SERVER.md#本机附件派发)和[存储测试](../../ext/kavo-native/src/store/tests.rs)。

## 保存与重开

切换会话时，[写入队列](../../components/workspace/history.ts)可能只保存当前会话 ID。重启后选错会话时，先查[合并后的状态](../ARCHITECTURE.md#当前会话与快照)。

出现「未保存」时保留窗口，检查磁盘空间、目录权限和其他写入实例。不要删库。派发失败后若已有新稿，先前输入可从记录中核对。见[故障恢复](../ARCHITECTURE.md#存储与恢复)。

## 从这里编辑

点用户消息下的铅笔，确认后从本地会话移除所选轮次及后面的记录，把原文、文件引用、划词引用、技能和附件放回输入框。此操作会替换现有草稿。运行中、待审批、交接中或结果待核对时不能回退。取消或写库失败后会话和草稿保持原样。

- **回退并保留更改**　保留工作区文件。再次发送时新建执行端线程，附上之前同一执行端已完成对话的有限摘录。原 CLI 历史和备份不受影响。
- **同时回退文件**　还会恢复到发送这条消息之前的文件内容和权限，撤销你自己的修改，并删除后来新增的未忽略文件。请先停止本机终端和外部写入，备份需保留的更改。不会回退 Git 提交、暂存区、已忽略的未跟踪文件或外部命令的其他影响。

在有提交和本地分支的 Git 根目录发送时，Kavo 尝试把已跟踪文件和未忽略的未跟踪文件保存至本地数据库，按内容去重。恢复点可能含敏感文件。单次最多 20,000 个普通文件、合计 128 MiB。旧记录、非 Git 目录、子模块、符号链接、索引冲突或无法完整读取时，仍可只回退对话。目录身份、分支、HEAD 或索引不符时禁止恢复。另一会话在重叠目录启动可写任务会使先前的恢复点失效。

[恢复实现](../../ext/kavo-native/src/store/records/checkpoints.rs)先核对整组路径，再逐项替换。写入出错时尝试用同目录临时副本还原。文件系统与 SQLite 无法共同保证断电原子性。异常退出后如有 `.kavo-rewind-*` 残留，请保留副本并核对实际文件。见[隔离仓库测试](../../ext/kavo-native/src/store/tests.rs)。

## 会话可见性与删除

归档可从「已归档」恢复。移除项目只隐藏列表项，重新添加同一目录能找回历史。永久删除只影响当前 Kavo 库，项目文件、独立工作目录、原 CLI 线程和旧备份仍在。

无法隐藏或删除时，先检查未决任务、附件导入和[隐藏的终端](WORKSPACE.md#本机终端)。写入失败时可以原处重试。

普通列表每个项目只显示一条空白会话，可用「空白会话」筛选查看全部。新建时只复用[符合当前默认配置的空白页](../../components/workspace/daily.ts)。看起来没有消息的页面也可能已有绑定、草稿、技能或终端记录。

## Git 补丁来源

[补丁](../../ext/kavo-native/src/projects/diff.rs)的比较对象随状态变化。暂存看 HEAD 与索引，未暂存看索引与工作目录，冲突看本方与工作目录。未跟踪或本方缺失时以空文件为参照。禁用外部 diff 和 textconv，避免审查时执行项目配置的程序。

二进制文件不显示正文。非 UTF-8 文件请用外部编辑器。完整上下文超过 4 MiB 时可选「仅查看变更附近」。局部补丁仍超限时停止显示，避免把截断内容误当完整差异。

## 本地指令

[本地 Markdown 目录](../../ext/kavo-native/src/projects/prompts.rs)在输入补全或恢复含技能引用的草稿时加载。项目和个人目录都查 `.agents/skills/<名称>/SKILL.md`，并按当前执行端补充下列路径。指令模板为目录下一层的 `.md` 文件。

| 执行端 | 技能 | 指令 |
| --- | --- | --- |
| Codex | `.codex/skills` | `.codex/prompts` |
| Claude Code | `.claude/skills` | `.claude/commands` |
| OpenCode | 项目 `.opencode/skills`，个人 `~/.config/opencode/skills` | 项目 `.opencode/commands`，个人 `~/.config/opencode/commands` |

技能和模板须来自可信目录，符号链接会被跳过。普通模板按文本展开，模板中的 shell 表达式不会执行。两者的发送方式见[技能和指令](WORKSPACE.md#技能和斜杠指令)。

## 验证

- 项目操作与恢复见 [DailyUI](../../DailyUI.test.tsx) 和 [Recovery](../../Recovery.test.tsx)，用 `sh tests/test.sh Recovery.test.tsx --filter "daily lifecycle"` 选测。
- 数据库与目录校验见[存储测试](../../ext/kavo-native/src/store/tests.rs)和[项目模块](../../ext/kavo-native/src/projects.rs)。Git 与附件见[工作区验证](WORKSPACE.md#验证)。
- [旧预览](WORKSPACE.md#旧工作区测试夹具)的草稿、批量隐藏和队列仅在本次运行生效。用 `sh tests/test.sh App.test.tsx --filter "hidden"` 复测。
