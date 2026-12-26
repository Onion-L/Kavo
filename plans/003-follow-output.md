# 003 — 分开处理流式跟随、回到底部与阅读恢复

- **Status** 已实施，见[合并验收](README.md#合并验收)
- **Baseline** `c12c0fe`
- **Commit** `f0b970b`
- **Severity** HIGH
- **Category** 连续性与可访问性
- **Estimated scope** 2–4 个文件，约 80 行

## 问题

跟随、恢复和主动回到底部共用立即定位。大块 Markdown、工具或布局变化时容易跳跃。

`components/workspace/Conversation.tsx:126–145`

```tsx
  let scroll: ScrollRef;
  const following = signal(c.follow);
  let restoring = true;
  function end() {
    c.follow = true;
    following.set(true);
    scroll?.scrollToEnd({ animated: false });
  }
  return (
    <View class="flex-1 min-h-0">
      <Scroll
        class="flex-1"
        testID="transcript"
        ref={(v) => (scroll = v)}
        onScroll={({ offset, contentSize, size }) => {
          if (restoring) return;
          c.scrollY = offset.y;
          c.follow = contentSize.height - offset.y - size.height < 42;
          following.set(c.follow);
        }}
```

`components/workspace/Conversation.tsx:155–159`

```tsx
          onLayout={() => {
            if (c.follow) end();
            else if (restoring) scroll?.scrollTo({ y: c.scrollY, animated: false });
            restoring = false;
          }}
```

`components/workspace/Conversation.tsx:283–289`

```tsx
      <If when={!following()}>
        <Button
          class="absolute self-center items-center justify-center bottom-2 rounded-full size-8 bg-[#272727] border border-[#444444] shadow-lg"
          accessibilityLabel="回到底部"
          tooltip={<Tooltip>回到底部</Tooltip>}
          onPress={end}
        >
```

## 目标

跟随阈值沿用距底部小于 42 点。首次定位、恢复、小幅增量 0 ms。大步跟随与用户点回底部使用 NSH 原生可打断滚动，减少动态效果时直接定位。

## 仓库约定

正式入口是 `App.tsx`，界面使用 NSH 信号和原生控件。沿用 `components/workspace/daily/ModelPicker.tsx:121–129` 的 effect 清理方式，页面卸载时撤销订阅和待执行回调。以 `DailyUI.test.tsx:457` 为例，用隔离的 macOS 窗口验证焦点和布局。不要修改旧预览来代替正式窗口。

## 实施步骤

1. 优先让 NSH List 的 maintainVisibleContentPosition 负责自动跟随，animated 取 !reduceMotion()。如保留 Scroll，则比较相邻测量高度，超过 42 点使用原生动画，小步不叠加动画。
2. 用独立逻辑保存非跟随位置。区分程序滚动和上翻，途中用户接管必须停止抢滚动。首次进入直接定位，回到底部按钮一按即响应，后续增长不重复启动。
3. 以 Daily.test.tsx 的 daily reading 为基准，补用户上翻、新消息、长工具结果、手动回底和减少动态效果测试。记录规则于 docs/subsystems/WORKSPACE.md。

## 边界

依赖 001。若采用 List 与 004 协同实施。禁止通过延时器夺回用户滚动或重放 Markdown。 不换依赖，不改数据库格式。若当前源码与摘录的行为不一致，暂停该处并报告差异，再按已确认的前置改动调整。

## 验证

- 改前后均在隔离工作树运行 `rtk proxy sh tests/test.sh Daily.test.tsx`，相关断言应全通过，Unexpected CLI launches 为 0。合并后执行 `rtk proxy bun run check` 和 `rtk git diff --check`，无新的失败或空白错误。
- 粘贴长段内容，滚上去 600 点后继续输出，切会话再切回，保持同一阅读位置。点击回底，途中反向滚动可接管，停在底部后小步跟随不晃动。
- 在 macOS 窗口正常速度及录屏 0.1 倍速逐帧检查，无起始闪动、反向跳帧或结束回弹。开启系统减少动态效果或测试参数 `reducedMotion: true` 复测，保留非位移反馈。以上均通过才完成。
