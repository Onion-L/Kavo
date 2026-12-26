# 001 — 复用已经完成的对话轮次

- **Status** 已实施，见[合并验收](README.md#合并验收)
- **Baseline** `c12c0fe`
- **Commit** `87bb7d3`
- **Severity** HIGH
- **Category** 性能
- **Estimated scope** 3–4 个文件，约 90 行

## 问题

每个可见的流式消息更新都会让 turnsOf 遍历历史消息并创建全部轮次对象。长对话的追加成本随历史增长。

`components/workspace/Conversation.tsx:26–42`

```tsx
// Only group the presentation. Item ids can be reused across different turns.
function turnsOf(messages: Message[]) {
  const turns: Turn[] = [];
  let turn: Turn | undefined;
  for (const [index, message] of messages.entries()) {
    if (!turn || message.kind === "user") {
      turn = { start: index, tools: [], body: [], answer: "" };
      turns.push(turn);
    }
    if (message.kind === "user") turn.user = message;
    else if (message.kind === "tools") turn.tools.push(message);
    else {
      turn.body.push({ index, message });
      if (message.kind === "reply" && message.text.trim()) turn.answer = message.text;
    }
  }
  return turns;
```

`components/workspace/Conversation.tsx:95–98`

```tsx
export function Conversation(p: Props) {
  const c = p.chat;
  const turns = computed(() => turnsOf(c.messages()));
  const compact = () => (p.height ?? 900) <= 770;
```

`components/workspace/codex.ts:276–282`

```tsx
          } else if (event.kind === "delta" || event.kind === "message") {
            const index = items.get(event.id) ?? target.messages().length;
            items.set(event.id, index);
            target.messages.update((list) => {
              const next = list.slice();
              const before = next[index];
              const previous = before?.text ?? "";
```

## 目标

让已完成的轮次保持引用稳定，普通的末尾增量只处理受影响的轮次。内容原样及时显示，逐段动画为 0 ms。

## 仓库约定

正式入口是 `App.tsx`，界面使用 NSH 信号和原生控件。沿用 `components/workspace/daily/ModelPicker.tsx:121–129` 的 effect 清理方式，页面卸载时撤销订阅和待执行回调。以 `DailyUI.test.tsx:457` 为例，用隔离的 macOS 窗口验证焦点和布局。不要修改旧预览来代替正式窗口。

## 实施步骤

1. 在 Conversation.tsx 或同目录 turns.ts 内把分组逻辑做成每个 Conversation 实例独有的增量投影。保留按 user 切轮、工具顺序、最后一段非空答复、原消息下标。
2. 优先复用上一帧的已完成前缀。根据实际的写入路径判断增量，更新旧 id、回滚、清空或替换时必须能正确重建。不能用数组长度相等推断内容相同。若需在 codex.ts 记下变更下标，用常量空间的弱引用元数据，不改消息/存储格式。
3. 保留通用全量路径作回退，避免每个 token 重建历史视图。对比全量结果并断言旧轮对象复用、工具状态不丢，更新 docs/subsystems/WORKSPACE.md。

## 边界

不更改原生队列、存储、审批与最终回执的先后关系。 不换依赖，不改数据库格式。若当前源码与摘录的行为不一致，暂停该处并报告差异，再按已确认的前置改动调整。

## 验证

- 改前后均在隔离工作树运行 `rtk proxy sh tests/test.sh Daily.test.tsx`，相关断言应全通过，Unexpected CLI launches 为 0。合并后执行 `rtk proxy bun run check` 和 `rtk git diff --check`，无新的失败或空白错误。
- 开 100 轮历史，在最后一轮连续追加、收到最终替换、同一轮交错工具输出，展开历史工具并选中文字。当前字立即出现，历史没有重入、折叠或闪动。
- 在 macOS 窗口正常速度及录屏 0.1 倍速逐帧检查，无起始闪动、反向跳帧或结束回弹。开启系统减少动态效果或测试参数 `reducedMotion: true` 复测，保留非位移反馈。以上均通过才完成。
