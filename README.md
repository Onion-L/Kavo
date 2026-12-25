# Kavo

Native Shell 0.8.1 · TSX + Rust

```sh
bun install --frozen-lockfile
bun run lint
nsh check
nsh test
nsh run
```

`nsh run` 启动聊天界面原型。按 ⌘N 选择示例项目并新建会话，按 ⌘B 切换侧栏。按 ⌘, 打开设置，按 ⌘J 切换终端，按 ⌘⌥B 切换右栏。左下角的更多菜单可以打开会话管理、定时任务和用量页。

会话、设置、文件改动和定时任务仅保留在内存中。项目、分支、模型回复和用量为示例数据。可在本地预览选中的图片，其他附件只展示文件名。原型不会启动 Agent、运行命令、执行定时任务或修改项目文件。

用 `nsh run UiPreview.tsx` 单独打开组件预览。Oxlint 用于开发，`bun run lint:fix` 可修复支持自动修复的问题。

## 组件

从 `./components/ui` 导入。交互沿用 NSH 的事件和状态，颜色取自 NSH 内置的明暗主题。传入 `class` 追加或覆盖默认样式，`style` 优先级更高。

```tsx
import { signal, View } from "nsh";
import { Button, Input, Switch } from "./components/ui";

function Settings() {
  const name = signal("");
  const resume = signal(true);
  return (
    <View class="gap-3">
      <Input accessibilityLabel="名称" value={name()} onChange={e => name.set(e.value)} />
      <Switch checked={resume()} onChange={e => resume.set(e.checked)}>恢复上次会话</Switch>
      <Button variant="outline" size="sm" disabled={!name()} onPress={() => name.set("")}>
        清空名称
      </Button>
    </View>
  );
}
```

| 组件 | 用法 |
| --- | --- |
| Button | `variant` 支持 default、secondary、outline、ghost、destructive、link。 `size` 支持 sm、default、lg、icon。图标按钮请提供 `accessibilityLabel`。 |
| Input、Textarea、Label | 单行、多行输入与文本标签。输入框用 `accessibilityLabel` 标明用途。 |
| Select | 用 `items` 传入 `{ value, title }` 列表。支持 `value` 和 `onChange`，或用 `defaultValue` 设置初始值。 |
| Checkbox、Switch | 受控组件，使用 `checked` 和 `onChange`。 |
| Tabs、Tab | 每个 Tab 通过 `selected` 和 `onPress` 绑定外部状态。 |
| Badge、Card、Separator | Badge 支持 default、secondary、outline、destructive。分隔线可设置 `orientation="vertical"`。 |
| Progress | `value` 范围为 0–100。 |
| Dialog、Tooltip | Dialog 通过 `open` 和 `onOpenChange` 同步状态。Tooltip 传给目标组件的 `tooltip` 属性。 |
