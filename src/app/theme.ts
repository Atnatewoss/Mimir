/**
 * One restrained palette. A single accent, two greys, two surfaces — the
 * interface should disappear while you work.
 */
export const theme = {
  bg: "#0e1014",
  surface: "#161a21",
  surfaceSoft: "#12151b",
  fg: "#c8ccd6",
  fgStrong: "#e8eaf0",
  muted: "#6d7482",
  dim: "#4a505c",
  border: "#232833",
  borderActive: "#3a4354",
  accent: "#7aa2f7",
  accentSoft: "#26344d",
  danger: "#e06c75",
} as const;

export type Theme = typeof theme;
