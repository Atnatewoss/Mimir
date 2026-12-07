import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseStorageState, parseTabState, type StorageState, type TabState } from "@tinybrowser/wasm";
import { oneLine } from "../../core/text";
import { stateDirectory } from "../state/session-store";

/**
 * Browser state is deliberately separate from Mimir's workspace layout: cookies
 * and history are page state, not window geometry. The current tab list is also
 * stored so a restart can reopen the same pages.
 */

export interface SavedBrowserTab {
  title: string;
  state: TabState;
}

export interface SavedBrowserState {
  version: 1;
  activeIndex: number;
  tabs: SavedBrowserTab[];
  storageState?: StorageState;
}

const MAX_TABS = 30;

export function browserStatePath(): string {
  return join(stateDirectory(), "browser.json");
}

export function loadBrowserState(path = browserStatePath()): SavedBrowserState | null {
  try {
    if (!existsSync(path)) return null;
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (typeof parsed !== "object" || parsed === null) return null;
    const root = parsed as Record<string, unknown>;
    if (root.version !== 1 || !Array.isArray(root.tabs)) return null;

    const tabs: SavedBrowserTab[] = [];
    for (const entry of root.tabs.slice(0, MAX_TABS)) {
      if (typeof entry !== "object" || entry === null) continue;
      const candidate = entry as Record<string, unknown>;
      if (typeof candidate.title !== "string") continue;
      try {
        tabs.push({ title: oneLine(candidate.title, 120), state: parseTabState(candidate.state) });
      } catch {
        // One stale tab must not discard the rest of the session.
      }
    }
    if (tabs.length === 0) return null;

    let storageState: StorageState | undefined;
    if (root.storageState !== undefined) {
      try {
        storageState = parseStorageState(root.storageState);
      } catch {
        // Cookies are useful but not worth losing pages over.
      }
    }

    const activeIndex =
      typeof root.activeIndex === "number" && Number.isInteger(root.activeIndex)
        ? Math.min(tabs.length - 1, Math.max(0, root.activeIndex))
        : 0;

    return { version: 1, activeIndex, tabs, ...(storageState ? { storageState } : {}) };
  } catch {
    return null;
  }
}

export function saveBrowserState(state: SavedBrowserState, path = browserStatePath()): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  const tabs = state.tabs.slice(0, MAX_TABS).map((tab) => ({
    title: oneLine(tab.title, 120),
    state: tab.state,
  }));
  const payload = {
    version: 1,
    activeIndex: Math.min(tabs.length - 1, Math.max(0, state.activeIndex)),
    tabs,
    ...(state.storageState ? { storageState: state.storageState } : {}),
  };
  // Browser state can contain cookies; keep it private to the user.
  writeFileSync(temporary, `${JSON.stringify(payload, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  renameSync(temporary, path);
}

/** Forget saved tabs and cookies. A missing file is already clear. */
export function clearBrowserState(path = browserStatePath()): void {
  rmSync(path, { force: true });
}
