import { createTinyBrowser } from "@tinybrowser/wasm";
import { instantiate } from "@tinybrowser/wasm/instantiate";
import { createNodeTransport, createNodeWasi } from "@tinybrowser/wasm/node";
import coreWasm from "@tinybrowser/wasm/core.wasm";
import core2Wasm from "@tinybrowser/wasm/core2.wasm";
import core3Wasm from "@tinybrowser/wasm/core3.wasm";
import { oneLine, stripControl } from "../../core/text";
import { logError } from "../state/error-log";
import type {
  BrowserContext,
  BrowserTab,
  NavigationResult,
  StorageState,
  TabState,
} from "@tinybrowser/wasm";

/**
 * The browser engine boundary.
 *
 * Mimir talks to this interface, never to tinybrowser's classes. The current
 * adapter runs tinybrowser's WebAssembly component in-process: pages are real
 * documents, navigation and history are the engine's, and nothing is handed to
 * Firefox. Replacing the engine later means replacing this file and the state
 * conversion, not rewriting the Browser tab.
 */

export type { StorageState, TabState };

export interface BrowserLink {
  /** Stable position in this page's link list. */
  index: number;
  text: string;
  url: string;
}

export interface BrowserAccessibility {
  nodes: number;
  truncated: boolean;
}

export interface BrowserNavigation {
  ok: boolean;
  reason: string;
  error?: string;
}

export interface BrowserPage {
  url: string;
  title: string;
  text: string;
  links: BrowserLink[];
  canGoBack: boolean;
  canGoForward: boolean;
  httpStatus?: number;
  accessibility: BrowserAccessibility | null;
  /** The readable text was capped, not the page itself. */
  textTruncated: boolean;
  navigation: BrowserNavigation | null;
}

export interface BrowserViewport {
  width: number;
  height: number;
}

export interface BrowserClickOptions {
  button?: number;
  double?: boolean;
}

export interface BrowserKeyInput {
  /** A single character, or a WebDriver private-use key code. */
  key: string;
  shift?: boolean;
  ctrl?: boolean;
  alt?: boolean;
  meta?: boolean;
}

export interface BrowserPageHandle {
  goto(url: string, signal?: AbortSignal): Promise<BrowserPage>;
  restore(state: TabState, signal?: AbortSignal): Promise<BrowserPage>;
  back(signal?: AbortSignal): Promise<BrowserPage>;
  forward(signal?: AbortSignal): Promise<BrowserPage>;
  reload(signal?: AbortSignal): Promise<BrowserPage>;
  importState(state: TabState): void;
  exportState(): TabState;
  setViewport(viewport: BrowserViewport): void;
  click(x: number, y: number, options?: BrowserClickOptions): void;
  move(x: number, y: number): void;
  wheel(x: number, y: number, deltaX: number, deltaY: number): void;
  key(input: BrowserKeyInput): void;
  typeText(text: string): void;
  settle(timeoutMs?: number): Promise<BrowserPage>;
  screenshot(width: number, height: number): Promise<Uint8Array>;
  dispose(): void;
}

export interface BrowserBackend {
  createPage(): BrowserPageHandle;
  exportStorage(): StorageState;
  dispose(): void;
}

export interface BrowserBackendOptions {
  storageState?: StorageState;
  userAgent?: string;
}

const NAVIGATION_TIMEOUT_MS = 30_000;
const INTERACTION_IDLE_MS = 3_000;
const MAX_TEXT = 160_000;
const MAX_LINKS = 250;

const MODIFIER_KEYS = {
  shift: "\uE008",
  ctrl: "\uE009",
  alt: "\uE00A",
  meta: "\uE03D",
} as const;

/**
 * Bun bundles `.wasm` imports as file assets. At runtime the default import is
 * a path string, even though the package's declaration describes a compiled
 * module. Keep that mismatch at this boundary instead of guessing later.
 */
function assetPath(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error("tinybrowser WASM asset was not embedded");
  }
  return value;
}

const CORE_MODULES: Record<string, string> = {
  "tinybrowser.core.wasm": assetPath(coreWasm),
  "tinybrowser.core2.wasm": assetPath(core2Wasm),
  "tinybrowser.core3.wasm": assetPath(core3Wasm),
};

async function loadCoreModule(name: string): Promise<WebAssembly.Module> {
  const path = CORE_MODULES[name];
  if (!path) throw new Error(`tinybrowser requested an unknown WASM module: ${name}`);
  const bytes = await Bun.file(path).arrayBuffer();
  return WebAssembly.compile(bytes);
}

const LINK_SCRIPT = `(() => {
  const links = [];
  const seen = new Set();
  for (const anchor of document.querySelectorAll("a[href]")) {
    const url = anchor.href;
    if (!/^https?:/i.test(url) || seen.has(url)) continue;
    seen.add(url);
    const label = (anchor.innerText || anchor.getAttribute("aria-label") || anchor.title || url)
      .replace(/\\s+/g, " ")
      .trim()
      .slice(0, 180);
    links.push({ text: label || url, url });
    if (links.length >= ${MAX_LINKS}) break;
  }
  return JSON.stringify(links);
})()`;

function cleanText(raw: string): string {
  return stripControl(raw)
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/\t/g, "  ")
    .split("\n")
    .map((line) => line.replace(/[ ]+$/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function limitText(raw: string): { text: string; truncated: boolean } {
  const text = cleanText(raw);
  if (text.length <= MAX_TEXT) return { text, truncated: false };
  return { text: `${text.slice(0, MAX_TEXT)}\n\n[page text truncated]`, truncated: true };
}

function fallbackTitle(url: string): string {
  if (!url || url === "about:blank") return "New tab";
  try {
    return new URL(url).hostname || url;
  } catch {
    return url;
  }
}

function navigation(result: NavigationResult | null): BrowserNavigation | null {
  if (!result) return null;
  return { ok: result.ok, reason: result.reason, ...(result.error ? { error: result.error } : {}) };
}

function readLinks(tab: BrowserTab): BrowserLink[] {
  try {
    const parsed: unknown = JSON.parse(tab.eval(LINK_SCRIPT));
    if (!Array.isArray(parsed)) return [];
    const links: BrowserLink[] = [];
    for (const entry of parsed) {
      if (typeof entry !== "object" || entry === null) continue;
      const candidate = entry as { text?: unknown; url?: unknown };
      if (typeof candidate.url !== "string" || typeof candidate.text !== "string") continue;
      if (!/^https?:/i.test(candidate.url)) continue;
      links.push({ index: links.length, text: oneLine(candidate.text, 180) || candidate.url, url: candidate.url });
      if (links.length >= MAX_LINKS) break;
    }
    return links;
  } catch {
    // A page can be mid-navigation or the engine may not expose its DOM yet.
    return [];
  }
}

function readAccessibility(tab: BrowserTab): BrowserAccessibility | null {
  try {
    const tree = tab.axTree({ maxNodes: 500, includeIgnored: false, includeText: false });
    return { nodes: tree.nodes.length, truncated: tree.truncated };
  } catch {
    return null;
  }
}

function readPage(tab: BrowserTab, result: NavigationResult | null): BrowserPage {
  const url = tab.url();
  const rawText = tab.text();
  const { text, truncated } = limitText(rawText);
  const response = tab.lastResponse();
  return {
    url: oneLine(url, 2048),
    title: oneLine(tab.title(), 200) || fallbackTitle(url),
    text,
    links: readLinks(tab),
    canGoBack: tab.canGoBack(),
    canGoForward: tab.canGoForward(),
    ...(result?.status ?? response?.status ? { httpStatus: result?.status ?? response?.status } : {}),
    accessibility: readAccessibility(tab),
    textTruncated: truncated,
    navigation: navigation(result),
  };
}

/**
 * The guest writes its logs and its panics to WASI stdout and stderr. While a
 * section is open the terminal belongs to the interface, so forwarding them
 * paints engine text over the frame and interleaves it with the page. They are
 * dropped here; a trapped instance is reported through the call that throws.
 */
function discardEngineOutput(): void {}

/**
 * A trapped WebAssembly instance cannot be entered again, so every later call
 * fails with the same error. Callers use this to tell a dead engine apart from
 * a page that only failed to load.
 */
export function engineFailure(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /cannot enter component instance|wasm trap/i.test(message);
}

function navigationOptions(signal?: AbortSignal) {
  return {
    waitUntil: "domcontentloaded" as const,
    timeoutMs: NAVIGATION_TIMEOUT_MS,
    ...(signal ? { signal } : {}),
  };
}

class TinyBrowserPage implements BrowserPageHandle {
  private viewport: BrowserViewport = { width: 1280, height: 760 };

  constructor(private readonly tab: BrowserTab) {
    tab.setViewport(this.viewport.width, this.viewport.height);
  }

  async goto(url: string, signal?: AbortSignal): Promise<BrowserPage> {
    const result = await this.tab.goto(url, navigationOptions(signal));
    return readPage(this.tab, result);
  }

  async restore(state: TabState, signal?: AbortSignal): Promise<BrowserPage> {
    const result = await this.tab.restoreTabState(state, navigationOptions(signal));
    return readPage(this.tab, result);
  }

  async back(signal?: AbortSignal): Promise<BrowserPage> {
    const result = await this.tab.back(navigationOptions(signal));
    return readPage(this.tab, result);
  }

  async forward(signal?: AbortSignal): Promise<BrowserPage> {
    const result = await this.tab.forward(navigationOptions(signal));
    return readPage(this.tab, result);
  }

  async reload(signal?: AbortSignal): Promise<BrowserPage> {
    const result = await this.tab.reload(navigationOptions(signal));
    return readPage(this.tab, result);
  }

  importState(state: TabState): void {
    this.tab.importTabState(state);
  }

  exportState(): TabState {
    return this.tab.exportTabState();
  }

  setViewport(viewport: BrowserViewport): void {
    this.viewport = viewport;
    this.tab.setViewport(viewport.width, viewport.height);
  }

  click(x: number, y: number, options: BrowserClickOptions = {}): void {
    const button = options.button ?? 0;
    this.tab.dispatchInput({ tag: "pointer-move", val: { x, y, button } });
    if (options.double) {
      this.tab.dispatchInput({ tag: "double-click", val: { x, y, button } });
    } else {
      this.tab.dispatchInput({ tag: "pointer-down", val: { x, y, button } });
      this.tab.dispatchInput({ tag: "pointer-up", val: { x, y, button } });
    }
    this.tab.step();
  }

  move(x: number, y: number): void {
    this.tab.dispatchInput({ tag: "pointer-move", val: { x, y, button: 0 } });
    this.tab.step();
  }

  wheel(x: number, y: number, deltaX: number, deltaY: number): void {
    this.tab.dispatchInput({ tag: "wheel", val: { x, y, deltaX, deltaY } });
    this.tab.step();
  }

  key(input: BrowserKeyInput): void {
    const modifiers: string[] = [];
    if (input.ctrl) modifiers.push(MODIFIER_KEYS.ctrl);
    if (input.alt) modifiers.push(MODIFIER_KEYS.alt);
    if (input.meta) modifiers.push(MODIFIER_KEYS.meta);
    if (input.shift) modifiers.push(MODIFIER_KEYS.shift);
    for (const modifier of modifiers) {
      this.tab.dispatchInput({ tag: "key-down", val: modifier });
    }
    this.tab.dispatchInput({ tag: "key-down", val: input.key });
    this.tab.dispatchInput({ tag: "key-up", val: input.key });
    for (const modifier of [...modifiers].reverse()) {
      this.tab.dispatchInput({ tag: "key-up", val: modifier });
    }
    this.tab.step();
  }

  typeText(text: string): void {
    for (const character of Array.from(text)) {
      this.tab.dispatchInput({ tag: "key-down", val: character });
      this.tab.dispatchInput({ tag: "key-up", val: character });
    }
    this.tab.step();
  }

  async settle(timeoutMs = INTERACTION_IDLE_MS): Promise<BrowserPage> {
    const before = this.tab.url();
    const result = await this.tab.waitForIdle({
      waitUntil: "quiet",
      timeoutMs,
      maxIdleSteps: 100,
    });
    // A page with continuous timers can legitimately time out while still being
    // usable. Only surface that as a navigation warning when the URL moved.
    const navigated = this.tab.url() !== before;
    return readPage(this.tab, result.ok || navigated ? result : null);
  }

  private async pump(delayBudgetMs = 150): Promise<void> {
    const step = this.tab.step();
    if (step.delayMs === null) return;
    const waitMs = Math.min(Math.max(0, step.delayMs), delayBudgetMs);
    if (waitMs > 0) await this.tab.waitForWake(waitMs);
    this.tab.step();
  }

  /** tinybrowser renders the current viewport; OpenTUI presents it over graphics. */
  async screenshot(width: number, height: number): Promise<Uint8Array> {
    await this.pump();
    return this.tab.screenshot({ width, height, format: { tag: "png" } });
  }

  dispose(): void {
    this.tab.dispose();
  }
}

class TinyBrowserBackend implements BrowserBackend {
  constructor(private readonly context: BrowserContext) {}

  createPage(): BrowserPageHandle {
    return new TinyBrowserPage(this.context.openTab());
  }

  exportStorage(): StorageState {
    return this.context.exportStorageState();
  }

  dispose(): void {
    this.context.dispose();
  }
}

export async function createTinyBrowserBackend(
  options: BrowserBackendOptions = {},
): Promise<BrowserBackend> {
  const browser = await createTinyBrowser({
    instantiate,
    module: loadCoreModule,
    wasi: createNodeWasi({ onStdout: discardEngineOutput, onStderr: discardEngineOutput }),
    transport: createNodeTransport(),
    // The transport settles a fetch by calling back into the guest, which can
    // fail after the instance is gone or trapped. That is a handled failure of
    // one page, not a reason to print a stack over the interface, so it goes to
    // the crash log where the section's own error path can point at it.
    onError: (error) => logError("browser", error),
  });
  try {
    const context = browser.createContext({
      // 0.0.19 moved the agent string under `identity`.
      identity: { userAgent: options.userAgent ?? "Mimir/0.1 tinybrowser" },
      ...(options.storageState ? { storageState: options.storageState } : {}),
    });
    return new TinyBrowserBackend(context);
  } catch (error) {
    browser.dispose();
    throw error;
  }
}
