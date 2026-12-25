# Kavo

Native Shell 0.8.1 · TSX + Rust

```sh
bun install --frozen-lockfile
bun run lint
nsh check
nsh test
nsh run
```

## 试用 Codex

1. 先在终端运行 `codex login status` 检查本机 CLI 登录状态。开发验证使用 `codex-cli 0.180.0`。
2. 运行 `nsh run`。在左侧项目筛选菜单中选择「新建项目」，进入实际目录后按 ⌘Enter。已有项目可以按 ⌘N 新建会话。
3. 确认输入框下方的项目路径和权限模式。默认使用本机 CLI 的账号和模型，发送消息会消耗对应额度。要更换模型，打开模型菜单，点击「加载 Codex 模型」。新选择在下一轮连接确认后生效。
4. 需要修改文件时，把「只读」切换为「确认更改」。展开工具记录核对命令或补丁。审批时可以点击选项、按对应数字，或用上下键选择后按回车。Esc 或停止按钮中断当前轮次。切换会话不会中断后台执行。
5. 如果从桌面启动时找不到 `codex`，在「设置 → 提供商 → Codex」填写可执行文件的绝对路径。路径不接受命令行参数。修改后对新连接生效。

每个真实会话首次发送时启动独立的 `codex app-server`。两种模式都请求禁用网络的只读沙箱。只读模式禁用提权，确认更改模式使用 Codex 的 `untrusted` 策略。受信任的读取操作可能直接执行。批准命令可能允许它在沙箱外运行，停止不会撤销已执行的操作。共享目录的会话可以看到彼此的改动。Codex 仍需连接模型服务。Kavo 暂时只在内存保存会话和设置，退出后无法从 Kavo 恢复。Codex CLI 自身可以保留线程历史。

预置会话、Kimi、定时任务、分支与文件面板、终端和用量页仍是本地预览。示例对话不会发送到 Codex。暂不支持在真实聊天中添加附件。

快捷键包括 ⌘B 切换侧栏、⌘, 打开设置、⌘J 切换终端、⌘⌥B 切换右栏。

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
