# 随包资源

[文件校验表](SHA256SUMS)覆盖本目录中的资源、许可与说明。第三方资源路径相对于上游 npm 包的 `package/` 目录。应用仅在界面中为图标着色，第三方资源均按原字节保存。程序不依赖 npm 上的这些包。

| 文件 | 作者与固定来源 | 使用依据 |
| --- | --- | --- |
| `kavo/codex.svg`、`kavo/star.svg`、`kavo/star-filled.svg` | Kavo 三栏联选原型中的图形，分别保留 i-codex、i-star、i-filled 的路径，补齐 SVG 画布和线条样式 | 项目内图形，仅用于标识 Codex 和收藏状态 |
| `icons/*.svg` | Lucide Contributors 与 Cole Bemis。[lucide-static 0.541.0](https://registry.npmjs.org/lucide-static/-/lucide-static-0.541.0.tgz) 的 `icons/` 同名文件。服务与编辑器使用通用图形，名称仅用于区分选项 | 按 [Lucide 许可](https://lucide.dev/license)保留 [ISC 及 Feather 部分的 MIT 声明](Lucide-LICENSE.txt) |
| `fonts/Geist.ttf`、`Geist-Medium.ttf`、`Geist-SemiBold.ttf` | Vercel 与 basement.studio。[geist 1.10.0](https://registry.npmjs.org/geist/-/geist-1.10.0.tgz) 的 `dist/fonts/geist-sans/`，Regular 文件本地名省略 `-Regular` | 按 [Geist 项目](https://github.com/vercel/geist-font)说明随附 [SIL OFL 1.1](fonts/Geist-OFL.txt) |
| `fonts/GeistMono.ttf` | 同一 Geist 包的 `dist/fonts/geist-mono/GeistMono-Regular.ttf` | 同上 |

## 重新核对

下载对应版本并对照注册表元数据的 `dist.integrity`，同时检查原压缩包的 SHA-256。解包后逐个用 `cmp` 核对上表第三方资源、Lucide 的 `LICENSE` 和 Geist 的 `LICENSE.txt`。更换版本先复核许可，再更新本页和校验表。分发时一并携带两份许可及本页。

| 压缩包 | SHA-256 |
| --- | --- |
| lucide-static-0.541.0.tgz | `c4f3ca382f0584165cfd87660475624a620a31d5db8fd4889a0d49b65cb0c643` |
| geist-1.10.0.tgz | `99d857a86c158a2b509beabc19cf3a2fc06526baf915a39d760a2a7f8c450d56` |
