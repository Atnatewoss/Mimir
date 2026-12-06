import { commandExists } from "../integrations/exec";

/**
 * luffy is interactive: it searches its configured provider, uses fzf to
 * choose a result (and a season/episode when needed), then launches mpv.
 * Mimir builds the command and hands it a real PTY; it does not duplicate the
 * scraper.
 */

export interface MovieDependencyStatus {
  luffy: boolean;
  mpv: boolean;
  fzf: boolean;
}

export interface MoviePick {
  title: string;
  year: number;
  kind: "Film" | "Series";
  query: string;
  series: boolean;
}

export interface MovieCollection {
  id: string;
  label: string;
  picks: readonly MoviePick[];
}

export const MOVIE_COLLECTIONS: readonly MovieCollection[] = [
  {
    id: "modern",
    label: "Modern",
    picks: [
      { title: "Dune: Part Two", year: 2024, kind: "Film", query: "Dune Part Two", series: false },
      { title: "Oppenheimer", year: 2023, kind: "Film", query: "Oppenheimer", series: false },
      {
        title: "Everything Everywhere All at Once",
        year: 2022,
        kind: "Film",
        query: "Everything Everywhere All at Once",
        series: false,
      },
      { title: "The Batman", year: 2022, kind: "Film", query: "The Batman", series: false },
    ],
  },
  {
    id: "classics",
    label: "Classics",
    picks: [
      { title: "The Godfather", year: 1972, kind: "Film", query: "The Godfather", series: false },
      { title: "12 Angry Men", year: 1957, kind: "Film", query: "12 Angry Men", series: false },
      { title: "Casablanca", year: 1942, kind: "Film", query: "Casablanca", series: false },
      { title: "Seven Samurai", year: 1954, kind: "Film", query: "Seven Samurai", series: false },
    ],
  },
  {
    id: "television",
    label: "Television",
    picks: [
      { title: "Breaking Bad", year: 2008, kind: "Series", query: "Breaking Bad", series: true },
      { title: "The Bear", year: 2022, kind: "Series", query: "The Bear", series: true },
      { title: "The Office", year: 2005, kind: "Series", query: "The Office", series: true },
      { title: "Succession", year: 2018, kind: "Series", query: "Succession", series: true },
    ],
  },
];

export type LuffyPlan =
  | { ok: true; args: string[]; preview: string }
  | { ok: false; error: string };

export function moviesDependencies(): MovieDependencyStatus {
  return {
    luffy: commandExists("luffy"),
    mpv: commandExists("mpv"),
    fzf: commandExists("fzf"),
  };
}

function quoteArgument(value: string): string {
  if (/^[A-Za-z0-9_./:@+-]+$/.test(value)) return value;
  return `"${value.replaceAll('"', '\\"')}"`;
}

/**
 * Build the exact luffy invocation. Season/episode flags are only used for
 * series; luffy itself still decides the content type from the search result.
 */
export function planLuffyCommand(
  query: string,
  series: boolean,
  season: string,
  episodes: string,
): LuffyPlan {
  const trimmed = query.trim();
  if (trimmed.length === 0) return { ok: false, error: "Type a title or choose one below." };

  const args: string[] = [trimmed];

  if (series) {
    const seasonValue = season.trim();
    if (seasonValue.length > 0) {
      if (!/^\d+$/.test(seasonValue) || Number(seasonValue) < 1) {
        return { ok: false, error: "Season must be a positive number." };
      }
      args.push("--season", String(Number(seasonValue)));
    }

    const episodeValue = episodes.trim();
    if (episodeValue.length > 0) {
      const match = /^(\d+)(?:-(\d+))?$/.exec(episodeValue);
      if (!match || Number(match[1]) < 1 || (match[2] !== undefined && Number(match[2]) < 1)) {
        return { ok: false, error: "Episodes must be a number like 4 or a range like 3-6." };
      }
      if (match[2] !== undefined && Number(match[2]) < Number(match[1])) {
        return { ok: false, error: "The episode range ends before it starts." };
      }
      args.push("--episodes", episodeValue);
    }
  }

  return {
    ok: true,
    args,
    preview: ["luffy", ...args.map(quoteArgument)].join(" "),
  };
}

export function missingMovieTools(status: MovieDependencyStatus): string[] {
  const missing: string[] = [];
  if (!status.luffy) missing.push("luffy");
  if (!status.mpv) missing.push("mpv");
  if (!status.fzf) missing.push("fzf");
  return missing;
}
