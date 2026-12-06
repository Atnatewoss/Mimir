/**
 * lazydocker is the resource surface Mimir deliberately does not rebuild.
 *
 * Containers stays the inspect-and-poke loop for containers. Images, volumes,
 * networks and Compose projects belong to lazydocker, which already covers them
 * and speaks the same Docker CLI/daemon setup as Mimir. Builds stay with
 * `docker compose`.
 */

import { accessSync, constants, statSync } from "node:fs";
import { join } from "node:path";

export interface LazydockerStatus {
  available: boolean;
  path: string | null;
}

/** Bun.which caches the startup PATH, so walk the current one ourselves. */
function findOnPath(name: string): string | null {
  for (const directory of (process.env.PATH ?? "").split(":")) {
    if (!directory) continue;
    const candidate = join(directory, name);
    try {
      accessSync(candidate, constants.X_OK);
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      // Not here; keep looking.
    }
  }
  return null;
}

export function lazydockerStatus(): LazydockerStatus {
  const path = findOnPath("lazydocker");
  return { available: path !== null, path };
}

export const LAZYDOCKER_SCOPE = "images · volumes · networks · compose";

export const LAZYDOCKER_INSTALL = [
  "go install github.com/jesseduffield/lazydocker@latest",
  "or install the lazydocker package from your distro",
  "releases: github.com/jesseduffield/lazydocker/releases",
] as const;
