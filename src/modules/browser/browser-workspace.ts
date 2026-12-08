import type {
  BrowserBackend,
  BrowserClickOptions,
  BrowserKeyInput,
  BrowserLink,
  BrowserPage,
  BrowserPageHandle,
  BrowserViewport,
  StorageState,
  TabState,
} from "../../services/browser/backend";
import { createTinyBrowserBackend, engineFailure } from "../../services/browser/backend";
import {
  clearBrowserState,
  loadBrowserState,
  saveBrowserState,
  type SavedBrowserState,
} from "../../services/browser/state-store";
import { normalizeTarget } from "../../services/integrations/url";

/**
 * Browser workspace: one tinybrowser engine and cookie jar, one page session per
 * Browser tab. A session owns its document, history and sessionStorage; leaving
 * the tab only changes which session is visible.
 */

export type BrowserTabStatus = "blank" | "loading" | "ready" | "error";

export interface BrowserTabView {
  id: string;
  title: string;
  url: string;
  status: BrowserTabStatus;
  message?: string;
  text: string;
  links: readonly BrowserLink[];
  selectedLink: number;
  canGoBack: boolean;
  canGoForward: boolean;
  httpStatus?: number;
  accessibilityNodes?: number;
  textTruncated: boolean;
  active: boolean;
  preview?: Uint8Array;
  previewLoading: boolean;
  previewError?: string;
}

export interface BrowserSnapshot {
  tabs: readonly BrowserTabView[];
  activeId: string | null;
  starting: boolean;
  ready: boolean;
  error: string | null;
  visual: boolean;
  viewport: BrowserViewport;
}

export interface BrowserWorkspaceDeps {
  createBackend?: (storageState?: StorageState) => Promise<BrowserBackend>;
  loadState?: () => SavedBrowserState | null;
  saveState?: (state: SavedBrowserState) => void;
}

interface BrowserSession {
  id: string;
  handle: BrowserPageHandle;
  title: string;
  url: string;
  status: BrowserTabStatus;
  message?: string;
  text: string;
  links: BrowserLink[];
  selectedLink: number;
  canGoBack: boolean;
  canGoForward: boolean;
  httpStatus?: number;
  accessibilityNodes?: number;
  textTruncated: boolean;
  savedState?: TabState;
  needsRestore: boolean;
  preview?: Uint8Array;
  previewLoading: boolean;
  previewError?: string;
  controller: AbortController | null;
  sequence: number;
  previewSequence: number;
  interactionTimer: ReturnType<typeof setTimeout> | null;
  interactionSequence: number;
}

export interface NavigateOptions {
  /** Clear the previous document while the new one loads. */
  clear?: boolean;
}

const DEFAULT_VIEWPORT: BrowserViewport = { width: 1280, height: 760 };
const MIN_VIEWPORT_WIDTH = 320;
const MAX_VIEWPORT_WIDTH = 1600;
const MIN_VIEWPORT_HEIGHT = 200;
const MAX_VIEWPORT_HEIGHT = 1000;
const INTERACTION_SETTLE_MS = 90;
const ENGINE_RESTART_MESSAGE =
  "The browser engine crashed on this page and was restarted. r loads the address again.";

/** The site a visual-viewport preference belongs to. */
function siteKey(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? parsed.hostname.toLowerCase()
      : null;
  } catch {
    return null;
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "AbortError") return "Navigation cancelled";
    return error.message || error.name;
  }
  return String(error);
}

function sameBytes(a: Uint8Array | undefined, b: Uint8Array): boolean {
  if (!a || a.byteLength !== b.byteLength) return false;
  for (let index = 0; index < a.byteLength; index += 1) {
    if (a[index] !== b[index]) return false;
  }
  return true;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function initialPage(): Pick<
  BrowserSession,
  | "title"
  | "url"
  | "status"
  | "text"
  | "links"
  | "selectedLink"
  | "canGoBack"
  | "canGoForward"
  | "textTruncated"
> {
  return {
    title: "New tab",
    url: "about:blank",
    status: "blank",
    text: "",
    links: [],
    selectedLink: 0,
    canGoBack: false,
    canGoForward: false,
    textTruncated: false,
  };
}

export class BrowserWorkspace {
  private readonly createBackend: (storageState?: StorageState) => Promise<BrowserBackend>;
  private readonly readState: () => SavedBrowserState | null;
  private readonly writeState: (state: SavedBrowserState) => void;
  private readonly listeners = new Set<() => void>();

  private backend: BrowserBackend | null = null;
  private sessions = new Map<string, BrowserSession>();
  private order: string[] = [];
  private activeId: string | null = null;
  private startPromise: Promise<void> | null = null;
  private tabCounter = 0;
  private starting = false;
  private error: string | null = null;
  // Reader is the default. A host is added here when the user opts into the
  // raster viewport, so returning to that site remembers the choice for the
  // session without making every page pay for screenshots.
  private readonly visualHosts = new Set<string>();
  private viewport: BrowserViewport = DEFAULT_VIEWPORT;
  private disposed = false;
  private recovering = false;
  private snapshot: BrowserSnapshot = {
    tabs: [],
    activeId: null,
    starting: false,
    ready: false,
    error: null,
    visual: false,
    viewport: DEFAULT_VIEWPORT,
  };

  constructor(deps: BrowserWorkspaceDeps = {}) {
    this.createBackend = deps.createBackend ?? ((storageState) => createTinyBrowserBackend({ storageState }));
    this.readState = deps.loadState ?? (() => loadBrowserState());
    this.writeState = deps.saveState ?? ((state) => saveBrowserState(state));
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): BrowserSnapshot => this.snapshot;

  private emit(): void {
    const activeId = this.activeId;
    const tabs = this.order
      .map((id) => this.sessions.get(id))
      .filter((session): session is BrowserSession => session !== undefined)
      .map(
        (session): BrowserTabView => ({
          id: session.id,
          title: session.title,
          url: session.url,
          status: session.status,
          ...(session.message ? { message: session.message } : {}),
          text: session.text,
          links: session.links,
          selectedLink: session.selectedLink,
          canGoBack: session.canGoBack,
          canGoForward: session.canGoForward,
          ...(session.httpStatus !== undefined ? { httpStatus: session.httpStatus } : {}),
          ...(session.accessibilityNodes !== undefined
            ? { accessibilityNodes: session.accessibilityNodes }
            : {}),
          textTruncated: session.textTruncated,
          active: session.id === activeId,
          ...(session.preview ? { preview: session.preview } : {}),
          previewLoading: session.previewLoading,
          ...(session.previewError ? { previewError: session.previewError } : {}),
        }),
      );
    this.snapshot = {
      tabs,
      activeId,
      starting: this.starting,
      ready: this.backend !== null,
      error: this.error,
      visual: this.isVisual(activeId ? this.sessions.get(activeId) : undefined),
      viewport: this.viewport,
    };
    for (const listener of this.listeners) listener();
  }

  private isVisual(session: BrowserSession | null | undefined): boolean {
    const host = session ? siteKey(session.url) : null;
    return host !== null && this.visualHosts.has(host);
  }

  activeTab(): BrowserTabView | null {
    return this.snapshot.tabs.find((tab) => tab.id === this.activeId) ?? null;
  }

  // --- lifecycle -----------------------------------------------------------

  async ensureStarted(): Promise<void> {
    if (this.disposed) return;
    if (this.backend) return;
    if (this.startPromise) return this.startPromise;

    this.starting = true;
    this.error = null;
    this.emit();

    this.startPromise = this.start();
    try {
      await this.startPromise;
    } finally {
      this.startPromise = null;
    }
  }

  private async start(): Promise<void> {
    try {
      const saved = this.readState();
      const backend = await this.createBackend(saved?.storageState);
      if (this.disposed) {
        backend.dispose();
        return;
      }
      this.backend = backend;

      const restored: string[] = [];
      for (const savedTab of saved?.tabs ?? []) {
        const handle = backend.createPage();
        try {
          handle.importState(savedTab.state);
        } catch {
          handle.dispose();
          continue;
        }
        const session = this.addSession(handle, {
          title: savedTab.title || "New tab",
          url: savedTab.state.url || "about:blank",
          status: savedTab.state.url && savedTab.state.url !== "about:blank" ? "loading" : "blank",
          savedState: savedTab.state,
          needsRestore: savedTab.state.url !== "about:blank",
        });
        restored.push(session.id);
      }

      if (restored.length === 0) {
        this.newBlankSession();
      } else {
        this.activeId = restored[Math.min(saved?.activeIndex ?? 0, restored.length - 1)] ?? restored[0] ?? null;
      }

      this.starting = false;
      this.emit();

      const active = this.activeId ? this.sessions.get(this.activeId) : undefined;
      if (active?.needsRestore) await this.restoreSession(active);
    } catch (error) {
      for (const session of this.sessions.values()) session.handle.dispose();
      this.sessions.clear();
      this.order = [];
      this.activeId = null;
      this.backend?.dispose();
      this.backend = null;
      this.starting = false;
      this.error = `Could not start tinybrowser: ${errorMessage(error)}`;
      this.emit();
    }
  }

  private nextId(): string {
    this.tabCounter += 1;
    return `browser-${this.tabCounter}`;
  }

  private addSession(
    handle: BrowserPageHandle,
    overrides: Partial<BrowserSession> = {},
  ): BrowserSession {
    const session: BrowserSession = {
      id: this.nextId(),
      handle,
      ...initialPage(),
      savedState: undefined,
      needsRestore: false,
      preview: undefined,
      previewLoading: false,
      previewError: undefined,
      controller: null,
      sequence: 0,
      previewSequence: 0,
      interactionTimer: null,
      interactionSequence: 0,
      ...overrides,
    };
    handle.setViewport(this.viewport);
    this.sessions.set(session.id, session);
    this.order.push(session.id);
    return session;
  }

  private newBlankSession(): BrowserSession | null {
    if (!this.backend) return null;
    const session = this.addSession(this.backend.createPage());
    this.activeId = session.id;
    return session;
  }

  /**
   * A trapped guest cannot be entered again, so the instance is gone for good
   * and every later call would fail the same way. Swap in a fresh engine and
   * keep the rail: each tab holds its address, and `r` fetches it again.
   */
  private recoverEngine(): void {
    if (this.disposed || this.recovering) return;
    this.recovering = true;
    const previous = this.order
      .map((id) => this.sessions.get(id))
      .filter((session): session is BrowserSession => session !== undefined)
      .map((session) => ({ title: session.title, url: session.url }));
    const activeIndex = Math.max(0, this.order.indexOf(this.activeId ?? ""));
    let storage: StorageState | undefined;
    try {
      storage = this.backend?.exportStorage();
    } catch {
      storage = undefined;
    }

    for (const session of this.sessions.values()) {
      this.clearInteraction(session);
      session.controller?.abort();
      try {
        session.handle.dispose();
      } catch {
        // The instance is already unusable; closing it is best effort.
      }
    }
    this.sessions.clear();
    this.order = [];
    this.activeId = null;
    try {
      this.backend?.dispose();
    } catch {
      // Same reason: a trapped instance may refuse to close cleanly.
    }
    this.backend = null;
    this.starting = true;
    this.emit();

    void this.createBackend(storage)
      .then((backend) => {
        if (this.disposed) {
          backend.dispose();
          return;
        }
        this.backend = backend;
        this.error = null;
        this.starting = false;
        for (const entry of previous) {
          const blank = entry.url === "about:blank";
          this.addSession(backend.createPage(), {
            title: entry.title,
            url: entry.url,
            status: blank ? "blank" : "error",
            ...(blank ? {} : { message: ENGINE_RESTART_MESSAGE }),
          });
        }
        if (this.order.length === 0) this.newBlankSession();
        this.activeId = this.order[Math.min(activeIndex, this.order.length - 1)] ?? this.order[0] ?? null;
        this.emit();
        this.persist();
      })
      .catch((failure) => {
        this.starting = false;
        this.error = `Could not restart the browser engine: ${errorMessage(failure)}`;
        this.emit();
      })
      .finally(() => {
        this.recovering = false;
      });
  }

  private async restoreSession(session: BrowserSession): Promise<boolean> {
    if (!session.needsRestore || !session.savedState) {
      session.needsRestore = false;
      return true;
    }
    const state = session.savedState;
    session.needsRestore = false;
    return this.runNavigation(session, (signal) => session.handle.restore(state, signal), {
      clear: true,
    });
  }

  // --- navigation ----------------------------------------------------------

  async navigate(input: string, options: NavigateOptions = {}): Promise<boolean> {
    await this.ensureStarted();
    const session = this.activeSession();
    if (!session) return false;

    const trimmed = input.trim();
    if (trimmed.length === 0) return false;
    const url = normalizeTarget(trimmed);
    session.title = session.title === "New tab" ? url : session.title;
    return this.runNavigation(session, (signal) => session.handle.goto(url, signal), {
      clear: options.clear ?? true,
      url,
    });
  }

  async followSelected(): Promise<boolean> {
    const session = this.activeSession();
    const link = session?.links[session.selectedLink];
    if (!link) return false;
    return this.navigate(link.url, { clear: true });
  }

  async back(): Promise<boolean> {
    const session = this.activeSession();
    if (!session) return false;
    if (!session.canGoBack) {
      session.message = "No previous page";
      this.emit();
      return false;
    }
    return this.runNavigation(session, (signal) => session.handle.back(signal), { clear: true });
  }

  async forward(): Promise<boolean> {
    const session = this.activeSession();
    if (!session) return false;
    if (!session.canGoForward) {
      session.message = "No next page";
      this.emit();
      return false;
    }
    return this.runNavigation(session, (signal) => session.handle.forward(signal), { clear: true });
  }

  async reload(): Promise<boolean> {
    await this.ensureStarted();
    const session = this.activeSession();
    if (!session) return false;
    if (session.needsRestore) return this.restoreSession(session);
    if (session.url === "about:blank") return false;
    // A tab carried through an engine restart holds a blank document, so the
    // reload has to fetch the address instead of asking that document to
    // reload itself.
    if (session.status === "error") return this.navigate(session.url, { clear: true });
    return this.runNavigation(session, (signal) => session.handle.reload(signal), { clear: true });
  }

  /** Abort the page fetch or load. runNavigation settles the final status. */
  stop(): boolean {
    const session = this.activeSession();
    if (!session || session.status !== "loading") return false;
    session.controller?.abort();
    return true;
  }

  // --- interactive viewport ------------------------------------------------

  setViewport(viewport: BrowserViewport): void {
    const width = Math.round(clamp(viewport.width, MIN_VIEWPORT_WIDTH, MAX_VIEWPORT_WIDTH));
    const height = Math.round(clamp(viewport.height, MIN_VIEWPORT_HEIGHT, MAX_VIEWPORT_HEIGHT));
    if (width === this.viewport.width && height === this.viewport.height) return;
    this.viewport = { width, height };
    for (const session of this.sessions.values()) {
      try {
        session.handle.setViewport(this.viewport);
      } catch {
        // A trapped instance refuses input; recovery reports it separately.
      }
    }
    this.emit();
    const active = this.activeSession();
    if (this.isVisual(active) && active?.status === "ready") void this.capturePreview(active);
  }

  click(x: number, y: number, options: BrowserClickOptions = {}): boolean {
    const session = this.activeSession();
    if (!session || session.status !== "ready") return false;
    try {
      session.handle.click(x, y, options);
      this.scheduleInteraction(session);
      return true;
    } catch (error) {
      if (engineFailure(error)) {
        this.recoverEngine();
        return false;
      }
      session.message = `Could not click the page: ${errorMessage(error)}`;
      this.emit();
      return false;
    }
  }

  hover(x: number, y: number): boolean {
    const session = this.activeSession();
    if (!session || session.status !== "ready") return false;
    try {
      session.handle.move(x, y);
      return true;
    } catch (error) {
      if (engineFailure(error)) this.recoverEngine();
      return false;
    }
  }

  wheel(x: number, y: number, deltaX: number, deltaY: number): boolean {
    const session = this.activeSession();
    if (!session || session.status !== "ready") return false;
    try {
      session.handle.wheel(x, y, deltaX, deltaY);
      this.scheduleInteraction(session);
      return true;
    } catch (error) {
      if (engineFailure(error)) {
        this.recoverEngine();
        return false;
      }
      session.message = `Could not scroll the page: ${errorMessage(error)}`;
      this.emit();
      return false;
    }
  }

  sendKey(input: BrowserKeyInput): boolean {
    const session = this.activeSession();
    if (!session || session.status !== "ready") return false;
    try {
      session.handle.key(input);
      this.scheduleInteraction(session);
      return true;
    } catch (error) {
      if (engineFailure(error)) {
        this.recoverEngine();
        return false;
      }
      session.message = `Could not send that key: ${errorMessage(error)}`;
      this.emit();
      return false;
    }
  }

  typeText(text: string): boolean {
    const session = this.activeSession();
    if (!session || session.status !== "ready" || text.length === 0) return false;
    try {
      session.handle.typeText(text);
      this.scheduleInteraction(session);
      return true;
    } catch (error) {
      if (engineFailure(error)) {
        this.recoverEngine();
        return false;
      }
      session.message = `Could not type into the page: ${errorMessage(error)}`;
      this.emit();
      return false;
    }
  }

  private clearInteraction(session: BrowserSession): void {
    if (session.interactionTimer) {
      clearTimeout(session.interactionTimer);
      session.interactionTimer = null;
    }
  }

  private scheduleInteraction(session: BrowserSession): void {
    this.clearInteraction(session);
    const interactionSequence = ++session.interactionSequence;
    session.interactionTimer = setTimeout(() => {
      session.interactionTimer = null;
      void this.settleInteraction(session, interactionSequence);
    }, INTERACTION_SETTLE_MS);
  }

  private async settleInteraction(session: BrowserSession, interactionSequence: number): Promise<void> {
    if (this.disposed || this.sessions.get(session.id) !== session) return;
    const pageSequence = session.sequence;
    try {
      const page = await session.handle.settle();
      if (
        this.disposed ||
        this.sessions.get(session.id) !== session ||
        pageSequence !== session.sequence ||
        interactionSequence !== session.interactionSequence
      ) {
        return;
      }
      const navigated = page.url !== session.url;
      this.applyPage(session, page, { preservePreview: !navigated });
      this.persist();
      if (this.isVisual(session) && this.activeId === session.id && session.status === "ready") {
        void this.capturePreview(session);
      }
    } catch (error) {
      if (this.disposed || this.sessions.get(session.id) !== session) return;
      if (interactionSequence !== session.interactionSequence) return;
      if (engineFailure(error)) {
        this.recoverEngine();
        return;
      }
      session.message = `Page interaction failed: ${errorMessage(error)}`;
      this.emit();
    }
  }

  private async runNavigation(
    session: BrowserSession,
    operation: (signal: AbortSignal) => Promise<BrowserPage>,
    options: { clear?: boolean; url?: string } = {},
  ): Promise<boolean> {
    if (this.disposed) return false;

    session.controller?.abort();
    this.clearInteraction(session);
    session.interactionSequence += 1;
    const controller = new AbortController();
    session.controller = controller;
    const sequence = ++session.sequence;
    session.previewSequence += 1;
    session.status = "loading";
    session.message = undefined;
    session.preview = undefined;
    session.previewLoading = false;
    session.previewError = undefined;
    if (options.clear !== false) {
      session.text = "";
      session.links = [];
      session.selectedLink = 0;
      session.canGoBack = false;
      session.canGoForward = false;
      session.textTruncated = false;
      session.httpStatus = undefined;
      session.accessibilityNodes = undefined;
    }
    if (options.url) session.url = options.url;
    this.emit();

    try {
      const page = await operation(controller.signal);
      if (this.disposed || sequence !== session.sequence) return false;
      session.controller = null;
      const status = this.applyPage(session, page);
      this.persist();
      if (this.isVisual(session) && this.activeId === session.id && status === "ready") {
        void this.capturePreview(session);
      }
      return status === "ready";
    } catch (error) {
      if (this.disposed || sequence !== session.sequence) return false;
      session.controller = null;
      if (engineFailure(error)) {
        this.recoverEngine();
        return false;
      }
      if (controller.signal.aborted) {
        session.status = session.text ? "ready" : "blank";
        session.message = "Navigation cancelled";
      } else {
        session.status = "error";
        session.message = errorMessage(error);
      }
      this.emit();
      return false;
    }
  }

  private applyPage(
    session: BrowserSession,
    page: BrowserPage,
    options: { preservePreview?: boolean } = {},
  ): BrowserTabStatus {
    session.url = page.url || session.url;
    session.title = page.title || "New tab";
    session.text = page.text;
    session.links = page.links;
    session.selectedLink = Math.min(session.selectedLink, Math.max(0, page.links.length - 1));
    session.canGoBack = page.canGoBack;
    session.canGoForward = page.canGoForward;
    session.textTruncated = page.textTruncated;
    session.httpStatus = page.httpStatus;
    session.accessibilityNodes = page.accessibility?.nodes;
    if (!options.preservePreview) {
      session.preview = undefined;
      session.previewError = undefined;
      session.previewLoading = false;
    }

    const failedWithoutContent = page.navigation?.ok === false && page.text.trim().length === 0;
    session.status = page.url === "about:blank" ? "blank" : failedWithoutContent ? "error" : "ready";
    if (page.navigation?.ok === false) {
      session.message = `Page did not finish loading (${page.navigation.reason})`;
    } else {
      session.message = undefined;
    }
    this.emit();
    return session.status;
  }

  private activeSession(): BrowserSession | null {
    return this.activeId ? (this.sessions.get(this.activeId) ?? null) : null;
  }

  selectLink(delta: number): void {
    const session = this.activeSession();
    if (!session || session.links.length === 0) return;
    const next = Math.min(session.links.length - 1, Math.max(0, session.selectedLink + delta));
    if (next === session.selectedLink) return;
    session.selectedLink = next;
    this.emit();
  }

  selectLinkIndex(index: number): void {
    const session = this.activeSession();
    if (!session || index < 0 || index >= session.links.length) return;
    if (session.selectedLink === index) return;
    session.selectedLink = index;
    this.emit();
  }

  // --- browser tabs --------------------------------------------------------

  async newTab(): Promise<boolean> {
    await this.ensureStarted();
    if (!this.backend) return false;
    const session = this.newBlankSession();
    if (!session) return false;
    this.emit();
    this.persist();
    return true;
  }

  async activateTab(id: string): Promise<void> {
    const session = this.sessions.get(id);
    if (!session || this.activeId === id) return;
    this.activeId = id;
    this.emit();
    this.persist();
    if (session.needsRestore) await this.restoreSession(session);
    if (this.isVisual(session) && session.status === "ready") void this.capturePreview(session);
  }

  activateIndex(index: number): void {
    const id = this.order[index];
    if (id) void this.activateTab(id);
  }

  cycleTab(delta: number): void {
    if (this.order.length < 2) return;
    const index = this.activeId ? this.order.indexOf(this.activeId) : -1;
    const next = this.order[(index + delta + this.order.length) % this.order.length];
    if (next) void this.activateTab(next);
  }

  closeTab(id = this.activeId ?? ""): void {
    const session = this.sessions.get(id);
    if (!session) return;
    const index = this.order.indexOf(id);
    const wasActive = this.activeId === id;
    session.controller?.abort();
    this.clearInteraction(session);
    session.interactionSequence += 1;
    session.handle.dispose();
    this.sessions.delete(id);
    this.order = this.order.filter((item) => item !== id);

    if (this.order.length === 0) {
      this.activeId = null;
      if (this.backend) this.newBlankSession();
    } else if (wasActive) {
      const next = this.order[Math.min(index, this.order.length - 1)] ?? this.order[0] ?? null;
      this.activeId = next;
      const sessionNext = next ? this.sessions.get(next) : undefined;
      if (sessionNext?.needsRestore) void this.restoreSession(sessionNext);
    }
    this.emit();
    this.persist();
  }

  // --- rendered preview ----------------------------------------------------

  toggleVisual(): boolean {
    const session = this.activeSession();
    const host = session ? siteKey(session.url) : null;
    if (!session || !host) return false;
    if (this.visualHosts.has(host)) this.visualHosts.delete(host);
    else this.visualHosts.add(host);
    this.emit();
    if (this.isVisual(session) && session.status === "ready" && !session.previewLoading) {
      void this.capturePreview(session);
    }
    return this.isVisual(session);
  }

  refreshPreview(): boolean {
    const session = this.activeSession();
    if (!this.isVisual(session) || !session || session.status !== "ready" || session.previewLoading) return false;
    void this.capturePreview(session);
    return true;
  }

  async capturePreview(session: BrowserSession | null = this.activeSession()): Promise<void> {
    if (
      !this.isVisual(session) ||
      !session ||
      session.status === "blank" ||
      session.status === "loading" ||
      session.previewLoading
    ) {
      return;
    }
    const pageSequence = session.sequence;
    const previewSequence = ++session.previewSequence;
    const hadPreview = session.preview !== undefined;
    session.previewLoading = true;
    if (!hadPreview) {
      session.previewError = undefined;
      this.emit();
    }
    try {
      const png = await session.handle.screenshot(this.viewport.width, this.viewport.height);
      if (this.disposed || previewSequence !== session.previewSequence || pageSequence !== session.sequence) {
        return;
      }
      const changed = !sameBytes(session.preview, png);
      session.preview = png;
      session.previewLoading = false;
      session.previewError = undefined;
      if (!hadPreview || changed) this.emit();
    } catch (error) {
      if (this.disposed || previewSequence !== session.previewSequence) return;
      session.previewLoading = false;
      session.previewError = errorMessage(error);
      if (!hadPreview) this.emit();
      if (engineFailure(error)) this.recoverEngine();
    }
  }

  // --- persistence ---------------------------------------------------------

  persist(): void {
    if (!this.backend || this.disposed) return;
    const tabs: SavedBrowserState["tabs"] = [];
    for (const id of this.order) {
      const session = this.sessions.get(id);
      if (!session) continue;
      try {
        tabs.push({ title: session.title, state: session.handle.exportState() });
      } catch {
        // A disposed or half-restored page cannot be serialized; keep the rest.
      }
    }
    if (tabs.length === 0) return;
    try {
      this.writeState({
        version: 1,
        activeIndex: Math.max(0, this.order.indexOf(this.activeId ?? "")),
        tabs,
        ...(() => {
          const storageState = this.backend.exportStorage();
          return storageState ? { storageState } : {};
        })(),
      });
    } catch {
      // Persistence is best effort; the live pages stay usable.
    }
  }

  /**
   * Drop saved tabs, cookies and the live engine, then start a clean backend.
   * The pages in this process are disposed before the state file is removed so
   * a late persist cannot write the old session back.
   */
  async clearData(): Promise<void> {
    if (this.disposed) return;
    if (this.startPromise) {
      try {
        await this.startPromise;
      } catch {
        // The failed start already set the visible error; clearing retries it.
      }
    }
    if (this.disposed) return;
    for (const session of this.sessions.values()) {
      this.clearInteraction(session);
      session.controller?.abort();
      session.handle.dispose();
    }
    this.sessions.clear();
    this.order = [];
    this.activeId = null;
    this.backend?.dispose();
    this.backend = null;
    this.error = null;
    this.starting = false;
    this.visualHosts.clear();
    clearBrowserState();
    this.emit();
    await this.ensureStarted();
  }

  dispose(): void {
    if (this.disposed) return;
    this.persist();
    this.disposed = true;
    for (const session of this.sessions.values()) {
      this.clearInteraction(session);
      session.controller?.abort();
      session.handle.dispose();
    }
    this.sessions.clear();
    this.order = [];
    this.activeId = null;
    this.backend?.dispose();
    this.backend = null;
    this.listeners.clear();
  }
}
