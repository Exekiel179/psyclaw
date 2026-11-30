/**
 * The psyclaw color theme for the bundled Pi TUI (11-30: indigo, replacing the old teal at the
 * researcher's request). Accent indigo #8B93FF with a violet second tone, neutral backgrounds with a faint
 * indigo cast; success/warning/error keep their usual hues, tuned to sit with the indigo. Every required
 * color token is present so the theme passes Pi's theme JSON schema.
 */
export const PSYCLAW_THEME_NAME = "psyclaw";

export const PSYCLAW_THEME = {
  name: PSYCLAW_THEME_NAME,
  vars: {
    indigo: "#8b93ff",
    violet: "#b9a7f7",
    blue: "#7aa7f5",
    green: "#7dd3a8",
    red: "#ef8a8a",
    yellow: "#e6c07b",
    text: "#d9dbe6",
    gray: "#9a9db2",
    dimGray: "#6b6f85",
    darkGray: "#3a3d4f",
    accent: "#8b93ff",
    selectedBg: "#272a40",
    userMsgBg: "#20222e",
    toolPendingBg: "#1d1f2a",
    toolSuccessBg: "#1c1e29",
    toolErrorBg: "#3a2228",
    customMsgBg: "#1f2133",
  },
  colors: {
    accent: "accent",
    border: "#5b61a8",
    borderAccent: "indigo",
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
    customMessageLabel: "violet",
    toolPendingBg: "toolPendingBg",
    toolSuccessBg: "toolSuccessBg",
    toolErrorBg: "toolErrorBg",
    toolTitle: "text",
    toolOutput: "gray",

    mdHeading: "violet",
    mdLink: "#a5acff",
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

    syntaxComment: "#7f9b7f",
    syntaxKeyword: "#61afef",
    syntaxFunction: "#98c379",
    syntaxVariable: "#d19a66",
    syntaxString: "#98c379",
    syntaxNumber: "#d19a66",
    syntaxType: "#8b93ff",
    syntaxOperator: "#d8dee9",
    syntaxPunctuation: "#d8dee9",

    thinkingOff: "darkGray",
    thinkingMinimal: "#6b6f85",
    thinkingLow: "#6f78c8",
    thinkingMedium: "#8b93ff",
    thinkingHigh: "#a39bf9",
    thinkingXhigh: "#b9a7f7",
    thinkingMax: "#d0b8fa",

    bashMode: "green",
  },
  export: {
    pageBg: "#14151b",
    cardBg: "#1b1d27",
    infoBg: "#1f2133",
  },
};
