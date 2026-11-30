/**
 * PsyClaw's color themes for the bundled Pi TUI. Since 11-30 there are three palettes the researcher picks
 * in /prefs (default indigo, which replaced the old teal). Each palette has an accent (what you decide:
 * the ψ stem, borders, selected rows, ● marks) and a second tone (what PsyClaw proposes: the ψ branches,
 * labels, headings). Success/warning/error keep their usual hues. Every required color token is present
 * so each theme passes Pi's theme JSON schema.
 */
export interface PsyClawPalette {
  id: "indigo" | "amber" | "ice";
  /** Pi theme name; the default keeps the historical name "psyclaw". */
  theme: string;
  label: string;
  accent: string;
  second: string;
  link: string;
  border: string;
  text: string;
  gray: string;
  dimGray: string;
  darkGray: string;
  selectedBg: string;
  userMsgBg: string;
  toolPendingBg: string;
  toolSuccessBg: string;
  customMsgBg: string;
  warning: string;
  /** thinking levels minimal → max */
  thinking: [string, string, string, string, string, string];
  page: [string, string, string];
}

export const PSYCLAW_PALETTES: PsyClawPalette[] = [
  {
    id: "indigo", theme: "psyclaw", label: "靛紫（默认）",
    accent: "#8b93ff", second: "#b9a7f7", link: "#a5acff", border: "#5b61a8",
    text: "#d9dbe6", gray: "#9a9db2", dimGray: "#6b6f85", darkGray: "#3a3d4f",
    selectedBg: "#272a40", userMsgBg: "#20222e", toolPendingBg: "#1d1f2a", toolSuccessBg: "#1c1e29", customMsgBg: "#1f2133",
    warning: "#e6c07b",
    thinking: ["#6b6f85", "#6f78c8", "#8b93ff", "#a39bf9", "#b9a7f7", "#d0b8fa"],
    page: ["#14151b", "#1b1d27", "#1f2133"],
  },
  {
    id: "amber", theme: "psyclaw-amber", label: "暖金",
    accent: "#e3b26a", second: "#f0d3a0", link: "#f0c98a", border: "#8a6f45",
    text: "#e7e1d4", gray: "#a89f8e", dimGray: "#7a7263", darkGray: "#4a4335",
    selectedBg: "#3a3020", userMsgBg: "#23201a", toolPendingBg: "#1f1c16", toolSuccessBg: "#1e1b15", customMsgBg: "#26221a",
    warning: "#e8875f",
    thinking: ["#7a7263", "#a8875a", "#e3b26a", "#e9c07f", "#f0d3a0", "#f6e2bd"],
    page: ["#17150f", "#1f1c15", "#26221a"],
  },
  {
    id: "ice", theme: "psyclaw-ice", label: "冰蓝",
    accent: "#7aa7f5", second: "#a9c7f7", link: "#9cc0fa", border: "#4f6b99",
    text: "#d6dde8", gray: "#94a1b3", dimGray: "#65707f", darkGray: "#364152",
    selectedBg: "#1f2a3d", userMsgBg: "#1b212b", toolPendingBg: "#181d26", toolSuccessBg: "#171c25", customMsgBg: "#1c2432",
    warning: "#e5bf7a",
    thinking: ["#65707f", "#5f87c8", "#7aa7f5", "#8fb7f7", "#a9c7f7", "#c6dafa"],
    page: ["#12161c", "#1a1f27", "#1c2432"],
  },
];

export function buildPsyClawTheme(p: PsyClawPalette) {
  return {
    name: p.theme,
    vars: {
      accent: p.accent,
      second: p.second,
      blue: "#7aa7f5",
      green: "#7dd3a8",
      red: "#ef8a8a",
      yellow: p.warning,
      text: p.text,
      gray: p.gray,
      dimGray: p.dimGray,
      darkGray: p.darkGray,
      selectedBg: p.selectedBg,
      userMsgBg: p.userMsgBg,
      toolPendingBg: p.toolPendingBg,
      toolSuccessBg: p.toolSuccessBg,
      toolErrorBg: "#3a2228",
      customMsgBg: p.customMsgBg,
    },
    colors: {
      accent: "accent",
      border: p.border,
      borderAccent: "accent",
      borderMuted: "darkGray",
      success: "green",
      error: "red",
      warning: "yellow",
      muted: "gray",
      dim: "dimGray",
      text: "text",
      thinkingText: "gray",

      selectedBg: "selectedBg",
      scrollbarThumb: "selectedBg",
      userMessageBg: "userMsgBg",
      userMessageText: "text",
      customMessageBg: "customMsgBg",
      customMessageText: "text",
      customMessageLabel: "second",
      toolPendingBg: "toolPendingBg",
      toolSuccessBg: "toolSuccessBg",
      toolErrorBg: "toolErrorBg",
      toolTitle: "text",
      toolOutput: "gray",

      mdHeading: "second",
      mdLink: p.link,
      mdLinkUrl: "dimGray",
      mdCode: "accent",
      mdCodeBlock: "green",
      mdCodeBlockBorder: "gray",
      mdQuote: "gray",
      mdQuoteBorder: "gray",
      mdHr: "gray",
      mdListBullet: "accent",

      toolDiffAdded: "green",
      toolDiffRemoved: "red",
      toolDiffContext: "gray",

      syntaxComment: "#7f8b7f",
      syntaxKeyword: "#61afef",
      syntaxFunction: "#98c379",
      syntaxVariable: "#d19a66",
      syntaxString: "#98c379",
      syntaxNumber: "#d19a66",
      syntaxType: p.accent,
      syntaxOperator: p.text,
      syntaxPunctuation: p.text,

      thinkingOff: "darkGray",
      thinkingMinimal: p.thinking[0],
      thinkingLow: p.thinking[1],
      thinkingMedium: p.thinking[2],
      thinkingHigh: p.thinking[3],
      thinkingXhigh: p.thinking[4],
      thinkingMax: p.thinking[5],

      bashMode: "green",
    },
    export: {
      pageBg: p.page[0],
      cardBg: p.page[1],
      infoBg: p.page[2],
    },
  };
}

export const PSYCLAW_THEMES = PSYCLAW_PALETTES.map(buildPsyClawTheme);
export const PSYCLAW_THEME_NAME = "psyclaw";
export const PSYCLAW_THEME = PSYCLAW_THEMES[0]!;

export function paletteForTheme(name: string | undefined): PsyClawPalette {
  return PSYCLAW_PALETTES.find((p) => p.theme === name) ?? PSYCLAW_PALETTES[0]!;
}

/**
 * Light-page colours of each palette for the Panel (12-01): the Panel follows the /prefs choice. The
 * terminal colours are for a dark background, so the Panel gets darker shades of the same hue.
 */
const PANEL_BRAND: Record<PsyClawPalette["id"], { primary: string; hover: string; active: string; light: string; border: string; accent: string }> = {
  indigo: { primary: "#4f56d6", hover: "#4349c4", active: "#383db0", light: "#eef0ff", border: "#d9dcff", accent: "#7c5fd6" },
  amber: { primary: "#a86f1c", hover: "#935f15", active: "#7c4f10", light: "#fdf5e8", border: "#f1dcb6", accent: "#c27c2c" },
  ice: { primary: "#2f6fd6", hover: "#2860bd", active: "#2152a3", light: "#ecf3ff", border: "#cfe0fb", accent: "#4f8ad8" },
};

/** A `<style>` block that sets the Panel's brand variables to this palette. */
export function panelPaletteStyle(palette: PsyClawPalette): string {
  const c = PANEL_BRAND[palette.id] ?? PANEL_BRAND.indigo;
  return `<style id="psyclaw-palette">:root{--brand-primary:${c.primary};--brand-primary-hover:${c.hover};--brand-primary-active:${c.active};--brand-primary-light:${c.light};--brand-primary-border:${c.border};--brand-accent:${c.accent};}</style>`;
}

/** Put the palette style at the end of <head>, so it overrides the page's defaults. */
export function injectPanelPalette(html: string, palette: PsyClawPalette): string {
  const style = panelPaletteStyle(palette);
  return html.includes("</head>") ? html.replace("</head>", `${style}\n</head>`) : `${style}\n${html}`;
}
