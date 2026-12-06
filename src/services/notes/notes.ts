import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, extname, join } from "node:path";

/**
 * Notes are ordinary files in one directory.
 *
 * Text formats (Markdown and friends) are edited inside Mimir. Documents,
 * drawings and images keep their bytes untouched: they are listed with a date
 * and handed to the desktop application that owns the format.
 */

export type NoteFormat = "markdown" | "text" | "document" | "drawing" | "image";

export interface NoteEntry {
  /** File name without its extension. */
  name: string;
  /** Full file name including the extension. */
  fileName: string;
  path: string;
  format: NoteFormat;
  modifiedAt: number;
  size: number;
}

const MARKDOWN_EXTENSIONS = new Set([".md", ".markdown", ".mdx"]);
const TEXT_EXTENSIONS = new Set([".txt", ".rst", ".org", ".adoc", ".text", ".log"]);
const DOCUMENT_EXTENSIONS = new Set([".pdf", ".doc", ".docx", ".odt", ".rtf", ".pages", ".epub"]);
const DRAWING_EXTENSIONS = new Set([".excalidraw", ".drawio", ".dio", ".fig", ".sketch", ".svg"]);
const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".heic"]);

const ALL_EXTENSIONS = new Set([
  ...MARKDOWN_EXTENSIONS,
  ...TEXT_EXTENSIONS,
  ...DOCUMENT_EXTENSIONS,
  ...DRAWING_EXTENSIONS,
  ...IMAGE_EXTENSIONS,
]);

export function notesDirectory(configured: string): string {
  if (configured && configured !== "auto") return configured.replace(/^~(?=$|\/)/, homedir());
  const base = process.env.XDG_DATA_HOME?.trim() || join(homedir(), ".local", "share");
  return join(base, "mimir", "notes");
}

export function ensureNotesDirectory(directory: string): void {
  mkdirSync(directory, { recursive: true });
}

export function formatForPath(path: string): NoteFormat {
  const extension = extname(path).toLowerCase();
  if (MARKDOWN_EXTENSIONS.has(extension)) return "markdown";
  if (TEXT_EXTENSIONS.has(extension)) return "text";
  if (DOCUMENT_EXTENSIONS.has(extension)) return "document";
  if (DRAWING_EXTENSIONS.has(extension)) return "drawing";
  return "image";
}

/** Text formats can be edited in place; the rest belong to their own apps. */
export function isEditableNote(format: NoteFormat): boolean {
  return format === "markdown" || format === "text";
}

export function formatNoteDate(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "unknown";
  // Fixed locale: the date should read the same on every machine.
  return new Date(timestamp).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function formatNoteTime(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "";
  return new Date(timestamp).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
}

export function noteFormatLabel(format: NoteFormat): string {
  switch (format) {
    case "markdown":
      return "Markdown";
    case "text":
      return "Text";
    case "document":
      return "Document";
    case "drawing":
      return "Drawing";
    case "image":
      return "Image";
  }
}

export function listNotes(directory: string): NoteEntry[] {
  try {
    ensureNotesDirectory(directory);
    return readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isFile() && ALL_EXTENSIONS.has(extname(entry.name).toLowerCase()))
      .map((entry) => {
        const path = join(directory, entry.name);
        const stat = statSync(path);
        return {
          name: basename(entry.name, extname(entry.name)),
          fileName: entry.name,
          path,
          format: formatForPath(entry.name),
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

export function saveNote(path: string, content: string): boolean {
  try {
    writeFileSync(path, content, "utf8");
    return true;
  } catch {
    return false;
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
    fileName: basename(candidate),
    path: candidate,
    format: "markdown",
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
