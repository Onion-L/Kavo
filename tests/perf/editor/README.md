# macOS 常驻输入框实验

目标是让同一窗口中的多行编辑器一直挂在原来的父视图下。切换会话时保留各自的草稿，清空上次编辑的撤销、重做和选区，光标落在新草稿末尾。这与现有重建输入框时的行为一致。窗口关闭或工作区卸载仍销毁编辑器。

**两份补丁配套使用。** [Kavo 补丁](kavo.patch)依赖 [NSH 补丁](nsh.patch)。单独给 NSH 0.8.1 的 `Input` 传 `value`，两个同文草稿之间可能互相撤销。[测量结果](../../../docs/archive/perf/BASELINE-87B2300E4.md#常驻输入框实验)单列在基线中。

## 复现

这是 NSH 0.8.1 的历史实验。当前项目使用官方 0.11.1。复现实验时请在 Kavo 提交 `9c7e836` 的独立副本中使用旧版 CLI，确保 Rust 依赖和补丁基于同一版本。当前版本的常规隔离检查直接运行 `bun run perf:native editor`。

在 macOS 上先用 NSH 0.8.1（`98b97b1`）完成常规检查和原生测试。准备脚本将本地 Cargo 缓存里的四个 crate 复制到临时目录，只修改副本。需要 Git、Cargo、Bun 和 NSH，首次编译需要数 GB 临时空间。

```sh
# 在 Kavo 根目录验证现有行为
bun run perf:native editor

# app 指向源码副本，父目录下还有 crates/
app=$(sh tests/perf/editor/prepare.sh) && (
  set -e
  cd "$app"
  nsh check
  sh tests/test.sh DailyUI.test.tsx --release
  bun run perf:native editor
  CARGO_PROFILE_RELEASE_STRIP=none sh tests/test.sh Document.test.tsx --target macos --release
  bun run perf:memory editor
)
```

最后一项需要辅助功能权限，使用临时数据库和独立打包进程，分别在 0、600、1,200、1,800 次检查原生对象地址。命令结束后可删除脚本输出的临时工作目录。需要更长的曲线时，在副本中跑 `bun run perf:memory long`。要分解[堆碎片](../../../docs/archive/perf/BASELINE-87B2300E4.md#切换时的堆碎片)，跑 `bun run perf:memory pages`。

## 两边各负责什么

- Kavo 的 `App.tsx` 保持输入框的位置不变。正文列表沿用[阅读位置规则](../../../docs/subsystems/WORKSPACE.md#对话阅读)，审批和右栏按会话创建。只有常驻的 `Input` 同时绑定 `documentKey={chat.id}` 和受控草稿。引用候选、附件、菜单、快捷键、组字标记和确认键的防误发计时仍属于各自会话。
- `nsh-core` 在文档标识变化时递增版本，重置编辑计数、组字、测量和滚动状态。即使两边都是空串，也要按顺序下发配置和文本。普通输入、草稿保存及同文档重绘不能增加版本。
- `nsh-platform-macos` 在同一次原生更新中丢弃仍在组字的标记、待应用文本和选区，结束撤销合并，只移除当前文本存储的撤销记录。更新文本期间屏蔽回调，按 UTF-16 定位光标。已因失焦提交的文本归原会话。不改变系统输入源。
- `nsh-engine` 在更新内部文本和触发 JS 之前核对事件版本，同时检查同一批尚未应用的文档切换。A → B → A 也要拒绝第一轮 A 的迟到事件。焦点属于控件，继续按原路径处理。
- `nsh-testing` 的模拟输入框在切换时同步重置编辑计数、选区和组字。否则模拟器会把新草稿当成过期写入。补丁内的 `DocumentKey.d.ts` 仅用于旧 CLI 的内置类型，正式支持需要同步 NSH 的组件类型和运行时。

## 合入前的验证

[Kavo 原生用例](../editor.ts)先确认窗口内撤销和重做确实有效，再覆盖同文、清空、重做、全选、组字时点击侧栏、切换后直接打字。补丁中的 `Document.test.tsx` 还覆盖不失焦切换、含 emoji 的光标位置和按键引发的迟到编辑。去掉 `Composer.tsx` 的 `documentKey` 可复现同文撤销失败。

自动组字通过 NSH 的 `app.compose` 写入原生标记文本。发布前仍需用系统中文拼音和日文输入法实测候选窗、确认键与快捷键切换，检查快速往返、长草稿的滚动位置和其他输入框的撤销记录。该实验只验证了 macOS 受控多行输入框。其他平台或未支持此属性的宿主继续按会话重建。
