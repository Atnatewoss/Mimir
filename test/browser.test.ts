import { describe, expect, test } from "bun:test";
import { BrowserWorkspace } from "../src/modules/browser/browser-workspace";
import type {
  BrowserBackend,
  BrowserPage,
  BrowserPageHandle,
  StorageState,
  TabState,
} from "../src/services/browser/backend";
import { clearBrowserState, loadBrowserState, saveBrowserState, type SavedBrowserState } from "../src/services/browser/state-store";
import { existsSync, mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function tabState(url: string): TabState {
  return {
    url,
    history: [{ tag: "remote", val: url }],
    historyIndex: 0,
    sessionStorage: [],
  };
}

function pageFor(url: string): BrowserPage {
  return {
    url,
    title: `Page ${url}`,
    text: `Readable text for ${url}`,
    links: [{ index: 0, text: "Next", url: `${url.replace(/\/$/, "")}/next` }],
    canGoBack: false,
    canGoForward: false,
    httpStatus: 200,
    accessibility: { nodes: 12, truncated: false },
    textTruncated: false,
    navigation: { ok: true, reason: "load" },
  };
}

const EMPTY_STORAGE: StorageState = { cookies: [], origins: [] };

class FakePage implements BrowserPageHandle {
  state = tabState("about:blank");
  restored = 0;
  disposed = false;
  viewport: { width: number; height: number } | null = null;
  clickAt: { x: number; y: number; button: number } | null = null;
  wheelAt: { x: number; y: number; deltaX: number; deltaY: number } | null = null;
  keySent = "";
  textSent = "";
  hold = false;
  trap = false;
  constructor(readonly backend: FakeBackend) {}

  async goto(url: string, signal?: AbortSignal): Promise<BrowserPage> {
    // The guest poisoned the WebAssembly instance: every call fails from here.
    if (this.trap) throw new Error("wasm trap: cannot enter component instance");
    if (this.hold) {
      return new Promise((_, reject) => {
        const abort = () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
        if (signal?.aborted) abort();
        else signal?.addEventListener("abort", abort, { once: true });
      });
    }
    this.state = tabState(url);
    return pageFor(url);
  }

  async restore(state: TabState): Promise<BrowserPage> {
    this.restored += 1;
    this.state = state;
    return pageFor(state.url);
  }

  async back(): Promise<BrowserPage> {
    return pageFor(this.state.url);
  }

  async forward(): Promise<BrowserPage> {
    return pageFor(this.state.url);
  }

  async reload(): Promise<BrowserPage> {
    return pageFor(this.state.url);
  }

  importState(state: TabState): void {
    this.state = state;
  }

  exportState(): TabState {
    return this.state;
  }

  setViewport(viewport: { width: number; height: number }): void {
    this.viewport = viewport;
  }

  click(x: number, y: number, options: { button?: number } = {}): void {
    this.clickAt = { x, y, button: options.button ?? 0 };
  }

  move(_x: number, _y: number): void {}

  wheel(x: number, y: number, deltaX: number, deltaY: number): void {
    this.wheelAt = { x, y, deltaX, deltaY };
  }

  key(input: { key: string }): void {
    this.keySent += input.key;
  }

  typeText(text: string): void {
    this.textSent += text;
  }

  async settle(): Promise<BrowserPage> {
    return pageFor(this.state.url);
  }

  async screenshot(): Promise<Uint8Array> {
    return new Uint8Array([137, 80, 78, 71]);
  }

  dispose(): void {
    this.disposed = true;
  }
}

class FakeBackend implements BrowserBackend {
  readonly pages: FakePage[] = [];
  storage = EMPTY_STORAGE;
  disposed = false;

  createPage(): BrowserPageHandle {
    const page = new FakePage(this);
    this.pages.push(page);
    return page;
  }

  exportStorage(): StorageState {
    return this.storage;
  }

  dispose(): void {
    this.disposed = true;
  }
}

describe("browser workspace", () => {
  test("keeps independent page sessions while tabs are hidden", async () => {
    const backend = new FakeBackend();
    const snapshots: SavedBrowserState[] = [];
    const browser = new BrowserWorkspace({
      createBackend: async () => backend,
      loadState: () => null,
      saveState: (state) => {
        snapshots.push(state);
      },
    });

    try {
      await browser.ensureStarted();
      expect(browser.getSnapshot().tabs).toHaveLength(1);
      // Reader is the default; a new site only pays for raster frames after
      // the user opts in.
      expect(browser.getSnapshot().visual).toBe(false);

      expect(await browser.navigate("example.com")).toBe(true);
      const first = browser.getSnapshot().tabs[0]!;
      expect(first.title).toBe("Page https://example.com");
      expect(first.accessibilityNodes).toBe(12);
      expect(browser.getSnapshot().visual).toBe(false);

      expect(browser.toggleVisual()).toBe(true);
      expect(browser.getSnapshot().visual).toBe(true);

      expect(await browser.newTab()).toBe(true);
      expect(await browser.navigate("https://news.example/")).toBe(true);
      const second = browser.getSnapshot().tabs.find((tab) => tab.active)!;
      expect(second.title).toBe("Page https://news.example/");
      // Opting in is per host, so the new site stays in reader view.
      expect(browser.getSnapshot().visual).toBe(false);

      await browser.activateTab(first.id);
      expect(browser.getSnapshot().tabs.find((tab) => tab.active)?.title).toBe("Page https://example.com");
      expect(browser.getSnapshot().tabs).toHaveLength(2);
      expect(browser.getSnapshot().visual).toBe(true);
      expect(backend.pages).toHaveLength(2);
      expect(backend.pages[0]!.disposed).toBe(false);

      browser.click(40, 30);
      browser.wheel(20, 10, 0, 120);
      browser.sendKey({ key: "a" });
      browser.typeText("bc");
      expect(backend.pages[0]!.clickAt).toEqual({ x: 40, y: 30, button: 0 });
      expect(backend.pages[0]!.wheelAt).toEqual({ x: 20, y: 10, deltaX: 0, deltaY: 120 });
      expect(backend.pages[0]!.keySent).toBe("a");
      expect(backend.pages[0]!.textSent).toBe("bc");
      expect(backend.pages[0]!.viewport).toEqual({ width: 1280, height: 760 });

      browser.setViewport({ width: 900, height: 400 });
      expect(backend.pages[0]!.viewport).toEqual({ width: 900, height: 400 });

      browser.setViewport({ width: 4000, height: 3000 });
      expect(backend.pages[0]!.viewport).toEqual({ width: 1600, height: 1000 });

      await Bun.sleep(10);
      browser.refreshPreview();
      await Bun.sleep(10);
      const previewed = browser.getSnapshot().tabs.find((tab) => tab.active)!;
      expect(previewed.preview?.length).toBe(4);
      expect(previewed.previewError).toBeUndefined();

      await Bun.sleep(120);

      expect(snapshots.at(-1)?.tabs).toHaveLength(2);
    } finally {
      browser.dispose();
    }
    expect(backend.disposed).toBe(true);
  });

  test("stops a loading navigation and keeps the tab", async () => {
    const backend = new FakeBackend();
    const browser = new BrowserWorkspace({
      createBackend: async () => backend,
      loadState: () => null,
      saveState: () => {},
    });

    try {
      await browser.ensureStarted();
      backend.pages[0]!.hold = true;
      const navigation = browser.navigate("https://slow.example");
      await Bun.sleep(0);
      expect(browser.getSnapshot().tabs[0]?.status).toBe("loading");
      expect(browser.stop()).toBe(true);
      expect(await navigation).toBe(false);
      const tab = browser.getSnapshot().tabs[0]!;
      expect(tab.status).toBe("blank");
      expect(tab.message).toBe("Navigation cancelled");
    } finally {
      browser.dispose();
    }
  });

  test("restarts the engine after a guest trap", async () => {
    const first = new FakeBackend();
    const second = new FakeBackend();
    let created = 0;
    const browser = new BrowserWorkspace({
      createBackend: async () => {
        created += 1;
        return created === 1 ? first : second;
      },
      loadState: () => null,
      saveState: () => {},
    });

    try {
      await browser.ensureStarted();
      first.pages[0]!.trap = true;
      expect(await browser.navigate("https://crash.example/")).toBe(false);
      for (let attempt = 0; attempt < 100 && created < 2; attempt += 1) await Bun.sleep(2);

      // The dead instance is replaced rather than left in place, and the tab
      // keeps its address so the page can be loaded again.
      expect(created).toBe(2);
      expect(first.disposed).toBe(true);
      expect(first.pages[0]!.disposed).toBe(true);
      const tab = browser.getSnapshot().tabs[0]!;
      expect(tab.url).toBe("https://crash.example/");
      expect(tab.status).toBe("error");
      expect(tab.message).toContain("was restarted");

      expect(await browser.reload()).toBe(true);
      const reloaded = browser.getSnapshot().tabs[0]!;
      expect(reloaded.status).toBe("ready");
      expect(reloaded.title).toBe("Page https://crash.example/");
    } finally {
      browser.dispose();
    }
  });

  test("restores saved tabs and shares the stored cookie jar", async () => {
    const backend = new FakeBackend();
    let receivedStorage: StorageState | undefined;
    const browser = new BrowserWorkspace({
      createBackend: async (storageState) => {
        receivedStorage = storageState;
        return backend;
      },
      loadState: (): SavedBrowserState => ({
        version: 1,
        activeIndex: 0,
        tabs: [{ title: "Saved page", state: tabState("https://saved.example/") }],
        storageState: {
          cookies: [
            {
              name: "mimir",
              value: "kept",
              domain: "saved.example",
              path: "/",
              expires: -1,
              httpOnly: false,
              secure: false,
              sameSite: "Lax",
            },
          ],
          origins: [],
        },
      }),
      saveState: () => {},
    });

    try {
      await browser.ensureStarted();
      expect(receivedStorage?.cookies[0]?.name).toBe("mimir");
      expect(backend.pages[0]!.restored).toBe(1);
      const active = browser.getSnapshot().tabs.find((tab) => tab.active)!;
      expect(active.url).toBe("https://saved.example/");
      expect(active.title).toBe("Page https://saved.example/");
    } finally {
      browser.dispose();
    }
  });
});

describe("browser state store", () => {
  test("round-trips tabs and cookies in a private file", () => {
    const path = join(mkdtempSync(join(tmpdir(), "mimir-browser-store-")), "browser.json");
    saveBrowserState(
      {
        version: 1,
        activeIndex: 0,
        tabs: [{ title: "Saved", state: tabState("https://saved.example/") }],
        storageState: {
          cookies: [
            {
              name: "session",
              value: "secret",
              domain: "saved.example",
              path: "/",
              expires: -1,
              httpOnly: true,
              secure: true,
              sameSite: "Lax",
            },
          ],
          origins: [{ origin: "https://saved.example", localStorage: [] }],
        },
      },
      path,
    );

    const loaded = loadBrowserState(path)!;
    expect(loaded.tabs[0]?.state.url).toBe("https://saved.example/");
    expect(loaded.storageState?.cookies[0]?.name).toBe("session");
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  test("ignores malformed state", () => {
    const path = join(mkdtempSync(join(tmpdir(), "mimir-browser-store-")), "browser.json");
    saveBrowserState({ version: 1, activeIndex: 0, tabs: [] }, path);
    expect(loadBrowserState(path)).toBeNull();
  });

  test("clears tabs and cookies from disk", () => {
    const path = join(mkdtempSync(join(tmpdir(), "mimir-browser-store-")), "browser.json");
    saveBrowserState(
      {
        version: 1,
        activeIndex: 0,
        tabs: [{ title: "Saved", state: tabState("https://saved.example/") }],
      },
      path,
    );
    expect(existsSync(path)).toBe(true);
    clearBrowserState(path);
    expect(existsSync(path)).toBe(false);
    expect(loadBrowserState(path)).toBeNull();
  });
});
