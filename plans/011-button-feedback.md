# 011 — 统一按压反馈和回复操作的显隐

- **Status** 已实施，见[合并验收](README.md#合并验收)
- **Baseline** `c12c0fe`
- **Commit** `5602137`、`47df675`
- **Severity** LOW
- **Category** 触感与可访问性
- **Estimated scope** 4–6 个文件，约 70 行

## 问题

工具按钮主要靠颜色反馈，鼠标移入回复时复制和引用直接出现。

`components/workspace/controls.tsx:307–318`

```tsx
  return (
    <Button
      accessibilityLabel={p.label}
      tooltip={<Tooltip>{t(p.label)}</Tooltip>}
      class={"items-center justify-center disabled:opacity-40 " + hover}
      style={{ width: p.size ?? 28, height: p.size ?? 28 }}
      selected={p.selected}
      selectedStyle={{ backgroundColor: selectionColor("#ffffff1c") }}
      disabled={p.disabled}
      onPress={p.onPress}
    >
      <If when={p.icon} else={p.children}>
```

`components/workspace/daily/Composer.tsx:316–326`

```tsx
              <Button
                testID="send"
                accessibilityLabel={t("Send")}
                disabled={!canSend()}
                class="size-8 items-center justify-center rounded-full bg-[#EEEEEE] hover:bg-white active:opacity-80 disabled:bg-[#808080]"
                style={{
                  backgroundImage: canSend() ? undefined : "linear-gradient(to bottom, #909090, #6E6E6E)",
                }}
                onPress={send}
              >
                <Icon name="up" size={16} color={canSend() ? "#171717" : "#1F1F1F"} />
```

`components/workspace/Conversation.tsx:241–258`

```tsx
                  <If when={turn().answer && !(c.codex.busy() && i() === turns().length - 1)}>
                    <View class="h-[26px] flex-row gap-px items-center" style={{ marginLeft: -5 }}>
                      <If when={hovered() === turn().start}>
                        <Action
                          label="复制回复"
                          size={26}
                          glyphSize={14}
                          icon="copy"
                          onPress={() => void copy(turn())}
                        />
                        <Action
                          label="引用到输入框"
                          size={26}
                          glyphSize={14}
                          icon="chat"
                          onPress={() => quote(turn().answer)}
                        />
                        <If when={copied()?.start === turn().start}>
```

## 目标

鼠标按下独立图标、主要按钮缩至 0.97，松开回 1，160 ms，cubic-bezier(0.23, 1, 0.32, 1)。回复操作原位透明度 0↔1，120 ms ease。

## 仓库约定

正式入口是 `App.tsx`，界面使用 NSH 信号和原生控件。沿用 `components/workspace/daily/ModelPicker.tsx:121–129` 的 effect 清理方式，页面卸载时撤销订阅和待执行回调。以 `DailyUI.test.tsx:457` 为例，用隔离的 macOS 窗口验证焦点和布局。不要修改旧预览来代替正式窗口。

## 实施步骤

1. 用 motion.press、motion.out 在 controls.tsx 的 Action、overlays.tsx 的 Pill、daily/Composer.tsx 的发送/停止和附件等独立按钮添加显式 transform 过渡，不给列表行和输入文字加缩放。保留按下颜色和禁用态，reduceMotion() 去掉缩放。
2. 在 Conversation.tsx 保持原 26 点槽位，只有已完成且悬停的回复可以操作。离开后立即取消命中、焦点和无障碍可见性，再让图标淡出。快速反转过渡不重启。避免给整段历史预建按钮。
3. 补 Daily.test.tsx 的悬停、复制、引用、离开、禁用和减少动态效果回归，记录在 docs/subsystems/WORKSPACE.md。

## 边界

依赖 007、001。按钮和回复操作可分开提交。复制反馈的 1600 ms 计时不改变。 不换依赖，不改数据库格式。若当前源码与摘录的行为不一致，暂停该处并报告差异，再按已确认的前置改动调整。

## 验证

- 改前后均在隔离工作树运行 `rtk proxy sh tests/test.sh Daily.test.tsx`，相关断言应全通过，Unexpected CLI launches 为 0。合并后执行 `rtk proxy bun run check` 和 `rtk git diff --check`，无新的失败或空白错误。
- 快速划过多条已完成回复，图标柔和显隐，文字和底部不动。按住、移出再释放，不误发、不残留缩放，不出现隐藏操作的点击区。
- 在 macOS 窗口正常速度及录屏 0.1 倍速逐帧检查，无起始闪动、反向跳帧或结束回弹。开启系统减少动态效果或测试参数 `reducedMotion: true` 复测，保留非位移反馈。以上均通过才完成。
