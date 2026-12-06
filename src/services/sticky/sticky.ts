import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { formatNoteDate, notesDirectory } from "../notes/notes";

/**
 * The daily sticky note is a real Markdown file, one per day, in a directory
 * the user chooses. Mimir writes the date and the last save time at the top so
 * the file stands on its own in any editor; the floating panel edits only the
 * body below that header.
 */

export interface StickyNoteFile {
  path: string;
  body: string;
  /** Modification time, or null for a file that does not exist yet. */
  updatedAt: number | null;
}

export interface StickyViewState {
  /** The panel was open before the app closed. */
  open: boolean;
  /** Top-left corner in terminal cells, or null until the user drags it. */
  left: number | null;
  top: number | null;
}

export const DEFAULT_STICKY_VIEW: StickyViewState = { open: false, left: null, top: null };

export function stickyDirectory(configured: string): string {
  if (configured && configured !== "auto") return configured.replace(/^~(?=$|\/)/, homedir());
  return notesDirectory("auto");
}

/** Local calendar day, so a daily file follows the user's clock. */
export function stickyDayKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function stickyFileName(date: Date): string {
  return `daily-${stickyDayKey(date)}.md`;
}

export function stickyFilePath(directory: string, date: Date): string {
  return join(directory, stickyFileName(date));
}

/** "Oct 20, 2026", matching the Notes dates elsewhere in the app. */
export function formatStickyDate(date: Date): string {
  return formatNoteDate(date.getTime());
}

/** "2:32 PM" - the hour is not zero padded, the minutes are. */
export function formatStickyTime(date: Date): string {
  return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

export function buildStickyDocument(body: string, date: Date): string {
  const trimmed = body.replace(/^\n+/, "").replace(/\s+$/, "");
  return `# Daily note, ${formatStickyDate(date)}\n\n_Last saved ${formatStickyTime(date)}_\n\n${trimmed}\n`;
}

/** Read the editable body back out of a file this service wrote. */
export function parseStickyDocument(text: string): string {
  return text
    .replace(/^# Daily note, [^\n]*\n+/, "")
    .replace(/^_Last saved [^\n]*_\n+/, "")
    .replace(/\s+$/, "");
}

export function loadStickyNote(directory: string, date: Date): StickyNoteFile {
  const path = stickyFilePath(directory, date);
  if (!existsSync(path)) return { path, body: "", updatedAt: null };
  try {
    return {
      path,
      body: parseStickyDocument(readFileSync(path, "utf8")),
      updatedAt: statSync(path).mtimeMs,
    };
  } catch {
    return { path, body: "", updatedAt: null };
  }
}

/** Write through a temporary file so a crash cannot leave a half note. */
export function saveStickyNote(directory: string, body: string, date: Date): { ok: boolean; path: string; error?: string } {
  const path = stickyFilePath(directory, date);
  try {
    mkdirSync(directory, { recursive: true });
    const temporary = `${path}.tmp`;
    writeFileSync(temporary, buildStickyDocument(body, date), "utf8");
    renameSync(temporary, path);
    return { ok: true, path };
  } catch (error) {
    return { ok: false, path, error: error instanceof Error ? error.message : String(error) };
  }
}

function stickyStatePath(env: NodeJS.ProcessEnv): string {
  const base = env.XDG_STATE_HOME?.trim() || join(homedir(), ".local", "state");
  return join(base, "mimir", "sticky.json");
}

export function loadStickyViewState(env: NodeJS.ProcessEnv = process.env): StickyViewState {
  const path = stickyStatePath(env);
  if (!existsSync(path)) return DEFAULT_STICKY_VIEW;
  try {
    const value = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    return {
      open: value.open === true,
      left: typeof value.left === "number" && Number.isFinite(value.left) ? Math.max(0, Math.round(value.left)) : null,
      top: typeof value.top === "number" && Number.isFinite(value.top) ? Math.max(0, Math.round(value.top)) : null,
    };
  } catch {
    return DEFAULT_STICKY_VIEW;
  }
}

export function saveStickyViewState(state: StickyViewState, env: NodeJS.ProcessEnv = process.env): void {
  const path = stickyStatePath(env);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(state, null, 2)}\n`, "utf8");
}
