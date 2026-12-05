import { existsSync, readFileSync, readlinkSync } from "node:fs";

/**
 * Linux process probes. Kept deliberately small: they run only when the user
 * asks to close something, never on a timer.
 */

/** True when the process has at least one live (non-zombie) child. */
export function hasActiveChild(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    const raw = readFileSync(`/proc/${pid}/task/${pid}/children`, "utf8").trim();
    if (raw.length === 0) return false;
    for (const token of raw.split(/\s+/)) {
      const childPid = Number.parseInt(token, 10);
      if (!Number.isFinite(childPid)) continue;
      try {
        const stat = readFileSync(`/proc/${childPid}/stat`, "utf8");
        // Field 3 (after "pid (comm)") is the state; "Z" means a zombie.
        const closing = stat.lastIndexOf(")");
        const state = stat.slice(closing + 2, closing + 3);
        if (state !== "Z" && state !== "X") return true;
      } catch {
        // The child exited between listing and reading; ignore it.
      }
    }
  } catch {
    return false;
  }
  return false;
}

/** Read a process's current working directory (Linux). */
export function currentWorkingDirectory(pid: number): string | null {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  try {
    return readlinkSync(`/proc/${pid}/cwd`);
  } catch {
    return null;
  }
}

export interface ResolvedShell {
  command: string;
  args: string[];
}

/** Resolve the configured shell, falling back to $SHELL and /bin/sh. */
export function resolveShell(config: { shell: string; args: string[] }): ResolvedShell {
  const candidates = config.shell !== "auto" ? [config.shell] : [process.env.SHELL ?? "", "/bin/zsh", "/bin/bash", "/bin/sh"];
  for (const candidate of candidates) {
    if (candidate.length > 0 && existsSync(candidate)) {
      return { command: candidate, args: [...config.args] };
    }
  }
  return { command: "/bin/sh", args: [] };
}
