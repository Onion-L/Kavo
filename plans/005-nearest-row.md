# 005 — 让键盘导航只滚动刚出界的候选项

- **Status** 已实施，见[合并验收](README.md#合并验收)
- **Baseline** `c12c0fe`
- **Commit** `54aaf62`
- **Severity** MEDIUM
- **Category** 频率与连续性
- **Estimated scope** 4–6 个文件，约 70 行

## 问题

每按一次方向键就用固定偏移重设列表位置，候选仍在可视区也会移动。

`components/workspace/menu.ts:62–70`

```tsx
  const active = signal(-1);
  let list: ScrollRef | undefined;
  function set(i: number) {
    active.set(i);
    if (list) list.scrollTo({ y: Math.max(0, i * rowHeight - 94) });
  }
  function reset(query: string) {
    set(!count() ? -1 : query.trim() ? 0 : initial());
  }
```

`components/workspace/daily/Folders.tsx:148–153`

```tsx
  function move(delta: number) {
    const next = step(active(), matches().length, delta);
    if (next < 0) return;
    active.set(next);
    scroll.scrollTo({ y: Math.max(0, next * 36 - 122) });
  }
```

`components/workspace/daily/ModelPicker.tsx:119–129`

```tsx
  const modelRows = new Map<string, ViewRef>();
  const effortRows = new Map<string, ViewRef>();
  effect(() => {
    const id = candidate()?.id;
    const level = levels()[effortIndex()]?.id;
    const frame = requestAnimationFrame(() => {
      if (id) modelRows.get(id)?.reveal({ vertical: "nearest", animated: false });
      if (level) effortRows.get(level)?.reveal({ vertical: "nearest", animated: false });
    });
    return () => cancelAnimationFrame(frame);
  });
```

## 目标

项目、会话、@、附件与文件夹都使用 reveal({ vertical: "nearest", animated: false }) 或按实际视口做等价最小滚动，0 ms。

## 仓库约定

正式入口是 `App.tsx`，界面使用 NSH 信号和原生控件。沿用 `components/workspace/daily/ModelPicker.tsx:121–129` 的 effect 清理方式，页面卸载时撤销订阅和待执行回调。以 `DailyUI.test.tsx:457` 为例，用隔离的 macOS 窗口验证焦点和布局。不要修改旧预览来代替正式窗口。

## 实施步骤

1. 仿照 ModelPicker.tsx 的 ViewRef.reveal，在 menu.ts 集中管理打开、搜索重置与按键移动。可直接用行 ref 或可见范围，避免固定居中常量。
2. 接入 daily/Navigation.tsx、daily/References.tsx、daily/Folders.tsx 与 overlays.tsx 的 Item。处理过滤后索引变化、循环、空结果，鼠标悬停只改选中。卸载后释放引用和待执行帧。
3. 补 DailyUI.test.tsx 键盘回归，保留旧预览调用者签名或同步兼容；更新 docs/subsystems/WORKSPACE.md。

## 边界

不改变排名、输入法、Esc 返回和发送行为，不给键盘动作加补间。 不换依赖，不改数据库格式。若当前源码与摘录的行为不一致，暂停该处并报告差异，再按已确认的前置改动调整。

## 验证

- 改前后均在隔离工作树运行 `rtk proxy sh tests/test.sh DailyUI.test.tsx`，相关断言应全通过，Unexpected CLI launches 为 0。合并后执行 `rtk proxy bun run check` 和 `rtk git diff --check`，无新的失败或空白错误。
- 长列表从首行向下连按，已完全可见时列表静止。末尾循环到开头并输入新查询，当前行可见，立即按回车命中正确项。
- 在 macOS 窗口正常速度及录屏 0.1 倍速逐帧检查，无起始闪动、反向跳帧或结束回弹。开启系统减少动态效果或测试参数 `reducedMotion: true` 复测，保留非位移反馈。以上均通过才完成。
