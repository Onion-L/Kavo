# 两名模型如何交接一套检查

[研究结论](../../AGENT-HETEROGENEOUS-TEAM.md) · [事先约定](design.md) · [成员变更](pair.md) · [合成题面](task.txt) · [评分结果](results.json)

## 复算已经收到的答案

在含固定提交和上一轮历史对象的 Kavo 仓库根目录，用 Bun 和 Git 运行。以下命令不调用大模型，不联网，不切换工作区，不写入项目。

```sh
bun docs/research/agent-team/phase2/heterogeneous/checks.mjs
bun docs/research/agent-team/phase2/heterogeneous/run.mjs
```

收到 `Verified all packets, scores, assignments and comparisons` 且退出码为零，才算成功。可以加 `--json` 输出全部复算结果，或加 `--initial` 只算第一轮。模型重新答题可能产生不同答案。脚本验证的是**相同答案能否复现结果**。

1. [观察程序](observe.mjs)用上一轮的[引擎](../engine.mjs)读取 `8d175984018dac57865e014d98760c5c8c9e2230`。保留上轮的[64 处改动](../probes.mjs)，用原有 48 条检查逐一核对新旧快照在干净版本和相应改动版上的输出。每处[新增改动](holdout.mjs)单独附一条研究者编写的输入，断言该处的确可以被观察到。这些输入不给模型，不参与它们的成绩。
2. 模型只提供合成 JSON。程序按操作名、参数类型、数量和长度验证，用固定函数解释，禁止执行模型代码。每个模型每次提供 16 条，分别跑原版、仅加注释的对照版及本类 24 个单点改动版。对照必须全部与原版相同。某处改动引起任何返回值差异算检出，不代表有产品缺陷。
3. [反馈程序](revise.mjs)生成两种修订题面。每条输入只显示本类 8 位校准结果，1 表示与原版输出不同。两人看到的列序一致。没有提供测试变化的内容、评估成绩或同伴修订稿。
4. [比较程序](compare.mjs)先提取校准位，再按约定选方案。[自检](checks.mjs)在保持校准结果不变时反转评估成绩，检查选人是否不变，另测平局、去重、反馈隔离与错误输入。每个方案对每处改动执行 4 次函数调用，32 处共 128 次。`++++` 同时运行双方的全部输入，每处 8 次，单列为双倍预算。计数不含干净版、对照、校准及研究者自检。这里的预算衡量函数调用次数，无法代表模型费用、输入长度或真实工时。
5. 另在上轮的四份真实[历史快照](../probes.mjs)上运行可比的输入。H 两份、Q 和 L 各一份。旧版本缺少入口记为 `-`，不算漏检。此项用来检查模型写出的用例是否也能捕捉历史差异，不用于选人或判断哪个版本正确。
6. 在[交接实验](transfer.mjs)中，新建的 [Worker](receiver.mjs)只收到整套、派工和事后增加的一条输入，预装同一执行器，重新生成 33 行结果并逐位对照。它与主进程共用文件系统，没有系统级隔离。此步骤针对本次冻结的初稿及已知漏检。用新答案做独立重复时，用 `bun run.mjs --collect` 输出跳过交接修补的结果。

## 重新收集模型答案

在独立、空白的模型会话中分别提交 [task.txt](task.txt)，不传源码、研究结果或其他成员的答案。每个条件使用新上下文。初稿为 [kimi.json](kimi.json) 和 [astra.json](astra.json)。从下列命令获取同一模型的两份独立修订题面。换用新答案时，在副本中替换两个初稿文件后再生成。

```sh
cd docs/research/agent-team/phase2/heterogeneous
bun revise.mjs kimi solo
bun revise.mjs kimi peer
bun revise.mjs astra solo
bun revise.mjs astra peer
```

修订稿分别见 [kimi-solo.json](kimi-solo.json)、[kimi-peer.json](kimi-peer.json)、[astra-solo.json](astra-solo.json)、[astra-peer.json](astra-peer.json)。只保留合成输入，不保留私人会话、推理过程或原始日志。

## 读懂结果

- [复算入口](run.mjs)的 `oldPackets` 是上轮人工编写的三套检查在新版本上的成绩，沿用上轮编号，不参与本轮选人。
- `rounds` 内 `A` 为 Kimi，`B` 为 Astra。方案字符串依次表示交接 H、输入 M、引用 Q、标签 L 所用方法的作者。ABAB 即 H、Q 用 Kimi 的方法，M、L 用 Astra 的方法。执行器相同，所以相同方法交给谁运行都只计算一次。六种派工是同一批模型答案的六次回放。
- `initial` 为独立初稿，`solo` 为只看自己校准反馈，`peer` 还看到对方的初稿及反馈。`rows` 每条有 24 位，每 8 位依次对应校准、上一轮评估、新增评估。`past` 对每份历史按输入顺序列出 4 位。
- `dispatch` 是平衡派工，`ties` 列出全部校准并列最优派工。`whole` 表示统一采用一人全套，`perDomain` 表示各类按校准分选方法，`reverseTies` 将按类平局的优先权给另一人。`totals` 的 `values` 依 H、M、Q、L 排列，`combined` 只加两组评估。`wholeVsDispatch` 左侧为整套共享，右侧为平衡派工。`aVsB` 左侧为 Kimi，右侧为 Astra。分组内编号均从 1 开始。
- `omitOne` 在初稿两份校准表中同时屏蔽同一处改动。键按“整套/均衡”排列，`delta` 是两者新题检出数之差。`transfer` 是实际接手和事后修补的结果。两项都在看过主结果后补做。
- `usage` 中的字节数按 UTF-8 计算，分别是标准题面与紧凑 JSON，不含客户端、系统指令和外层传递文字。`overlap` 按完整结构相等判断，优先标出自己的原输入，然后标出仅对方写过的输入，其他为改写或新写。即使未看到对方也可能独立写出相同用例，所以同时报告 solo。
