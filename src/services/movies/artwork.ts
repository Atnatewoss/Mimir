import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { oneLine, stripControl } from "../../core/text";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Poster art and a short synopsis for a title.
 *
 * Mimir does not ship a catalogue, and luffy only resolves streams. Wikipedia's
 * summary endpoint is keyless and returns a lead image plus an intro extract,
 * so it is the one source used here. Everything is cached under
 * `$XDG_CACHE_HOME/mimir/cinema` and every failure is silent: the grid falls
 * back to a drawn tile and the detail panel simply omits missing fields.
 */

export interface MovieArtworkRequest {
  title: string;
  kind: "Film" | "Series";
}

export interface MovieArtwork {
  /** Absolute path to a cached image, or null when the title has no art. */
  poster: string | null;
  synopsis: string | null;
  /** Wikipedia page the fields came from, shown nowhere but kept for provenance. */
  source: string | null;
}

export const EMPTY_ARTWORK: MovieArtwork = { poster: null, synopsis: null, source: null };

const USER_AGENT = "mimir-cinema/1.0 (+https://mimir.atnatewos.dev)";
const SUMMARY_ROOT = "https://en.wikipedia.org/api/rest_v1/page/summary/";
const IMAGE_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

export function cinemaCacheDirectory(env: NodeJS.ProcessEnv = process.env): string {
  const base = env.XDG_CACHE_HOME?.trim() || join(homedir(), ".cache");
  return join(base, "mimir", "cinema");
}

/** Stable, filesystem-safe key. Case and spacing changes reuse the same entry. */
export function artworkKey(request: MovieArtworkRequest): string {
  const normalized = `${request.kind}:${request.title.trim().toLowerCase().replace(/\s+/g, " ")}`;
  return new Bun.CryptoHasher("sha1").update(normalized).digest("hex").slice(0, 20);
}

/**
 * A bare title often lands on a disambiguation page. Asking for the qualified
 * article first keeps "The Bear" and "Dune" attached to the right work.
 */
export function wikipediaCandidates(request: MovieArtworkRequest): string[] {
  const title = request.title.trim().replace(/\s+/g, " ");
  if (!title) return [];
  const qualifier = request.kind === "Series" ? "TV series" : "film";
  const qualified = `${title} (${qualifier})`;
  return title.toLowerCase().includes(`(${qualifier.toLowerCase()})`) ? [title] : [qualified, title];
}

export function summaryUrl(candidate: string): string {
  return `${SUMMARY_ROOT}${encodeURIComponent(candidate.replaceAll(" ", "_"))}`;
}

export interface SummaryFields {
  posterUrl: string | null;
  synopsis: string | null;
  source: string | null;
}

/** Validate the parts of the summary response Mimir relies on. */
export function parseSummary(value: unknown): SummaryFields | null {
  if (typeof value !== "object" || value === null) return null;
  const entry = value as Record<string, unknown>;
  if (entry.type === "disambiguation") return null;

  const synopsis =
    typeof entry.extract === "string" && entry.extract.trim().length > 0
      ? stripControl(entry.extract).trim()
      : null;

  const thumbnail = entry.thumbnail;
  const original = entry.originalimage;
  const candidate = [thumbnail, original].find(
    (image): image is { source: string } =>
      typeof image === "object" &&
      image !== null &&
      typeof (image as Record<string, unknown>).source === "string" &&
      /^https:\/\//.test((image as Record<string, unknown>).source as string),
  );

  const title = typeof entry.title === "string" ? oneLine(entry.title, 200) : null;
  if (!synopsis && !candidate) return null;
  return { posterUrl: candidate?.source ?? null, synopsis, source: title };
}

interface CachedArtwork {
  posterFile: string | null;
  synopsis: string | null;
  source: string | null;
}

function cachePath(directory: string, key: string): string {
  return join(directory, `${key}.json`);
}

function readCache(directory: string, key: string): CachedArtwork | null {
  try {
    const path = cachePath(directory, key);
    if (!existsSync(path)) return null;
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (typeof parsed !== "object" || parsed === null) return null;
    const entry = parsed as Record<string, unknown>;
    const posterFile = typeof entry.posterFile === "string" ? entry.posterFile : null;
    return {
      posterFile,
      synopsis: typeof entry.synopsis === "string" ? entry.synopsis : null,
      source: typeof entry.source === "string" ? entry.source : null,
    };
  } catch {
    return null;
  }
}

function toArtwork(directory: string, cached: CachedArtwork | null): MovieArtwork | null {
  if (!cached) return null;
  const poster = cached.posterFile ? join(directory, cached.posterFile) : null;
  return {
    poster: poster && existsSync(poster) ? poster : null,
    synopsis: cached.synopsis,
    source: cached.source,
  };
}

function writeCache(directory: string, key: string, value: CachedArtwork): void {
  try {
    mkdirSync(directory, { recursive: true });
    const path = cachePath(directory, key);
    const temporary = `${path}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, "utf8");
    renameSync(temporary, path);
  } catch {
    // A read-only cache directory must not break browsing.
  }
}

/** Cache-only lookup, used to paint posters on the first frame. */
export function movieArtworkFromCache(
  request: MovieArtworkRequest,
  directory = cinemaCacheDirectory(),
): MovieArtwork | null {
  return toArtwork(directory, readCache(directory, artworkKey(request)));
}

async function downloadPoster(
  url: string,
  directory: string,
  key: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  try {
    const response = await fetchImpl(url, { signal, headers: { "User-Agent": USER_AGENT } });
    if (!response.ok) return null;
    const type = (response.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    const extension = IMAGE_EXTENSIONS[type];
    if (!extension) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > 4_000_000) return null;
    mkdirSync(directory, { recursive: true });
    const file = `${key}.${extension}`;
    const path = join(directory, file);
    const temporary = `${path}.tmp`;
    writeFileSync(temporary, bytes);
    renameSync(temporary, path);
    return file;
  } catch {
    return null;
  }
}

/**
 * Resolve art and synopsis for a title. A definitive "no article" answer is
 * cached so an offline library does not retry on every render; transport
 * failures are not cached, so art appears when the network returns.
 */
export async function loadMovieArtwork(
  request: MovieArtworkRequest,
  options: { directory?: string; signal?: AbortSignal; fetchImpl?: typeof fetch } = {},
): Promise<MovieArtwork> {
  const directory = options.directory ?? cinemaCacheDirectory();
  const key = artworkKey(request);
  const cached = toArtwork(directory, readCache(directory, key));
  if (cached) return cached;

  const request_ = options.fetchImpl ?? fetch;
  let reachable = false;

  for (const candidate of wikipediaCandidates(request)) {
    try {
      const response = await request_(summaryUrl(candidate), {
        signal: options.signal,
        headers: { Accept: "application/json", "User-Agent": USER_AGENT },
      });
      if (response.status === 404) {
        reachable = true;
        continue;
      }
      if (!response.ok) continue;
      reachable = true;
      const fields = parseSummary(await response.json());
      if (!fields) continue;

      const posterFile = fields.posterUrl
        ? await downloadPoster(fields.posterUrl, directory, key, options.signal, request_)
        : null;
      writeCache(directory, key, { posterFile, synopsis: fields.synopsis, source: fields.source });
      return toArtwork(directory, { posterFile, synopsis: fields.synopsis, source: fields.source }) ?? EMPTY_ARTWORK;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return EMPTY_ARTWORK;
    }
  }

  if (reachable) writeCache(directory, key, { posterFile: null, synopsis: null, source: null });
  return EMPTY_ARTWORK;
}
