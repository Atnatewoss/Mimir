export type TargetKind = "empty" | "url" | "search";

function isUrl(value: string): boolean {
  return (
    /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ||
    value.startsWith("mailto:") ||
    value.startsWith("file:") ||
    /^[\w-]+(\.[\w-]+)+([/?#].*)?$/i.test(value)
  );
}

/** Tell the address bar whether this is an address or a search. */
export function targetKind(text: string): TargetKind {
  const value = text.trim();
  if (!value) return "empty";
  return isUrl(value) ? "url" : "search";
}

/** A bare word is a search; a host-looking word gets https; anything else is a URL. */
export function normalizeTarget(text: string): string {
  const value = text.trim();
  if (isUrl(value)) {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) || value.startsWith("mailto:") || value.startsWith("file:")) {
      return value;
    }
    return `https://${value}`;
  }
  return `https://duckduckgo.com/?q=${encodeURIComponent(value)}`;
}
