import type { BrowserBookmark } from "../../core/config";

/** Clip a single-line label to a terminal width, keeping one ellipsis cell. */
export function truncate(value: string, width: number): string {
  const chars = Array.from(value);
  if (chars.length <= width) return value;
  if (width <= 1) return "…";
  return `${chars.slice(0, width - 1).join("")}…`;
}

export function hostOf(url: string): string {
  if (!url || url === "about:blank") return "new tab";
  try {
    return new URL(url).hostname.replace(/^www\./, "") || url;
  } catch {
    return url;
  }
}

/** The first useful character becomes the tab badge when no favicon is available. */
export function siteMonogram(url: string): string {
  if (!url || url === "about:blank") return "○";
  const host = hostOf(url);
  // A numeric first character reads like a tab number, so give IPs a marker.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return "◍";
  const first = Array.from(host).find((character) => /[\p{L}\p{N}]/u.test(character));
  return first ? first.toUpperCase() : "•";
}

export type UrlSecurity = "secure" | "insecure" | "local" | "blank";

export function urlSecurity(url: string): UrlSecurity {
  if (!url || url === "about:blank") return "blank";
  try {
    const protocol = new URL(url).protocol;
    if (protocol === "https:") return "secure";
    if (protocol === "http:") return "insecure";
    return "local";
  } catch {
    return "insecure";
  }
}

function bookmarkKey(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}${parsed.search}`.replace(/\/$/, "");
  } catch {
    return url.replace(/\/$/, "");
  }
}

export function findBookmark(
  bookmarks: readonly BrowserBookmark[],
  url: string,
): BrowserBookmark | undefined {
  const key = bookmarkKey(url);
  return bookmarks.find((bookmark) => bookmarkKey(bookmark.url) === key);
}

export interface BookmarkGroup {
  label: string;
  entries: Array<{ bookmark: BrowserBookmark; index: number }>;
}

/** How many shortcuts the new tab shows before "All bookmarks". */
export const SHORTCUT_LIMIT = 12;

/**
 * The new tab's curated selection: the pinned URLs first, in the order they
 * were pinned, then one bookmark from each group so no folder is invisible,
 * then the rest of the library in order until the grid is full.
 */
export function shortcutEntries(
  bookmarks: readonly BrowserBookmark[],
  pinned: readonly string[] = [],
  limit = SHORTCUT_LIMIT,
): Array<{ bookmark: BrowserBookmark; index: number }> {
  const chosen: Array<{ bookmark: BrowserBookmark; index: number }> = [];
  const seen = new Set<BrowserBookmark>();
  const add = (entry: { bookmark: BrowserBookmark; index: number } | undefined) => {
    if (!entry || seen.has(entry.bookmark) || chosen.length >= limit) return;
    seen.add(entry.bookmark);
    chosen.push(entry);
  };

  for (const url of pinned) {
    const index = bookmarks.findIndex((bookmark) => bookmarkKey(bookmark.url) === bookmarkKey(url));
    if (index >= 0) add({ bookmark: bookmarks[index]!, index });
  }
  for (const group of groupBookmarks(bookmarks)) add(group.entries[0]);
  bookmarks.forEach((bookmark, index) => add({ bookmark, index }));
  return chosen;
}

/** Shortcut columns for the available page width, so the grid fills the frame. */
export function shortcutColumns(width: number): number {
  if (width >= 96) return 6;
  if (width >= 74) return 4;
  if (width >= 52) return 3;
  if (width >= 34) return 2;
  return 1;
}

/**
 * Group by label in first-occurrence order. Entries keep their configured
 * order, so a label used again later joins its original group instead of
 * producing a second heading.
 */
export function groupBookmarks(bookmarks: readonly BrowserBookmark[]): BookmarkGroup[] {
  const groups: BookmarkGroup[] = [];
  const byLabel = new Map<string, BookmarkGroup>();
  bookmarks.forEach((bookmark, index) => {
    const label = bookmark.group?.trim() ?? "";
    let group = byLabel.get(label);
    if (!group) {
      group = { label, entries: [] };
      byLabel.set(label, group);
      groups.push(group);
    }
    group.entries.push({ bookmark, index });
  });
  return groups;
}
