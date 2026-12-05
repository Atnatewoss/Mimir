import { closeSync, lstatSync, openSync, readdirSync, readSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, extname, join, sep } from "node:path";

/**
 * The Files tab browses the real filesystem. Classification is deliberately
 * conservative: only formats the previewer can actually render get a media
 * kind, while everything else falls back to metadata plus the desktop handler.
 */

export type FileMedia = "directory" | "image" | "video" | "audio" | "text" | "pdf" | "archive" | "other";

export interface FileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  media: FileMedia;
  size: number;
  modifiedAt: number;
  hidden: boolean;
  symlink: boolean;
  broken: boolean;
}

export interface DirectoryListing {
  path: string;
  entries: FileEntry[];
  error: string | null;
}

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);
const VIDEO_EXTENSIONS = new Set([".mp4", ".m4v", ".mov", ".webm", ".mkv", ".avi", ".mpeg", ".mpg"]);
const AUDIO_EXTENSIONS = new Set([".mp3", ".wav", ".flac", ".ogg", ".m4a", ".aac", ".opus"]);
const PDF_EXTENSIONS = new Set([".pdf"]);
const ARCHIVE_EXTENSIONS = new Set([".zip", ".tar", ".gz", ".tgz", ".bz2", ".xz", ".7z", ".rar"]);
const TEXT_EXTENSIONS = new Set([
  ".txt", ".md", ".markdown", ".rst", ".log", ".csv", ".tsv",
  ".json", ".jsonc", ".json5", ".yaml", ".yml", ".toml", ".ini", ".conf", ".config",
  ".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".css", ".scss", ".sass", ".less",
  ".html", ".htm", ".xml", ".svg", ".vue", ".svelte", ".astro",
  ".rs", ".go", ".py", ".rb", ".php", ".java", ".kt", ".swift", ".cs", ".c", ".h",
  ".cc", ".cpp", ".cxx", ".hpp", ".ex", ".exs", ".erl", ".hs", ".clj", ".scala",
  ".lua", ".sh", ".bash", ".zsh", ".fish", ".sql", ".diff", ".patch",
]);

function readPrefix(path: string, limit = 4096): Uint8Array | null {
  let fd: number | null = null;
  try {
    fd = openSync(path, "r");
    const buffer = Buffer.alloc(limit);
    let total = 0;
    while (total < limit) {
      const read = readSync(fd, buffer, total, limit - total, null);
      if (read <= 0) break;
      total += read;
    }
    return buffer.subarray(0, total);
  } catch {
    return null;
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

export function isProbablyText(path: string): boolean {
  const bytes = readPrefix(path);
  if (!bytes || bytes.length === 0) return false;
  if (bytes.includes(0)) return false;
  let control = 0;
  for (const byte of bytes) {
    if (byte < 9 || (byte > 13 && byte < 32)) control += 1;
  }
  return control / bytes.length < 0.02;
}

export function classifyFile(path: string, isDirectory = false): FileMedia {
  if (isDirectory) return "directory";
  const extension = extname(path).toLowerCase();
  if (IMAGE_EXTENSIONS.has(extension)) return "image";
  if (VIDEO_EXTENSIONS.has(extension)) return "video";
  if (AUDIO_EXTENSIONS.has(extension)) return "audio";
  if (PDF_EXTENSIONS.has(extension)) return "pdf";
  if (ARCHIVE_EXTENSIONS.has(extension)) return "archive";
  if (TEXT_EXTENSIONS.has(extension)) return "text";
  return isProbablyText(path) ? "text" : "other";
}

export function listDirectory(directory: string, showHidden = false): DirectoryListing {
  let names: string[];
  try {
    names = readdirSync(directory);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return { path: directory, entries: [], error: detail };
  }

  const entries: FileEntry[] = [];
  for (const name of names) {
    if (!showHidden && name.startsWith(".")) continue;
    const path = join(directory, name);
    let symlink = false;
    let broken = false;
    let isDirectory = false;
    let size = 0;
    let modifiedAt = 0;
    try {
      const linkStat = lstatSync(path);
      symlink = linkStat.isSymbolicLink();
      const target = symlink ? statSync(path) : linkStat;
      isDirectory = target.isDirectory();
      size = isDirectory ? 0 : target.size;
      modifiedAt = target.mtimeMs;
    } catch {
      broken = true;
    }
    entries.push({
      name,
      path,
      isDirectory,
      media: broken ? "other" : isDirectory ? "directory" : classifyFile(path),
      size,
      modifiedAt,
      hidden: name.startsWith("."),
      symlink,
      broken,
    });
  }

  entries.sort((left, right) => {
    if (left.isDirectory !== right.isDirectory) return left.isDirectory ? -1 : 1;
    return left.name.localeCompare(right.name, undefined, { sensitivity: "base" });
  });
  return { path: directory, entries, error: null };
}

export function parentDirectory(directory: string): string | null {
  const parent = dirname(directory);
  return parent === directory ? null : parent;
}

export function homeDirectory(): string {
  return homedir();
}

export function displayPath(path: string, home = homeDirectory()): string {
  if (path === home) return "~";
  if (path.startsWith(`${home}${sep}`)) return `~${path.slice(home.length)}`;
  return path;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 || value >= 10 ? 0 : 1)} ${units[unit]}`;
}

export function formatModified(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "unknown";
  return new Date(timestamp).toLocaleString(undefined, {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Read enough for a useful preview without loading a multi-gigabyte log. */
export function readTextPreview(path: string, maxBytes = 96 * 1024, maxLines = 500): string {
  const bytes = readPrefix(path, maxBytes);
  if (!bytes) return "";
  const text = new TextDecoder().decode(bytes).replace(/\r\n/g, "\n");
  const lines = text.split("\n");
  const excerpt = lines.slice(0, maxLines).join("\n");
  const truncated = lines.length > maxLines || bytes.length >= maxBytes;
  return truncated ? `${excerpt}\n\n… preview truncated` : excerpt;
}

export function fileName(path: string): string {
  return basename(path) || path;
}

export function mediaLabel(media: FileMedia): string {
  switch (media) {
    case "directory":
      return "Folder";
    case "image":
      return "Image";
    case "video":
      return "Video";
    case "audio":
      return "Audio";
    case "text":
      return "Text";
    case "pdf":
      return "PDF";
    case "archive":
      return "Archive";
    default:
      return "File";
  }
}
