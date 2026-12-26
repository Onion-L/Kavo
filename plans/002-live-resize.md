# 002 — 把拖动预览和保存宽度分开

- **Status** 已实施，见[合并验收](README.md#合并验收)
- **Baseline** `c12c0fe`
- **Commit** `5910da7`
- **Severity** HIGH
- **Category** 性能与中断
- **Estimated scope** 3–4 个文件，约 60 行

## 问题

拖动时在每个采样点写入持久宽度，触发自动保存依赖检查，拖动超过 120 ms 可能产生多次工作区快照。

`components/workspace/daily/Resize.tsx:18–34`

```tsx
  function resize(distance: number) {
    const next = origin + (p.edge === "right" ? distance : -distance);
    p.value.set(Math.max(p.min, Math.min(p.max, Math.round(next))));
  }
  // The pan value lives on the UI thread. Sample only during a drag and ignore late reads.
  function start() {
    original = p.value();
    origin = p.size ?? Math.min(original, p.max);
    const token = ++drag;
    async function tick() {
      const value = await delta.getValue();
      if (drag !== token) return;
      resize(value);
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
  }
```

`components/workspace/daily.ts:193–199`

```tsx
  effect(() => {
    if (!ready()) return;
    // Track only visible state. Model discovery and browsing must not start a turn.
    left();
    right();
    leftWidth();
    rightWidth();
```

`App.tsx:235–239`

```tsx
  const pinned = () => app.left() && !compact();
  const overlay = () => compact() && drawer();
  const maxLeft = () => (compact() ? 358 : Math.min(358, available() - (right() ? 248 : 0)));
  const leftWidth = () => Math.min(app.leftWidth(), maxLeft());
  const maxRight = () => Math.min(520, available() - (pinned() ? leftWidth() : 7));
```

## 目标

拖动即时跟手，0 ms 补间。宽度预览只在当前窗口有效，结束后仅将最终有效值写回一次。

## 仓库约定

正式入口是 `App.tsx`，界面使用 NSH 信号和原生控件。沿用 `components/workspace/daily/ModelPicker.tsx:121–129` 的 effect 清理方式，页面卸载时撤销订阅和待执行回调。以 `DailyUI.test.tsx:457` 为例，用隔离的 macOS 窗口验证焦点和布局。不要修改旧预览来代替正式窗口。

## 实施步骤

1. 在 App.tsx 的 Workspace 中将左、右临时宽度与 app.leftWidth、app.rightWidth 分离，按原有 min/max、474 点主区和窄窗逻辑计算显示宽度。
2. Resize.tsx 将采样值只用于预览，保留 UI 线程 pan、原始起点与过期回调防护。消除重复整数宽度写入，采样不要排队。松开按最终事件算宽度并清空预览，取消/卸载只清预览。
3. 覆盖来回拖动、极端距离、松手后迟到事件和取消。检查 tests 中 Resize 的所有调用者，保留既有兼容性。记录在 docs/subsystems/WORKSPACE.md。

## 边界

不延迟草稿和审批的保存，不改变用户设置的宽度边界。 不换依赖，不改数据库格式。若当前源码与摘录的行为不一致，暂停该处并报告差异，再按已确认的前置改动调整。

## 验证

- 改前后均在隔离工作树运行 `rtk proxy sh tests/test.sh DailyUI.test.tsx`，相关断言应全通过，Unexpected CLI launches 为 0。合并后执行 `rtk proxy bun run check` 和 `rtk git diff --check`，无新的失败或空白错误。
- 在 1512×949 和 800×600 反复拖动分隔线并转向。边缘跟手、无蓝线、焦点与阅读位置稳定，取消后恢复，重开仅记住最终宽度。
- 在 macOS 窗口正常速度及录屏 0.1 倍速逐帧检查，无起始闪动、反向跳帧或结束回弹。开启系统减少动态效果或测试参数 `reducedMotion: true` 复测，保留非位移反馈。以上均通过才完成。
