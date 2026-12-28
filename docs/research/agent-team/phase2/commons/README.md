# 集体知识库实验复跑

[研究结论](../../AGENT-COLLECTIVE-MEMORY.md) · [事先约定](design.md) · [工作成果入库](collect.mjs) · [冻结的项目知识库](store.json) · [逐题结果](results.json)

在含 Git 对象 `9a9260b6a5442a4550c6ecc54830d92a90d39fc1` 的 Kavo 仓库使用 Bun 1.3.11。复算只读 Git 快照和本目录的合成数据，不调用任何模型、不联网、不切换项目版本。下列命令从仓库根目录运行。

```sh
cd docs/research/agent-team/phase2/commons
bun collect.mjs | diff -u store.json -
bun checks.mjs
bun run.mjs
bun run.mjs --json | diff -u results.json -
```

比较命令应无差异，主入口应显示 `Verified`。复算验证的是收到这些答卷后会得到什么结果。重新询问模型可能得到不同答案。

## 工作成果如何变成可用经验

1. [题集](bench.mjs)读取 `quoteState.ts`、`progress.ts`、`usageData.ts`、`appearanceTheme.ts` 和纯数据模块 `codexThemes.ts`。转译后确认没有运行时导入。按固定外层接口压缩输入和返回值，例如把引用错误消息转成错误类型。模型请求只含合成数据。
2. [任务生成器](prompts.mjs)只把 `evidence` 的输入和真实输出给贡献者。两位作者分工互斥。[Kimi 交付物](kimi-work.json)和 [Astra 交付物](astra-work.json)是迁移配置，无需另写知识文章。
3. [采集程序](collect.mjs)按预定分工取字段，逐项调用 [capture](library.mjs)。它只接受约定的数据类型，回放可见样例和补充验证。两组有重复输入，`tested` 是执行次数，`results.admission.unique` 给出实际去重数。验证通过才生成项目、版本、操作、作者、参数和验证次数。无效参数不覆盖旧条目。两份均通过但不一致的配置让条目进入冲突状态。模型输出永远作为数据，不执行其提供的代码。
4. [请求生成器](packet.mjs)根据任务中已有的操作标识去重。项目、版本、许可、有效状态都匹配才取回参数，再换成可读字段。全库组只多给同一项目里其他已授权条目。这里的权限是测试用的受信输入，尚未与产品权限系统连接。未做自然语言意图推断。
5. [接手 Worker](receiver.mjs)另起环境，只读冻结库和固定解释器，收到任务和授权范围后自行查库执行。它没有导入原答案、评分或 Kavo 参考函数。缺项返回 `abstain`，业务上的有效 `null` 与缺项分开。与主进程共用文件系统，没有系统级隔离。
6. [负对照](checks.mjs)验证重复提交、不合格变更、额外字段、读者副本修改、同键冲突、越界和无关条目。冲突用两份都通过旧样例、却对未经验证状态给出不同解释的映射。这里仅停止分发，未自动裁决。版本键使用整个提交，安全代价是无关改动也会让条目失效。

## 重新收集模型答卷

每条命令只打印任务。每次交付给全新的独立模型上下文。用 `kimi` 或 `astra` 指定接收者。初稿、接手、补测之间不传上轮答卷。两位贡献者只各提交一次。为保留原始结果，换样本请在副本中运行并更换相应 JSON。

```sh
bun prompts.mjs kimi
bun prompts.mjs astra
bun packet.mjs kimi main none
bun packet.mjs kimi main examples
bun packet.mjs kimi main demand
bun packet.mjs kimi main all
bun packet.mjs kimi late none
bun packet.mjs kimi late demand
bun followup.mjs map
bun followup.mjs formula
bun fresh.mjs kimi none
bun fresh.mjs kimi demand
```

主实验共 14 份答卷，两个模型各 1 份配置、4 份前期对照、2 份另开上下文的延后对照。后续补测各 4 份，总计 22 份。Astra 通过 Codex 的独立模型上下文读取单份临时题面，Kimi 通过 OpenCode Go 独立会话获取相同生成程序的题面。研究者转交模型答卷、启动命令并核对格式，未手工挑选入库条目或改分。使用两边的默认推理设置。没有可比的完整 token 和计费数据。

## 结果字段

- [主实验答卷](answers.json)按接收者、阶段、条件保存。`none` 无附加资料，`examples` 给相关原始样例，`demand` 给相关参数，`all` 给全库。每行完全相同才算正确，顺序、类型和大小写均计入。索引从 1 开始。`fixed` 和 `lost` 以同一题无材料答案为基准。`seen` 指与作者样例完全相同的输入。前三批没有重合，第四批有三项查表。每批各方向各 6 题。前三批同一次请求，第四批换新会话。
- [复算入口](run.mjs)统计 UTF-8 字节。`materialBytes` 包括附加材料的标题与换行。`taskBytes` 为标准用户题面，不包含客户端系统指令、临时文件读取指令或回复。成本表只估算同等复用时的输入长度，不估计真实账单。
- [表达方式补测](followup.mjs)读取 S 参数自动输出布尔条件，两份题仅改变这一段。[答卷](followup-answers.json)与 [独立新题答卷](fresh-answers.json)都在看到主结果后另收，不进入主判据。
- [程序连续复用](replay.mjs)在四个新 Worker 上各执行 192 项。768 项互异，也与作者及主试验输入不同。都是固定生成器的变体，例如 E 只覆盖未知档位。[新题抽样](fresh.mjs)用固定提交号的前 12 个字节在三个区段各取每类一项，每个方向 12 题，来自这 768 项，不重复计算成新增程序样本。另有 12 项人为门槛变更，检验版本失效。
- 事前约定、主试验题集与题面生成器的 SHA-256 分别为 `e899cf9ee2dfd9daac86242e75d2fcdecb83c2ad0e90a7318517325354839571`、`dbf3477d7c2a793a6ceeaff8a6437c9b9a2a5eb8b514ea71a833510a5724758a` 和 `bb8ded8386065b2780e3cda4291fdb51363ee560f3507e6dfb006bbe56f6c9da`。哈希只用于识别版本。
