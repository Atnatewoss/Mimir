import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  readSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { isEncrypted } from "./crypto";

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
  /** Folder below the notebook root, "" for a file sitting in the root. */
  folder: string;
  format: NoteFormat;
  modifiedAt: number;
  size: number;
  /** First line of prose, read from the head of the file; "" when unreadable. */
  snippet: string;
}

export interface ListNotesOptions {
  /** Note folders the notebook manages itself, such as journal or weeks. */
  skip?: readonly string[];
  /** How deep to walk below the root; deeper trees are rare and cost frames. */
  depth?: number;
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

/** A notebook points at a folder you already keep notes in, so its
 * subfolders are part of the notes: walking them is what makes an existing
 * folder readable here instead of showing only what sits at the top. */
const MAX_NOTES = 500;
const SNIPPET_BYTES = 1200;

function walkNotes(
  root: string,
  relative: string,
  depth: number,
  skip: ReadonlySet<string>,
  found: NoteEntry[],
): void {
  let entries;
  try {
    entries = readdirSync(join(root, relative), { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const path = join(root, relative, entry.name);
    if (entry.isDirectory()) {
      if (depth <= 0 || skip.has(entry.name)) continue;
      walkNotes(root, join(relative, entry.name), depth - 1, skip, found);
      continue;
    }
    if (!entry.isFile() || !ALL_EXTENSIONS.has(extname(entry.name).toLowerCase())) continue;
    try {
      const stat = statSync(path);
      found.push({
        name: basename(entry.name, extname(entry.name)),
        fileName: entry.name,
        path,
        folder: relative,
        format: formatForPath(entry.name),
        modifiedAt: stat.mtimeMs,
        size: stat.size,
        snippet: noteSnippet(path),
      });
    } catch {
      // A file that vanished between readdir and stat is simply not listed.
    }
    if (found.length >= MAX_NOTES) return;
  }
}

export function listNotes(directory: string, options: ListNotesOptions = {}): NoteEntry[] {
  try {
    ensureNotesDirectory(directory);
    const found: NoteEntry[] = [];
    walkNotes(directory, "", options.depth ?? 3, new Set(options.skip ?? []), found);
    return found.sort((a, b) => b.modifiedAt - a.modifiedAt);
  } catch {
    return [];
  }
}

/** Folders below a directory, for choosing a notebook's root. */
export function listFolders(directory: string): Array<{ name: string; path: string }> {
  try {
    return readdirSync(resolve(directory), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
      .map((entry) => ({ name: entry.name, path: join(resolve(directory), entry.name) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

/** The folder above one, so a picker can walk up to any existing parent. */
export function parentFolder(directory: string): string {
  const parent = dirname(resolve(directory));
  return parent === resolve(directory) ? resolve(directory) : parent;
}

/**
 * The first line of prose, read from the head of the file: a note list wants a
 * hint of the content, not the cost of loading every note in the folder.
 */
export function noteSnippet(path: string, max = 96): string {
  let handle: number | null = null;
  try {
    handle = openSync(path, "r");
    const buffer = Buffer.alloc(SNIPPET_BYTES);
    const read = readSync(handle, buffer, 0, SNIPPET_BYTES, 0);
    return snippetFrom(buffer.subarray(0, read).toString("utf8"), max);
  } catch {
    return "";
  } finally {
    if (handle !== null) {
      try {
        closeSync(handle);
      } catch {
        // The snippet is optional; a failing close changes nothing.
      }
    }
  }
}

function snippetFrom(head: string, max: number): string {
  // An encrypted notebook stores its envelope, not its prose, so there is
  // nothing readable to preview and the list stays quiet.
  if (isEncrypted(head)) return "";
  let heading = "";
  for (const raw of head.split("\n")) {
    const line = raw.replace(/\r$/, "").trim();
    if (!line || line.startsWith("```") || line.startsWith("|") || line.startsWith("---")) continue;
    const text = line
      .replace(/^#{1,6}\s*/, "")
      .replace(/^[-*+>]\s*/, "")
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/[*_`]/g, "")
      .trim();
    if (!text) continue;
    if (!/^#{1,6}\s/.test(line)) return text.slice(0, max);
    if (!heading) heading = text;
  }
  return heading.slice(0, max);
}

/** A short age, the way a note list reads it: 12m, 3h, yesterday, Mar 4. */
export function noteAge(timestamp: number, now = Date.now()): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "";
  const delta = now - timestamp;
  if (delta < 0) return "now";
  const minute = 60_000;
  if (delta < minute) return "now";
  if (delta < 60 * minute) return `${Math.floor(delta / minute)}m`;
  if (delta < 24 * 60 * minute) return `${Math.floor(delta / (60 * minute))}h`;
  if (delta < 48 * 60 * minute) return "yesterday";
  return new Date(timestamp).toLocaleDateString("en-US", { month: "short", day: "numeric" });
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
    folder: "",
    format: "markdown",
    modifiedAt: stat.mtimeMs,
    size: stat.size,
    snippet: title.trim(),
  };
}

/** Cheap preview: first lines, without loading a huge file into the UI. */
export function notePreview(path: string, maxLines = 400): string {
  const content = readNote(path);
  if (content === null) return "";
  return content.split("\n").slice(0, maxLines).join("\n");
}
