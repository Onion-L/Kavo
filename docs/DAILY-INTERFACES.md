# T01 · 三条线共用的接口

[工作副本计划](DAILY.md) · [类型原件](../components/workspace/contracts.ts) · [恢复顺序](ARCHITECTURE.md#存储与恢复)

**起点**　2026-12-26，HEAD 为 992dff2。工作副本已有 116 个跟踪文件变动，增加 2722 行、删除 815 行，另有 57 个未跟踪项。与上次一样，134 项通过，意外 CLI 启动 0。差异清单、统计、检查结果与快照位置在本机 `.workflow/daily/`。不通过重置工作区还原。

## 所有权

- 集成人维护 `contracts.ts`、`daily.ts`、`projects.rs`、`lib.rs`、`codex.ts`、`preview.ts`、lint 规则、端到端测试和文档。各线向集成人提交所需桥接签名。UI 负责 App 入口、独立预览夹具、旧测试入口和新增视图。存储负责 store 模块、清单与锁。Harness 负责 codex 模块、协议用例与替身。
- UI 调用 `components/workspace/daily.ts` 的 `createDaily()`。每条本地记录有独立的 `createCodexChat()`。预览路径不访问真实库。UI 不直接构造原生客户端，不用正在选中的行匹配回调。

## 边界与样例

| 输入 | 请求归属 | 结果归属 |
| --- | --- | --- |
| 新项目 p，规范路径 /tmp/work，身份 3:81。新草稿 d0，修订 4，尚未发送 | 行 s0 是本地查找键，binding 为 null，turns 为空。没有原生会话 | 修订 3 迟到也不能覆盖 d0。只有首次发送事务才建立绑定和用户条目 |
| 同一 p 下 s1/b1/t1 与 s2/b2/t2。两条线程的工具编号均为 5 | s1 在连接 7 等待审批，s2 在连接 8 生成分片。切到 s2 不改变 s1 的归属 | 只向连接 7 的原请求回一次。t2 的分片只更新 s2。旧连接的编号 5 失效 |
| s1/b1 的 Codex 线程 a 与另一个来源 s3/b3 的 Gemini 线程 a | 以本地会话、绑定和 turn key 定位，再核对来源、目录和原生 ID | 不按 a 跨端合并。第二端仅为歧义样例，不因此启用入口 |

**目录与配置**　Projects.folders 负责浏览，Projects.inspect 返回规范绝对路径和设备号、inode 组合。添加、建草稿、查询、启动、选文件和每轮写出前分别核对原身份。路径必须在项目内。选择器按 cwd、command 与代次丢弃迟到响应。ModelOption 使用真实标识、显示名、默认项、可选档位和说明。点击模型或档位、键盘确认才更改草稿配置。筛选和高亮只预览，Esc 关闭并保留已选值。无档位时 effort 为空且帧中省略。示例请求 m/high/readOnly，connected 仅确认 m 时只标记 m，high 显示「已请求」。

**回调**　发送冻结 Dispatch、目录、命令、正文和 Settings。connected 给 threadId 与模型，started 给 turnId。同一轮的 delta 追加、message 替换，工具按 itemId 增量更新。条目本地 id 以轮次和首次出现序号生成，nativeId 保留原生条目编号。例如 t2 的第二条回复 nativeId 为 r2，回放相同 t2/r2 时替换原条目。无原生编号的本地提示只读，不按文本或位置合并回放。无法匹配则保留原记录并提示核对。审批额外检查活动连接和请求令牌。结束后销毁活令牌。只有终态事务成功才认定完成，不持久化可重放的审批或私有推理。

**存储**　试用标识 `app.kavo.desktop`，私有目录 `~/Library/Application Support/Kavo/`，库名 `daily.sqlite3`。仅保存类型原件列出的可见内容和偏好。保存到用户清理，隐藏不删除。完全退出后整目录备份，副本在独立目录验证，禁止覆盖已有新记录。清理仅限 Kavo 自有目录。测试用独立临时库。SQLite 驱动与失败处理在 T05 验证。

1. `LocalStore.load() -> Promise<string>` 返回 Recovery 的 JSON。空库 snapshot 为 null。写入 `save(json: string) -> Promise<void>` 接收 Snapshot，单写者串行提交，检查全局 revision 与每个草稿 revision。失败仍保留原数据。浏览和载入禁止启动 CLI。
2. 先写 pending 轮、原稿 consumed 和用户条目。新输入用更高修订。原生 worker 在取得线程后持久化 bound，在首个 turn/start 字节之前持久化 possible。两步均核对原 pending 轮、绑定、命令、线程和身份。Receipt 独立保存，旧 UI 快照不能覆盖它。写失败则不派发。
3. 最终条目和状态一起保存并清除相应回执。重开后按三把本地键匹配 pending 与回执。未派发只还原未被新输入替代的草稿，绑定不丢失。可能已发则冻结，旧审批失效。核对后持久化解除限制，绝不自动重发。续聊只接受同目录原线程的 resume，失败保留可读历史。
