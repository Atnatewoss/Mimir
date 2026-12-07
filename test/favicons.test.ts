import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  cachedFavicon,
  failedRecently,
  faviconKey,
  parseFaviconLinks,
  resolveFavicon,
} from "../src/services/browser/favicons";

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]);

function responding(body: BodyInit, type: string): Response {
  return new Response(body, { headers: { "content-type": type } });
}

describe("favicon links", () => {
  test("keeps raster icons, best first, and drops svg and ico", () => {
    const html = `
      <link rel="icon" href="/favicon.ico">
      <link rel="icon" type="image/svg+xml" href="/icon.svg">
      <link rel="icon" type="image/png" href="/small.png">
      <link rel="apple-touch-icon" href="/touch.png">
      <link rel="stylesheet" href="/site.css">
    `;
    expect(parseFaviconLinks(html, "https://example.com/")).toEqual([
      "https://example.com/touch.png",
      "https://example.com/small.png",
    ]);
  });

  test("resolves relative links and ignores other protocols", () => {
    const html = `<link rel="shortcut icon" href="assets/icon.png"><link rel="icon" href="data:image/png;base64,xx">`;
    expect(parseFaviconLinks(html, "https://example.com/docs/")).toEqual([
      "https://example.com/docs/assets/icon.png",
    ]);
  });
});

describe("favicon cache", () => {
  test("uses the declared icon once and reads the file on the next call", async () => {
    const directory = mkdtempSync(join(tmpdir(), "mimir-favicons-"));
    const calls: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url === "https://example.com/") {
        return responding('<link rel="icon" type="image/png" href="/logo.png">', "text/html");
      }
      return responding(png, "image/png");
    }) as unknown as typeof fetch;

    const first = await resolveFavicon("example.com", { directory, fetchImpl });
    expect(first).not.toBeNull();
    expect(existsSync(first!)).toBe(true);
    expect(cachedFavicon("example.com", directory)).toBe(first);

    const before = calls.length;
    const second = await resolveFavicon("example.com", { directory, fetchImpl });
    expect(second).toBe(first);
    expect(calls.length).toBe(before);
  });

  test("falls back to the icon service when the site declares nothing usable", async () => {
    const directory = mkdtempSync(join(tmpdir(), "mimir-favicons-"));
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("https://www.google.com/s2/favicons")) return responding(png, "image/png");
      return responding('<link rel="icon" href="/favicon.ico">', "text/html");
    }) as unknown as typeof fetch;

    const path = await resolveFavicon("noicon.example", { directory, fetchImpl });
    expect(path).not.toBeNull();
    expect(cachedFavicon("noicon.example", directory)).toBe(path);
  });

  test("does not ask the icon service when the fallback is disabled", async () => {
    const directory = mkdtempSync(join(tmpdir(), "mimir-favicons-"));
    const calls: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      return responding('<link rel="icon" href="/favicon.ico">', "text/html");
    }) as unknown as typeof fetch;

    const path = await resolveFavicon("noicon.example", { directory, fetchImpl, fallback: false });
    expect(path).toBeNull();
    expect(calls.some((url) => url.includes("google.com"))).toBe(false);
  });

  test("remembers a failure instead of asking again", async () => {
    const directory = mkdtempSync(join(tmpdir(), "mimir-favicons-"));
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return new Response("nope", { status: 404 });
    }) as unknown as typeof fetch;

    expect(await resolveFavicon("dead.example", { directory, fetchImpl })).toBeNull();
    expect(failedRecently("dead.example", directory)).toBe(true);
    const afterFirst = calls;
    expect(await resolveFavicon("dead.example", { directory, fetchImpl })).toBeNull();
    expect(calls).toBe(afterFirst);
  });

  test("keys a host to one stable file", () => {
    expect(faviconKey("www.GitHub.com")).toBe(faviconKey("github.com"));
    expect(faviconKey("github.com")).toHaveLength(20);
  });
});
