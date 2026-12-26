# 007 — 统一 NSH 动效与减少动态效果策略

- **Status** 已实施，见[合并验收](README.md#合并验收)
- **Baseline** `c12c0fe`
- **Commit** `20bb284`
- **Severity** MEDIUM
- **Category** 一致性与可访问性
- **Estimated scope** 3 个文件，约 50 行

## 问题

设计已明确节奏，但尚无共享时长和曲线。新动效需统一跟随系统偏好。

`DESIGN.md:80–81`

```md
| 几何 | 左栏初始 254、右栏 344、行高 34，顶栏 66、矮窗 48，正文与输入框最大宽度 736，图标 16、点击区域至少 28 |
| 动效 | 反馈立即出现，常规过渡 120–200 ms、缓出。拖动跟手，流式文本不重复入场。减少动效时取消位移 |
```

`components/workspace/daily/Navigation.tsx:719–726`

```tsx
  keymap.bind("escape", nav.close, { when: "always", overFocused: true });
  return (
    <Dialog
      open
      animation="fade"
      accessibilityLabel={t("Settings")}
      backdropClass="bg-black/60"
      onOpenChange={(e) => {
```

`components/workspace/daily/Folders.tsx:15–21`

```tsx
  return (
    <Dialog
      open
      accessibilityLabel={t(p.title)}
      animation="none"
      onOpenChange={(e) => {
        if (!e.open) p.close();
```

## 目标

新增 components/workspace/motion.ts，导出 motion 常量。hover 120、press 160、popup 150、panel 200、send 200，单位 ms。out 为 cubic-bezier(0.23, 1, 0.32, 1)，move 为 cubic-bezier(0.77, 0, 0.175, 1)，drawer 为 cubic-bezier(0.32, 0.72, 0, 1)。

## 仓库约定

正式入口是 `App.tsx`，界面使用 NSH 信号和原生控件。沿用 `components/workspace/daily/ModelPicker.tsx:121–129` 的 effect 清理方式，页面卸载时撤销订阅和待执行回调。以 `DailyUI.test.tsx:457` 为例，用隔离的 macOS 窗口验证焦点和布局。不要修改旧预览来代替正式窗口。

## 实施步骤

1. 以 controls.tsx 的 font、tones 为例，用 as const 定义 motion。NSH 用 reduceMotion() 响应系统设置。仅暴露实际使用的参数，可同时导出匹配的 bezier 元组或 Easing，避免重复数字。
2. 为后续按钮和弹层统一指定 opacity、transform 等明确属性，禁止 all。快捷键、输入、选中态和退出确认即时。减少动态效果时去掉缩放、滚动补间与位移，保留颜色或淡入反馈。
3. 用 NSH test 的 reducedMotion 参数测真/假两个分支。更新 DESIGN.md 记录精确值与范围，保持已有配色和布局。

## 边界

其他批次通过 import { motion } from './motion' 或相对路径使用上述字段。禁止引入依赖或向项目添加 CSS 运行时。 不换依赖，不改数据库格式。若当前源码与摘录的行为不一致，暂停该处并报告差异，再按已确认的前置改动调整。

## 验证

- 改前后均在隔离工作树运行 `rtk proxy sh tests/test.sh DailyUI.test.tsx`，相关断言应全通过，Unexpected CLI launches 为 0。合并后执行 `rtk proxy bun run check` 和 `rtk git diff --check`，无新的失败或空白错误。
- 打开减少动态效果再检查侧栏、输入和弹层。系统偏好变化后下一次操作生效，不闪回初始态。⌘K、⌥M、Esc 立即响应。
- 在 macOS 窗口正常速度及录屏 0.1 倍速逐帧检查，无起始闪动、反向跳帧或结束回弹。开启系统减少动态效果或测试参数 `reducedMotion: true` 复测，保留非位移反馈。以上均通过才完成。
