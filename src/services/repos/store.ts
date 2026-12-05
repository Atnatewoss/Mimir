import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { configPath } from "../config/store";

export interface RepoSettings {
  /** Parent directory whose immediate children are checked for `.git`. */
  localRoot: string;
  /** GitHub owner/org for remote repos; empty means the authenticated account. */
  remoteOwner: string;
}

export function reposStorePath(): string {
  return join(dirname(configPath()), "repos.json");
}

export function loadRepoSettings(path = reposStorePath()): RepoSettings {
  try {
    if (!existsSync(path)) return { localRoot: "", remoteOwner: "" };
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (typeof parsed !== "object" || parsed === null) return { localRoot: "", remoteOwner: "" };
    const root = parsed as Record<string, unknown>;
    return {
      localRoot: typeof root.localRoot === "string" ? root.localRoot.trim().slice(0, 500) : "",
      remoteOwner: typeof root.remoteOwner === "string" ? root.remoteOwner.trim().slice(0, 120) : "",
    };
  } catch {
    return { localRoot: "", remoteOwner: "" };
  }
}

export function saveRepoSettings(settings: RepoSettings, path = reposStorePath()): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  writeFileSync(
    temporary,
    `${JSON.stringify({ version: 1, localRoot: settings.localRoot.trim(), remoteOwner: settings.remoteOwner.trim() }, null, 2)}\n`,
    { encoding: "utf8", mode: 0o600 },
  );
  renameSync(temporary, path);
}
