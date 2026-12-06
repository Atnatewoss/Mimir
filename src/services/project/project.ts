import { existsSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, join, resolve } from "node:path";
import { expandHome, scanRepo, type LocalRepo } from "../repos/repos";
import { recentProjectPaths } from "./store";

/**
 * Project context: a working directory Mimir treats as the place you are
 * working, usually a Git checkout. Resolution is deliberately local and
 * read-only; nothing here clones, fetches or changes a repository.
 */

export interface ProjectCandidate {
  path: string;
  name: string;
  /** True for the project currently selected. */
  current: boolean;
}

function isDirectory(path: string): boolean {
  try {
    return existsSync(path) && statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Resolve what the user typed. A bare word is a project name, looked up below
 * the configured local parent, then the current directory, then home. Anything
 * path-shaped is taken literally. Returns an absolute directory or null.
 */
export function resolveProjectPath(
  input: string,
  options: { root?: string; cwd?: string } = {},
): string | null {
  const target = input.trim();
  if (!target) return null;
  const cwd = options.cwd ?? process.cwd();
  const pathShaped =
    target.startsWith("~") ||
    target.startsWith(".") ||
    isAbsolute(target) ||
    target.includes("/");

  if (pathShaped) {
    // Only `~` is expanded; a relative path is resolved against cwd by us, not
    // by expandHome, which would resolve it against the process directory.
    const expanded = target === "~" || target.startsWith("~/") ? expandHome(target) : target;
    const path = isAbsolute(expanded) ? resolve(expanded) : resolve(cwd, expanded);
    return isDirectory(path) ? path : null;
  }

  const roots: string[] = [];
  const root = options.root?.trim();
  if (root) roots.push(expandHome(root));
  roots.push(cwd, homedir());
  for (const base of roots) {
    const path = join(base, target);
    if (isDirectory(path)) return path;
  }
  return null;
}

/**
 * Projects the picker can offer: recent ones first, then the immediate
 * children of the configured local parent that hold a `.git`. One level deep,
 * no recursive walk of the home directory.
 */
export function listProjectCandidates(
  options: { root?: string; current?: string | null; limit?: number; recent?: string[] } = {},
): ProjectCandidate[] {
  const limit = options.limit ?? 40;
  const recent = options.recent ?? recentProjectPaths();
  const paths: string[] = [];
  const seen = new Set<string>();
  const add = (path: string) => {
    if (seen.has(path) || !isDirectory(path)) return;
    seen.add(path);
    paths.push(path);
  };

  for (const path of recent) add(path);

  const root = options.root?.trim();
  if (root) {
    const base = expandHome(root);
    // The parent itself is a project only when it is a checkout.
    if (existsSync(join(base, ".git"))) add(base);
    try {
      const children = readdirSync(base, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
        .map((entry) => entry.name)
        .sort((left, right) => left.localeCompare(right));
      for (const name of children) {
        const path = join(base, name);
        if (existsSync(join(path, ".git"))) add(path);
      }
    } catch {
      // An unreadable parent is not an error; the picker still offers recents.
    }
  }

  return paths.slice(0, limit).map((path) => ({
    path,
    name: basename(path),
    current: options.current === path,
  }));
}

/** Branch, working-tree state and last commit for one project. */
export async function inspectProject(path: string): Promise<LocalRepo> {
  return scanRepo(path);
}

export function projectName(path: string): string {
  return basename(path);
}
