# Kavo 设计研究 · 七个可以复用的决定

在一个会话里打字时，另一个会话发来审批请求。怎样让人留意到它，又能写完手头这句话？这是[首版验收](../PRODUCT.md)里 AC-03、AC-05、AC-06 交叠的场景。以下用它检验七种做法。每节首段来自原团队，后面的练习是对 Kavo 的建议，尚未做用户验证。

## 1. 多早需要做出能操作的版本？

GitLab 先判断决策的风险。高风险方向尽早请用户验证，低风险改动可以发布后收集反馈。原型能说明问题就开始做可运行的版本，交付后每周重走典型和非典型流程。建议连读「Ideate and iterate」和「Build and ship」。[GitLab · Product Designer Workflow](https://handbook.gitlab.com/handbook/upstream-studios/product-design/workflow/)

**练习**　间距可以看静态对照。审批要试键盘。让人用中文输入法在 A 选词，同时让 B 出现模拟请求。观察按回车后发生了什么，再问「两个会话现在各自怎么样了？」分开记录误触和漏看。两者需要不同的修正。

## 2. 如何判断一个好看的方向能撑住整个产品？

Linear 在 2024 年把影响使用习惯的导航重构单独留待后续。团队把完整页面连成原型，检查平台环境、主题外观和信息层级。看原文三张前后对照图，再看「Milestones」下的进度图。[Linear · How we redesigned the Linear UI](https://linear.app/now/how-we-redesigned-the-linear-ui)

> 核心视图压力测试 → 定义组件行为 → 实现并内部试用 → 邀请测试与分批开放 → 全量发布

**练习**　固定同一组内容，保留日常聊天、长工具输出、等待审批三张图。窄窗口下再走一遍。只要有一张让人认错操作对象，就回头修正三张图共用的布局。个人项目可以用开发预览和小范围试用代替复杂的发布设施。

## 3. 怎样练出对细节的判断力？

到 2026 年，Linear 发现页面间的常用操作逐渐出现在不同位置。团队再次调整，降低侧栏的视觉分量，用应用内开关就地比较新旧版本。值得看带批注的侧栏对照图和开发工具栏演示。[Linear · A calmer interface for a product in motion](https://linear.app/now/behind-the-latest-design-refresh)

**练习**　先遮住新版，预测自己会改哪一处，再看作者改了什么。换到 Kavo 时检查例外。[侧栏](../../components/workspace/Sidebar.tsx)里运行和审批共用圆点形状，悬停时菜单还会替换圆点。试着只弱化普通行，给待审批行保留文字。鼠标经过或去掉颜色后，还能找到请求吗？

## 4. 同一风格需要一样紧凑吗？

Apple 把字号、字重和行距组合成文本样式。看中文讲解中日历标题和长段落的演示，前者用字重强调，后者保持字号，比较三种行高。[Apple · 用户界面字体排印详情](https://developer.apple.com/cn/videos/play/wwdc2020/10175/)

**练习**　用同一条中英文混排的命令，分别放进会话标题、正文和审批详情。标题要能扫读，正文要能连续阅读，审批里的目标路径要能核对。把长路径的差异留在末尾试一次，检查人能否看见关键文件名。

## 5. 两处颜色一样，是否应该共用一个值？

GitHub Primer 把颜色分为基础值、通用用途和少量组件专用值。看「Color design tokens」中的 Wiki 明暗对照，引用名相同，主题决定实际颜色。[GitHub Primer · Color usage](https://primer.style/product/getting-started/foundations/color-usage/)

**练习**　假设明天要换品牌色，哪些地方该跟着变？选中项与待审批提示若需要独立调整，就分别命名。先在代码中区分用途，等某个组件确实有独特限制，再为它增加专用值。

## 6. 怎样让文字也有辨识度？

Mailchimp 区分稳定的品牌声音和随读者处境变化的语气。看「Tone」一节，尤其是任务完成时与遇到困难时的差别。[Mailchimp · Voice and Tone](https://styleguide.mailchimp.com/voice-and-tone/)

**练习**　给 Kavo 定一条写作约定，先交代能确认的事实。以修改文件为例，等待时写「Codex 正在等待你确认这条命令」。断线时写「连接已断开，无法确认命令是否执行。请先检查项目文件」。两句都交代现状，第二句多给一个安全的下一步。

## 7. 什么时候值得加入公共组件库？

GOV.UK 把判断分两次。提案时要有多处需求的证据，也要确认现有方案无法满足。发布时再检查用户能否使用、是否符合现有规范、能否适配多种场景。第二张表特别列出了残障用户和辅助技术测试。[GOV.UK · Contribution criteria](https://design-system.service.gov.uk/community/contribution-criteria/)

**练习**　把侧栏和[审批条](../../components/workspace/ApprovalBar.tsx)放在一起。两处可以共用状态名称和视觉提示，只有审批条需要核对请求并提交选择。先把共用部分放进[组件预览](../../UiPreview.tsx)对照，保留审批逻辑的独立性。记录测试过的场景和未覆盖的边界，供下次复用时判断。

## 下次看到好设计时

合上参考图，用这句话复述，再画自己的版本。

> 它让人更容易做 ____，代价是 ____。我们的用户还需要 ____，所以保留 ____，改掉 ____。如果试用时出现 ____，就重新考虑。
