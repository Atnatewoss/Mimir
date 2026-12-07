import { expect, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONFIG } from "../src/core/config";
import { MoviesView } from "../src/modules/movies/MoviesView";
import { moviesDependencies } from "../src/services/movies/luffy";

/**
 * The shelf renders without artwork and without luffy: the network is stubbed
 * to 404 so this exercises the fallback tiles and the readiness states rather
 * than a real search.
 */
async function renderCinema(width: number, height: number) {
  const setup = await testRender(
    <MoviesView
      active
      config={{ ...DEFAULT_CONFIG, ui: { ...DEFAULT_CONFIG.ui, hintsDismissed: true } }}
      workspace={null as never}
      onNotice={() => {}}
      onHelp={() => {}}
      onOpenTerminal={() => {}}
    />,
    { width, height },
  );
  const { renderOnce, captureCharFrame } = setup;
  const waitFor = async (predicate: (frame: string) => boolean, tries = 80): Promise<string> => {
    let frame = "";
    for (let i = 0; i < tries; i += 1) {
      await renderOnce();
      frame = captureCharFrame();
      if (predicate(frame)) return frame;
      await Bun.sleep(25);
    }
    return frame;
  };
  return { setup, renderOnce, waitFor };
}

test("shows the cinema shelf, poster fallbacks and the stream action", async () => {
  const cache = mkdtempSync(join(tmpdir(), "mimir-cinema-ui-"));
  const previousCache = process.env.XDG_CACHE_HOME;
  const originalFetch = globalThis.fetch;
  process.env.XDG_CACHE_HOME = cache;
  globalThis.fetch = (async () => new Response("missing", { status: 404 })) as unknown as typeof fetch;
  // The action reads as ready or missing depending on the machine; assert
  // whichever state the view reports instead of depending on installed tools.
  const dependencies = moviesDependencies();
  const action = dependencies.luffy && dependencies.mpv && dependencies.fzf ? "Find stream" : "Tools missing";

  const { setup, renderOnce, waitFor } = await renderCinema(120, 38);
  try {
    const frame = await waitFor(
      (text) => text.includes("MIMIR CINEMA") && text.includes(action) && text.includes("DP"),
    );
    expect(frame).toContain("MIMIR CINEMA");
    expect(frame).toContain("stream night");
    expect(frame).toContain("Modern");
    expect(frame).toContain("Classics");
    expect(frame).toContain("Television");
    expect(frame).toContain("Dune: Part Two");
    expect(frame).toContain("2024 · Film");
    expect(frame).toContain("DP");
    expect(frame).toContain(action);
    expect(frame).toContain("fzf");

    // The shelf owns the keyboard, so moving right updates the detail panel.
    expect(frame).not.toContain("type search");
    await setup.mockInput.pressKey("l");
    const moved = await waitFor((text) => text.includes("Oppenheimer"));
    expect(moved).toContain("Oppenheimer");
    expect(moved).toContain("2023 · Film");

    // TV episode options stay available for a series pick.
    await setup.mockInput.pressKey("s");
    const series = await waitFor((text) => text.includes("Season"));
    expect(series).toContain("TV episode options");
    expect(series).toContain("Episodes");
  } finally {
    await setup.dispose();
    globalThis.fetch = originalFetch;
    if (previousCache === undefined) delete process.env.XDG_CACHE_HOME;
    else process.env.XDG_CACHE_HOME = previousCache;
  }
}, 30_000);

test("falls back to a single column with a compact summary on a narrow terminal", async () => {
  const cache = mkdtempSync(join(tmpdir(), "mimir-cinema-narrow-"));
  const previousCache = process.env.XDG_CACHE_HOME;
  const originalFetch = globalThis.fetch;
  process.env.XDG_CACHE_HOME = cache;
  globalThis.fetch = (async () => new Response("missing", { status: 404 })) as unknown as typeof fetch;

  const { setup, waitFor } = await renderCinema(76, 30);
  try {
    const frame = await waitFor((text) => text.includes("MIMIR CINEMA") && text.includes("Dune"));
    expect(frame).toContain("MIMIR CINEMA");
    expect(frame).toContain("Dune");
    expect(frame).not.toContain("artwork unavailable");
  } finally {
    await setup.dispose();
    globalThis.fetch = originalFetch;
    if (previousCache === undefined) delete process.env.XDG_CACHE_HOME;
    else process.env.XDG_CACHE_HOME = previousCache;
  }
}, 30_000);
