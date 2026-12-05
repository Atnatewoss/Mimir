import type { ThemeName } from "../core/config";

/**
 * Two restrained palettes. A single accent, two greys, two surfaces — the
 * interface should disappear while you work.
 *
 * `theme` is a live object: components read it during render, so applying a
 * palette only takes effect on the next render. `applyTheme` mutates it in
 * place to keep every `import { theme }` site working.
 */
export interface Theme {
  bg: string;
  surface: string;
  surfaceSoft: string;
  fg: string;
  fgStrong: string;
  muted: string;
  dim: string;
  border: string;
  borderActive: string;
  accent: string;
  accentSoft: string;
  danger: string;
}

export const themes: Record<ThemeName, Theme> = {
  dark: {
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
  },
  light: {
    bg: "#f7f8fa",
    surface: "#eceef2",
    surfaceSoft: "#f0f2f5",
    fg: "#2f353f",
    fgStrong: "#14171c",
    muted: "#626b78",
    dim: "#98a0ac",
    border: "#dcdfe6",
    borderActive: "#b6bec9",
    accent: "#3b6fd4",
    accentSoft: "#dce6f9",
    danger: "#c0392b",
  },
};

export const theme: Theme = { ...themes.dark };

/** Swap the live palette. Safe to call before the renderer is created. */
export function applyTheme(name: ThemeName): void {
  Object.assign(theme, themes[name]);
}

export function otherTheme(name: ThemeName): ThemeName {
  return name === "dark" ? "light" : "dark";
}
