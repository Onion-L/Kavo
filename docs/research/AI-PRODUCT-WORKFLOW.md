# AI 辅助研发 · 独立开发和小团队

建议每轮只做一件用户能从头到尾完成的事。先写清怎样算做对，再让 AI 实现。

```mermaid
flowchart TD
    A[立项 · 谁遇到什么问题，怎么衡量改善？] --> B[AI 做最小原型，用户试用]
    B --> C{值得做吗？}
    C -->|操作不顺| B
    C -->|否| X[暂停]
    C -->|是| D[人定范围，和 AI 写验收用例]
    D --> E[AI 实现一小步，运行测试]
    E -->|失败，修复后重测| E
    E -->|通过| F{独立复测和人工验收通过？}
    F -->|有缺陷，补回归用例| E
    F -->|是| G[小范围发布，比较新旧版本]
    G -->|异常，先回滚| E
    G -->|稳定| H[逐步开放，核对用户反馈和指标]
    H -->|下一轮要解决的问题| A
```

| 一手资料 | 建议做法 |
| --- | --- |
| [GOV.UK 用原型验证风险最大的假设](https://www.gov.uk/service-manual/agile-delivery/how-the-alpha-phase-works) | 让目标用户独立试一次，观察卡在哪。 |
| [GitHub 建议给 AI 明确的验收标准](https://docs.github.com/en/copilot/tutorials/cloud-agent/get-the-best-results) | 写下成功例、失败例和本轮不做的事。 |
| [DORA 发现小批量交付有助于发挥 AI 的效益](https://dora.dev/capabilities/working-in-small-batches/) | 每次提交一个可单独验证的行为。 |
| [Anthropic 区分开发自测和独立复测](https://resources.anthropic.com/hubfs/The%20AI-native%20SDLC%20playbook.pdf?hsLang=en#page=31) | 新开会话只给验收用例和运行方法，让 AI 实测并附结果。 |
| [GitHub 建议结合人工评审和自动测试](https://docs.github.com/en/copilot/get-started/best-practices) | AI 跑回归，人检查改动并实测关键路径。 |
| [Google SRE 比较小范围试发与对照组](https://sre.google/workbook/canarying-releases/) | 事先定回滚条件，如新版崩溃率明显升高。 |
| [GOV.UK 结合指标和用户研究判断成效](https://www.gov.uk/service-manual/service-standard/point-10-define-success-publish-performance-data) | 立项时记下任务完成率，发布后复测并访谈。 |
