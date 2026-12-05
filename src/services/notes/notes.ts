import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";

/**
 * Notes are ordinary Markdown files in one directory. Mimir reads and creates
 * them; editing is delegated to the user's editor.
 */

export interface NoteEntry {
  name: string;
  path: string;
  modifiedAt: number;
  size: number;
}

export function notesDirectory(configured: string): string {
  if (configured && configured !== "auto") return configured.replace(/^~(?=$|\/)/, homedir());
  const base = process.env.XDG_DATA_HOME?.trim() || join(homedir(), ".local", "share");
  return join(base, "mimir", "notes");
}

export function ensureNotesDirectory(directory: string): void {
  mkdirSync(directory, { recursive: true });
}

export function listNotes(directory: string): NoteEntry[] {
  try {
    ensureNotesDirectory(directory);
    return readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
      .map((entry) => {
        const path = join(directory, entry.name);
        const stat = statSync(path);
        return {
          name: basename(entry.name, ".md"),
          path,
          modifiedAt: stat.mtimeMs,
          size: stat.size,
        };
      })
      .sort((a, b) => b.modifiedAt - a.modifiedAt);
  } catch {
    return [];
  }
}

export function readNote(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** Create a note, never overwriting an existing one. */
export function createNote(directory: string, title: string): NoteEntry | null {
  ensureNotesDirectory(directory);
  const stamp = new Date().toISOString().slice(0, 10);
  const base = slugify(title) || "note";
  let candidate = join(directory, `${stamp}-${base}.md`);
  let counter = 2;
  while (existsSync(candidate)) {
    candidate = join(directory, `${stamp}-${base}-${counter}.md`);
    counter += 1;
  }
  try {
    writeFileSync(candidate, `# ${title.trim() || "Untitled"}\n\n`, "utf8");
  } catch {
    return null;
  }
  const stat = statSync(candidate);
  return {
    name: basename(candidate, ".md"),
    path: candidate,
    modifiedAt: stat.mtimeMs,
    size: stat.size,
  };
}

/** Cheap preview: first lines, without loading a huge file into the UI. */
export function notePreview(path: string, maxLines = 400): string {
  const content = readNote(path);
  if (content === null) return "";
  return content.split("\n").slice(0, maxLines).join("\n");
}
