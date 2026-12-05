/** A bare word is a search; a host-looking word gets https; anything else is a URL. */
export function normalizeTarget(text: string): string {
  const value = text.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) || value.startsWith("mailto:") || value.startsWith("file:")) {
    return value;
  }
  if (/^[\w-]+(\.[\w-]+)+([/?#].*)?$/i.test(value)) return `https://${value}`;
  return `https://duckduckgo.com/?q=${encodeURIComponent(value)}`;
}
