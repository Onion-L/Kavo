# 010 — 衔接欢迎页与第一条消息

- **Status** 已实施，见[合并验收](README.md#合并验收)
- **Baseline** `c12c0fe`
- **Commit** `036d78a`
- **Severity** MEDIUM
- **Category** 空间关系与中断
- **Estimated scope** 2–4 个文件，约 80 行

## 问题

首次发送成功时欢迎内容消失、底部空白和 padding 同时改变，输入框从中间跳到底部。

`App.tsx:159–182`

```tsx
      <Main {...p}>
        <View class="flex-1 min-w-0 min-h-0" testID="conversation">
          <If when={!empty()} else={<View class="flex-1" />}>
            <Conversation
              app={app}
              chat={chat}
              height={p.height}
              onFile={showFile}
              onQuote={p.onQuote}
            />
          </If>
          <View
            class="w-full self-center"
            style={{
              maxWidth: 736 + inset() * 2,
              paddingHorizontal: inset(),
              paddingBottom: empty() && p.height >= 680 ? p.height * 0.1 : p.height < 680 ? 6 : 10,
            }}
          >
            <If when={empty()}>
              <Greeting nav={nav} chat={chat} short={p.height < 680} />
            </If>
            <Decision app={app} chat={chat} onFile={showFile} />
            <Composer
```

`App.tsx:193–197`

```tsx
          </View>
          <If when={empty()}>
            <View class="flex-1" />
          </If>
        </View>
```

`components/workspace/daily.ts:521–535`

```tsx
          batch(() => {
            c.log.offset = offset;
            c.log.turns.push(turn);
            c.log.draft = row.draft;
            staleSource = sourceChanged();
            c.command = executable;
            c.log.lastCommand = executable;
            thread.turnId.set("");
            if (c.title() === "新建会话") c.title.set(row.title);
            c.updated.set(row.updated);
            c.messages.update((list) => [...list, { kind: "user", text, requested: settings }]);
            if (original === c.draft() && JSON.stringify(files) === JSON.stringify(c.files())) {
              c.draft.set("");
              c.files.set([]);
            }
```

## 目标

首次本地确认发送后让现有输入框从原位置移动到最终位置，200 ms，cubic-bezier(0.77, 0, 0.175, 1)。欢迎文字 120 ms 淡出，cubic-bezier(0.23, 1, 0.32, 1)。

## 仓库约定

正式入口是 `App.tsx`，界面使用 NSH 信号和原生控件。沿用 `components/workspace/daily/ModelPicker.tsx:121–129` 的 effect 清理方式，页面卸载时撤销订阅和待执行回调。以 `DailyUI.test.tsx:457` 为例，用隔离的 macOS 窗口验证焦点和布局。不要修改旧预览来代替正式窗口。

## 实施步骤

1. 在 App.tsx 的 Session 中按当前会话 empty 从真变假识别首次确认，排除历史恢复和重新挂载。使用 motion.send、motion.move、motion.hover、motion.out。优先使用局部 animateLayout 或量取真实位置后用原生 translateY 归零。
2. 始终只有一个 Composer。旧标题退场期间不可点、不可被读屏重复读取。切会话、用户输入、窗口缩放或卸载时不能遗留动画坐标。reduceMotion() 直接对齐，保留淡出。发送立即派发，动画不得阻塞回车。
3. 测试草稿保留、失败不误触发、历史恢复、第二次发送和窄窗，补 docs/subsystems/WORKSPACE.md。

## 边界

依赖 007、008。不得动发送流程、审批、恢复或清空草稿的时机。 不换依赖，不改数据库格式。若当前源码与摘录的行为不一致，暂停该处并报告差异，再按已确认的前置改动调整。

## 验证

- 改前后均在隔离工作树运行 `rtk proxy sh tests/test.sh DailyUI.test.tsx`，相关断言应全通过，Unexpected CLI launches 为 0。合并后执行 `rtk proxy bun run check` 和 `rtk git diff --check`，无新的失败或空白错误。
- 从独立对话和项目各发首条消息。输入框连续落位，立即输入第二条无焦点变化。回执失败时仍可编辑，切换历史会话不重播。
- 在 macOS 窗口正常速度及录屏 0.1 倍速逐帧检查，无起始闪动、反向跳帧或结束回弹。开启系统减少动态效果或测试参数 `reducedMotion: true` 复测，保留非位移反馈。以上均通过才完成。
