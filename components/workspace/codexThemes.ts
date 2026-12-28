// Codex desktop 26.1218.51550. Color presets do not change fonts or window materials.
// Keep the original eight shared IDs. A colon separates new IDs from user theme slugs.
export interface Swatch {
  canvas: string;
  ink: string;
  accent: string;
  added?: string;
  removed?: string;
}

interface CodexPreset {
  id: string;
  name: string;
  light?: Swatch;
  dark?: Swatch;
}

function colors(canvas: string, ink: string, accent: string, added?: string, removed?: string): Swatch {
  return { canvas, ink, accent, added, removed };
}

export const CODEX_PRESETS: readonly CodexPreset[] = [
  {
    id: "codex:absolutely", name: "Absolutely",
    light: colors("#f9f9f7", "#2d2d2b", "#cc7d5e", "#00c853", "#ff5f38"),
    dark: colors("#2d2d2b", "#f9f9f7", "#cc7d5e", "#00c853", "#ff5f38"),
  },
  {
    id: "ayu", name: "Ayu",
    dark: colors("#10141c", "#bfbdb6", "#e6b450", "#70bf56", "#f26d78"),
  },
  {
    id: "catppuccin", name: "Catppuccin",
    light: colors("#eff1f5", "#4c4f69", "#8839ef", "#40a02b", "#d20f39"),
    dark: colors("#1e1e2e", "#cdd6f4", "#cba6f7", "#a6e3a1", "#f38ba8"),
  },
  {
    id: "codex:codex", name: "Codex",
    light: colors("#ffffff", "#1a1c1f", "#339cff"),
    dark: colors("#181818", "#ffffff", "#339cff"),
  },
  {
    id: "dracula", name: "Dracula",
    dark: colors("#282a36", "#f8f8f2", "#ff79c6", "#50fa7b", "#ff5555"),
  },
  {
    id: "everforest", name: "Everforest",
    light: colors("#fdf6e3", "#5c6a72", "#93b259", "#8da101", "#f85552"),
    dark: colors("#2d353b", "#d3c6aa", "#a7c080", "#a7c080", "#e67e80"),
  },
  {
    id: "github", name: "GitHub",
    light: colors("#ffffff", "#1f2328", "#0969da", "#1a7f37", "#cf222e"),
    dark: colors("#0d1117", "#e6edf3", "#1f6feb", "#3fb950", "#f85149"),
  },
  {
    id: "gruvbox", name: "Gruvbox",
    light: colors("#fbf1c7", "#3c3836", "#458588", "#3c3836", "#cc241d"),
    dark: colors("#282828", "#ebdbb2", "#458588", "#ebdbb2", "#cc241d"),
  },
  {
    id: "codex:linear", name: "Linear",
    light: colors("#fcfcfd", "#1b1b1b", "#5e6ad2", "#52a450", "#c94446"),
    dark: colors("#0f0f11", "#e3e4e6", "#606acc", "#69c967", "#ff7e78"),
  },
  {
    id: "codex:lobster", name: "Lobster",
    dark: colors("#111827", "#e4e4e7", "#ff5c5c", "#22c55e", "#ff5c5c"),
  },
  {
    id: "codex:material", name: "Material",
    dark: colors("#212121", "#eeffff", "#80cbc4", "#c3e88d", "#f07178"),
  },
  {
    id: "codex:matrix", name: "Matrix",
    dark: colors("#040805", "#b8ffca", "#1eff5a", "#1eff5a"),
  },
  {
    id: "codex:monokai", name: "Monokai",
    dark: colors("#272822", "#f8f8f2", "#99947c", "#86b42b", "#c4265e"),
  },
  {
    id: "codex:night-owl", name: "Night Owl",
    dark: colors("#011627", "#d6deeb", "#44596b", "#c5e478", "#ef5350"),
  },
  {
    id: "nord", name: "Nord",
    dark: colors("#2e3440", "#d8dee9", "#88c0d0", "#a3be8c", "#bf616a"),
  },
  {
    id: "codex:notion", name: "Notion",
    light: colors("#ffffff", "#37352f", "#3183d8", "#008000", "#a31515"),
    dark: colors("#191919", "#d9d9d8", "#3183d8", "#4ec9b0"),
  },
  {
    id: "codex:og", name: "OG",
    dark: colors("#343541", "#d1d5db", "#10a37f", "#65c99a", "#f28b82"),
  },
  {
    id: "codex:one", name: "One",
    light: colors("#fafafa", "#383a42", "#526fff", "#3bba54", "#e45649"),
    dark: colors("#282c34", "#abb2bf", "#4d78cc", "#8cc265", "#e05561"),
  },
  {
    id: "codex:oscurange", name: "Oscurange",
    dark: colors("#0b0b0f", "#e6e6e6", "#f9b98c"),
  },
  {
    id: "codex:proof", name: "Proof",
    light: colors("#f5f3ed", "#2f312d", "#3d755d", "#3d755d"),
  },
  {
    id: "codex:raycast", name: "Raycast",
    light: colors("#ffffff", "#030303", "#ff6363", "#006b4f", "#b12424"),
    dark: colors("#101010", "#fefefe", "#ff6363", "#59d499", "#ff6363"),
  },
  {
    id: "codex:rose-pine", name: "Rose Pine",
    light: colors("#faf4ed", "#575279", "#d7827e", "#56949f", "#797593"),
    dark: colors("#232136", "#e0def4", "#ea9a97", "#9ccfd8", "#908caa"),
  },
  {
    id: "codex:sentry", name: "Sentry",
    dark: colors("#2d2935", "#e6dff9", "#7055f6", "#8ee6d7"),
  },
  {
    id: "codex:solarized", name: "Solarized",
    light: colors("#fdf6e3", "#657b83", "#b58900", "#859900", "#dc322f"),
    dark: colors("#002b36", "#839496", "#d30102", "#859900", "#dc322f"),
  },
  {
    id: "codex:temple", name: "Temple",
    dark: colors("#02120c", "#c7e6da", "#e4f222"),
  },
  {
    id: "tokyo-night", name: "Tokyo Night",
    dark: colors("#1a1b26", "#a9b1d6", "#3d59a1", "#449dab", "#914c54"),
  },
  {
    id: "codex:vercel", name: "Vercel",
    light: colors("#ffffff", "#171717", "#006aff", "#28A948", "#EB001D"),
    dark: colors("#000000", "#ededed", "#006efe", "#00AD3A", "#F13342"),
  },
  {
    id: "codex:vscode-plus", name: "VS Code Plus",
    light: colors("#ffffff", "#000000", "#007acc", "#008000", "#ee0000"),
    dark: colors("#1e1e1e", "#d4d4d4", "#007acc", "#369432", "#f44747"),
  },
  {
    id: "codex:xcode", name: "Xcode",
    light: colors("#ffffff", "#000000", "#0e0eff", undefined, "#c41a16"),
    dark: colors("#1f1f24", "#ffffff", "#5482ff", "#67b7a4", "#fc6a5d"),
  },
];

export function codexSwatch(id: string, scheme: "light" | "dark") {
  return CODEX_PRESETS.find((preset) => preset.id === id)?.[scheme];
}
