import { expect, test } from "bun:test";
import type { ImageRenderable } from "@opentui/core";
import { testRender } from "@opentui/react/test-utils";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BrowserView } from "../src/modules/browser/BrowserView";
import { DEFAULT_CONFIG } from "../src/core/config";

const html = `<!doctype html>
<html><head><title>form</title><style>
  html,body { margin:0; height:100%; font:16px sans-serif; }
  #go { position:absolute; left:20px; top:20px; width:180px; height:44px; }
  #name { position:absolute; left:20px; top:90px; width:220px; height:32px; }
  #out { position:absolute; left:20px; top:150px; }
  #next { position:fixed; left:20px; top:300px; }
  #next-button { position:fixed; left:20px; top:340px; width:140px; height:36px; }
  .tall { height:1800px; }
  body { background: white; }
</style></head><body>
  <button id="go">Press me</button>
  <input id="name" placeholder="name">
  <p id="out">idle</p>
  <a id="next" href="/next">Next page</a>
  <button id="next-button" onclick="location.href='/next'">Next button</button>
  <div class="tall"></div>
</body></html>`;

const nextHtml = `<!doctype html><html><head><title>next page</title></head>
<body style="margin:0;font:16px sans-serif">The next page.</body></html>`;

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname;
    return new Response(path === "/next" ? nextHtml : html, { headers: { "content-type": "text/html" } });
  },
});

function findImage(node: unknown): ImageRenderable | null {
  if (!node || typeof node !== "object") return null;
  const candidate = node as { constructor?: { name?: string }; getChildren?: () => unknown[] };
  if (candidate.constructor?.name?.includes("Image")) return node as ImageRenderable;
  for (const child of candidate.getChildren?.() ?? []) {
    const found = findImage(child);
    if (found) return found;
  }
  return null;
}

test("the new tab shows shortcuts, widens to the library and pins", async () => {
  const state = mkdtempSync(join(tmpdir(), "mimir-browser-newtab-"));
  const configHome = mkdtempSync(join(tmpdir(), "mimir-browser-config-"));
  const previousState = process.env.XDG_STATE_HOME;
  const previousConfig = process.env.XDG_CONFIG_HOME;
  process.env.XDG_STATE_HOME = state;
  process.env.XDG_CONFIG_HOME = configHome;
  const config = {
    ...DEFAULT_CONFIG,
    ui: { ...DEFAULT_CONFIG.ui, hintsDismissed: true },
    browser: { ...DEFAULT_CONFIG.browser, shortcuts: [] },
  };
  const setup = await testRender(
    <BrowserView
      active
      config={config}
      workspace={null as never}
      onNotice={() => {}}
      onHelp={() => {}}
      onOpenTerminal={() => {}}
    />,
    { width: 120, height: 34 },
  );
  const { mockInput, renderOnce, captureCharFrame } = setup;
  const waitFor = async (predicate: (frame: string) => boolean, tries = 120): Promise<string> => {
    let frame = "";
    for (let i = 0; i < tries; i += 1) {
      await renderOnce();
      frame = captureCharFrame();
      if (predicate(frame)) return frame;
      await Bun.sleep(50);
    }
    return frame;
  };

  try {
    const start = await waitFor((frame) => frame.includes("Mimir Browser") && frame.includes("Your bookmarks"));
    expect(start).toContain("Search the web, or type an address");
    expect(start).toContain("view all 22");
    // The sidebar is tabs only; the bookmark library lives on the new tab.
    expect(start).toContain("TABS");
    expect(start).not.toContain("BOOKMARKS");
    // The curated grid stops at twelve of the twenty-two bookmarks.
    expect(start).toContain("Your bookmarks 12");

    await mockInput.pressKey("a");
    const all = await waitFor((frame) => frame.includes("All bookmarks"));
    expect(all).toContain("All bookmarks 22");
    await mockInput.pressKey("a");
    await waitFor((frame) => frame.includes("Your bookmarks"));

    // Shift+P pins the selected shortcut by URL, not by copying the record.
    await mockInput.pressKey("p", { shift: true });
    const saved = JSON.parse(readFileSync(join(configHome, "mimir", "config.json"), "utf8"));
    expect(saved.browser.shortcuts).toEqual(["https://chatgpt.com"]);
    expect(saved.browser.bookmarks.length).toBe(DEFAULT_CONFIG.browser.bookmarks.length);
  } finally {
    await setup.dispose();
    if (previousState === undefined) delete process.env.XDG_STATE_HOME;
    else process.env.XDG_STATE_HOME = previousState;
    if (previousConfig === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = previousConfig;
  }
}, 30_000);

test("reads a page as text and follows each of its links", async () => {
  const state = mkdtempSync(join(tmpdir(), "mimir-browser-ui-"));
  const previousStateHome = process.env.XDG_STATE_HOME;
  process.env.XDG_STATE_HOME = state;
  const config = { ...DEFAULT_CONFIG, ui: { ...DEFAULT_CONFIG.ui, hintsDismissed: true } };
  const setup = await testRender(
    <BrowserView
      active
      config={config}
      workspace={null as never}
      onNotice={() => {}}
      onHelp={() => {}}
      onOpenTerminal={() => {}}
    />,
    { width: 120, height: 34 },
  );
  const { mockInput, renderOnce, captureCharFrame } = setup;
  const waitFor = async (predicate: (frame: string) => boolean, tries = 180): Promise<string> => {
    let frame = "";
    for (let i = 0; i < tries; i += 1) {
      await renderOnce();
      frame = captureCharFrame();
      if (predicate(frame)) return frame;
      await Bun.sleep(50);
    }
    return frame;
  };

  try {
    const chrome = await waitFor((frame) => frame.includes("TABS") && frame.includes("Your bookmarks"));
    expect(chrome).toMatch(/TABS \d+/);
    expect(chrome).not.toContain("BOOKMARKS");
    await mockInput.pressKey("u");
    await renderOnce();
    await Bun.sleep(100);
    await mockInput.typeText(`http://127.0.0.1:${server.port}/`);
    await mockInput.pressEnter();
    const reader = await waitFor(
      (frame) => frame.includes(`127.0.0.1:${server.port}`) && frame.includes("Press me"),
    );
    // The reader is one text column and nothing is painted as an image.
    expect(reader).toContain("Reader");
    expect(reader).toContain("tinybrowser · reader");
    expect(reader).not.toContain("Links ·");
    expect(findImage(setup.renderer.root)).toBeNull();

    await mockInput.pressKey("j");
    const target = await waitFor((frame) => frame.includes(`127.0.0.1:${server.port}/next`));
    expect(target).toContain("j k links");
    await mockInput.pressEnter();
    const navigated = await waitFor((frame) => frame.includes("The next page."));
    expect(navigated).toContain("The next page.");
  } finally {
    await setup.dispose();
    if (previousStateHome === undefined) delete process.env.XDG_STATE_HOME;
    else process.env.XDG_STATE_HOME = previousStateHome;
    server.stop(true);
  }
}, 45_000);
