import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { MimirConfig } from "../../core/config";
import { decryptText, encryptText, hasPassword, isEncrypted } from "./crypto";
import { isoDay, longDate, monthKey, weekKey } from "./work";

/**
 * The two notebooks: Personal and Work.
 *
 * A space is a folder, so the files stay ordinary Markdown that any editor can
 * read. Personal can carry a password, and then its text files are encrypted at
 * rest; Work deliberately has none, because a timesheet is not a secret and the
 * files are worth reading from another app.
 */

export type NoteSpaceId = "personal" | "work";

export const NOTE_SPACES: NoteSpaceId[] = ["personal", "work"];

export function spaceLabel(space: NoteSpaceId): string {
  return space === "personal" ? "Personal" : "Work";
}

/** Expand a leading ~, and treat "auto" as the space's place under notes.directory. */
export function resolveSpaceDirectory(configured: string, fallback: string, home: string): string {
  const value = configured.trim();
  if (!value || value === "auto") return fallback;
  return value.replace(/^~(?=$|\/)/, home);
}

export function spaceDirectory(config: MimirConfig, space: NoteSpaceId, base: string, home: string): string {
  const configured = space === "personal" ? config.notes.personal.directory : config.notes.work.directory;
  return resolveSpaceDirectory(configured, join(base, space), home);
}

/** Sub-folders keep the rail tidy: only loose files appear in the notes list. */
export function journalDirectory(personal: string): string {
  return join(personal, "journal");
}

export function weekNotePath(work: string, date: Date): string {
  return join(work, "weeks", `${weekKey(date)}.md`);
}

export function meetingNotePath(work: string, title: string, date: Date): string {
  const slug = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "meeting";
  return join(work, "meetings", `${isoDay(date)}-${slug}.md`);
}

export function attendancePath(work: string, date: Date): string {
  return join(work, "attendance", `${monthKey(date)}.md`);
}

export function journalPath(personal: string, date: Date): string {
  return join(journalDirectory(personal), `${isoDay(date)}.md`);
}

/** Create a file with a starting template when it does not exist yet. */
export function ensureFile(path: string, template: string, key: Buffer | null): { created: boolean; text: string } {
  if (existsSync(path)) {
    return { created: false, text: readText(path, key) ?? "" };
  }
  mkdirSync(dirname(path), { recursive: true });
  writeText(path, template, key);
  return { created: true, text: template };
}

export function readText(path: string, key: Buffer | null): string | null {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch {
    return null;
  }
  if (!isEncrypted(raw)) return raw;
  if (!key) return null;
  return decryptText(key, raw);
}

/** Writes are encrypted whenever the space has a key, so nothing slips out plain. */
export function writeText(path: string, text: string, key: Buffer | null): boolean {
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, key ? encryptText(key, text) : text, "utf8");
    return true;
  } catch {
    return false;
  }
}

export function journalTemplate(date: Date): string {
  return [
    `# Journal, ${longDate(date)}`,
    "",
    "## Morning",
    "",
    "## Work",
    "",
    "## Evening",
    "",
  ].join("\n");
}

export function weekTemplate(date: Date): string {
  return [
    `# ${weekKey(date)}`,
    "",
    `_${longDate(date)}_`,
    "",
    "## Focus",
    "",
    "## Meetings",
    "",
    "## Notes",
    "",
  ].join("\n");
}

export function meetingTemplate(meeting: { title: string; start: string; end: string }, date: Date): string {
  return [
    `# ${meeting.title}, ${longDate(date)}`,
    "",
    `${meeting.start}-${meeting.end}`,
    "",
    "## Notes",
    "",
  ].join("\n");
}

export function attendanceTemplate(month: Date): string {
  return [
    `# Attendance, ${month.toLocaleDateString("en-US", { month: "long", year: "numeric" })}`,
    "",
    "| Date | In | Out |",
    "| --- | --- | --- |",
    "",
  ].join("\n");
}

/** A space is locked when a password exists; "unlocked" is a session key. */
export interface SpaceStatus {
  directory: string;
  password: boolean;
}

export function spaceStatus(directory: string): SpaceStatus {
  return { directory, password: hasPassword(directory) };
}
