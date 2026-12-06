import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { stateDirectory } from "../state/session-store";

/**
 * Current Project state: the directory new terminals start in, and a short
 * recent list for the picker. This is workspace state, not configuration: it
 * changes as you move between projects and is not meant to be hand-edited.
 */

export interface ProjectState {
  version: 1;
  /** Absolute path of the selected project, or null when none is selected. */
  current: string | null;
  /** Most recent first, unique, capped. */
  recent: string[];
}

const MAX_RECENT = 12;

function emptyState(): ProjectState {
  return { version: 1, current: null, recent: [] };
}

export function projectStorePath(path = stateDirectory()): string {
  return join(path, "project.json");
}

function absolute(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed && isAbsolute(trimmed) ? trimmed : null;
}

export function loadProjectState(path = projectStorePath()): ProjectState {
  try {
    if (!existsSync(path)) return emptyState();
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (typeof parsed !== "object" || parsed === null) return emptyState();
    const root = parsed as Record<string, unknown>;
    const current = absolute(root.current);
    const recent = Array.isArray(root.recent)
      ? [...new Set(root.recent.map(absolute).filter((item): item is string => item !== null))].slice(0, MAX_RECENT)
      : [];
    return { version: 1, current, recent };
  } catch {
    return emptyState();
  }
}

export function saveProjectState(state: ProjectState, path = projectStorePath()): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  renameSync(temporary, path);
}

export function currentProjectPath(path = projectStorePath()): string | null {
  return loadProjectState(path).current;
}

export function recentProjectPaths(path = projectStorePath()): string[] {
  return loadProjectState(path).recent;
}

/**
 * Select a project, or clear it with null. Selecting records it in the recent
 * list so the picker and palette can offer it again. Returns the saved state.
 */
export function setCurrentProject(target: string | null, path = projectStorePath()): ProjectState {
  const state = loadProjectState(path);
  if (target === null) {
    const cleared: ProjectState = { version: 1, current: null, recent: state.recent };
    saveProjectState(cleared, path);
    return cleared;
  }
  const recent = [target, ...state.recent.filter((item) => item !== target)].slice(0, MAX_RECENT);
  const next: ProjectState = { version: 1, current: target, recent };
  saveProjectState(next, path);
  return next;
}
