# 008 — 让左右栏从边缘连续展开和收起

- **Status** 已实施，见[合并验收](README.md#合并验收)
- **Baseline** `c12c0fe`
- **Commit** `4e62f59`
- **Severity** MEDIUM
- **Category** 空间关系与中断
- **Estimated scope** 2–4 个文件，约 120 行

## 问题

两侧直接切换 display，主区边距突然改变。窄窗左栏与遮罩也突然出现。

`App.tsx:199–207`

```tsx
      <If when={inspected()}>
        <View
          testID="right-panel"
          class="ml-[7px]"
          style={{ width: p.rightWidth, display: app.right() ? "flex" : "none" }}
        >
          <Inspector
            app={app}
            chat={chat}
```

`App.tsx:263–272`

```tsx
  function toggleLeft() {
    if (!compact()) return app.left.update((open) => !open);
    if (drawer()) return resume();
    app.right.set(false);
    drawer.set(true);
  }
  function toggleRight() {
    if (app.chat()) app.right.update((open) => !open);
    drawer.set(false);
  }
```

`App.tsx:355–368`

```tsx
      <If when={overlay()}>
        <Button
          class="absolute inset-0 bg-black/40"
          accessibilityLabel="Close sidebar"
          onPress={resume}
        />
      </If>
      <View
        class="absolute top-0 bottom-0 left-0"
        style={{ width: leftWidth(), display: pinned() || overlay() ? "flex" : "none" }}
      >
        <Sidebar nav={nav} toggleLeft={toggleLeft} />
        <Resize edge="right" value={app.leftWidth} size={leftWidth()} min={216} max={maxLeft()} />
      </View>
```

## 目标

指针触发时侧栏沿各自边缘滑入或滑出，200 ms，cubic-bezier(0.32, 0.72, 0, 1)。透明度只作用于遮罩或辅助层。快速反向从当前位置继续。

## 仓库约定

正式入口是 `App.tsx`，界面使用 NSH 信号和原生控件。沿用 `components/workspace/daily/ModelPicker.tsx:121–129` 的 effect 清理方式，页面卸载时撤销订阅和待执行回调。以 `DailyUI.test.tsx:457` 为例，用隔离的 macOS 窗口验证焦点和布局。不要修改旧预览来代替正式窗口。

## 实施步骤

1. 使用 components/workspace/motion.ts 的 motion.panel、motion.drawer。用 NSH 原生 transform 或局部 animateLayout 处理边缘移动和主区重排。布局只设置最终值，不逐帧写宽度或 margin，不缩放正文。
2. 在 App.tsx 将鼠标开关和键盘路径分离。保持 Inspector 延迟初始化，保留组件状态。收起立即移除命中和无障碍焦点，尾帧才隐藏视觉层。取消、快速反向或窄宽窗切换时防过期回调。
3. 退出、Esc、⌘B、⌘⌥B、系统 reduceMotion() 和实际拖动立即就位。窄窗遮罩与抽屉一致，主区至少 474 点。补 DailyUI.test.tsx 同类断言并记录在 docs/subsystems/WORKSPACE.md。

## 边界

依赖 002、007。保留布局、滚动、草稿和快捷键，不重复挂载会话，不使用全局 LayoutAnimation。 不换依赖，不改数据库格式。若当前源码与摘录的行为不一致，暂停该处并报告差异，再按已确认的前置改动调整。

## 验证

- 改前后均在隔离工作树运行 `rtk proxy sh tests/test.sh DailyUI.test.tsx`，相关断言应全通过，Unexpected CLI launches 为 0。合并后执行 `rtk proxy bun run check` 和 `rtk git diff --check`，无新的失败或空白错误。
- 1512×949、800×600 各连续快速开关两栏 5 次，中途反向。无遮挡残影、双焦点、正文缩放或蓝色分隔线；关闭后立即打字。
- 在 macOS 窗口正常速度及录屏 0.1 倍速逐帧检查，无起始闪动、反向跳帧或结束回弹。开启系统减少动态效果或测试参数 `reducedMotion: true` 复测，保留非位移反馈。以上均通过才完成。
