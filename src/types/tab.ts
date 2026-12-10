/**
 * Sections are working areas (tools). Sessions live inside Terminal; a section
 * never owns a process.
 *
 * Navigation is one flat row plus one nested group:
 *
 * - `TOP_TABS` is the top bar, in the order the activities are used.
 * - `SYSTEM_TABS` are the machine views inside System. They share a small rail
 *   instead of taking seven slots in the top bar; no other section has one.
 * - Settings and Identities are deliberately absent from `TOP_TABS`: Settings is
 *   global configuration, reached with `Ctrl+,` and the palette; Identities is
 *   an inventory you check occasionally, reached from the palette only.
 */
export type TabId =
  | "terminal"
  | "browser"
  | "notes"
  | "tasks"
  | "system"
  | "processes"
  | "containers"
  | "settings"
  | "files"
  | "network"
  | "movies"
  | "profile"
  | "screentime";

export const SYSTEM_TABS = ["system", "processes", "containers", "network", "screentime"] as const;
export type SystemTabId = (typeof SYSTEM_TABS)[number];

export type AppMode = "work" | "leisure";

/** Destinations are mode scoped, not merely hidden in the top bar. */
export const MODE_TABS: Readonly<Record<AppMode, readonly TopTabId[]>> = {
  work: ["terminal", "system", "files", "browser", "notes", "tasks"],
  leisure: ["movies"],
};

export function tabsForMode(mode: AppMode): readonly TopTabDefinition[] {
  const allowed = MODE_TABS[mode];
  return TOP_TABS.filter((tab) => allowed.includes(tab.id));
}

export function tabAvailableInMode(tab: TabId, mode: AppMode): boolean {
  if (tab === "settings") return true;
  if (tab === "profile") return mode === "work";
  if (isSystemTab(tab)) return mode === "work";
  return MODE_TABS[mode].includes(tab as TopTabId);
}

/** The sections that get a permanent slot in the top bar. */
export type TopTabId = Exclude<TabId, "processes" | "containers" | "network" | "settings">;

export interface TabDefinition {
  readonly id: TabId;
  readonly label: string;
}

export interface TopTabDefinition {
  readonly id: TopTabId;
  readonly label: string;
}

/** Every section, for labels and lookups. Presentation lives in TOP_TABS. */
export const SECTIONS: readonly TabDefinition[] = [
  { id: "terminal", label: "Terminal" },
  { id: "system", label: "System" },
  { id: "processes", label: "Processes" },
  { id: "containers", label: "Containers" },
  { id: "network", label: "Network" },
  { id: "screentime", label: "Screen time" },
  { id: "files", label: "Files" },
  { id: "browser", label: "Browser" },
  { id: "notes", label: "Notes" },
  { id: "tasks", label: "Tasks" },
  { id: "movies", label: "Movies" },
  { id: "profile", label: "Identities" },
  { id: "settings", label: "Settings" },
];

/**
 * Top bar order is by use: Terminal is where the work happens, System is the
 * ambient machine view, then the places used next. Settings and Identities are
 * not here: both are palette destinations.
 */
export const TOP_TABS: readonly TopTabDefinition[] = [
  { id: "terminal", label: "Terminal" },
  { id: "system", label: "System" },
  { id: "files", label: "Files" },
  { id: "browser", label: "Browser" },
  { id: "notes", label: "Notes" },
  { id: "tasks", label: "Tasks" },
  { id: "movies", label: "Movies" },
];

export const DEFAULT_TAB: TabId = "terminal";

export const TAB_GLYPHS: Partial<Record<TabId, string>> = {
  terminal: "›",
  system: "▦",
  processes: "≣",
  containers: "⬢",
  network: "⇅",
  screentime: "◷",
  settings: "⚙",
  files: "▢",
  browser: "◍",
  notes: "✎",
  tasks: "☷",
  movies: "▶",
  profile: "◉",
};

export function isSystemTab(tab: TabId): tab is SystemTabId {
  return (SYSTEM_TABS as readonly TabId[]).includes(tab);
}

/** The top-bar tab that owns a section; settings owns nothing. */
export function topTabFor(tab: TabId): TabId {
  return isSystemTab(tab) ? "system" : tab;
}

export function labelForTab(tab: TabId): string {
  return SECTIONS.find((section) => section.id === tab)?.label ?? tab;
}

/** The first System view is the overview; calling it "System" twice is noise. */
export function railLabelForTab(tab: TabId): string {
  return tab === "system" ? "Overview" : labelForTab(tab);
}

export function tabIndex(id: TabId): number {
  const index = SECTIONS.findIndex((tab) => tab.id === id);
  return index < 0 ? 0 : index;
}
