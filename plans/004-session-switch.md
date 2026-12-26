# 004 — 减少进入长会话时的首屏工作量

- **Status** 已实施，见[合并验收](README.md#合并验收)
- **Baseline** `c12c0fe`
- **Commit** `f0b970b`
- **Severity** MEDIUM
- **Category** 性能
- **Estimated scope** 3–4 个文件，约 100 行

## 问题

切换时 Scroll 与 Each 构建整段历史，另有快照提交。历史基线包含两部分成本，不能把时间全部归给渲染。

`App.tsx:327–335`

```tsx
          <Each of={current()}>
            {(c) => (
              <Session
                nav={nav}
                left={pinned()}
                toggleLeft={toggleLeft}
                toggleRight={toggleRight}
                chat={c()}
                editor={(node) => (editor = node)}
```

`components/workspace/Conversation.tsx:160–166`

```tsx
        >
          <Each of={turns()} key="index">
            {(turn, i) => (
              <View style={{ marginTop: i() ? (compact() ? 14 : 29) : 0 }}>
                <If when={turn().user}>
                  {(user) => (
                    <View
```

`components/workspace/daily.ts:241–246`

```tsx
  function select(c: Chat, discoverIfMissing = false) {
    if (chat() !== c && sessions().includes(c)) {
      chat.set(c);
      void restoreModels(c, discoverIfMissing);
      void flush();
    }
```

## 目标

切换为 0 ms，不用过渡掩盖等待。大历史只初始化可见及附近轮次，恢复滚动、工具展开、复制和引用。

## 仓库约定

正式入口是 `App.tsx`，界面使用 NSH 信号和原生控件。沿用 `components/workspace/daily/ModelPicker.tsx:121–129` 的 effect 清理方式，页面卸载时撤销订阅和待执行回调。以 `DailyUI.test.tsx:457` 为例，用隔离的 macOS 窗口验证焦点和布局。不要修改旧预览来代替正式窗口。

## 实施步骤

1. 结合 001 和 003 复用按轮分组。优先使用 nsh.List，keyExtractor 按会话内稳定 start，initialScrollAtEnd 只用于跟随态。保留短会话从上排版和既有布局、testID。
2. 复用单元格时确保 Tools 的 expanded、复制状态、引用、链接回调和工具详情都指向当前项，必要时按轮重新挂载内容。非跟随态恢复正确锚点，避免先跳底或展示别的会话。若虚拟化与变量高度恢复无法兼容，保留短对话原路径，采用可验证的分段渲染或等效优化。
3. 对 100 轮历史和非等高长文本做回归，检查定位末轮、切换、工具状态及旧会话内容。记录渲染策略于 docs/subsystems/WORKSPACE.md。

## 边界

不更改选中会话后快照的承诺，不缓存多个完整视图。与 003 共用 List 时可合为一次提交。 不换依赖，不改数据库格式。若当前源码与摘录的行为不一致，暂停该处并报告差异，再按已确认的前置改动调整。

## 验证

- 改前后均在隔离工作树运行 `rtk proxy sh tests/test.sh Daily.test.tsx`，相关断言应全通过，Unexpected CLI launches 为 0。合并后执行 `rtk proxy bun run check` 和 `rtk git diff --check`，无新的失败或空白错误。
- 分别从侧栏和 ⌘K 回车在长短会话间反复切换。焦点与选区、上下文、草稿归属正确，跳转无上一会话残影。用相同样本比较切换耗时和首屏挂载行数。
- 在 macOS 窗口正常速度及录屏 0.1 倍速逐帧检查，无起始闪动、反向跳帧或结束回弹。开启系统减少动态效果或测试参数 `reducedMotion: true` 复测，保留非位移反馈。以上均通过才完成。
