/**
 * Launching external applications.
 *
 * Mimir is a workspace, not an application host: tools such as Neovim, Firefox
 * and mpv run as their own processes. Nothing here captures their output.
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
