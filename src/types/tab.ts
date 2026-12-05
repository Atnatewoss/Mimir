/**
 * Tabs are working areas (tools). They are stable and ordered; sessions live
 * inside them. A tab never owns a process — see `session.ts`.
 */
export type TabId =
  | "terminal"
  | "editor"
  | "browser"
  | "notes"
  | "system"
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
  { id: "terminal", label: "Terminal" },
  { id: "editor", label: "Editor" },
  { id: "browser", label: "Browser" },
  { id: "notes", label: "Notes" },
  { id: "system", label: "System" },
  { id: "files", label: "Files" },
  { id: "network", label: "Network" },
  { id: "movies", label: "Movies" },
  { id: "profile", label: "Profile" },
  { id: "repos", label: "Repos" },
];

export const DEFAULT_TAB: TabId = "terminal";

export function tabByIndex(index: number): TabDefinition | undefined {
  return TABS[index];
}

export function tabIndex(id: TabId): number {
  const index = TABS.findIndex((tab) => tab.id === id);
  return index < 0 ? 0 : index;
}
