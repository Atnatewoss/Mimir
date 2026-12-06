/**
 * Tabs are working areas (tools). They are stable and ordered; sessions live
 * inside them. A tab never owns a process — see `session.ts`.
 */
export type TabId =
  | "terminal"
  | "browser"
  | "notes"
  | "system"
  | "processes"
  | "containers"
  | "settings"
  | "files"
  | "network"
  | "movies"
  | "profile"
  | "repos";

export interface TabDefinition {
  readonly id: TabId;
  readonly label: string;
}

export const TABS: readonly TabDefinition[] = [
  { id: "terminal", label: "Workbench" },
  { id: "browser", label: "Browser" },
  { id: "notes", label: "Notes" },
  { id: "system", label: "System" },
  { id: "files", label: "Files" },
  { id: "network", label: "Network" },
  { id: "movies", label: "Movies" },
  { id: "profile", label: "Profile" },
  { id: "repos", label: "Repos" },
  { id: "processes", label: "Processes" },
  { id: "containers", label: "Containers" },
  { id: "settings", label: "Settings" },
];

export const DEFAULT_TAB: TabId = "system";

/**
 * Rail order, grouped the way the sections are used. This is presentation only:
 * `TABS` still defines the Alt+1…9 slot order, so existing shortcuts keep
 * pointing at the same sections.
 */
export interface TabGroup {
  readonly label: string;
  readonly tabs: readonly TabId[];
}

export const TAB_GROUPS: readonly TabGroup[] = [
  { label: "Machine", tabs: ["system", "processes", "containers", "network", "settings"] },
  { label: "Work", tabs: ["terminal", "files", "repos"] },
  { label: "Read", tabs: ["browser", "notes"] },
  { label: "Media", tabs: ["movies"] },
  { label: "You", tabs: ["profile"] },
];

/** The rail glyph for a section; keeps a narrow terminal readable. */
export const TAB_GLYPHS: Record<TabId, string> = {
  system: "▦",
  processes: "≣",
  containers: "⬢",
  network: "⇅",
  settings: "⚙",
  terminal: "›",
  files: "▢",
  repos: "⑂",
  browser: "◍",
  notes: "✎",
  movies: "▶",
  profile: "◉",
};

export function tabByIndex(index: number): TabDefinition | undefined {
  return TABS[index];
}

export function tabIndex(id: TabId): number {
  const index = TABS.findIndex((tab) => tab.id === id);
  return index < 0 ? 0 : index;
}
