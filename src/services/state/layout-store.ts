import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isWorkspaceState, type WorkspaceState } from "../../modules/terminal/terminal-manager";
import { stateDirectory } from "./session-store";

/**
 * Named project layouts. These are workspace states (pane tree plus each
 * pane's directory) saved under a user-chosen name, separate from the rolling
 * `sessions.json` autosave.
 */

export interface NamedLayout {
  name: string;
  savedAt: number;
  state: WorkspaceState;
}

export function layoutsPath(): string {
  return join(stateDirectory(), "layouts.json");
}

export function loadLayouts(path = layoutsPath()): NamedLayout[] {
  try {
    if (!existsSync(path)) return [];
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (typeof parsed !== "object" || parsed === null) return [];
    const entries = (parsed as { layouts?: unknown }).layouts;
    if (!Array.isArray(entries)) return [];
    const layouts: NamedLayout[] = [];
    for (const entry of entries) {
      if (typeof entry !== "object" || entry === null) continue;
      const candidate = entry as Record<string, unknown>;
      if (typeof candidate.name !== "string" || !candidate.name.trim()) continue;
      if (!isWorkspaceState(candidate.state)) continue;
      layouts.push({
        name: candidate.name,
        savedAt: typeof candidate.savedAt === "number" ? candidate.savedAt : 0,
        state: candidate.state,
      });
    }
    return layouts;
  } catch {
    return [];
  }
}

function writeLayouts(layouts: NamedLayout[], path: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, `${JSON.stringify({ version: 1, layouts }, null, 2)}\n`, "utf8");
  renameSync(temporary, path);
}

/** Save (or replace) a layout. Returns every saved layout after the write. */
export function saveLayout(name: string, state: WorkspaceState, path = layoutsPath()): NamedLayout[] {
  const trimmed = name.trim().slice(0, 40);
  if (!trimmed) return loadLayouts(path);
  const layouts = loadLayouts(path).filter((layout) => layout.name !== trimmed);
  layouts.push({ name: trimmed, savedAt: Date.now(), state });
  layouts.sort((a, b) => a.name.localeCompare(b.name));
  writeLayouts(layouts, path);
  return layouts;
}

/** Forget a layout. Returns the remaining layouts. */
export function deleteLayout(name: string, path = layoutsPath()): NamedLayout[] {
  const layouts = loadLayouts(path).filter((layout) => layout.name !== name);
  writeLayouts(layouts, path);
  return layouts;
}
