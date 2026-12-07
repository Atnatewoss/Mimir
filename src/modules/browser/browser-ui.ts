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

export interface VisibleTabs<T> {
  items: Array<{ item: T; index: number }>;
  hiddenBefore: number;
  hiddenAfter: number;
}

/**
 * Keep the active tab visible when there are more tabs than cells. The window
 * slides with the active tab instead of dropping it off the strip.
 */
export function visibleTabWindow<T>(
  items: readonly T[],
  activeIndex: number,
  maxVisible: number,
): VisibleTabs<T> {
  const limit = Math.max(1, maxVisible);
  if (items.length <= limit) {
    return { items: items.map((item, index) => ({ item, index })), hiddenBefore: 0, hiddenAfter: 0 };
  }
  const half = Math.floor(limit / 2);
  const start = Math.max(0, Math.min(items.length - limit, activeIndex - half));
  return {
    items: items.slice(start, start + limit).map((item, offset) => ({ item, index: start + offset })),
    hiddenBefore: start,
    hiddenAfter: items.length - start - limit,
  };
}
