# 009 — 从触发位置打开模型、权限与附件面板

- **Status** 已实施，见[合并验收](README.md#合并验收)
- **Baseline** `c12c0fe`
- **Commit** `d3b2929`
- **Severity** MEDIUM
- **Category** 空间关系与缓动
- **Estimated scope** 4–6 个文件，约 90 行

## 问题

模型、附件和权限入口缺少位置连续性。键盘候选若统一加入位移动画会拖慢输入。

`components/workspace/daily/ModelPicker.tsx:207–220`

```tsx
  return (
    <Overlay
      anchor={p.anchor}
      placement="top"
      align="end"
      offset={8}
      margin={10}
      onPressOutside={() => p.change(false)}
      onCancel={close}
      onPosition={(e) => height.set(Math.min(382, Math.floor(e.available.height)))}
      testID="model-catalog"
      style={{ width: p.compact ? 436 : 572, height: height() }}
      class="flex-row rounded-[14px] border border-[#FFFFFF24] shadow-xl overflow-hidden bg-[#202020]"
    >
```

`components/workspace/daily/References.tsx:193–203`

```tsx
    <Overlay
      anchor={p.anchor}
      align="start"
      placement="top"
      offset={8}
      margin={10}
      testID="file-suggestions"
      onPressOutside={r.close}
      onCancel={r.dismiss}
      class="w-[368px] rounded-xl border border-[#FFFFFF1A] bg-[#202020] shadow-xl overflow-hidden"
    >
```

`components/workspace/overlays.tsx:98–104`

```tsx
      placement={p.side ? "right" : p.above ? "top" : "bottom"}
      align={p.end ? "end" : "start"}
      offset={p.point ? 0 : (p.offset ?? (p.side ? 0 : 6))}
      popupClass="gap-0.5 rounded-xl border border-[#dedede] dark:border-[#303030] bg-[#ffffff] dark:bg-[#1b1b1b] p-1 shadow-xl"
      popupStyle={{ width: p.width ?? 224 }}
      trigger={
        <View
```

## 目标

鼠标打开时整体 opacity 0→1 和 scale 0.97→1，150 ms，cubic-bezier(0.23, 1, 0.32, 1)。模型、权限贴右端，附件贴左端，翻转时交换上下原点。

## 仓库约定

正式入口是 `App.tsx`，界面使用 NSH 信号和原生控件。沿用 `components/workspace/daily/ModelPicker.tsx:121–129` 的 effect 清理方式，页面卸载时撤销订阅和待执行回调。以 `DailyUI.test.tsx:457` 为例，用隔离的 macOS 窗口验证焦点和布局。不要修改旧预览来代替正式窗口。

## 实施步骤

1. 复用 components/workspace/motion.ts 的 motion.popup、motion.out，在 daily/Composer.tsx 区分点击和 ⌥M。手输 @、快捷键和 Esc 均即时。用 NSH 原生过渡或 AnimatedValue，只作用于单个弹层。
2. 对 daily/ModelPicker.tsx 与 daily/References.tsx 使用 Overlay 实际 onPosition 的 placement，权限从 overlays.tsx 的 Popup 使用 Popover 原生弹层样式。减少动态效果仅淡入。确保定位、键盘与命中不等动画。
3. 切 Harness、模型、推理档位、过滤和搜索时不重播；卸载后无遗留回调。增加 DailyUI.test.tsx 覆盖小窗、键盘和减少动态效果并更新 docs/subsystems/WORKSPACE.md。

## 边界

依赖 007。保持原模型选择、刷新和命令触发条件，绝不为 hover 启动 CLI。 不换依赖，不改数据库格式。若当前源码与摘录的行为不一致，暂停该处并报告差异，再按已确认的前置改动调整。

## 验证

- 改前后均在隔离工作树运行 `rtk proxy sh tests/test.sh DailyUI.test.tsx`，相关断言应全通过，Unexpected CLI launches 为 0。合并后执行 `rtk proxy bun run check` 和 `rtk git diff --check`，无新的失败或空白错误。
- 点开三栏联选，快速切换来源和搜索，Esc 关闭后立刻输入；长草稿令面板翻转时，靠近按钮的角应稳定。按 ⌥M 或键入 @ 后立即用方向键选择。
- 在 macOS 窗口正常速度及录屏 0.1 倍速逐帧检查，无起始闪动、反向跳帧或结束回弹。开启系统减少动态效果或测试参数 `reducedMotion: true` 复测，保留非位移反馈。以上均通过才完成。
