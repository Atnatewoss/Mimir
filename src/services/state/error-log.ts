import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { stateDirectory } from "./session-store";

/**
 * Crash and section-failure log.
 *
 * The terminal is the only interface Mimir has, so a failure that unmounts the
 * tree would otherwise leave nothing to read. Errors are appended here before
 * the app exits or replaces a section, and the path is also shown in the UI.
 */

export function errorLogPath(): string {
  return join(stateDirectory(), "error.log");
}

/**
 * Append one failure. Logging is best effort: a read-only state directory must
 * not turn a handled error into a second one.
 *
 * shortcut: the log grows without a size cap, upgrade if it becomes large in
 * normal use.
 */
export function logError(where: string, error: unknown, detail?: string | null): void {
  try {
    mkdirSync(stateDirectory(), { recursive: true });
    const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
    const line = `[${new Date().toISOString()}] ${where}: ${message}${detail ? `\n${detail}` : ""}\n\n`;
    appendFileSync(errorLogPath(), line, { encoding: "utf8", mode: 0o600 });
  } catch {
    // Nothing else to do: the app keeps running or exits as it already planned.
  }
}
