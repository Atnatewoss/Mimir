/**
 * Launching external applications.
 *
 * Mimir is a workspace, not an application host: tools such as Neovim and
 * Firefox run as their own processes. Nothing here captures their output.
 */

/** Resolve a command on PATH without spawning it. */
export function commandExists(command: string): boolean {
  return Bun.which(command) !== null;
}

export interface LaunchOptions {
  cwd?: string;
  /** Extra environment for the child. */
  env?: Record<string, string>;
}

/** Start a program that outlives Mimir and is not attached to its terminal. */
export function launchDetached(command: string, args: string[], options: LaunchOptions = {}): boolean {
  try {
    const proc = Bun.spawn([command, ...args], {
      cwd: options.cwd,
      // Pass the environment explicitly: Bun's spawn snapshots env separately
      // from the live process, and tools must be resolved from the real PATH.
      env: { ...process.env, ...options.env },
      stdin: "ignore",
      stdout: "ignore",
      stderr: "ignore",
      detached: true,
    });
    proc.unref();
    return true;
  } catch {
    return false;
  }
}

/** Open a URL or file with the desktop's default handler. */
export function openExternal(target: string, command = "xdg-open"): boolean {
  return launchDetached(command, [target]);
}

/**
 * The browser to hand a URL to: `$BROWSER` when it is installed, then the
 * configured command, then the desktop opener. A configured name that is not on
 * PATH never blocks the handoff.
 */
export function browserLauncher(configured: string): string | null {
  const preferred = process.env.BROWSER?.trim().split(/\s+/)[0] ?? "";
  if (preferred && commandExists(preferred)) return preferred;
  if (configured && commandExists(configured)) return configured;
  return commandExists("xdg-open") ? "xdg-open" : null;
}
