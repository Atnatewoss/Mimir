import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { DEFAULT_CONFIG, normalizeConfig, type MimirConfig } from "../../core/config";

export interface LoadedConfig {
  config: MimirConfig;
  path: string;
  /** Set when the file existed but could not be used; defaults are returned. */
  warning?: string;
}

export function configPath(): string {
  const base = process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config");
  return join(base, "mimir", "config.json");
}

export function saveConfig(config: MimirConfig, path = configPath()): void {
  mkdirSync(dirname(path), { recursive: true });
  // Same temp-and-rename as every other store: a crash mid-write must not
  // truncate the user's config.
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(config, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  renameSync(temporary, path);
}

export function loadConfig(path = configPath()): LoadedConfig {
  if (!existsSync(path)) {
    try {
      saveConfig(DEFAULT_CONFIG, path);
    } catch {
      // A read-only home is not fatal: run with defaults.
    }
    return { config: DEFAULT_CONFIG, path };
  }

  try {
    const parsed = JSON.parse(readFileSync(path, "utf8"));
    return { config: normalizeConfig(parsed), path };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { config: DEFAULT_CONFIG, path, warning: `Could not read ${path}: ${message}` };
  }
}
