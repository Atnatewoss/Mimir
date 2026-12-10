import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { configPath } from "../services/config/store";
import type { HealthLevel } from "../services/system/health";

/**
 * Palettes are data, not components. Built-ins are bundled; additional themes
 * are small JSON plugins in `$XDG_CONFIG_HOME/mimir/themes`. A plugin may
 * override only the colors it cares about and inherits the rest from the
 * built-in dark or light base.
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
  /** Severity palette for resource health; optional so themes can inherit it. */
  success?: string;
  warning?: string;
  hot?: string;
}

export interface ThemeDefinition extends Theme {
  id: string;
  name: string;
  dark: boolean;
}

export const themes: Record<string, ThemeDefinition> = {
  dark: {
    id: "dark",
    name: "Mimir Mono",
    dark: true,
    bg: "#111315",
    surface: "#1b1f23",
    surfaceSoft: "#15181b",
    fg: "#c7c9cc",
    fgStrong: "#f0f1f2",
    muted: "#96999d",
    dim: "#696d72",
    border: "#2d3034",
    borderActive: "#55595f",
    accent: "#e1e3e5",
    accentSoft: "#303338",
    danger: "#d5d7d9",
    success: "#b6b9bd",
    warning: "#cdced0",
    hot: "#f4f4f4",
  },
  light: {
    id: "light",
    name: "Mimir Light",
    dark: false,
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
    success: "#2f7d32",
    warning: "#9a6a00",
    hot: "#b45309",
  },
  nord: {
    id: "nord",
    name: "Nord",
    dark: true,
    bg: "#2e3440",
    surface: "#3b4252",
    surfaceSoft: "#353c4a",
    fg: "#d8dee9",
    fgStrong: "#eceff4",
    muted: "#81a1c1",
    dim: "#616e88",
    border: "#434c5e",
    borderActive: "#4c566a",
    accent: "#88c0d0",
    accentSoft: "#3f5666",
    danger: "#bf616a",
  },
  gruvbox: {
    id: "gruvbox",
    name: "Gruvbox",
    dark: true,
    bg: "#282828",
    surface: "#3c3836",
    surfaceSoft: "#32302f",
    fg: "#ebdbb2",
    fgStrong: "#fbf1c7",
    muted: "#a89984",
    dim: "#928374",
    border: "#504945",
    borderActive: "#665c54",
    accent: "#fabd2f",
    accentSoft: "#5a4a2a",
    danger: "#fb4934",
  },
  catppuccin: {
    id: "catppuccin",
    name: "Catppuccin Mocha",
    dark: true,
    bg: "#1e1e2e",
    surface: "#313244",
    surfaceSoft: "#181825",
    fg: "#cdd6f4",
    fgStrong: "#f5e0dc",
    muted: "#a6adc8",
    dim: "#6c7086",
    border: "#45475a",
    borderActive: "#585b70",
    accent: "#89b4fa",
    accentSoft: "#2b3a5c",
    danger: "#f38ba8",
  },
  "tokyo-night": {
    id: "tokyo-night",
    name: "Tokyo Night",
    dark: true,
    bg: "#1a1b26",
    surface: "#24283b",
    surfaceSoft: "#16161e",
    fg: "#c0caf5",
    fgStrong: "#e0e6ff",
    muted: "#565f89",
    dim: "#414868",
    border: "#2f3549",
    borderActive: "#3b4261",
    accent: "#7aa2f7",
    accentSoft: "#283457",
    danger: "#f7768e",
  },
  "solarized-dark": {
    id: "solarized-dark",
    name: "Solarized Dark",
    dark: true,
    bg: "#002b36",
    surface: "#073642",
    surfaceSoft: "#00323d",
    fg: "#93a1a1",
    fgStrong: "#eee8d5",
    muted: "#657b83",
    dim: "#586e75",
    border: "#0b4a56",
    borderActive: "#586e75",
    accent: "#b58900",
    accentSoft: "#3f3a1f",
    danger: "#dc322f",
  },
  "solarized-light": {
    id: "solarized-light",
    name: "Solarized Light",
    dark: false,
    bg: "#fdf6e3",
    surface: "#eee8d5",
    surfaceSoft: "#f5efdc",
    fg: "#586e75",
    fgStrong: "#073642",
    muted: "#839496",
    dim: "#93a1a1",
    border: "#e4ddc8",
    borderActive: "#d5cdb6",
    accent: "#268bd2",
    accentSoft: "#d6e6f2",
    danger: "#dc322f",
  },
  dracula: {
    id: "dracula",
    name: "Dracula",
    dark: true,
    bg: "#282a36",
    surface: "#343746",
    surfaceSoft: "#21222c",
    fg: "#f8f8f2",
    fgStrong: "#ffffff",
    muted: "#6272a4",
    dim: "#4d5a86",
    border: "#44475a",
    borderActive: "#6272a4",
    accent: "#bd93f9",
    accentSoft: "#3d3355",
    danger: "#ff5555",
  },
  "rose-pine": {
    id: "rose-pine",
    name: "Rosé Pine",
    dark: true,
    bg: "#191724",
    surface: "#1f1d2e",
    surfaceSoft: "#26233a",
    fg: "#e0def4",
    fgStrong: "#f6f4ff",
    muted: "#908caa",
    dim: "#6e6a86",
    border: "#403d52",
    borderActive: "#524f67",
    accent: "#ebbcba",
    accentSoft: "#3a2838",
    danger: "#eb6f92",
  },
  monokai: {
    id: "monokai",
    name: "Monokai",
    dark: true,
    bg: "#272822",
    surface: "#3e3d32",
    surfaceSoft: "#1e1f1c",
    fg: "#f8f8f2",
    fgStrong: "#ffffff",
    muted: "#a6a28c",
    dim: "#75715e",
    border: "#49483e",
    borderActive: "#75715e",
    accent: "#a6e22e",
    accentSoft: "#35431f",
    danger: "#f92672",
  },
  everforest: {
    id: "everforest",
    name: "Everforest",
    dark: true,
    bg: "#2d353b",
    surface: "#343f44",
    surfaceSoft: "#272e33",
    fg: "#d3c6aa",
    fgStrong: "#e8e0c9",
    muted: "#859289",
    dim: "#5c6a72",
    border: "#3d484d",
    borderActive: "#475258",
    accent: "#a7c080",
    accentSoft: "#394b3c",
    danger: "#e67e80",
  },
  "one-dark": {
    id: "one-dark",
    name: "One Dark",
    dark: true,
    bg: "#282c34",
    surface: "#2f343f",
    surfaceSoft: "#21252b",
    fg: "#abb2bf",
    fgStrong: "#dcdfe4",
    muted: "#5c6370",
    dim: "#4b5263",
    border: "#3a3f4b",
    borderActive: "#4b5263",
    accent: "#61afef",
    accentSoft: "#263b52",
    danger: "#e06c75",
  },
  ayu: {
    id: "ayu",
    name: "Ayu",
    dark: true,
    bg: "#0b0e14",
    surface: "#131721",
    surfaceSoft: "#0f131a",
    fg: "#bfbdb6",
    fgStrong: "#e6e1cf",
    muted: "#565b66",
    dim: "#3d424d",
    border: "#1f2430",
    borderActive: "#2d3646",
    accent: "#e6b450",
    accentSoft: "#3a2f17",
    danger: "#f07178",
  },
  "catppuccin-latte": {
    id: "catppuccin-latte",
    name: "Catppuccin Latte",
    dark: false,
    bg: "#eff1f5",
    surface: "#e6e9ef",
    surfaceSoft: "#f5f6fa",
    fg: "#4c4f69",
    fgStrong: "#1e1e2e",
    muted: "#8c8fa1",
    dim: "#acb0be",
    border: "#dce0e8",
    borderActive: "#ccd0da",
    accent: "#1e66f5",
    accentSoft: "#d8e4fb",
    danger: "#d20f39",
  },
  "github-dark": {
    id: "github-dark",
    name: "GitHub Dark",
    dark: true,
    bg: "#0d1117",
    surface: "#161b22",
    surfaceSoft: "#010409",
    fg: "#c9d1d9",
    fgStrong: "#f0f6fc",
    muted: "#8b949e",
    dim: "#484f58",
    border: "#30363d",
    borderActive: "#484f58",
    accent: "#58a6ff",
    accentSoft: "#1f3a5f",
    danger: "#f85149",
  },
  "github-light": {
    id: "github-light",
    name: "GitHub Light",
    dark: false,
    bg: "#ffffff",
    surface: "#f6f8fa",
    surfaceSoft: "#fbfcfd",
    fg: "#24292f",
    fgStrong: "#1f2328",
    muted: "#57606a",
    dim: "#8c959f",
    border: "#d0d7de",
    borderActive: "#afb8c1",
    accent: "#0969da",
    accentSoft: "#ddf4ff",
    danger: "#cf222e",
  },
};

const BUILT_IN_IDS = new Set(Object.keys(themes));
const pluginIds = new Set<string>();
const TOKEN_KEYS: readonly (keyof Theme)[] = [
  "bg",
  "surface",
  "surfaceSoft",
  "fg",
  "fgStrong",
  "muted",
  "dim",
  "border",
  "borderActive",
  "accent",
  "accentSoft",
  "danger",
  "success",
  "warning",
  "hot",
];

export const theme: Theme = { ...themes.dark! };

export function themeList(): ThemeDefinition[] {
  return Object.values(themes);
}

export function resolveThemeId(name: string): string {
  return themes[name] ? name : "dark";
}

/** Swap the live palette and return the theme actually applied. */
export function applyTheme(name: string): string {
  const id = resolveThemeId(name);
  const definition = themes[id]!;
  // Built-ins predate the severity tokens; they inherit them from the matching
  // base palette instead of rendering an empty color.
  const base = definition.dark ? themes.dark! : themes.light!;
  Object.assign(theme, {
    ...definition,
    success: definition.success ?? base.success,
    warning: definition.warning ?? base.warning,
    hot: definition.hot ?? base.hot,
  });
  return id;
}

export function nextTheme(name: string): string {
  const list = themeList();
  const index = list.findIndex((entry) => entry.id === resolveThemeId(name));
  return list[(index + 1) % list.length]?.id ?? "dark";
}

const HEALTH_FALLBACK: Record<HealthLevel, string> = {
  good: "#8fce7a",
  warm: "#e5c07b",
  hot: "#e8a15c",
  critical: "#e06c75",
};

/** Palette color for a resource health level, with a readable fallback. */
export function healthColor(level: HealthLevel): string {
  switch (level) {
    case "good":
      return theme.success ?? HEALTH_FALLBACK.good;
    case "warm":
      return theme.warning ?? HEALTH_FALLBACK.warm;
    case "hot":
      return theme.hot ?? HEALTH_FALLBACK.hot;
    case "critical":
      return theme.danger || HEALTH_FALLBACK.critical;
  }
}

export function themeDirectory(): string {
  return join(dirname(configPath()), "themes");
}

function color(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^#([0-9a-f]{6})$/i.exec(value.trim());
  return match ? `#${match[1]!.toLowerCase()}` : null;
}

function pluginId(value: unknown, file: string): string {
  const raw = typeof value === "string" && value.trim() ? value.trim() : basename(file, ".json");
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

/**
 * Load optional JSON themes. Each file is `{ id, name, dark, colors }`; colors
 * may be partial. Plugins that collide with a built-in id are ignored.
 */
export function loadThemePlugins(directory = themeDirectory()): number {
  for (const id of pluginIds) delete themes[id];
  pluginIds.clear();
  if (!existsSync(directory)) return 0;

  let count = 0;
  let entries: string[] = [];
  try {
    entries = readdirSync(directory).filter((name) => name.endsWith(".json")).sort();
  } catch {
    return 0;
  }

  for (const file of entries) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(join(directory, file), "utf8"));
      if (typeof parsed !== "object" || parsed === null) continue;
      const entry = parsed as Record<string, unknown>;
      const id = pluginId(entry.id, file);
      if (!id || BUILT_IN_IDS.has(id) || pluginIds.has(id)) continue;
      const dark = entry.dark !== false;
      const base = dark ? themes.dark! : themes.light!;
      const colors = typeof entry.colors === "object" && entry.colors !== null
        ? (entry.colors as Record<string, unknown>)
        : {};
      const merged: Theme = { ...base };
      for (const key of TOKEN_KEYS) {
        const value = color(colors[key]);
        if (value) merged[key] = value;
      }
      themes[id] = {
        ...merged,
        id,
        name: typeof entry.name === "string" && entry.name.trim() ? entry.name.trim().slice(0, 48) : id,
        dark,
      };
      pluginIds.add(id);
      count += 1;
    } catch {
      // One malformed theme should not prevent the other plugins or Mimir from loading.
    }
  }
  return count;
}
