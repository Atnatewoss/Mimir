import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Favicons for the browser's bookmarks.
 *
 * The site's own icon comes first: its home page is fetched once and the raster
 * <link rel="icon"> links in it are tried in order. Google's favicon service is
 * the fallback for the sites that publish only a .ico, put the icon on another
 * host, or declare nothing, because the terminal image loader decodes png,
 * jpeg, webp and gif and nothing else.
 *
 * Icons live under `$XDG_CACHE_HOME/mimir/favicons`, one file per host. A host
 * that failed is remembered for a few hours, so a dead site is not fetched
 * again on every render.
 */

export const USER_AGENT = "mimir-browser/1.0 (+https://mimir.atnatewos.dev)";
const FALLBACK_ROOT = "https://www.google.com/s2/favicons";
const FAILURE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_ICON_BYTES = 512_000;
const RASTER_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

export interface FaviconOptions {
  fetchImpl?: typeof fetch;
  directory?: string;
  now?: () => number;
  timeoutMs?: number;
  /** Ask Google's service when the site publishes no usable icon. */
  fallback?: boolean;
}

interface CachedIcon {
  file: string;
  at: number;
}

type IconIndex = Record<string, CachedIcon>;
type FailureIndex = Record<string, number>;

export function faviconDirectory(env: NodeJS.ProcessEnv = process.env): string {
  const base = env.XDG_CACHE_HOME?.trim() || join(homedir(), ".cache");
  return join(base, "mimir", "favicons");
}

/** Stable, filesystem-safe key so a host maps to exactly one cache entry. */
export function faviconKey(host: string): string {
  const normalized = host.trim().toLowerCase().replace(/^www\./, "");
  return new Bun.CryptoHasher("sha1").update(normalized).digest("hex").slice(0, 20);
}

function indexPath(directory: string): string {
  return join(directory, "index.json");
}

function failurePath(directory: string): string {
  return join(directory, "failed.json");
}

function readJson<T>(path: string): T | null {
  try {
    if (!existsSync(path)) return null;
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    return parsed as T;
  } catch {
    return null;
  }
}

function writeJson(directory: string, path: string, value: unknown): void {
  try {
    mkdirSync(directory, { recursive: true });
    const temporary = `${path}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, "utf8");
    renameSync(temporary, path);
  } catch {
    // A read-only cache directory must not break browsing.
  }
}

/** Cache-only lookup, used to paint icons on the first frame. */
export function cachedFavicon(host: string, directory = faviconDirectory()): string | null {
  const key = faviconKey(host);
  const entry = readJson<IconIndex>(indexPath(directory))?.[key];
  if (!entry?.file) return null;
  const path = join(directory, entry.file);
  if (existsSync(path)) return path;
  return null;
}

function rememberIcon(host: string, directory: string, file: string, at: number): string {
  const index = readJson<IconIndex>(indexPath(directory)) ?? {};
  index[faviconKey(host)] = { file, at };
  writeJson(directory, indexPath(directory), index);
  const failures = readJson<FailureIndex>(failurePath(directory)) ?? {};
  if (failures[faviconKey(host)] !== undefined) {
    delete failures[faviconKey(host)];
    writeJson(directory, failurePath(directory), failures);
  }
  return join(directory, file);
}

function rememberFailure(host: string, directory: string, at: number): void {
  const failures = readJson<FailureIndex>(failurePath(directory)) ?? {};
  failures[faviconKey(host)] = at;
  writeJson(directory, failurePath(directory), failures);
}

/** A host that just failed is skipped until the entry goes stale. */
export function failedRecently(host: string, directory = faviconDirectory(), now = Date.now()): boolean {
  const at = readJson<FailureIndex>(failurePath(directory))?.[faviconKey(host)];
  return typeof at === "number" && now - at < FAILURE_TTL_MS;
}

function attributes(tag: string): Record<string, string> {
  const found: Record<string, string> = {};
  const pattern = /([a-zA-Z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  for (const match of tag.matchAll(pattern)) {
    const name = match[1]?.toLowerCase();
    const value = match[2] ?? match[3] ?? match[4] ?? "";
    if (name) found[name] = value;
  }
  return found;
}

/**
 * The raster icon links of a page, best first. SVG and ICO are dropped because
 * the terminal image loader cannot decode them; the fallback service covers
 * those sites with a PNG.
 */
export function parseFaviconLinks(html: string, baseUrl: string): string[] {
  const scored: Array<{ url: string; score: number }> = [];
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const attrs = attributes(tag);
    const rel = (attrs.rel ?? "").toLowerCase();
    if (!rel.includes("icon") || rel.includes("mask-icon")) continue;
    const href = (attrs.href ?? "").trim();
    if (!href) continue;
    let url: string;
    try {
      const parsed = new URL(href, baseUrl);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") continue;
      url = parsed.toString();
    } catch {
      continue;
    }
    if (!/\.(png|jpe?g|webp|gif)(?:[?#]|$)/i.test(url)) continue;
    // A touch icon is drawn at 180px, so it survives being scaled to a cell.
    const score = (rel.includes("apple-touch-icon") ? 4 : 0) + (url.endsWith(".png") ? 2 : 1);
    scored.push({ url, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return [...new Set(scored.map((entry) => entry.url))];
}

async function fetchRaster(
  url: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<{ bytes: Uint8Array; extension: string } | null> {
  try {
    const response = await fetchImpl(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "User-Agent": USER_AGENT, Accept: "image/*" },
    });
    if (!response.ok) return null;
    const type = (response.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    const extension = RASTER_TYPES[type];
    if (!extension) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_ICON_BYTES) return null;
    return { bytes, extension };
  } catch {
    return null;
  }
}

/**
 * The icon link sits in the head, so only the start of the page is read. A
 * home page can be megabytes of markup, and none of the rest is needed.
 */
async function readStart(response: Response, limit: number): Promise<string> {
  const body = response.body;
  if (!body) return response.text();
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      text += decoder.decode(chunk.value, { stream: true });
      if (bytes >= limit) break;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return text;
}

async function fetchDeclaredIcon(
  host: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<{ bytes: Uint8Array; extension: string } | null> {
  for (const origin of [`https://${host}`, `http://${host}`]) {
    let html: string;
    try {
      const response = await fetchImpl(`${origin}/`, {
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
        headers: { "User-Agent": USER_AGENT, Accept: "text/html" },
      });
      if (!response.ok) continue;
      html = await readStart(response, 96_000);
    } catch {
      continue;
    }
    for (const url of parseFaviconLinks(html, `${origin}/`).slice(0, 3)) {
      const icon = await fetchRaster(url, fetchImpl, timeoutMs);
      if (icon) return icon;
    }
  }
  return null;
}

/**
 * The path of a cached icon for the host, downloading it when the cache is
 * empty. `null` means the site has no icon Mimir can draw; callers fall back to
 * a neutral marker rather than inventing a letter.
 */
export async function resolveFavicon(host: string, options: FaviconOptions = {}): Promise<string | null> {
  const directory = options.directory ?? faviconDirectory();
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? 4000;
  const fetchImpl = options.fetchImpl ?? fetch;
  const fallback = options.fallback ?? true;
  const cached = cachedFavicon(host, directory);
  if (cached) return cached;
  if (failedRecently(host, directory, now())) return null;

  const icon =
    (await fetchDeclaredIcon(host, fetchImpl, timeoutMs)) ??
    (fallback
      ? await fetchRaster(`${FALLBACK_ROOT}?domain=${encodeURIComponent(host)}&sz=64`, fetchImpl, timeoutMs)
      : null);

  if (!icon) {
    rememberFailure(host, directory, now());
    return null;
  }
  try {
    mkdirSync(directory, { recursive: true });
    const file = `${faviconKey(host)}.${icon.extension}`;
    const path = join(directory, file);
    const temporary = `${path}.tmp`;
    writeFileSync(temporary, icon.bytes);
    renameSync(temporary, path);
    return rememberIcon(host, directory, file, now());
  } catch {
    return null;
  }
}
