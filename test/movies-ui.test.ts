import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  artworkKey,
  loadMovieArtwork,
  parseSummary,
  wikipediaCandidates,
} from "../src/services/movies/artwork";
import { moveSelection, pickMeta, posterGrid, posterInitials, truncate } from "../src/modules/movies/movies-ui";

function temporaryDirectory(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

describe("cinema layout helpers", () => {
  test("clips labels to whole cells", () => {
    expect(truncate("Dune: Part Two", 8)).toBe("Dune: P…");
    expect(truncate("Short", 8)).toBe("Short");
    expect(truncate("Short", 0)).toBe("");
    expect(truncate("Long title", 1)).toBe("…");
  });

  test("builds a poster mark without articles or ranking digits", () => {
    expect(posterInitials("Dune: Part Two")).toBe("DP");
    expect(posterInitials("The Batman")).toBe("B");
    expect(posterInitials("A Quiet Place")).toBe("QP");
    expect(posterInitials("12 Angry Men")).toBe("◇1A");
    expect(posterInitials("   ")).toBe("◇");
  });

  test("omits a missing year from the credit line", () => {
    expect(pickMeta({ year: 2024, kind: "Film" })).toBe("2024 · Film");
    expect(pickMeta({ year: null, kind: "Series" })).toBe("Series");
  });

  test("steps the grid from four columns down to one", () => {
    expect(posterGrid(120).columns).toBe(4);
    expect(posterGrid(60).columns).toBe(3);
    expect(posterGrid(40).columns).toBe(2);
    expect(posterGrid(24).columns).toBe(1);
    expect(posterGrid(120, 10).posterHeight).toBe(6);
    expect(posterGrid(120, 18).posterHeight).toBeGreaterThan(6);

    const wide = posterGrid(120);
    const narrow = posterGrid(24);
    expect(wide.cardWidth).toBeGreaterThan(narrow.cardWidth);
    expect(wide.cardHeight).toBe(wide.posterHeight + 4);
    expect(narrow.posterHeight).toBeGreaterThanOrEqual(6);
    expect(wide.posterHeight).toBeLessThanOrEqual(13);
  });

  test("keeps grid navigation inside the collection", () => {
    const items = 7;
    const columns = 4;
    expect(moveSelection(0, "right", items, columns)).toBe(1);
    expect(moveSelection(0, "left", items, columns)).toBe(0);
    expect(moveSelection(0, "down", items, columns)).toBe(4);
    expect(moveSelection(4, "down", items, columns)).toBe(6);
    expect(moveSelection(6, "up", items, columns)).toBe(2);
    expect(moveSelection(9, "right", items, columns)).toBe(6);
    expect(moveSelection(3, "down", 0, columns)).toBe(0);
  });
});

describe("cinema artwork", () => {
  test("caches each title on a stable key", () => {
    const first = artworkKey({ title: "Dune: Part Two", kind: "Film" });
    expect(first).toBe(artworkKey({ title: "  dune:   part two ", kind: "Film" }));
    expect(first).not.toBe(artworkKey({ title: "Dune: Part Two", kind: "Series" }));
  });

  test("asks for the qualified article before the bare title", () => {
    expect(wikipediaCandidates({ title: "Dune", kind: "Film" })).toEqual(["Dune (film)", "Dune"]);
    expect(wikipediaCandidates({ title: "The Bear", kind: "Series" })).toEqual([
      "The Bear (TV series)",
      "The Bear",
    ]);
    expect(wikipediaCandidates({ title: "Dune (film)", kind: "Film" })).toEqual(["Dune (film)"]);
    expect(wikipediaCandidates({ title: "  ", kind: "Film" })).toEqual([]);
  });

  test("accepts a summary only when it has text or a secure image", () => {
    expect(
      parseSummary({
        title: "Dune: Part Two",
        extract: "Paul Atreides unites with the Fremen.",
        thumbnail: { source: "https://upload.wikimedia.org/poster.jpg" },
      }),
    ).toEqual({
      posterUrl: "https://upload.wikimedia.org/poster.jpg",
      synopsis: "Paul Atreides unites with the Fremen.",
      source: "Dune: Part Two",
    });

    expect(parseSummary({ type: "disambiguation", extract: "Several works" })).toBeNull();
    expect(parseSummary({ extract: "   " })).toBeNull();
    expect(parseSummary("not an object")).toBeNull();
    expect(parseSummary({ extract: "text", thumbnail: { source: "http://insecure/p.jpg" } })).toEqual({
      posterUrl: null,
      synopsis: "text",
      source: null,
    });
  });

  test("stores art once and reuses the cache", async () => {
    const directory = temporaryDirectory("mimir-cinema-");
    let requests = 0;
    const fake = (async (input: string | URL | Request) => {
      requests += 1;
      const url = String(input);
      if (url.includes("(film)")) {
        return new Response(
          JSON.stringify({
            title: "Dune (film)",
            extract: "Paul Atreides unites with the Fremen.",
            thumbnail: { source: "https://upload.wikimedia.org/poster.jpg" },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("poster.jpg")) {
        return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), {
          status: 200,
          headers: { "content-type": "image/jpeg" },
        });
      }
      return new Response("missing", { status: 404 });
    }) as unknown as typeof fetch;

    const first = await loadMovieArtwork(
      { title: "Dune", kind: "Film" },
      { directory, fetchImpl: fake },
    );
    expect(first.synopsis).toBe("Paul Atreides unites with the Fremen.");
    expect(first.poster).not.toBeNull();
    expect(existsSync(first.poster!)).toBe(true);
    expect(requests).toBe(2);
    expect(readdirSync(directory).some((name) => name.endsWith(".json"))).toBe(true);

    requests = 0;
    const second = await loadMovieArtwork(
      { title: "Dune", kind: "Film" },
      { directory, fetchImpl: fake },
    );
    expect(second).toEqual(first);
    expect(requests).toBe(0);
  });

  test("caches a definitive miss but retries after a transport failure", async () => {
    const directory = temporaryDirectory("mimir-cinema-miss-");
    const missing = (async () => new Response("missing", { status: 404 })) as unknown as typeof fetch;
    expect(await loadMovieArtwork({ title: "Nope", kind: "Film" }, { directory, fetchImpl: missing })).toEqual({
      poster: null,
      synopsis: null,
      source: null,
    });
    const cachedFiles = readdirSync(directory).filter((name) => name.endsWith(".json"));
    expect(cachedFiles).toHaveLength(1);
    expect(readFileSync(join(directory, cachedFiles[0]!), "utf8")).toContain('"posterFile": null');

    const offlineDirectory = temporaryDirectory("mimir-cinema-offline-");
    const offline = (async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    expect(await loadMovieArtwork({ title: "Nope", kind: "Film" }, { directory: offlineDirectory, fetchImpl: offline })).toEqual({
      poster: null,
      synopsis: null,
      source: null,
    });
    expect(existsSync(offlineDirectory) ? readdirSync(offlineDirectory).length : 0).toBe(0);
  });

  test("skips non-image responses instead of caching them as artwork", async () => {
    const directory = temporaryDirectory("mimir-cinema-html-");
    const fake = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("(film)")) {
        return new Response(
          JSON.stringify({ extract: "Some text", thumbnail: { source: "https://upload.wikimedia.org/page" } }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } });
    }) as unknown as typeof fetch;
    const result = await loadMovieArtwork({ title: "Some Film", kind: "Film" }, { directory, fetchImpl: fake });
    expect(result.poster).toBeNull();
    expect(result.synopsis).toBe("Some text");
  });
});
