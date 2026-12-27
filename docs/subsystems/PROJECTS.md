# 项目与会话

## 正式路径

[createDaily](../../components/workspace/daily.ts) 管理本地项目和独立对话。[Projects.inspect](../../ext/kavo-native/src/projects.rs) 确认规范绝对路径与设备号、inode。相同路径和身份复用原项目。相同显示名可按路径区分。目录被替换时，旧草稿和旧会话不能绑定到新目录。

独立对话通过 `Projects.standalone` 在 Kavo 数据目录的 `Workspaces` 下独占一个新建的空文件夹。每次都创建新的会话和绑定，默认只读。项目选择器仅列用户添加的目录。快照仍然按原有项目结构保存工作目录，`solo:` 前缀分别标识独立对话的项目 ID 和需要额外核对的目录身份。文件与对话一起留在本机，重启沿用原目录，丢失时不会自动补建。

[选择项目文件夹](../../components/workspace/daily/Folders.tsx)时，上方显示当前目录，底部预览实际要添加的路径。搜索框为空时，回车进入高亮的文件夹，⌘↩ 添加当前目录。主目录和根目录只能浏览。主目录下点击、搜索或粘贴同一目录时，`~/` 后多余的斜杠不会改变目标。筛选、空列表和长路径下确认按钮的位置保持不变，见[目录选择测试](../../DailyUI.test.tsx)。

分配和后续验证时检查上级目录的 `.git`。允许会话在自己的目录里新建仓库。遇到上级仓库、符号链接重定向或目录身份变化时阻止派发。此时仍可打开普通项目。独立目录与线程避免沿用上一轮项目和对话内容，Codex 的用户级配置、指令及系统访问权限仍然适用。目录与恢复校验见 [Rust 测试](../../ext/kavo-native/src/projects.rs) 与 [Daily 测试](../../Daily.test.tsx)。

[引用](../../components/workspace/daily/References.tsx) 由手输 `@` 或附件打开，支持进目录、筛选、键盘选择和删除。根目录首次输入筛选词时才调用 `Projects.references`。每次打开至多扫描 512 个子目录、8192 项，跳过隐藏项、符号链接和常见依赖或构建目录。子目录匹配取前 80 个，显示父路径。未命中时仍可逐级浏览。只传项目相对路径。添加时、发送预检、启动前和写出轮次前复核身份与目标。越界、失效和目录替换保留草稿。文件预览只读最多 128 KiB 的 UTF-8 文本。Git 状态按选定子目录换算相对路径，未跟踪目录展开成文件。普通非 Git 项目可以正常对话。

### 本机附件

[本机附件](../../ext/kavo-native/src/store/attachments.rs)随草稿和轮次保存在同一个 SQLite 事务中。快照只记录文件名、MIME、处理后字节数和 SHA-256，缺少 attachments 表示没有附件。首次导入时建立 attachments 表，按内容去重。移除草稿附件或删除会话时，只删除本地快照中已无引用的内容。已发送的附件仍可能由 CLI、模型服务或备份保留。浏览时按需校验内容，不从原路径重新读取。见 [attachment_ 测试](../../ext/kavo-native/src/store/tests.rs)。

NSH 不会缩小粘贴的图片。为限制内存和协议帧大小，原生模块采用 crates.io 的 image 0.25.10，仅启用 PNG、JPEG、WebP。压缩图片、移除元数据后再入库。base64 0.23 与 sha2 0.11 已在依赖树中，用于请求编码和内容校验。三者均可按 MIT 或 Apache-2.0 使用。停用新导入时可移除转码入口，保留现有标准格式的读取和校验。

## 保存与重开

[写入队列](../../components/workspace/history.ts) 串行保存工作区、草稿版本与会话。编辑后合并 120 ms 内的变化。仅切换已有会话时立即保存当前会话 ID 和工作区版本。若有待保存的草稿、其他改动或上次写入失败，切换时立即保存完整快照。新建会话和完全退出也保存完整快照。重启时按[最近一次成功提交](../ARCHITECTURE.md#当前会话与快照)恢复，见[草稿与切换测试](../../Recovery.test.tsx)。

每轮先保存待发送记录和消费的草稿版本，已确认未派发时恢复输入及引用。若已有新稿，保留它，先前内容可以在记录中查看。出现未保存提示时先检查权限、空间与是否有其他实例正在写同一库，切勿删库重试。

[SQLite 存储](../../ext/kavo-native/src/store.rs) 在单独的回执表中记录线程绑定与可能派发状态。终态与完整回复一起写入，并在同一事务清除此轮回执。恢复时先读取本地数据，未完成轮次按回执处理，旧审批永远不恢复。详见[故障复测](../DAILY-RESULTS.md)。

## 旧工作区测试夹具

以下示例仅适用于 [WorkspacePreview](../../tests/WorkspacePreview.tsx) 和旧组件回归。


[Sidebar](../../components/workspace/Sidebar.tsx) 的 `FolderPicker` 经 `Projects.folders` 调用 [`resolve`](../../ext/kavo-native/src/projects.rs) 校验并规范化目录。[preview.ts](../../components/workspace/preview.ts) 的 `addProject` 按路径复用项目。同名不同路径加序号，隐藏项目也参与匹配。会话、筛选和定时任务引用稳定的项目键。改名只改显示名。「全部」与「无项目」有独立的值，同名文件夹在选项中附带路径。

- 示例项目首次加载真实模型或发送前须明确确认路径。确认只记录本次运行中的选择，不会自动执行。主动添加的目录已由 Rust 校验，启动 CLI 前还会核对[会话目录](APP-SERVER.md#连接与轮次)。
- 新对话、侧栏筛选和[草稿项目选择](../../components/workspace/Pickers.tsx)都可按名称或路径搜索，项目改名后仍能用原路径找到。只有侧栏筛选列出已隐藏项目。重复选择同一项目保留分支和检出方式。
- 选择目录时，Enter 打开目录，Cmd/Ctrl + Enter 添加底部显示的目录。搜索框为空时添加当前目录，输入前缀时添加匹配的选中项。打开失败保留输入和上一个有效目录。`notFound` 表示路径不存在或不是目录，`unavailable` 表示其他访问失败。界面只按 `errorKind` 选提示。

## 草稿与可见性

- `session` 保存草稿、消息和执行状态，首次发送才加入 `sessions`。后退并打开其他会话时，`pushHistory` 将离开前进历史的非空草稿放入侧栏「草稿」，包括仅有附件的草稿。它们随项目隐藏，不参加批量操作，退出时不保存。
- 预览队列独立保存文字、路径和图片。手动恢复和自动继续都通过 `resumeQueue` 校验预览模型后发送原条目。模型已停用时保留队列，保留输入区的新草稿。输入区有内容时禁止用排队消息覆盖。正式工作区的本机附件不使用预览队列。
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

## 会话可见性与删除

[快照](../../ext/kavo-native/src/store/records.rs)的会话 `archived` 和项目 `removed` 缺省为 false。不可见会话保留原绑定，不进入快速切换索引。普通保存不能丢弃旧会话。仅删除操作在本次写入携带单个 `deleteSession`，与快照和索引一并提交，指令本身不落库。未完成和待核对的记录不能删除或隐藏。处理附件或运行终端时也需等待导入完成或先结束终端。见[事务测试](../../ext/kavo-native/src/store/tests.rs)的 `lifecycle_`。

[新建项目会话](../../components/workspace/daily.ts)优先复用同一项目当前打开的空白页，再查找其他未归档的空白页。复用时须匹配新会话的默认提供商，已选模型的 OpenCode 空白页还须匹配该项目最近选择的模型和推理强度。仅默认标题、只读且没有草稿、引用、附件、技能、交接、消息、轮次、线程绑定或终端记录的空闲会话可复用。导入、执行、待审批、待核对时不复用。普通侧栏和搜索按项目只显示一条空白会话。旧记录留在原库，筛选「空白会话」可逐条查看和处理。验证见 [DailyUI](../../DailyUI.test.tsx) 的 `daily: new session` 和 [Recovery](../../Recovery.test.tsx) 的 `daily lifecycle`。

项目会话可从标题菜单选择「移除当前项目」，无需悬停。右键会话、点行尾「…」或使用顶部会话标题菜单可归档或删除。操作其他会话时保留当前草稿和选择。侧栏筛选「已归档」后点一条可恢复，也可从行尾菜单永久删除。归档会话不参加普通搜索。在项目行点「… → 移除项目」仅从列表隐藏该项目，重新添加同一路径且目录身份一致时找回历史。删除会话会永久移除当前 Kavo 库内的记录，保留项目文件、独立工作目录、CLI 线程及旧备份。隐藏和删除前要求确认。写入失败时保留原会话、筛选和列表，可在原处重试。用 [DailyUI](../../DailyUI.test.tsx) 和 [Recovery](../../Recovery.test.tsx) 的 `daily lifecycle` 复验。

[Git 变更](../../ext/kavo-native/src/projects/diff.rs)按选中的子项目和原目录身份重新核对路径。暂存比较 HEAD 与索引，未暂存比较索引与工作目录，冲突取 ours 与工作目录，未跟踪文件与空文件比较。禁用外部 diff 和 textconv。列表或单次补丁最多 4 MiB，超限报错，不展示截断的补丁。见 `diff_review_separates_index_worktree_and_new_files_in_a_subproject`。

若冲突中本方没有文件（DU、UA、DD），把仍存在的工作区文件与空文件比较。Git 只有冲突标记时说明仍未解决，禁用复制补丁。合并测试 `merge_review_handles_missing_ours_and_preserves_the_unmerged_index` 核对审查前后的索引和冲突文件内容。

Git 判定为二进制时只显示补丁说明，非 UTF-8 补丁提示改用外部编辑器。完整上下文超限后可按「仅查看变更附近」，重新请求每处修改前后各三行。若局部补丁也超限则继续显示错误。见 `binary_reviews_do_not_emit_file_contents`、`oversized_patches_are_rejected_without_losing_compact_review` 和 [DiffReview.test.tsx](../../DiffReview.test.tsx)。

## 本地指令

[本地 Markdown 目录](../../ext/kavo-native/src/projects/prompts.rs)在输入补全或恢复含技能引用的草稿时加载。项目和个人目录都查 `.agents/skills/<名称>/SKILL.md`，并按当前执行端补充下列路径。指令模板为目录下一层的 `.md` 文件。

| 执行端 | 技能 | 指令 |
| --- | --- | --- |
| Codex | `.codex/skills` | `.codex/prompts` |
| Claude Code | `.claude/skills` | `.claude/commands` |
| OpenCode | 项目 `.opencode/skills`，个人 `~/.config/opencode/skills` | 项目 `.opencode/commands`，个人 `~/.config/opencode/commands` |

每目录检查至多 512 项，合计至多 256 条。读取前 4 KiB 的单行 name、description，略过符号链接。选中技能只插入 [名称引用](WORKSPACE.md#技能和斜杠指令)。选中普通指令模板后复核项目和来源，读取 64 KiB 以内的 UTF-8 正文，移除开头的 Markdown 元数据。不会执行模板内的 shell 表达式。见 `prompt_catalog_is_scoped_and_never_executes_template_contents`。
