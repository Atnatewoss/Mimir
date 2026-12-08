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
  <script>
    document.getElementById("go").onclick = () => document.title = "clicked";
    document.getElementById("name").oninput = (event) => document.title = "typed:" + event.target.value;
    addEventListener("scroll", () => { document.title = "scroll:" + Math.round(scrollY); });
    let tick = 0;
    setInterval(() => {
      tick++;
      document.body.style.background = tick % 2 ? "#eef" : "#fee";
    }, 200);
  </script>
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

test("interactive viewport clicks, types, scrolls and refreshes", async () => {
  const state = mkdtempSync(join(tmpdir(), "mimir-browser-ui-"));
  const previousStateHome = process.env.XDG_STATE_HOME;
  process.env.XDG_STATE_HOME = state;
  const config = { ...DEFAULT_CONFIG, ui: { ...DEFAULT_CONFIG.ui, hintsDismissed: true } };
  const notices: string[] = [];
  const setup = await testRender(
    <BrowserView
      active
      config={config}
      workspace={null as never}
      onNotice={(message) => notices.push(message)}
      onHelp={() => {}}
      onOpenTerminal={() => {}}
    />,
    { width: 120, height: 34 },
  );
  const { mockInput, mockMouse, renderOnce, captureCharFrame } = setup;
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
  const waitForImage = async (): Promise<ImageRenderable | null> => {
    for (let i = 0; i < 180; i += 1) {
      await renderOnce();
      const image = findImage(setup.renderer.root);
      if (image?.image) return image;
      await Bun.sleep(50);
    }
    return findImage(setup.renderer.root);
  };
  const pageCell = (image: ImageRenderable, x: number, y: number) => {
    const viewport = { width: image.image?.width ?? 1280, height: image.image?.height ?? 760 };
    const fitted = image.getFittedSize(image.width, image.height);
    const offsetX = Math.floor((image.width - fitted.width) / 2);
    const offsetY = Math.floor((image.height - fitted.height) / 2);
    return {
      x: image.screenX + offsetX + Math.floor((x / viewport.width) * fitted.width),
      y: image.screenY + offsetY + Math.floor((y / viewport.height) * fitted.height),
    };
  };

  try {
    const chrome = await waitFor((frame) => frame.includes("TABS") && frame.includes("Your bookmarks"));
    // The vertical rail is tabs only; there is no bookmark rail any more.
    expect(chrome).toMatch(/TABS \d+/);
    expect(chrome).not.toContain("BOOKMARKS");
    await mockInput.pressKey("u");
    await renderOnce();
    await Bun.sleep(100);
    await mockInput.typeText(`http://127.0.0.1:${server.port}/`);
    await mockInput.pressEnter();
    const reader = await waitFor((frame) => frame.includes(`127.0.0.1:${server.port}`) && frame.includes("form"));
    // The reader is one text column; it does not repeat the page's links in a
    // second list, and the status line stays on the engine mode until the
    // reader starts stepping through links.
    expect(reader).toContain("Reader");
    expect(reader).not.toContain("Links ·");
    expect(reader).toContain("tinybrowser · reader");
    await mockInput.pressKey("j");
    const target = await waitFor((frame) => frame.includes(`127.0.0.1:${server.port}/next`));
    expect(target).toContain("j k links");
    // Reader is the default. Opt this site into the raster viewport.
    await mockInput.pressKey("v");
    const image = await waitForImage();
    expect(image).not.toBeNull();
    // The first capture sets the viewport to the image's aspect; let that
    // recapture settle before mapping clicks through it.
    await Bun.sleep(800);
    await renderOnce();

    const button = pageCell(findImage(setup.renderer.root) ?? image!, 60, 40);
    await mockMouse.click(button.x, button.y);
    const clicked = await waitFor((frame) => frame.includes("clicked"));
    expect(clicked).toContain("clicked");
    await Bun.sleep(250);
    await renderOnce();

    const inputImage = findImage(setup.renderer.root) ?? image!;
    const input = pageCell(inputImage, 60, 105);
    await mockMouse.click(input.x, input.y);
    await mockInput.typeText("Ada");
    const typed = await waitFor((frame) => frame.includes("typed:Ada"));
    expect(typed).toContain("typed:Ada");

    await mockMouse.scroll(input.x, input.y, "down");
    const scrolled = await waitFor((frame) => frame.includes("scroll:"));
    expect(scrolled).toContain("scroll:");

    await Bun.sleep(250);
    await renderOnce();
    // No idle polling: Shift+V is the explicit redraw, and it must be accepted.
    await mockInput.pressKey("v", { shift: true });
    for (let i = 0; i < 20 && !notices.includes("Refreshing viewport"); i += 1) {
      await Bun.sleep(50);
      await renderOnce();
    }
    expect(notices).toContain("Refreshing viewport");

    const next = pageCell(image!, 60, 355);
    await mockMouse.click(next.x, next.y);
    const navigated = await waitFor((frame) => frame.includes("next page"));
    expect(navigated).toContain("next page");
  } finally {
    await setup.dispose();
    if (previousStateHome === undefined) delete process.env.XDG_STATE_HOME;
    else process.env.XDG_STATE_HOME = previousStateHome;
    server.stop(true);
  }
}, 45_000);
