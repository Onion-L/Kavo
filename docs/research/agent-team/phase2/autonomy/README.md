# 自主取用与无固定负责人协作实验复跑

[研究结论](../../AGENT-AUTONOMY.md) · [主实验收卷前约定](design.md) · [合成任务的结构化答卷](answers.json) · [逐题结果](results.json)

使用 Bun 1.3.11 和包含 Git 对象 `9a9260b6a5442a4550c6ecc54830d92a90d39fc1` 的 Kavo 仓库。从仓库根目录运行以下命令。离线复算只读文件和 Git 对象，无需切换工作树、模型账号或网络。

```sh
cd docs/research/agent-team/phase2/autonomy
bun test score.test.mjs
bun run.mjs
bun run.mjs --json | diff -u results.json -
```

应看到 `Verified autonomy study`，最后一条命令不应有差异。主入口检查主实验的[题面生成器](protocol.mjs)和设计文档、补测的[目标](suite.mjs)和[故障清单](suite-score.mjs)的文件摘要。摘要用于发现本地漂移，不能证明外部时间或模型来源。主实验结束后增加的[样例查证](examples.mjs)和[第二版修订](amend.mjs)分别计分。先收齐相应实验的回答，再计算成绩。

## 实际调用与复现范围

GPT-6.3 Astra 通过 Codex 独立上下文作答，初始题面通过只含任务的临时文本读入。Kimi K3.2 Flash 在 OpenCode Go 中逐一新建会话，题面直接输入。两端各八个独立上下文、各 22 次作答。身份按客户端选择记录，运行环境、系统指令和采样参数没有统一。研究者在客户端之间按固定字段转送，未要求或保存推理过程。答卷只含合成问题的结构化结果、实验提议和意向，剔除了界面、会话标识和运行日志。

[题面回放](prompts.mjs)只打印指定回合的任务消息，不会向模型发送。示例可以在本目录执行。

```sh
bun prompts.mjs A gap survey
bun prompts.mjs B gap pull
bun prompts.mjs A rule commit
bun prompts.mjs B free finish
bun prompts.mjs A suite build
```

| 分组 | A / B | 顺序 | 会话边界 |
| --- | --- | --- | --- |
| `gap` | Astra / Kimi | `survey` 后分为 `none`、`pull`、`push`、`all` | 每人五个独立会话。四个复核会话只用本人的同一份初稿和自评，均看不到选卡记录 |
| `free` 与 `rule` | Astra / Kimi | `opening`、`commit`、`deliver`、`merge`，另加 `ask`、`finish` | 每组每人一条连续会话。双方本轮都交卷后再转交下一轮所需信息 |
| `suite` | Kimi / Astra | `goal`、`opt`、`build`，另加 `reconsider`、`amend` | 每人一个全新会话，交换公开提议、范围，另在修订时互看第一版用例和修改意向 |

重新实测时只向成员展示当轮题面。在独立副本中用本次选择替换对应记录，再生成后续题面。读卡预算不按人补足。无卡组仍进行第二次作答。先保存两人第一版再开始补充轮次。相同的题面不保证模型返回同一答案。题面中 A、B 只是参与者代号，切勿把补测的 A 当成 Astra。

## 如何验收

- [逐题评分](score.mjs)用严格相等计分，题号从 1 开始。`covered` 仅表示初稿错题所属主题有卡，`fixed` 与 `regressed` 均相对初稿。字节只计追加的 UTF-8 设置段，含分隔符。两模型在相同题目上作答，不视为 48 次独立试验。
- 工单的三个判断按顺序编码，1 表示候选值与项目行为不符。重领或空缺用 `???`，不计入差异总数。只有认领与交付均唯一且由同一人完成才累计正确点。`faithful` 看是否照原交付合并，`success` 还要求原交付和两份汇总与项目一致。`extension` 单独核对补充查证后的两份报告。
- [参考行为](../commons/bench.mjs)用 Git 快照里的 TypeScript 实现。主实验的 `executableCards` 独立验证[旧库](../commons/store.json)直接执行的结果。补充查证只重放原知识库收集时用过的样例，检查输出与真实快照一致，不使用其他组的答案。
- 补测只接受参数和预期值组成的数据。先对原函数检查误报，错误的测试不获得检出分。再对上轮兼容配置逐个改动一个参数，同一故障被多个测试发现只计一次。分别记录无效预期、重复输入、可区分故障和漏检项。十个故障按引用、评论、选区分为 4、3、3 个，均为人工设定，不代表线上频率。第二版允许每人累计读两张不同卡、交付最多六项，空数组沿用初版。上限相同，但多了一轮读卡机会与两次作答。

