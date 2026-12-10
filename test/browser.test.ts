import { describe, expect, test } from "bun:test";
import { BrowserWorkspace } from "../src/modules/browser/browser-workspace";
import type {
  BrowserBackend,
  BrowserClickOptions,
  BrowserPage,
  BrowserPageHandle,
  BrowserViewport,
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

  setViewport(_viewport: BrowserViewport): void {}

  click(_x: number, _y: number, _options?: BrowserClickOptions): void {}

  move(_x: number, _y: number): void {}

  wheel(_x: number, _y: number, _deltaX: number, _deltaY: number): void {}

  async settle(): Promise<BrowserPage> {
    return pageFor(this.state.url);
  }

  async screenshot(_width: number, _height: number): Promise<Uint8Array> {
    return new Uint8Array();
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

      expect(await browser.navigate("example.com")).toBe(true);
      const first = browser.getSnapshot().tabs[0]!;
      expect(first.title).toBe("Page https://example.com");
      expect(first.accessibilityNodes).toBe(12);
      expect(first.text).toBe("Readable text for https://example.com");
      expect(first.links[0]?.url).toBe("https://example.com/next");

      expect(await browser.newTab()).toBe(true);
      expect(await browser.navigate("https://news.example/")).toBe(true);
      const second = browser.getSnapshot().tabs.find((tab) => tab.active)!;
      expect(second.title).toBe("Page https://news.example/");
      expect(second.text).toBe("Readable text for https://news.example/");

      // Each tab keeps its own document, so switching back restores the page
      // it was reading rather than the one the other tab fetched.
      await browser.activateTab(first.id);
      const active = browser.getSnapshot().tabs.find((tab) => tab.active)!;
      expect(active.title).toBe("Page https://example.com");
      expect(active.text).toBe("Readable text for https://example.com");
      expect(browser.getSnapshot().tabs).toHaveLength(2);
      expect(backend.pages).toHaveLength(2);
      expect(backend.pages[0]!.disposed).toBe(false);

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
