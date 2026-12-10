export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
  host: string;
}

const SEARCH_ENDPOINT = "https://html.duckduckgo.com/html/?q=";
const RESULT_LIMIT = 10;

function decodeEntities(value: string): string {
  const named: Record<string, string> = {
    amp: "&",
    quot: '"',
    apos: "'",
    lt: "<",
    gt: ">",
    nbsp: " ",
  };
  return value
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, key: string) => {
      if (key[0] === "#") {
        const hex = key[1]?.toLowerCase() === "x";
        const code = Number.parseInt(key.slice(hex ? 2 : 1), hex ? 16 : 10);
        return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
      }
      return named[key.toLowerCase()] ?? entity;
    });
}

function cleanHtml(value: string): string {
  return decodeEntities(value.replace(/<[^>]*>/g, " "))
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function attribute(tag: string, name: string): string | null {
  const match = new RegExp(`\\b${name}\\s*=\\s*(["'])(.*?)\\1`, "i").exec(tag);
  return match?.[2] ? decodeEntities(match[2]) : null;
}

function resultUrl(raw: string): URL | null {
  try {
    let url = new URL(raw, "https://duckduckgo.com");
    const redirect = url.searchParams.get("uddg");
    if (redirect) url = new URL(redirect);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url;
  } catch {
    return null;
  }
}

function parseResults(html: string): WebSearchResult[] {
  const anchors = [...html.matchAll(/<a\b(?=[^>]*\bclass=["'][^"']*\bresult__a\b[^"']*["'])[^>]*>[\s\S]*?<\/a>/gi)];
  const results: WebSearchResult[] = [];
  const seen = new Set<string>();

  for (let index = 0; index < anchors.length && results.length < RESULT_LIMIT; index += 1) {
    const match = anchors[index];
    if (!match || match.index === undefined) continue;
    const tagEnd = match[0].indexOf(">");
    const openTag = match[0].slice(0, tagEnd + 1);
    const href = attribute(openTag, "href");
    const url = href ? resultUrl(href) : null;
    if (!url || seen.has(url.href)) continue;
    const title = cleanHtml(match[0].slice(tagEnd + 1).replace(/<\/a>\s*$/i, ""));
    if (!title) continue;

    const nextIndex = anchors[index + 1]?.index ?? html.length;
    const region = html.slice(match.index + match[0].length, nextIndex);
    const snippetMatch = /<(?:a|div|span)\b(?=[^>]*\bclass=["'][^"']*\bresult__snippet\b[^"']*["'])[^>]*>([\s\S]*?)<\/(?:a|div|span)>/i.exec(region);
    const snippet = snippetMatch ? cleanHtml(snippetMatch[1] ?? "") : "";

    seen.add(url.href);
    results.push({ title, url: url.href, snippet, host: url.hostname.replace(/^www\./, "") });
  }
  return results;
}

export async function searchWeb(query: string, signal?: AbortSignal): Promise<WebSearchResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const response = await fetch(`${SEARCH_ENDPOINT}${encodeURIComponent(trimmed)}`, {
    signal,
    headers: { accept: "text/html", "user-agent": "Mimir terminal workspace" },
  });
  if (!response.ok) throw new Error(`Search provider returned HTTP ${response.status}`);
  const html = await response.text();
  const results = parseResults(html);
  if (results.length === 0) throw new Error("The search provider returned no readable results. Open the search in your browser instead.");
  return results;
}
