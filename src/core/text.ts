/**
 * Terminal-safe text from untrusted sources.
 *
 * A web page controls its title, link labels and body, and a feed controls the
 * synopsis drawn beside a film. Terminal escape sequences in those strings
 * would be interpreted by the terminal that draws Mimir, so they are removed
 * before the value reaches a renderable.
 */
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g;

/** Remove control characters, keeping newlines and tabs for body text. */
export function stripControl(text: string): string {
  return text.replace(CONTROL, "");
}

/** One line, no control characters, bounded for a title, label or status row. */
export function oneLine(text: string, max = 200): string {
  return stripControl(text).replace(/\s+/g, " ").trim().slice(0, max);
}
