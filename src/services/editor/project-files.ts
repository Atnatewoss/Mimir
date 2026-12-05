import { readdirSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Project file discovery for editor handoffs. Git repositories answer in one
 * cheap command; everything else gets a bounded directory walk.
 */

const SKIP_DIRECTORIES = new Set([".git", "node_modules", "dist", "build", "target", ".cache", ".next", "vendor", "__pycache__"]);
const MAX_FILES = 800;

function gitFiles(root: string): string[] | null {
  try {
    const result = Bun.spawnSync(["git", "ls-files", "--cached", "--others", "--exclude-standard"], {
      cwd: root,
      stdout: "pipe",
      stderr: "ignore",
      stdin: "ignore",
    });
    if (result.exitCode !== 0) return null;
    const files = new TextDecoder()
      .decode(result.stdout)
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    return files.length > 0 ? files : null;
  } catch {
    return null;
  }
}

function walkFiles(root: string, limit: number): string[] {
  const found: string[] = [];
  const walk = (directory: string, depth: number): void => {
    if (found.length >= limit || depth > 5) return;
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (found.length >= limit) return;
      if (entry.name.startsWith(".") && entry.name !== ".env.example") continue;
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRECTORIES.has(entry.name)) continue;
        walk(path, depth + 1);
      } else if (entry.isFile()) {
        found.push(relative(root, path));
      }
    }
  };
  walk(root, 0);
  return found;
}

export function listProjectFiles(root: string, limit = MAX_FILES): string[] {
  const fromGit = gitFiles(root);
  const files = fromGit ?? walkFiles(root, limit);
  return files
    .filter((file) => !file.includes("\u0000"))
    .sort((a, b) => a.localeCompare(b))
    .slice(0, limit);
}
