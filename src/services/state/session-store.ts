import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { isWorkspaceState, type WorkspaceState } from "../../modules/terminal/terminal-manager";

/**
 * Saved layout for `--restore`. This is workspace state (which panes, which
 * directories), never shell history or command output. It is read back only
 * through the structural validator.
 */

export function stateDirectory(): string {
  const base = process.env.XDG_STATE_HOME?.trim() || join(homedir(), ".local", "state");
  return join(base, "mimir");
}

export function statePath(path = stateDirectory()): string {
  return join(path, "sessions.json");
}

export function loadWorkspaceState(path = statePath()): WorkspaceState | null {
  try {
    if (!existsSync(path)) return null;
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    return isWorkspaceState(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveWorkspaceState(state: WorkspaceState, path = statePath()): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  renameSync(temporary, path);
}
