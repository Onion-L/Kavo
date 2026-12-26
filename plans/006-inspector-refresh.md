# 006 — 刷新右栏时保留当前内容

- **Status** 已实施，见[合并验收](README.md#合并验收)
- **Baseline** `c12c0fe`
- **Commit** `ca9602b`
- **Severity** MEDIUM
- **Category** 连续性与中断
- **Estimated scope** 3 个文件，约 55 行

## 问题

刷新当前路径时先卸载正文再显示加载占位，容易出现空白帧和位置变化。

`components/workspace/daily/Inspector.tsx:31–55`

```tsx
  async function load() {
    const id = ++generation;
    loading.set(true);
    error.set("");
    try {
      if (file()) {
        const text = await app.read(chat, file());
        if (generation === id) content.set(text);
      } else if (tab() === "Changes") {
        const result = await app.changes(chat);
        if (generation !== id) return;
        branch.set(result.branch);
        p.onBranch(result.branch);
        changes.set(result.files);
      } else {
        const result = await app.entries(chat, dir());
        if (generation === id) entries.set(result);
      }
    } catch (e) {
      if (generation === id) {
        if (!file() && tab() === "Changes") p.onBranch("");
        error.set(e instanceof Error ? e.message : String(e));
      }
    } finally {
      if (generation === id) loading.set(false);
```

`components/workspace/daily/Inspector.tsx:113–125`

```tsx
      <Scroll class="flex-1" testID="inspector-content">
        <View class="px-3 pt-2 pb-4">
          <If when={loading()}>
            <Body>Loading…</Body>
          </If>
          <If when={error()}>
            <View class="px-2 py-2 gap-1">
              <Icon name="info" color={tones().error} />
              <Body color={tones().error}>{error()}</Body>
            </View>
          </If>
          <If when={!error() && !loading()}>
            <If when={file()}>
```

## 目标

同一工作区、标签、目录及文件刷新时保留已成功内容和滚动。首读和换目标按原规则清空。刷新提示不挤占正文，反馈 0 ms。

## 仓库约定

正式入口是 `App.tsx`，界面使用 NSH 信号和原生控件。沿用 `components/workspace/daily/ModelPicker.tsx:121–129` 的 effect 清理方式，页面卸载时撤销订阅和待执行回调。以 `DailyUI.test.tsx:457` 为例，用隔离的 macOS 窗口验证焦点和布局。不要修改旧预览来代替正式窗口。

## 实施步骤

1. 在 Inspector.tsx 按标签、目录、文件识别成功快照，仅同一目标刷新时保留已显示的主体。在固定头部标记刷新状态，正文不增减占位高度。
2. 保留 generation 防护，成功就地替换，切目标或错误时清理过期正文并显示原错误。快速 A→B→A、卸载与隐藏时不显示过期结果。
3. 测试延迟响应下的同路径刷新、跨路径及文件被删除的失败态，补 docs/subsystems/WORKSPACE.md。

## 边界

不改文件权限、数据格式和读文件接口，不预读其他目录。 不换依赖，不改数据库格式。若当前源码与摘录的行为不一致，暂停该处并报告差异，再按已确认的前置改动调整。

## 验证

- 改前后均在隔离工作树运行 `rtk proxy sh tests/test.sh DailyUI.test.tsx`，相关断言应全通过，Unexpected CLI launches 为 0。合并后执行 `rtk proxy bun run check` 和 `rtk git diff --check`，无新的失败或空白错误。
- 滚到文件一半反复刷新，然后快速切换文件与更改。刷新无白闪，旧回包不覆盖新文件，失败不显示过期成功内容。
- 在 macOS 窗口正常速度及录屏 0.1 倍速逐帧检查，无起始闪动、反向跳帧或结束回弹。开启系统减少动态效果或测试参数 `reducedMotion: true` 复测，保留非位移反馈。以上均通过才完成。
