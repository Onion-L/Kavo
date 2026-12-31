# 随包资源

[文件校验表](SHA256SUMS)覆盖本目录中的资源、许可与说明。品牌图标随应用提供，运行时不请求网络资源。

## Kavo 应用标志

| 文件 | 来源 | 用途 |
| --- | --- | --- |
| [app-icon.png](kavo/app-icon.png) | Kavo 项目用 Imagegen 生成、由用户选定并提供的晴蓝风兔原图 | 应用图标，保留渐变底板和透明外缘 |
| [app-icon.svg](kavo/app-icon.svg) | 按晴蓝风兔原图绘制的矢量稿 | 底板、角色和高光可单独编辑，打包仍使用原图 |
| [mascot.svg](kavo/mascot.svg) | 依据 Imagegen 提取的风兔轮廓绘制 | 透明背景，纯黑头部、两只耳朵和两只白眼睛可独立控制 |
| [mascot.png](kavo/mascot.png) | 由同名 SVG 按原图画布尺寸导出 | 透明背景的独立角色素材 |

## 提供商标志

以下标志归各品牌所有，仅用于标识相应的产品或服务，不表示合作或背书。分发前应核对各品牌的使用条款。文件名中的 `dark` 和 `light` 指背景，切换主题使用原版配色。图标按原比例显示，不应用通用图标的着色。

| 文件 | 来源 | 核对方法 |
| --- | --- | --- |
| `providers/codex-{dark,light}.svg` | [OpenAI 品牌指南](https://openai.com/brand/)与 [OpenAI 标志包](https://assets.ctfassets.net/kftzwdyauwt9/1HZOG40P2AQ264b9J2jklX/c16adce3ceff2f2c98669a1c5e100dd9/OpenAI-logos.zip) | Codex 使用独立 Blossom。分别与 `OpenAI-logos/SVGs/OAI_OpenAI-Blossom_{White,Black}.svg` 逐字节核对，保留透明画布 |
| `providers/opencode-{dark,light}.svg` | [OpenCode 品牌页](https://opencode.ai/brand) | 与官方[深色背景版](https://opencode.ai/brand/files/opencode-logo-dark.svg)和[浅色背景版](https://opencode.ai/brand/files/opencode-logo-light.svg)逐字节核对 |
| `providers/kimi.svg` | [Kimi Code](https://www.kimi.com/code) | 与 [Waku 的 K 字标](https://github.com/Onion-L/waku/blob/8be09c22c24a6e780dd2230d989100a28081d9b4/assets/icons/provider-kimi.svg) 逐字节核对 |
| `providers/claude.svg` | [Claude Code 文档](https://code.claude.com/docs/en/overview)的[横排标志](https://mintcdn.com/claude-code/c5r9_6tjPMzFdDDT/logo/light.svg) | 取首个独立星形 path，保留原色与坐标，画布为左侧 28×28 的图形区域 |
| `providers/antigravity.svg` | [Google Antigravity](https://antigravity.google/) IDE 2.9.0 | 与应用内 `Contents/Resources/app/out/media/antigravity-gradient-logo.svg` 逐字节核对 |
| `providers/glm.svg` | [GLM Agent 注册条目](https://github.com/agentclientprotocol/registry/tree/main/glm-acp-agent) | [注册表原图](https://cdn.agentclientprotocol.com/registry/v1/latest/glm-acp-agent.svg)，社区维护的 GLM Agent 使用 Z.ai 标志 |
| `providers/grok.svg` | [xAI Grok Build 注册条目](https://github.com/agentclientprotocol/registry/tree/main/grok-build) | [注册表原图](https://cdn.agentclientprotocol.com/registry/v1/latest/grok-build.svg) |
| `providers/pi.svg` | [Pi 官网](https://pi.dev/) | 取官方导航标志的单色组 `top_nav_logoMono`，保留画布与路径，用 currentColor 替换网页样式 |

GLM Agent、Grok Build、Kimi Code 和 Pi 的单色 SVG 保留原始路径，按主题使用前景色。

## 工作区打开方式

SVG 来自 [Dashboard Icons](https://dashboardicons.com/)，通过 `get_icon`、`get_icon_svg` 核对条目、原图与许可。图标仅标识检测到的应用，商标归各品牌所有。Apache-2.0 与 LobeHub MIT 声明见 [Icons-LICENSE.txt](Icons-LICENSE.txt)。

| 文件 | Dashboard Icons 条目与上游来源 | 许可、核对与着色 |
| --- | --- | --- |
| `editors/cursor.svg` | [Simple Icons 外部条目 `cursor`](https://dashboardicons.com/icons/external/simpleicons/cursor)（上游 `https://cursor.com/brand`） | CC0-1.0（Simple Icons 集合许可）；原 SVG 的 `viewBox="0 0 24 24"` 和 `path` 不变，仅根元素 `fill="#000000"` 改为 `fill="currentColor"`，界面按主题墨色着色 |
| `editors/zed.svg` | [Simple Icons 外部条目 `zedindustries`](https://dashboardicons.com/icons/external/simpleicons/zedindustries)（上游为 Zed 官方仓库 `assets/icons/logo_96.svg`） | CC0-1.0（Simple Icons 集合许可）；原 SVG 的 `viewBox="0 0 24 24"` 和 `path` 不变，仅根元素 `fill="#084CCF"` 改为 `fill="currentColor"`，界面按主题墨色着色 |
| `editors/vscode.svg` | [原生条目 `vscode`](https://dashboardicons.com/icons/vscode)，即仓库 `svg/vscode.svg` | Apache-2.0；逐字节复制未修改（3275 字节，git blob SHA-1 为 `5cb0e77160a240f1f0b3d799bf7e09f4b2dfa93f`），保留官方蓝色原色 |
| `editors/antigravity.svg` | [LobeHub 外部条目 `antigravity`](https://dashboardicons.com/icons/external/lobehub/antigravity)（对应上游 `antigravity-color.svg`） | MIT（LobeHub Icons）；原始 SVG 未修改（`viewBox="0 0 24 24"`），保留彩色渐变原色 |
| `editors/finder.png` | Dashboard Icons 目录无 macOS 访达 SVG（其公共接口 `search_icons` 查询 `Finder` 仅返回 `iconfinder`、`plane-finder` 等无关条目），改用 macOS 访达 27.0 官方 `Finder.icns` · `ic13`（256×256） | 按 ICNS 块头解析取出 `ic13` 的完整 PNG 数据块，去掉 8 字节块头后逐字节核对；保留官方蓝脸原色，不应用着色 |

## 通用图标和字体

Lucide 和 Geist 路径相对各自 npm 包的 `package/`，运行时不依赖这些包。Nerd Font 来自独立发布包。

| 文件 | 作者与固定来源 | 使用依据 |
| --- | --- | --- |
| `kavo/folder-dashed.svg` | 下列 Lucide 的 `folder.svg`，轮廓改为虚线 | No project 分组 |
| `kavo/split-horizontal.svg`、`kavo/split-vertical.svg` | Kavo 原创，按 24 点画布绘制 | 终端左右、上下分屏 |
| `kavo/link.svg` | Kavo 原创，按 24 点画布绘制 | 复制提示词链接 |
| `kavo/star.svg`、`kavo/star-filled.svg` | Kavo 三栏联选原型中的 i-star、i-filled 路径，补齐 SVG 画布和线条样式 | 按执行端收藏和筛选模型 |
| `kavo/commands/*.svg` | Kavo 原创，按 16 点画布绘制 | 指令、模板和技能补全菜单 |
| `kavo/progress-list.svg`、`kavo/progress-done.svg` | Kavo 原创，按进度卡片参考绘制 | 当前进度标题与胶囊图标 |
| `icons/circle-check.svg` | Kavo 按参考图圆周与勾线重绘 | 已完成待办 |
| `icons/*.svg`（不含 `circle-check.svg`） | Lucide Contributors 与 Cole Bemis。[lucide-static 0.541.0](https://registry.npmjs.org/lucide-static/-/lucide-static-0.541.0.tgz) 的 `icons/` 同名文件 | 按 [Lucide 许可](https://lucide.dev/license)保留 [ISC 及 Feather 部分的 MIT 声明](Lucide-LICENSE.txt) |
| `fonts/Geist.ttf`、`Geist-Medium.ttf`、`Geist-SemiBold.ttf` | Vercel 与 basement.studio。[geist 1.10.0](https://registry.npmjs.org/geist/-/geist-1.10.0.tgz) 的 `dist/fonts/geist-sans/`，Regular 文件本地名省略 `-Regular` | 按 [Geist 项目](https://github.com/vercel/geist-font)说明随附 [SIL OFL 1.1](fonts/Geist-OFL.txt) |
| `fonts/GeistMono.ttf` | 同一 Geist 包的 `dist/fonts/geist-mono/GeistMono-Regular.ttf` | 同上 |
| `fonts/SymbolsNerdFontMono-Regular.ttf` | [ryanoasis/nerd-fonts v3.5.1](https://github.com/ryanoasis/nerd-fonts/releases/tag/v3.5.1) 的 `NerdFontsSymbolsOnly.tar.xz` | 终端 Nerd Font / Powerline 图标回退；随附 [MIT 许可](fonts/NerdFonts-LICENSE.txt)，各图标集上游许可详见 nerd-fonts 审计记录 |

## 重新核对

核对下表 SHA-256，npm 包另验 `dist.integrity`。解包后用 `cmp` 核对原件、Lucide 的 `LICENSE` 和 Geist 的 `LICENSE.txt`。改绘和提取件按表中说明核对。升级先复核许可，再更新本页和校验表。分发时附许可和本页。

| 压缩包 | SHA-256 |
| --- | --- |
| lucide-static-0.541.0.tgz | `c4f3ca382f0584165cfd87660475624a620a31d5db8fd4889a0d49b65cb0c643` |
| geist-1.10.0.tgz | `99d857a86c158a2b509beabc19cf3a2fc06526baf915a39d760a2a7f8c450d56` |
| NerdFontsSymbolsOnly.tar.xz (v3.5.1) | `01172f37db8543edb102e5cb5c64101c9f4686630804d49b419aa07b23a69996` |
