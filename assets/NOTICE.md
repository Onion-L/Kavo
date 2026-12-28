# 随包资源

[文件校验表](SHA256SUMS)覆盖本目录中的资源、许可与说明。品牌图标随应用提供，运行时不请求网络资源。

## 提供商标志

以下标志归各品牌所有，仅用于标识相应的产品或服务，不表示合作或背书。分发前应核对各品牌的使用条款。文件名中的 `dark` 和 `light` 指背景，切换主题使用原版配色。图标按原比例显示，不应用通用图标的着色。

| 文件 | 官方来源 | 核对方法 |
| --- | --- | --- |
| `providers/codex-{dark,light}.svg` | [OpenAI 品牌指南](https://openai.com/brand/)与 [OpenAI 标志包](https://assets.ctfassets.net/kftzwdyauwt9/1HZOG40P2AQ264b9J2jklX/c16adce3ceff2f2c98669a1c5e100dd9/OpenAI-logos.zip) | Codex 使用独立 Blossom。分别与 `OpenAI-logos/SVGs/OAI_OpenAI-Blossom_{White,Black}.svg` 逐字节核对，保留透明画布 |
| `providers/opencode-{dark,light}.svg` | [OpenCode 品牌页](https://opencode.ai/brand) | 与官方[深色背景版](https://opencode.ai/brand/files/opencode-logo-dark.svg)和[浅色背景版](https://opencode.ai/brand/files/opencode-logo-light.svg)逐字节核对 |
| `providers/kimi.svg` | [Kimi Code](https://www.kimi.com/code) 桌面版 1.4.2 | `Contents/Resources/desktop-dist/assets/main-BVDCsvvI.js` 的 `ch-logo` 内联 SVG，保留原 viewBox、渐变、路径及颜色，去掉组件样式标记和交互 |
| `providers/claude.svg` | [Claude Code 文档](https://code.claude.com/docs/en/overview)的[横排标志](https://mintcdn.com/claude-code/c5r9_6tjPMzFdDDT/logo/light.svg) | 取首个独立星形 path，保留原色与坐标，画布为左侧 28×28 的图形区域 |
| `providers/antigravity.svg` | [Google Antigravity](https://antigravity.google/) IDE 2.9.0 | 与应用内 `Contents/Resources/app/out/media/antigravity-gradient-logo.svg` 逐字节核对 |

Kimi Code 和 Antigravity 仅在预览夹具中展示。正式工作区见[当前支持范围](../docs/PRODUCT.md#当前支持范围)。

## 工作区打开方式

图标仅用于标识已安装的应用，权利归各自所有者。取自各应用 `Contents/Info.plist` 的 `CFBundleIconFile` 指向的 `Contents/Resources/` 文件。按下表的 ICNS 类型取出原始 PNG 数据，去掉 8 字节的块头后可逐字节核对。显示时保留透明边距和原色。

| 文件 | 应用与版本 | 来源与类型 |
| --- | --- | --- |
| `editors/zed.png` | [Zed](https://zed.dev/) 1.33.0 | `Zed.icns` · `ic09` |
| `editors/cursor.png` | [Cursor](https://cursor.com/) 3.36.4 | `Cursor.icns` · `ic12` |
| `editors/vscode.png` | [Visual Studio Code](https://code.visualstudio.com/) 1.132.0 | `Code.icns` · `ic12` |
| `editors/finder.png` | macOS 访达 27.0 | `Finder.icns` · `ic07` |

## 通用图标和字体

第三方资源路径相对于上游 npm 包的 `package/` 目录。文件按原字节保存，程序不依赖这些 npm 包。

| 文件 | 作者与固定来源 | 使用依据 |
| --- | --- | --- |
| `kavo/folder-dashed.svg` | 下列 Lucide 的 `folder.svg`，轮廓改为虚线 | No project 分组 |
| `kavo/split-horizontal.svg`、`kavo/split-vertical.svg` | Kavo 原创，按 24 点画布绘制 | 终端左右、上下分屏 |
| `kavo/link.svg` | Kavo 原创，按 24 点画布绘制 | 复制提示词链接 |
| `kavo/star.svg`、`kavo/star-filled.svg` | Kavo 三栏联选原型中的 i-star、i-filled 路径，补齐 SVG 画布和线条样式 | 项目内收藏状态图形 |
| `kavo/commands/*.svg` | Kavo 原创，按 16 点画布绘制 | 指令、模板和技能补全菜单 |
| `kavo/progress-list.svg`、`kavo/progress-done.svg` | Kavo 原创，按进度卡片参考绘制 | 当前进度标题与胶囊图标 |
| `icons/circle-check.svg` | Kavo 按参考图圆周与勾线重绘 | 已完成待办 |
| `icons/*.svg` | Lucide Contributors 与 Cole Bemis。[lucide-static 0.541.0](https://registry.npmjs.org/lucide-static/-/lucide-static-0.541.0.tgz) 的 `icons/` 同名文件 | 按 [Lucide 许可](https://lucide.dev/license)保留 [ISC 及 Feather 部分的 MIT 声明](Lucide-LICENSE.txt) |
| `fonts/Geist.ttf`、`Geist-Medium.ttf`、`Geist-SemiBold.ttf` | Vercel 与 basement.studio。[geist 1.10.0](https://registry.npmjs.org/geist/-/geist-1.10.0.tgz) 的 `dist/fonts/geist-sans/`，Regular 文件本地名省略 `-Regular` | 按 [Geist 项目](https://github.com/vercel/geist-font)说明随附 [SIL OFL 1.1](fonts/Geist-OFL.txt) |
| `fonts/GeistMono.ttf` | 同一 Geist 包的 `dist/fonts/geist-mono/GeistMono-Regular.ttf` | 同上 |
| `fonts/SymbolsNerdFontMono-Regular.ttf` | [ryanoasis/nerd-fonts v3.5.1](https://github.com/ryanoasis/nerd-fonts/releases/tag/v3.5.1) 的 `NerdFontsSymbolsOnly.tar.xz` | 终端 Nerd Font / Powerline 图标回退（参考 T3 Code）；随附 [MIT 许可](fonts/NerdFonts-LICENSE.txt)，各图标集上游许可详见 nerd-fonts 审计记录 |

## 重新核对

下载对应版本并对照注册表元数据的 `dist.integrity`，同时检查原压缩包的 SHA-256。解包后逐个用 `cmp` 核对上表第三方资源、Lucide 的 `LICENSE` 和 Geist 的 `LICENSE.txt`。更换版本先复核许可，再更新本页和校验表。分发时一并携带两份许可及本页。

| 压缩包 | SHA-256 |
| --- | --- |
| lucide-static-0.541.0.tgz | `c4f3ca382f0584165cfd87660475624a620a31d5db8fd4889a0d49b65cb0c643` |
| geist-1.10.0.tgz | `99d857a86c158a2b509beabc19cf3a2fc06526baf915a39d760a2a7f8c450d56` |
| NerdFontsSymbolsOnly.tar.xz (v3.5.1) | `01172f37db8543edb102e5cb5c64101c9f4686630804d49b419aa07b23a69996` |
