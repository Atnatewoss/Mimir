/**
 * Sections are working areas (tools). Sessions live inside Workbench; a
 * section never owns a process.
 *
 * Navigation has two levels:
 *
 * - `TOP_TABS` is the top bar. `machine` is a group: the left rail lists the
 *   machine sections and the content pane shows the selected one.
 * - `MACHINE_TABS` is that rail. Everything else is a plain top-level tab.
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

export const MACHINE_TABS = ["system", "processes", "containers", "network"] as const;
export type MachineTabId = (typeof MACHINE_TABS)[number];

export type TopTabId = TabId | "machine";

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
  { id: "terminal", label: "Workbench" },
  { id: "files", label: "Files" },
  { id: "repos", label: "Repos" },
  { id: "browser", label: "Browser" },
  { id: "notes", label: "Notes" },
  { id: "movies", label: "Movies" },
  { id: "profile", label: "Profile" },
  { id: "system", label: "System" },
  { id: "processes", label: "Processes" },
  { id: "containers", label: "Containers" },
  { id: "network", label: "Network" },
  { id: "settings", label: "Settings" },
];

/**
 * Top bar order is by use: machine state first because it is the default view,
 * then the workbench and the places used most often. The machine sections are
 * not separate tabs; they live under `Machine` in the rail.
 */
export const TOP_TABS: readonly TopTabDefinition[] = [
  { id: "machine", label: "Machine" },
  { id: "terminal", label: "Workbench" },
  { id: "files", label: "Files" },
  { id: "browser", label: "Browser" },
  { id: "notes", label: "Notes" },
  { id: "repos", label: "Repos" },
  { id: "movies", label: "Movies" },
  { id: "profile", label: "Profile" },
  { id: "settings", label: "Settings" },
];

export const DEFAULT_TAB: TabId = "system";

export const TAB_GLYPHS: Partial<Record<TabId, string>> = {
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

export function isMachineTab(tab: TabId): tab is MachineTabId {
  return (MACHINE_TABS as readonly TabId[]).includes(tab);
}

export function topTabFor(tab: TabId): TopTabId {
  return isMachineTab(tab) ? "machine" : tab;
}

export function labelForTab(tab: TabId): string {
  return SECTIONS.find((section) => section.id === tab)?.label ?? tab;
}

export function tabIndex(id: TabId): number {
  const index = SECTIONS.findIndex((tab) => tab.id === id);
  return index < 0 ? 0 : index;
}
