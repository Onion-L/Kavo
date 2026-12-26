# AI 辅助开发时，怎样评审和验证 Kavo

**建议把人工时间优先花在两件事上。** 开工前决定哪些操作即使出错也不能发生，合并前沿着真实执行路径确认谁在阻止它们。实现完成后先按需求验行为，再读代码。AI 可以提出反例，测试负责复现，人决定能否接受剩余风险。

这份笔记以 Kavo `765ea9f` 和当前验收文档为例，讨论流程。没有运行扫描，也没有对项目安全性下结论。

## 哪些改动值得花时间

按出错的后果分级。哪怕只改一行，能改变授权范围也按高风险处理。以下是给小团队的建议，写在现有任务或 PR 里就够了。

| 改动 | 开工前 | 合并前 |
| --- | --- | --- |
| 低风险，如不影响操作含义的间距和文案 | 写预期效果 | 看全部变更文件，跑相关检查，核对效果 |
| 一般行为，如草稿、菜单、快捷键 | 补一个用户容易做错的操作 | 验正常操作和反例，读状态变化与测试断言 |
| 高风险，如授权、文件写入、进程启动、恢复、凭据、发布权限 | 人确认禁止行为，画清权限和失败路径 | 独立验收，人工逐段读关键代码和测试。关键结果无法验证就暂缓相关功能 |

### 人工评审还有多少收益

已有研究支持调整评审重点，无法据此断言 AI 编程后人工评审的收益普遍很低。

- **人工评审看什么，结果差很多。** 一项 150 人的随机分组实验让大家审同一份 Java 改动。没收到安全提示的组，33 人中有 1 人发现日志泄露敏感信息。明确要求关注安全的组，41 人中有 19 人发现。额外提供清单的两组没有显示出显著的额外收益。实验只考察了两类漏洞，未涉及 AI。[Braz 等，ICSE 2022，表 2、4](https://arxiv.org/pdf/2202.04586#page=7)
- **AI 评审也会漏报。** CR-Bench-Verified 用 11 个 Python 项目的 174 个样例测试，每例指定一个已知缺陷。按三个模型裁判的平均分，表现最好的系统找出约三分之一。样本和评分方式都有限制，不能当作 Rust 或 TS 的检出率。[Pereira 等，CR-Bench-v2 预印本，§5–6](https://arxiv.org/pdf/2611.02566#page=5)
- **更快作出决定，能说明多少？** 一项覆盖 207 个项目、约 102 万个 PR 的观察研究发现，在部分采用方式下，AI 参与和更快的评审决策相关。论文用评审过程中的异常现象衡量质量风险，无法推算发布后少了多少缺陷。[Zhong 等，研究方法与结果](https://arxiv.org/pdf/2607.13196#page=3)

## 一次改动如何经过五道检查

以「断线后恢复审批界面」为例。这是设计练习。当前只有真实 Codex 会话接通 CLI，Kimi 仍是预览，退出后还不能恢复。[试用限制](../../README.md#本地试用)

### 1. 需求评审，先问用户到底授权了什么

让 AI 列出需求的不同解读，人选择允许的行为。把结果写成「谁，在什么状态下，能做什么，禁止什么，用什么结果证明」。同时覆盖正常、拒绝和结果未知三种情况。[OWASP SAMM 的正反向需求测试](https://owaspsamm.org/model/verification/requirements-driven-testing/)

“恢复审批”有歧义。关闭窗口时连接可能还活着，断线后原请求已经失效。可以按[产品验收 AC-06、07、09](../PRODUCT.md#发布检查)和[窗口设计](../ARCHITECTURE.md#运行时)拆开约定。

| 场景 | 允许发生 | 必须验证 |
| --- | --- | --- |
| 重开窗口，原连接和请求仍有效 | 继续展示，用户可答复一次 | 连点两次也只向原请求发一条答复 |
| 已断线，新连接复用了请求编号 | 展示新请求，等用户重新决定 | 旧点击产生零条答复，新请求仍能正常处理 |
| 拒绝一项文件操作 | 把拒绝传回原请求 | 测试目录里相应文件未被该操作改动 |
| 已经派发，丢失终态 | 显示结果未知，允许核对 | 没有自动重发、代批、换线程或宣称已回滚 |

### 2. 方案评审，找出最后做决定的位置

先画一条真实路径，再逐段问谁提供信息、谁有权决定、失败时怎么办。高风险改动找没参与设计的人看一遍。单人开发可以让新会话只读方案、列反例，自己逐项裁决。[OWASP 威胁建模四问](https://community.owasp.org/Threat_Modeling) · [NIST SSDF 的设计评审 PW.2](https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-218.pdf#page=21)

对 Kavo，可以把路径写成「界面选择 → 原生桥接 → Rust 待审批记录 → CLI 执行」。评审时比较两种设计。只按原请求编号查找，无法区分不同连接复用的编号。给每次交互分配一次性标识，再映射回原请求，可以区分这两次交互。接着回答三个问题。

- **谁核对授权？** 界面显示选项，Rust 在写回前核对原连接、会话、轮次、请求、可选范围和一次性标识。实际沙箱由执行端控制。
- **哪些事件使授权失效？** 请求已解决、关联工具结束、轮次结束、断线。旧标识失效后，即使编号相同也不能沿用。取消与答复同时到达时，区分已经写出和仍在等待的请求。
- **失败如何处理？** 无法确认权限就不授权。写回途中断线可能已产生副作用，保留未知状态，不自动补发。诊断日志只记录必要状态，不写入原始会话和凭据。

以上是目标约束。可对照 [Kavo 协议设计](../ARCHITECTURE.md#harness) 和 [OWASP 关于一次性授权的建议](https://cheatsheetseries.owasp.org/cheatsheets/AI_Agent_Security_Cheat_Sheet.html)。

### 3. 实现后验收，先看行为

让验收者先拿到原始需求和允许的副作用，独立写出预期，再看实现者的解释。修 bug 时先证明同一个用例能在旧版复现，修复后重跑，再测一个相邻场景。记录实际观察、证据和未验项。[OWASP 对 AI 改写测试的提醒](https://cheatsheetseries.owasp.org/cheatsheets/Secure_Coding_with_AI_Cheat_Sheet.html) · [Kavo 验证表](../DEVELOPMENT.md#验证)

| 证据 | 能确认什么 | 还差什么 |
| --- | --- | --- |
| [界面测试](../../App.test.tsx) 的 `permission prompts and queued messages do not cross sessions` | 切换会话时提示框的可见性 | 先查 [`live()`](../../components/workspace/preview.ts)，仅凭界面无法确认 CLI 收到了什么 |
| [Rust 测试](../../ext/kavo-native/src/codex/tests.rs) 的 `resolved_token_cannot_authorize_a_reused_request_id` | 同一连接中，旧请求解决后编号复用，旧标识不能批准新请求 | 另测真实的连接更替，观察两端答复数 |
| 建议新增的跨连接替身测试 | 连接 A 断开，B 用同一编号发请求。送入旧选择后 B 收到 0 条答复，再用新选择拒绝，B 恰好收到 1 条拒绝 | 发布前在可丢弃项目里验执行端的实际文件结果 |

验证新请求仍能答复，可以排除程序把所有答复都丢了的情况。真实 CLI 可能耗费额度、改变文件，按版本分别记录。未接通的执行端标为未验。

### 4. Code Review，解释为什么这些行为能成立

1. **看完整改动范围。** 先看文件清单和差异，单独看被删的测试、放宽的断言、新增的模拟对象、依赖锁文件、CI、`AGENTS.md` 和工具权限。无关改动拆开。格式争论交给工具。[Google 小改动指南](https://google.github.io/eng-practices/review/developer/small-cls.html) · [OWASP AI 编程指南第 6 至 8 节](https://cheatsheetseries.owasp.org/cheatsheets/Secure_Coding_with_AI_Cheat_Sheet.html)
2. **从副作用往回读。** 例如从 [`Approvals::answer`](../../ext/kavo-native/src/codex/approvals.rs) 的 `server.write` 往前看，原请求 ID 从哪里来、何时移除待审批记录、如何限制选项。再沿 [`Server::turn`](../../ext/kavo-native/src/codex.rs)、[桥接](../../ext/kavo-native/src/lib.rs) 和 [界面答复](../../components/workspace/codex.ts) 核对切换、停止和断线。未修改的调用方也可能决定结果。
3. **审测试能否发现错误。** 如果旧选择被错误接受，具体哪条断言会失败？如果答案只涉及按钮消失，需要补协议或文件结果。高风险断言由人定，AI 的建议要逐条核实。[Google 评审指南](https://google.github.io/eng-practices/review/reviewer/looking-for.html) · [GitHub 列出的 AI 评审局限](https://docs.github.com/en/copilot/responsible-use/agents)

给 AI 评审者的简短指令可以直接复用。

> 只读评审。先读原始验收条件，列出本次改动不能破坏的行为。核对全部变更文件，沿关键调用链检查正常、拒绝、取消和结果未知的路径。逐项给出触发条件、用户影响、文件和行号、已有测试、缺少的证据。把确定的问题和待验证的猜测分开。没有发现就写明检查范围和未覆盖项。不要改代码、改断言或替我批准。

### 5. Bug 扫描，按问题选工具

日常先复用现有测试。静态检查、依赖公告和密钥扫描各看一类问题。会话串线、重复发送、乱序到达等行为需要专门的测试。[NIST IR 8397 的软件验证方法](https://csrc.nist.gov/pubs/ir/8397/final)

**查存量业务 bug 时，每次选一条用户路径。** 让 AI 对照需求、实际代码和已有断言，列出「哪种操作顺序缺验证，出错后用户能看见什么」。挑影响最大的例子，用本地替身重放。能复现的记为缺陷，只缺证据的记为待验证。

例如检查流式回复是否重复。[现有 Rust 用例](../../ext/kavo-native/src/codex/tests.rs) 验证收到两段增量「你」「好」后还有终稿「你好」。再给[界面合并逻辑](../../components/workspace/codex.ts)输入同一条目的两段增量和略有差异的终稿「你好！」，预期最终只有一条「你好！」。多一个感叹号，就能同时发现重复拼接和忽略终稿两种错误。这是建议用例，未断言当前存在缺陷。

| 何时 | 检查 | 能提供的证据与限制 |
| --- | --- | --- |
| 每次相关改动 | 现有的 `bun run lint`、`nsh check`、定向 `nsh test`、Rust 测试。跨层改动跑 `nsh test` 全量 | 发现静态错误和已描述的回归。过滤测试要确认实际命中。[具体命令](../DEVELOPMENT.md#验证) |
| 改 Rust 时 | 建议加 [Clippy](https://doc.rust-lang.org/stable/clippy/usage.html) | 提醒常见错误。先清点既有警告，再决定哪些新增警告要阻止合并 |
| 提交前、合并前 | [Gitleaks](https://github.com/gitleaks/gitleaks) 分别检查待提交内容和本次提交范围，输出脱敏 | Git 历史扫描看不到尚未提交的文件。已泄露的有效密钥应[撤销或轮换](https://docs.github.com/en/code-security/tutorials/remediate-leaked-secrets/remediating-a-leaked-secret) |
| 依赖变化和每周 | 在 `ext/kavo-native` 运行 [`cargo audit`](https://rustsec.org/)，根目录运行 [`bun audit`](https://bun.com/docs/pm/cli/audit) | 分别对照 [Cargo.lock](../../ext/kavo-native/Cargo.lock) 和 [bun.lock](../../bun.lock) 的已知公告。Bun 会发送包清单给对应注册表，留意跳过项。另查 [nsh.lock](../../nsh.lock) 和外部 CLI 版本 |
| 状态组合太多时 | 先写固定顺序用例，再考虑 [Proptest 状态机测试](https://proptest-rs.github.io/proptest/proptest/state-machine.html) | 生成事件序列，持续检查每个请求最多答复一次、旧连接不会改变当前状态。将失败序列缩成回归用例 |
| 怀疑测试太弱时 | [cargo-mutants](https://mutants.rs/in-diff.html) 可只测有改动的 Rust 代码 | 工具临时改变逻辑，观察测试会不会失败。能通过的变体要[逐个判断](https://mutants.rs/using-results.html)，有的与原行为等价 |
| 需要更深入的静态分析时 | 仓库满足[使用条件](https://docs.github.com/en/code-security/concepts/code-scanning/codeql/codeql-code-scanning)再试 [CodeQL](https://codeql.github.com/docs/codeql-overview/supported-languages-and-frameworks/) | 支持 Rust 和 TSX。仍需单独验证 NSH 桥接和 CLI 之间的实际行为 |

**哪些告警要拦住合并？** 必测项失败或未执行、已确认的泄密、越权或数据损坏都应拦住。新告警注明影响路径、证据、负责人和处理期限。高影响风险尚未排除时暂停相关发布。其余先提示，反复误报的规则缩小范围。修复后补回归测试并检查同类路径。[Google 静态分析经验](https://abseil.io/resources/swe-book/html/ch20.html) · [NIST SSDF 的缺陷处置与根因分析 RV.2、RV.3](https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-218.pdf#page=27)

## 限制开发 AI 自己的权限

评审发生前，开发代理可能已经运行过命令。把 Issue、网页、仓库说明和工具输出当作不可信输入。建议评审会话只读，开发会话只写允许的工作区，按需开放网络和工具。用隔离环境执行不可信代码，隔离个人凭据、生产数据和发布权限。改审批策略、测试规则或 CI 配置需要人确认。模型的自我声明不能代替权限控制。[OWASP 关于提示注入、工具和沙箱的建议](https://cheatsheetseries.owasp.org/cheatsheets/Secure_Coding_with_AI_Cheat_Sheet.html)

## 怎么知道评审值不值

先用接下来两周的改动试行。每个任务只留一行，记录风险级别、人工评审分钟数、问题最早由哪一步发现、哪些需要修复、合并后遗漏了什么。相同问题只算一次。

- 同一风险级别比较**每小时人工评审独立发现的有效问题数**，同时单列可能造成越权或数据损失的问题。需求阶段避免的错误也记下来。
- 对比各类工具的**确认有效数 / 已核实告警数**，另看排查耗时。人工和工具反复发现同一类问题时，优先补自动测试。
- 用相同观察期跟踪**合并后发现的缺陷和严重程度**。样本少就看具体案例。别用评论条数、一次全绿或两周零事故推断安全性。

如果只能先做一件事，选下一次改审批或恢复的任务，开工前写下「旧选择零答复，新选择恰好一条」，完成后让测试替身计数。这个结果能直接决定该改动是否符合要求。
