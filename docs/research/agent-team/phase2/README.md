# 第二阶段实验复跑

[研究目录](../README.md) · [生产关系](../AGENT-PRODUCTION-RELATIONS.md) · [自组织](../AGENT-SELF-ORGANIZATION.md) · [资源分配](../AGENT-RESOURCE-ALLOCATION.md)

本页只讲前三项 P0。后续 Kimi K3.2 Flash 与 GPT-6.3 Astra 的实测另见[异构团队实验](heterogeneous/README.md)、[集体知识库实验](commons/README.md)、[自主取用与协作实验](autonomy/README.md)、[复核与结束条件实验](closure/README.md)和[已结工作重开实验](reopen/README.md)。

2026-12-28 在 macOS arm64、Bun 1.3.11、Git 2.54.0 上实跑。需要含完整第一父链和历史快照的 Kavo Git 仓库。实验不使用第三方依赖、登录账号、真实用户会话、付费模型或网络。当前环境无法连接本机模型服务，系统端侧模型也不可用。本轮成员是具有各自检查和认领规则的程序，能力分数来自真实函数执行。不能从这些数字推算大模型的自我认知、交流质量或 token 开销。

## 在仓库根目录复跑

```sh
bun docs/research/agent-team/phase2/run.mjs
```

[入口](run.mjs)在内存中重新计算，启动三个并发 Worker 和一个独立接手者，并与 [results.json](results.json) 的全部字段比较。出现 `Verified` 且退出码为零才算一致。保留原结果时可用下面的命令另存一份，便于逐项比较。

```sh
bun docs/research/agent-team/phase2/run.mjs --json > /tmp/kavo-phase2-replay.json
diff -u docs/research/agent-team/phase2/results.json /tmp/kavo-phase2-replay.json
```

也可以把第一条命令中的 `run.mjs` 换成 `measure.mjs`、`existing.mjs`、`roles.mjs`、`organize.mjs`、`live.mjs` 或 `allocation.mjs` 查看分项结果。主入口的 JSON 包含完整数据。无需在工作区切换提交。若某个对象不存在，检查历史是否完整，不要把基线换成当前 HEAD。

## 哪些是实测，哪些是回放

| 部分 | 实际做的事 | 限制 |
| --- | --- | --- |
| 生成观测 | [引擎](engine.mjs)从 `cdce230f622f16339096252cbd6579b99f18ab97` 读取四个纯 TypeScript 模块，转译进内存，每次只应用一处[固定改动](probes.mjs)。分别运行原版、注释对照和改动版 | 依据是该版本的输出。测试能找到行为差异，无法判定哪个版本更符合人的需求 |
| 旧版本与单测 | [历史对照](measure.mjs)运行仍有相同入口的旧函数。[原单测](existing.mjs)只抽取三条同步用例，用 Bun 的断言逐一复核 | 没有执行历史版本的整套 UI。旧接口缺失不计差异。输入测试找不到预期引用时，读取匹配结果失败也计入检出 |
| 角色与学习 | [分工程序](roles.mjs)枚举检查组合，按前八项成绩派工，再用后八项计分。在线对照只追加已经处理的改动 | 研究者同时设计了改动和检查，评分程序隔开了输入，未实现研究者盲测。反复重分同一批题仅作敏感性分析 |
| 成员协作 | [并发实验](live.mjs)让[各成员](member.mjs)独立校准、申报、让步、领取并实际复测。另一 Worker 只接收方案编号，重新运行所选检查 | 同一进程、预装相同代码、独立 JS 运行环境。信息范围由实验逻辑限定，没有系统级隔离。顺序是实验给定的平局优先级 |
| 其他派工方式 | [调度对照](organize.mjs)用同一实测表回放，再逐格遮挡能力分数和穷举小型人工矩阵 | 只比较分配、漏检和协调次数。不能把一次协调等同于一次模型调用 |
| 预算 | [分配实验](allocation.mjs)读取第一父链文件变动，按人设定的期限、阻塞与配额回放。检查排序另外对真实改动版执行到首次差异 | 人工指定的关联文件增加了争用。程序只按工作类别分组，没有采集人群、紧急程度、实际账单或使用轨迹 |

## 读懂数据

- `matrix` 按 H、M、Q、L 排列。每类 16 行，每行 12 位。前八行校准，后八行评估。每位代表一次检查与原版是否不同，1 为有差异，0 为无差异。`past` 中的 `-` 表示没有可比入口。`baseline` 记录三条原测试及与研究检查取并集后的检出。
- `privateTotals` 是各成员独立承担所有工作的结果。`design` 中 `probes` 从 1 编号。`ties.hist` 的键是新改动检出数，值为并列最优方案数。`splits` 的 `owner`、`mixed`、`single` 分别是所有重分中按类选人、公共重组、统一选人检出总和，除以 `n` 得均值。`removal` 按退出者 A、B、C 排列。`receipt` 是接手者复跑结果。
- `coordination.results` 中 `train` 是选定分法的校准分之和，`evaluation` 为新改动检出次数，`urgentMiss` 单看 H 第九行。`example.plan` 按任务位置记录执行者，0、1、2 对应 A、B、C，−1 表示无人领取。`actual` 只统计按分差认领的主实验，未计入校准、接手复跑和额外的竞争对照。
- `resources.perWindow` 用字母记录各期到达顺序。`main` 记录五条规则的结果。`pressure`、`shifts`、`alternate`、`direct` 各按 `policies` 排列，每个四元组依次为被保护类完成数、总完成数、最低覆盖百分比和八种改动下的检出总数。`silent` 为本地预留，`carried.availablePeak` 是当期公开额度加当期本地使用量的峰值。`investment` 中 `gain48` 除以 48，得到每项含差异任务平均节省的检查次数。
- 结果文件只有合成输入的差异标记、方案编号和汇总计数。真实会话、密钥、工作区未提交内容和原始日志均不参与实验。
