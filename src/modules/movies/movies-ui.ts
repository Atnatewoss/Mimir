/** Clip a single-line label to the available cells, keeping one for the ellipsis. */
export function truncate(value: string, width: number): string {
  const chars = Array.from(value);
  if (width <= 1) return width <= 0 ? "" : "…";
  if (chars.length <= width) return value;
  return `${chars.slice(0, width - 1).join("")}…`;
}

const ARTICLES = new Set(["the", "a", "an", "of"]);

/**
 * Poster fallback mark. Leading articles are dropped so "The Batman" reads as
 * B instead of TB, and a numeric start does not look like a ranking.
 */
export function posterInitials(title: string): string {
  const words = title
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 0)
    .filter((word) => !ARTICLES.has(word.toLowerCase()));
  const letters = (words.length > 0 ? words : title.split(/\s+/)).slice(0, 2);
  const mark = letters.map((word) => Array.from(word)[0]?.toUpperCase() ?? "").join("");
  if (!mark) return "◇";
  return /\d/.test(mark) ? `◇${mark}` : mark;
}

export interface PickMeta {
  year: number | null;
  kind: "Film" | "Series";
}

/** Compact credit line: "2024 · Film". A missing year is simply omitted. */
export function pickMeta(pick: PickMeta): string {
  return pick.year ? `${pick.year} · ${pick.kind}` : pick.kind;
}

export interface PosterGridMetrics {
  columns: number;
  gap: number;
  cardWidth: number;
  posterWidth: number;
  posterHeight: number;
  /** Borders, title and credit line. */
  cardHeight: number;
}

/**
 * Cell budget for the poster grid. Posters stay small enough that four titles
 * fit on a normal terminal, and the grid steps down to a single column before
 * the cards would collapse.
 */
export function posterGrid(width: number, rows?: number): PosterGridMetrics {
  const gap = 1;
  const columns = width >= 64 ? 4 : width >= 44 ? 3 : width >= 28 ? 2 : 1;
  const cardWidth = Math.max(12, Math.floor((width - gap * (columns - 1)) / columns));
  const posterWidth = Math.max(8, cardWidth - 2);
  // A poster must leave room for its title and credit line inside the rows the
  // terminal actually has, or the browsing views would show art only.
  const byRows = rows === undefined ? 13 : Math.max(6, rows - 5);
  const posterHeight = Math.max(6, Math.min(13, Math.round(posterWidth * 0.7), byRows));
  return {
    columns,
    gap,
    cardWidth,
    posterWidth,
    posterHeight,
    cardHeight: posterHeight + 4,
  };
}

export type GridDirection = "up" | "down" | "left" | "right";

/**
 * Grid navigation that keeps the selection inside the collection. Down and up
 * move a row; on the last row a short step lands on the final item instead of
 * doing nothing.
 */
export function moveSelection(
  index: number,
  direction: GridDirection,
  count: number,
  columns: number,
): number {
  if (count <= 0) return 0;
  const current = Math.max(0, Math.min(count - 1, index));
  const step = Math.max(1, columns);
  switch (direction) {
    case "left":
      return Math.max(0, current - 1);
    case "right":
      return Math.min(count - 1, current + 1);
    case "up":
      return Math.max(0, current - step);
    case "down":
      return Math.min(count - 1, current + step);
  }
}

