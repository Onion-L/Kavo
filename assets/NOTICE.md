# Bundled assets

The [checksum inventory](SHA256SUMS) covers the assets, licenses, and notices in this directory. Brand icons ship with the app. No network requests are needed at runtime.

## Kavo app artwork

| File | Source | Use |
| --- | --- | --- |
| [app-icon.png](kavo/app-icon.png) | Original sky-blue Wind Bunny artwork generated with Imagegen for Kavo, selected and supplied by the user | App icon with the gradient background and transparent outer edge intact |
| [app-icon.svg](kavo/app-icon.svg) | Vector drawing based on the original sky-blue Wind Bunny | Independently editable background, character, and highlights. Packaging still uses the original image. |
| [mascot.svg](kavo/mascot.svg) | Drawn from the Wind Bunny silhouette extracted with Imagegen | Transparent background with separate controls for the solid black head, two ears, and two white eyes |
| [mascot.png](kavo/mascot.png) | Exported from the corresponding SVG at the original canvas size | Standalone character on a transparent background |

## Provider logos

Each brand owns its logos. They identify the respective products and services without implying affiliation or endorsement. Check each brand's terms before distribution. In filenames, `dark` and `light` refer to the background. Use the original colors for each theme. Preserve aspect ratios and exclude these logos from general icon tinting.

| File | Source | Verification |
| --- | --- | --- |
| `providers/codex-{dark,light}.svg` | [OpenAI brand guidelines](https://openai.com/brand/) and [OpenAI logo kit](https://assets.ctfassets.net/kftzwdyauwt9/1HZOG40P2AQ264b9J2jklX/c16adce3ceff2f2c98669a1c5e100dd9/OpenAI-logos.zip) | Codex uses the standalone Blossom. Compare byte for byte with the corresponding `OpenAI-logos/SVGs/OAI_OpenAI-Blossom_{White,Black}.svg` and keep the transparent canvas. |
| `providers/opencode-{dark,light}.svg` | [OpenCode brand page](https://opencode.ai/brand) | Compare byte for byte with the official versions for [dark](https://opencode.ai/brand/files/opencode-logo-dark.svg) and [light](https://opencode.ai/brand/files/opencode-logo-light.svg) backgrounds. |
| `providers/kimi.svg` | [Kimi Code](https://www.kimi.com/code) | Compare byte for byte with [Waku's K mark](https://github.com/Onion-L/waku/blob/8be09c22c24a6e780dd2230d989100a28081d9b4/assets/icons/provider-kimi.svg). |
| `providers/claude.svg` | [Claude Code documentation](https://code.claude.com/docs/en/overview), [horizontal logo](https://mintcdn.com/claude-code/c5r9_6tjPMzFdDDT/logo/light.svg) | Extract the first standalone star path. Keep the original color and coordinates, using the leftmost 28×28 graphic as the canvas. |
| `providers/antigravity.svg` | [Google Antigravity](https://antigravity.google/) IDE 2.9.0 | Compare byte for byte with `Contents/Resources/app/out/media/antigravity-gradient-logo.svg` inside the app. |
| `providers/glm.svg` | [GLM Agent registry entry](https://github.com/agentclientprotocol/registry/tree/main/glm-acp-agent) | [Registry artwork](https://cdn.agentclientprotocol.com/registry/v1/latest/glm-acp-agent.svg). The community-maintained GLM Agent uses the Z.ai logo. |
| `providers/grok.svg` | [xAI Grok Build registry entry](https://github.com/agentclientprotocol/registry/tree/main/grok-build) | [Registry artwork](https://cdn.agentclientprotocol.com/registry/v1/latest/grok-build.svg) |
| `providers/pi.svg` | [Pi website](https://pi.dev/) | Extract the monochrome `top_nav_logoMono` group from the navigation logo. Preserve the canvas and paths and replace web styling with currentColor. |

The monochrome SVGs for GLM Agent, Grok Build, Kimi Code, and Pi keep the original paths and use the theme foreground color.

## Applications for opening the workspace

SVGs come from [Dashboard Icons](https://dashboardicons.com/). Entries, originals, and licenses were checked with `get_icon` and `get_icon_svg`. Icons only identify detected applications. All trademarks belong to their respective owners. See [Icons-LICENSE.txt](Icons-LICENSE.txt) for Apache-2.0 and LobeHub MIT notices.

| File | Dashboard Icons entry and upstream source | License, verification, and tint |
| --- | --- | --- |
| `editors/cursor.svg` | [Simple Icons external entry `cursor`](https://dashboardicons.com/icons/external/simpleicons/cursor) (upstream `https://cursor.com/brand`) | CC0-1.0 for the Simple Icons collection. Keep the original `viewBox="0 0 24 24"` and `path`. Only change the root `fill="#000000"` to `fill="currentColor"` for theme tinting. |
| `editors/zed.svg` | [Simple Icons external entry `zedindustries`](https://dashboardicons.com/icons/external/simpleicons/zedindustries) (upstream `assets/icons/logo_96.svg` in Zed's official repository) | CC0-1.0 for the Simple Icons collection. Keep the original `viewBox="0 0 24 24"` and `path`. Only change the root `fill="#084CCF"` to `fill="currentColor"` for theme tinting. |
| `editors/vscode.svg` | [Native entry `vscode`](https://dashboardicons.com/icons/vscode), corresponding to `svg/vscode.svg` in the repository | Apache-2.0. Unmodified byte-for-byte copy (3275 bytes, Git blob SHA-1 `5cb0e77160a240f1f0b3d799bf7e09f4b2dfa93f`). Preserve the official blue. |
| `editors/antigravity.svg` | [LobeHub external entry `antigravity`](https://dashboardicons.com/icons/external/lobehub/antigravity) (upstream `antigravity-color.svg`) | MIT for LobeHub Icons. Original SVG unchanged (`viewBox="0 0 24 24"`), including the color gradient. |
| `editors/finder.png` | Dashboard Icons has no macOS Finder SVG. Its public `search_icons` query for `Finder` returned only unrelated entries such as `iconfinder` and `plane-finder`. Use the official macOS Finder 27.0 `Finder.icns` · `ic13` (256×256). | Parse the ICNS block header to extract the full PNG payload of `ic13`. Remove the 8-byte header and verify byte for byte. Keep the original blue face without tinting. |

## General icons and fonts

Lucide and Geist paths are relative to `package/` in their respective npm packages. Neither package is required at runtime. The Nerd Font comes from a separate release archive.

| File | Authors and pinned source | Usage and licensing |
| --- | --- | --- |
| `kavo/folder-dashed.svg` | Lucide's `folder.svg` from the package below, redrawn with a dashed outline | No project group |
| `kavo/split-horizontal.svg`, `kavo/split-vertical.svg` | Original Kavo artwork on a 24-point canvas | Side-by-side and stacked terminal splits |
| `kavo/link.svg` | Original Kavo artwork on a 24-point canvas | Copy prompt link |
| `kavo/star.svg`, `kavo/star-filled.svg` | The i-star and i-filled paths from Kavo's three-column picker prototype, with SVG canvas and stroke styles added | Favorite and filter models by backend |
| `kavo/commands/*.svg` | Original Kavo artwork on a 16-point canvas | Completion menu for commands, templates, and skills |
| `kavo/progress-list.svg`, `kavo/progress-done.svg` | Original Kavo artwork based on the progress card reference | Current progress heading and pill icons |
| `icons/circle-check.svg` | Kavo redraw of the reference circle and check mark | Completed tasks |
| `icons/*.svg` (except `circle-check.svg`) | Lucide Contributors and Cole Bemis. Files of the same name in `icons/` from [lucide-static 0.541.0](https://registry.npmjs.org/lucide-static/-/lucide-static-0.541.0.tgz). | Under the [Lucide license](https://lucide.dev/license), retain the [ISC and Feather MIT notices](Lucide-LICENSE.txt). |
| `fonts/Geist.ttf`, `Geist-Medium.ttf`, `Geist-SemiBold.ttf` | Vercel and basement.studio. From `dist/fonts/geist-sans/` in [geist 1.10.0](https://registry.npmjs.org/geist/-/geist-1.10.0.tgz). The local regular filename omits `-Regular`. | Follow the [Geist project](https://github.com/vercel/geist-font) instructions and include [SIL OFL 1.1](fonts/Geist-OFL.txt). |
| `fonts/GeistMono.ttf` | `dist/fonts/geist-mono/GeistMono-Regular.ttf` in the same Geist package | Same license as above |
| `fonts/SymbolsNerdFontMono-Regular.ttf` | `NerdFontsSymbolsOnly.tar.xz` from [ryanoasis/nerd-fonts v3.5.1](https://github.com/ryanoasis/nerd-fonts/releases/tag/v3.5.1) | Terminal fallback for Nerd Font and Powerline symbols. Include the [MIT license](fonts/NerdFonts-LICENSE.txt). See the nerd-fonts audit records for upstream licenses of individual icon sets. |

## Reverification

Check the SHA-256 values below. For npm packages, also verify `dist.integrity`. After unpacking, use `cmp` to compare originals, Lucide's `LICENSE`, and Geist's `LICENSE.txt`. Verify modified and extracted assets as described above. Review licenses before upgrades, then update this page and the checksum inventory. Include this page and the licenses in distributions.

| Archive | SHA-256 |
| --- | --- |
| lucide-static-0.541.0.tgz | `c4f3ca382f0584165cfd87660475624a620a31d5db8fd4889a0d49b65cb0c643` |
| geist-1.10.0.tgz | `99d857a86c158a2b509beabc19cf3a2fc06526baf915a39d760a2a7f8c450d56` |
| NerdFontsSymbolsOnly.tar.xz (v3.5.1) | `01172f37db8543edb102e5cb5c64101c9f4686630804d49b419aa07b23a69996` |
