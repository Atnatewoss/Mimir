import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { configPath } from "../config/store";

export interface RepoSettings {
  /** Parent directory whose immediate children are checked for `.git`. */
  localRoot: string;
}

export function reposStorePath(): string {
  return join(dirname(configPath()), "repos.json");
}

export function loadRepoSettings(path = reposStorePath()): RepoSettings {
  try {
    if (!existsSync(path)) return { localRoot: "" };
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (typeof parsed !== "object" || parsed === null) return { localRoot: "" };
    const root = parsed as Record<string, unknown>;
    return {
      localRoot: typeof root.localRoot === "string" ? root.localRoot.trim().slice(0, 500) : "",
    };
  } catch {
    return { localRoot: "" };
  }
}

export function saveRepoSettings(settings: RepoSettings, path = reposStorePath()): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  writeFileSync(
    temporary,
    `${JSON.stringify({ version: 1, localRoot: settings.localRoot.trim() }, null, 2)}\n`,
    { encoding: "utf8", mode: 0o600 },
  );
  renameSync(temporary, path);
}
