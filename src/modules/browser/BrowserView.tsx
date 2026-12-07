import type {
  ImageRenderable,
  InputRenderable,
  KeyEvent,
  MouseEvent,
  ScrollBoxRenderable,
} from "@opentui/core";
import { useModuleKeyboard, useModuleSize } from "../../app/modules/hooks";
import type { ReactNode, RefObject } from "react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { BrowserRequest, ModuleProps } from "../../app/modules/types";
import { theme } from "../../app/theme";
import type { BrowserBookmark } from "../../core/config";
import { saveConfig } from "../../services/config/store";
import { commandExists, openExternal } from "../../services/integrations/exec";
import { targetKind } from "../../services/integrations/url";
import type { BrowserKeyInput, BrowserViewport } from "../../services/browser/backend";
import { BrowserWorkspace, type BrowserTabView } from "./browser-workspace";
import {
  findBookmark,
  groupBookmarks,
  hostOf,
  siteMonogram,
  truncate,
  urlSecurity,
  visibleTabWindow,
  type BookmarkGroup,
  type UrlSecurity,
} from "./browser-ui";

const VIEWPORT_REFRESH_MS = 600;
const TAB_MIN_WIDTH = 7;
const TAB_MAX_WIDTH = 30;
const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const SCROLLBAR_OPTIONS = {
  showArrows: false,
  trackOptions: { foregroundColor: theme.borderActive, backgroundColor: theme.bg },
};
const MENU_SCROLLBAR_OPTIONS = {
  showArrows: false,
  trackOptions: { foregroundColor: theme.borderActive, backgroundColor: theme.surface },
};
const SPECIAL_KEY_CODES: Record<string, string> = {
  return: "\uE006",
  enter: "\uE006",
  tab: "\uE004",
  backspace: "\uE003",
  delete: "\uE017",
  insert: "\uE016",
  escape: "\uE00C",
  up: "\uE013",
  down: "\uE015",
  left: "\uE012",
  right: "\uE014",
  home: "\uE011",
  end: "\uE010",
  pageup: "\uE00E",
  pagedown: "\uE00F",
  space: " ",
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function browserKeyFor(key: KeyEvent): BrowserKeyInput | null {
  const name = key.name.toLowerCase();
  if (name === "shift" || name === "control" || name === "alt" || name === "meta") return null;
  const modifiers = {
    shift: key.shift,
    ctrl: key.ctrl,
    alt: key.option || key.meta,
    meta: false,
  };
  const special = SPECIAL_KEY_CODES[name];
  if (special) return { key: special, ...modifiers };
  const sequence = key.sequence ?? "";
  if (!key.ctrl && !key.meta && !key.option && sequence && Array.from(sequence).length === 1) {
    return { key: sequence, shift: false, ctrl: false, alt: false, meta: false };
  }
  if (/^[a-z0-9]$/.test(name)) return { key: name, ...modifiers };
  if (Array.from(sequence).length === 1) return { key: sequence, ...modifiers };
  return null;
}

function imagePoint(
  event: MouseEvent,
  image: ImageRenderable | null,
  viewport: BrowserViewport,
): { x: number; y: number } | null {
  if (!image) return null;
  const fitted = image.getFittedSize(image.width, image.height);
  if (fitted.width <= 0 || fitted.height <= 0) return null;
  const localX = event.x - image.screenX;
  const localY = event.y - image.screenY;
  const offsetX = Math.floor((image.width - fitted.width) / 2);
  const offsetY = Math.floor((image.height - fitted.height) / 2);
  if (localX < offsetX || localY < offsetY) return null;
  if (localX >= offsetX + fitted.width || localY >= offsetY + fitted.height) return null;
  // Cells cover an area, so aim at the middle: using the top-left corner biases
  // clicks upward and misses small controls on a scaled page.
  return {
    x: clamp(((localX - offsetX + 0.5) / fitted.width) * viewport.width, 0, viewport.width - 1),
    y: clamp(((localY - offsetY + 0.5) / fitted.height) * viewport.height, 0, viewport.height - 1),
  };
}

interface BookmarkEntry {
  bookmark: BrowserBookmark;
  index: number;
}

interface BookmarkPopupState {
  title: string;
  entries: BookmarkEntry[];
  left: number;
}

interface ActionItem {
  label: string;
  hint: string;
  disabled: boolean;
  run: () => void;
}

interface MenuItem {
  label: string;
  hint?: string;
  disabled?: boolean;
  run: () => void;
}

/**
 * Browser: tinybrowser runs the real document in-process, while Mimir owns the
 * interface. Each browser tab is its own page session (URL, history,
 * sessionStorage); cookies live in one shared context. The default view is a
 * live raster of the page: click, scroll, and type into the document itself.
 * `v` switches to the readable text/link view.
 */
interface BrowserViewProps extends ModuleProps {
  request?: BrowserRequest | null;
  onRequestHandled?: () => void;
}

export function BrowserView({ active, config, onNotice, onHelp, request, onRequestHandled }: BrowserViewProps) {
  const [browser] = useState(() => new BrowserWorkspace());
  const snapshot = useSyncExternalStore(browser.subscribe, browser.getSnapshot, browser.getSnapshot);
  const { width, height } = useModuleSize(active);
  const [address, setAddress] = useState("");
  const [addressFocused, setAddressFocused] = useState(false);
  const [pageFocused, setPageFocused] = useState(false);
  const [bookmarkIndex, setBookmarkIndex] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuIndex, setMenuIndex] = useState(0);
  const [bookmarkPopup, setBookmarkPopup] = useState<BookmarkPopupState | null>(null);
  const [bookmarkPopupIndex, setBookmarkPopupIndex] = useState(0);
  const [spinnerFrame, setSpinnerFrame] = useState(0);
  const inputRef = useRef<InputRenderable | null>(null);
  const imageRef = useRef<ImageRenderable | null>(null);
  const lastClickRef = useRef({ x: 0, y: 0, at: 0 });
  const lastHoverRef = useRef(0);
  // Key handlers can run before React commits the focus state, so the
  // authoritative field state is a ref (and Enter must not also open a
  // bookmark from the blank start screen).
  const addressFocusedRef = useRef(false);
  const pageRef = useRef<ScrollBoxRenderable | null>(null);
  const linksRef = useRef<ScrollBoxRenderable | null>(null);
  const bookmarksRef = useRef<ScrollBoxRenderable | null>(null);
  const bookmarks = config.browser.bookmarks;
  const groups = groupBookmarks(bookmarks);
  // The start screen draws groups in first-occurrence order, so keyboard
  // selection follows that order too, not the raw configuration index.
  const orderedBookmarks = groups.flatMap((group) => group.entries);

  const tab = snapshot.tabs.find((item) => item.id === snapshot.activeId) ?? null;
  const isBlank = !tab || tab.status === "blank";
  const link = tab?.links[tab.selectedLink];
  const compact = width < 96;
  const short = height < 24;
  const spinner = SPINNER[spinnerFrame % SPINNER.length] ?? "⠋";
  const loading = tab?.status === "loading";
  const bookmarked = tab ? findBookmark(bookmarks, tab.url) : undefined;
  const showBookmarkBar = bookmarks.length > 0 && width >= 56 && !short;
  const mode = snapshot.starting
    ? "starting"
    : snapshot.error && !snapshot.ready
      ? "error"
      : loading
        ? "loading"
        : !snapshot.visual
          ? "reader"
          : pageFocused
            ? "page keys"
            : "viewport";
  const modeColor =
    mode === "error" ? theme.danger : mode === "loading" || mode === "starting" ? theme.accent : theme.muted;

  const setAddressFocus = useCallback((focused: boolean) => {
    addressFocusedRef.current = focused;
    setAddressFocused(focused);
    if (!focused) inputRef.current?.blur();
  }, []);

  const closePopups = useCallback(() => {
    setMenuOpen(false);
    setBookmarkPopup(null);
  }, []);

  const openAddress = useCallback(() => {
    setPageFocused(false);
    closePopups();
    setAddressFocus(true);
  }, [closePopups, setAddressFocus]);

  const blurAddress = useCallback(() => {
    setAddressFocus(false);
  }, [setAddressFocus]);

  useEffect(() => {
    if (active) void browser.ensureStarted();
  }, [active, browser]);

  useEffect(() => {
    if (!active || !request) return;
    setAddressFocus(false);
    setPageFocused(false);
    setMenuOpen(false);
    setBookmarkPopup(null);
    void browser.navigate(request.url);
    onRequestHandled?.();
  }, [active, browser, onRequestHandled, request?.id, setAddressFocus]);

  useEffect(() => () => browser.dispose(), [browser]);

  // A resize changes the image's fitted cell area. Re-render immediately so the
  // viewport never waits for the next manual refresh.
  useEffect(() => {
    if (!active || !snapshot.visual) return;
    const timer = setTimeout(() => browser.refreshPreview(), 120);
    return () => clearTimeout(timer);
  }, [active, browser, snapshot.visual, width, height]);

  // Keep the picture live while this tab is visible. Hidden browser tabs do no
  // rendering work; interactions also refresh immediately after they settle.
  useEffect(() => {
    if (!active || !snapshot.visual) return;
    const timer = setInterval(() => browser.refreshPreview(), VIEWPORT_REFRESH_MS);
    return () => clearInterval(timer);
  }, [active, browser, snapshot.visual, tab?.id]);

  // Match the logical page to the cell area's aspect so the raster fills the
  // viewport instead of letterboxing with wide side margins.
  const syncViewport = useCallback(() => {
    const image = imageRef.current;
    if (!image || image.width <= 0 || image.height <= 0) return;
    const targetAspect = image.width / (image.height * 2);
    // Keep roughly the 1280px baseline scale as the terminal grows.
    const nextWidth = clamp(Math.round(image.width * (1280 / 120)), 320, 2400);
    const nextHeight = clamp(Math.round(nextWidth / targetAspect), 200, 2000);
    const widthDelta = Math.abs(nextWidth - snapshot.viewport.width) / nextWidth;
    const heightDelta = Math.abs(nextHeight - snapshot.viewport.height) / nextHeight;
    if (widthDelta < 0.06 && heightDelta < 0.06) return;
    browser.setViewport({ width: nextWidth, height: nextHeight });
  }, [browser, snapshot.viewport.height, snapshot.viewport.width]);

  useEffect(() => {
    if (!active || !snapshot.visual || !tab?.preview) return;
    const timer = setTimeout(() => syncViewport(), 0);
    return () => clearTimeout(timer);
  }, [active, snapshot.visual, tab?.preview, syncViewport, width, height]);

  useEffect(() => {
    if (!active) setPageFocused(false);
  }, [active]);

  useEffect(() => {
    setPageFocused(false);
    setMenuOpen(false);
    setBookmarkPopup(null);
  }, [tab?.id, snapshot.visual]);

  useEffect(() => {
    if (!active && addressFocusedRef.current) setAddressFocus(false);
  }, [active, setAddressFocus]);

  useEffect(() => {
    if (addressFocused && active) inputRef.current?.focus();
  }, [addressFocused, active]);

  useEffect(() => {
    if (addressFocused) return;
    setAddress(tab?.url === "about:blank" ? "" : tab?.url ?? "");
  }, [addressFocused, tab?.id, tab?.url]);

  useEffect(() => {
    setBookmarkIndex((index) => Math.min(Math.max(0, bookmarks.length - 1), index));
  }, [bookmarks.length]);

  useEffect(() => {
    pageRef.current?.scrollTo(0);
  }, [tab?.id, tab?.url, tab?.status]);

  useEffect(() => {
    if (!tab) return;
    linksRef.current?.scrollChildIntoView(`browser-link-${tab.id}-${tab.selectedLink}`, {
      align: "nearest",
      inset: 1,
    });
  }, [tab?.id, tab?.selectedLink]);

  useEffect(() => {
    if (!active || !isBlank) return;
    bookmarksRef.current?.scrollChildIntoView(`browser-bookmark-${bookmarkIndex}`, {
      align: "nearest",
      inset: 2,
    });
  }, [active, isBlank, bookmarkIndex]);

  useEffect(() => {
    if (!showBookmarkBar) setBookmarkPopup(null);
  }, [showBookmarkBar]);

  const busy = active && (snapshot.starting || loading);
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => setSpinnerFrame((frame) => frame + 1), 110);
    return () => clearInterval(timer);
  }, [busy]);

  const navigateTo = useCallback(
    (target: string) => {
      closePopups();
      setAddressFocus(false);
      setPageFocused(false);
      void browser.navigate(target);
    },
    [browser, closePopups, setAddressFocus],
  );

  const submitAddress = useCallback(
    (value: string) => {
      const target = value.trim();
      if (target.length === 0) return;
      closePopups();
      void browser.navigate(target);
      setPageFocused(false);
      // Keep the field focused for the rest of this key event; otherwise the
      // same Enter could reach the page handler after focus is released.
      setTimeout(() => {
        if (addressFocusedRef.current) setAddressFocus(false);
      }, 0);
    },
    [browser, closePopups, setAddressFocus],
  );

  const newTab = useCallback(() => {
    closePopups();
    setPageFocused(false);
    setAddressFocus(false);
    void browser.newTab().then((created) => {
      if (!created) return;
      setAddress("");
      setAddressFocus(true);
    });
  }, [browser, closePopups, setAddressFocus]);

  const closeTab = useCallback(
    (id = tab?.id) => {
      if (!id) return;
      closePopups();
      setAddressFocus(false);
      setPageFocused(false);
      browser.closeTab(id);
    },
    [browser, closePopups, setAddressFocus, tab?.id],
  );

  const activateTab = useCallback(
    (id: string) => {
      closePopups();
      setAddressFocus(false);
      setPageFocused(false);
      void browser.activateTab(id);
    },
    [browser, closePopups, setAddressFocus],
  );

  const cycleTab = useCallback(
    (delta: number) => {
      closePopups();
      setAddressFocus(false);
      setPageFocused(false);
      browser.cycleTab(delta);
    },
    [browser, closePopups, setAddressFocus],
  );

  const openInFirefox = useCallback(() => {
    closePopups();
    setAddressFocus(false);
    const url = tab?.url;
    if (!url || url === "about:blank") {
      onNotice("Open a page before handing it to Firefox");
      return;
    }
    if (!commandExists(config.browser.command)) {
      onNotice(`${config.browser.command} is not installed`);
      return;
    }
    if (!openExternal(url, config.browser.command)) {
      onNotice("Could not open Firefox");
      return;
    }
    onNotice("Opened this page in Firefox");
  }, [closePopups, config.browser.command, onNotice, setAddressFocus, tab?.url]);

  const reloadPage = useCallback(() => {
    closePopups();
    setAddressFocus(false);
    setPageFocused(false);
    if (snapshot.error) void browser.ensureStarted();
    else void browser.reload();
  }, [browser, closePopups, setAddressFocus, snapshot.error]);

  const stopLoading = useCallback(() => {
    closePopups();
    setAddressFocus(false);
    setPageFocused(false);
    if (browser.stop()) onNotice("Navigation stopped");
  }, [browser, closePopups, onNotice, setAddressFocus]);

  const goBack = useCallback(() => {
    closePopups();
    setAddressFocus(false);
    setPageFocused(false);
    void browser.back();
  }, [browser, closePopups, setAddressFocus]);

  const goForward = useCallback(() => {
    closePopups();
    setAddressFocus(false);
    setPageFocused(false);
    void browser.forward();
  }, [browser, closePopups, setAddressFocus]);

  const goHome = useCallback(() => {
    navigateTo("about:blank");
  }, [navigateTo]);

  const toggleReader = useCallback(() => {
    if (isBlank) {
      onNotice("Open a page before switching views");
      return;
    }
    closePopups();
    setAddressFocus(false);
    setPageFocused(false);
    const visual = browser.toggleVisual();
    onNotice(visual ? "Interactive viewport" : "Reader view");
  }, [browser, closePopups, isBlank, onNotice, setAddressFocus]);

  const refreshViewport = useCallback(() => {
    closePopups();
    setAddressFocus(false);
    if (browser.refreshPreview()) onNotice("Refreshing viewport");
    else onNotice("Open a page before refreshing the viewport");
  }, [browser, closePopups, onNotice, setAddressFocus]);

  const toggleBookmark = useCallback(() => {
    const url = tab?.url;
    if (!url || url === "about:blank") {
      onNotice("Open a page before bookmarking");
      return;
    }
    if (!/^https?:/i.test(url)) {
      onNotice("Only web pages can be bookmarked");
      return;
    }
    const existing = findBookmark(bookmarks, url);
    const next = existing
      ? bookmarks.filter((bookmark) => bookmark !== existing)
      : [...bookmarks, { title: tab.title?.trim() || hostOf(url), url, group: "Saved" }];
    try {
      saveConfig({ ...config, browser: { ...config.browser, bookmarks: next } });
      onNotice(existing ? "Bookmark removed" : `Bookmarked ${hostOf(url)}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      onNotice(`Could not save the bookmark: ${message}`);
    }
  }, [bookmarks, config, onNotice, tab?.title, tab?.url]);

  const selectBookmark = useCallback(
    (index: number) => {
      const entry = orderedBookmarks[index];
      if (!entry) return;
      setBookmarkIndex(index);
      navigateTo(entry.bookmark.url);
    },
    [navigateTo, orderedBookmarks],
  );

  const followLink = useCallback(
    (index: number) => {
      browser.selectLinkIndex(index);
      void browser.followSelected();
      closePopups();
      setPageFocused(false);
    },
    [browser, closePopups],
  );

  const openMenu = useCallback(() => {
    setAddressFocus(false);
    setPageFocused(false);
    setBookmarkPopup(null);
    setMenuIndex(0);
    setMenuOpen(true);
  }, [setAddressFocus]);

  const openBookmarkPopup = useCallback(
    (title: string, entries: BookmarkEntry[], left: number) => {
      if (entries.length === 0) return;
      setAddressFocus(false);
      setPageFocused(false);
      setMenuOpen(false);
      setBookmarkPopupIndex(0);
      setBookmarkPopup({ title, entries, left });
    },
    [setAddressFocus],
  );

  const clickPage = useCallback(
    (event: MouseEvent) => {
      const point = imagePoint(event, imageRef.current, snapshot.viewport);
      if (!point) return;
      event.preventDefault();
      event.stopPropagation();
      closePopups();
      setPageFocused(true);
      setAddressFocus(false);
      const now = Date.now();
      const previous = lastClickRef.current;
      const double = now - previous.at < 400 && Math.abs(point.x - previous.x) < 8 && Math.abs(point.y - previous.y) < 8;
      lastClickRef.current = { ...point, at: now };
      browser.click(point.x, point.y, {
        button: event.button === 2 ? 2 : event.button === 1 ? 1 : 0,
        double,
      });
    },
    [browser, closePopups, setAddressFocus, snapshot.viewport],
  );

  const hoverPage = useCallback(
    (event: MouseEvent) => {
      const now = Date.now();
      if (now - lastHoverRef.current < 80) return;
      const point = imagePoint(event, imageRef.current, snapshot.viewport);
      if (!point) return;
      lastHoverRef.current = now;
      event.stopPropagation();
      browser.hover(point.x, point.y);
    },
    [browser, snapshot.viewport],
  );

  const scrollPage = useCallback(
    (event: MouseEvent) => {
      const point = imagePoint(event, imageRef.current, snapshot.viewport);
      if (!point || !event.scroll) return;
      event.preventDefault();
      event.stopPropagation();
      closePopups();
      const step = Math.max(1, event.scroll.delta) * 120;
      const deltaX = event.scroll.direction === "left" ? -step : event.scroll.direction === "right" ? step : 0;
      const deltaY = event.scroll.direction === "up" ? -step : event.scroll.direction === "down" ? step : 0;
      setPageFocused(true);
      browser.wheel(point.x, point.y, deltaX, deltaY);
    },
    [browser, closePopups, snapshot.viewport],
  );

  const actions: ActionItem[] = [
    {
      label: bookmarked ? "Remove bookmark" : "Bookmark page",
      hint: "b",
      disabled: isBlank,
      run: toggleBookmark,
    },
    { label: snapshot.visual ? "Reader view" : "Interactive view", hint: "v", disabled: isBlank, run: toggleReader },
    { label: "Open in Firefox", hint: "o", disabled: isBlank, run: openInFirefox },
    {
      label: "Refresh viewport",
      hint: "Shift+V",
      disabled: !snapshot.visual || isBlank || tab?.status !== "ready",
      run: refreshViewport,
    },
    { label: "Reload", hint: "r", disabled: isBlank, run: reloadPage },
    { label: "New tab", hint: "t", disabled: false, run: newTab },
    { label: "Close tab", hint: "w", disabled: !tab, run: () => closeTab() },
    { label: "Keyboard shortcuts", hint: "?", disabled: false, run: onHelp },
  ];

  const runAction = useCallback(
    (index: number) => {
      const action = actions[Math.min(index, actions.length - 1)];
      if (!action || action.disabled) return;
      setMenuOpen(false);
      action.run();
    },
    [actions],
  );

  useModuleKeyboard(active, (key) => {
    if (!active || key.eventType === "release") return;
    const name = key.name.toLowerCase();

    if (addressFocusedRef.current) {
      if (name === "escape") {
        key.stopPropagation();
        blurAddress();
      }
      return;
    }

    if (menuOpen) {
      key.stopPropagation();
      if (name === "escape" || name === "m") {
        setMenuOpen(false);
        return;
      }
      if (name === "j" || name === "down") {
        setMenuIndex((index) => Math.min(actions.length - 1, index + 1));
        return;
      }
      if (name === "k" || name === "up") {
        setMenuIndex((index) => Math.max(0, index - 1));
        return;
      }
      if (name === "return") runAction(menuIndex);
      return;
    }

    if (bookmarkPopup) {
      key.stopPropagation();
      if (name === "escape") {
        setBookmarkPopup(null);
        return;
      }
      if (name === "j" || name === "down") {
        setBookmarkPopupIndex((index) => Math.min(bookmarkPopup.entries.length - 1, index + 1));
        return;
      }
      if (name === "k" || name === "up") {
        setBookmarkPopupIndex((index) => Math.max(0, index - 1));
        return;
      }
      if (name === "return") {
        const entry = bookmarkPopup.entries[Math.min(bookmarkPopupIndex, bookmarkPopup.entries.length - 1)];
        if (entry) navigateTo(entry.bookmark.url);
      }
      return;
    }

    if (pageFocused) {
      if (name === "escape") {
        key.stopPropagation();
        setPageFocused(false);
        onNotice("Browser controls");
        return;
      }
      if (key.ctrl && name === "l") {
        key.stopPropagation();
        openAddress();
        return;
      }
      if (tab?.status === "ready" && !isBlank) {
        key.stopPropagation();
        const input = browserKeyFor(key);
        if (input) browser.sendKey(input);
        else if (key.sequence) browser.typeText(key.sequence);
        return;
      }
      setPageFocused(false);
    }

    if (name === "escape" && loading) {
      key.stopPropagation();
      stopLoading();
      return;
    }
    if (name === "?") {
      key.stopPropagation();
      onHelp();
      return;
    }
    if (name === "u" || name === "/") {
      key.stopPropagation();
      openAddress();
      return;
    }
    if (name === "t") {
      key.stopPropagation();
      newTab();
      return;
    }
    if (name === "w" || name === "x") {
      key.stopPropagation();
      closeTab();
      return;
    }
    if (name === "[") {
      key.stopPropagation();
      cycleTab(-1);
      return;
    }
    if (name === "]") {
      key.stopPropagation();
      cycleTab(1);
      return;
    }
    if (/^[1-9]$/.test(name)) {
      key.stopPropagation();
      browser.activateIndex(Number(name) - 1);
      return;
    }
    if (name === "v" && key.shift) {
      key.stopPropagation();
      refreshViewport();
      return;
    }
    if (name === "v") {
      key.stopPropagation();
      toggleReader();
      return;
    }
    if (name === "m") {
      key.stopPropagation();
      openMenu();
      return;
    }
    if (name === "b") {
      key.stopPropagation();
      toggleBookmark();
      return;
    }
    if (name === "f" && snapshot.visual && !isBlank) {
      key.stopPropagation();
      setPageFocused(true);
      onNotice("Page focused · Esc returns to browser controls");
      return;
    }
    if (name === "o") {
      key.stopPropagation();
      openInFirefox();
      return;
    }
    if (name === "r") {
      key.stopPropagation();
      reloadPage();
      return;
    }
    if (name === "h" || name === "left") {
      key.stopPropagation();
      goBack();
      return;
    }
    if (name === "l" || name === "right") {
      key.stopPropagation();
      goForward();
      return;
    }
    if (name === "g" && key.shift) {
      key.stopPropagation();
      pageRef.current?.scrollTo(Infinity);
      return;
    }
    if (name === "g") {
      key.stopPropagation();
      pageRef.current?.scrollTo(0);
      return;
    }
    if (name === "pageup" || (name === "k" && key.shift)) {
      key.stopPropagation();
      pageRef.current?.scrollBy(-8);
      return;
    }
    if (name === "pagedown" || (name === "j" && key.shift)) {
      key.stopPropagation();
      pageRef.current?.scrollBy(8);
      return;
    }

    if (isBlank) {
      if (name === "j" || name === "down") {
        key.stopPropagation();
        setBookmarkIndex((index) => Math.min(bookmarks.length - 1, index + 1));
        return;
      }
      if (name === "k" || name === "up") {
        key.stopPropagation();
        setBookmarkIndex((index) => Math.max(0, index - 1));
        return;
      }
      if (name === "return") {
        key.stopPropagation();
        selectBookmark(bookmarkIndex);
      }
      return;
    }

    if (name === "j" || name === "down") {
      key.stopPropagation();
      browser.selectLink(1);
      return;
    }
    if (name === "k" || name === "up") {
      key.stopPropagation();
      browser.selectLink(-1);
      return;
    }
    if (name === "return") {
      key.stopPropagation();
      void browser.followSelected();
    }
  });

  const pageText = tab?.text?.trim()
    ? tab.text
    : tab?.status === "ready"
      ? "No readable text on this page."
      : "";
  const popupWidth = Math.min(46, Math.max(24, width - 4));
  const popupLeft = bookmarkPopup
    ? clamp(bookmarkPopup.left, 1, Math.max(1, width - popupWidth - 1))
    : 1;
  const popupHeight = Math.max(3, Math.min(11, height - 9)) + 3;
  const actionsHeight = Math.max(3, Math.min(9, height - 8)) + 3;
  const selectedAction = Math.min(menuIndex, Math.max(0, actions.length - 1));
  const selectedPopup = bookmarkPopup
    ? Math.min(bookmarkPopupIndex, Math.max(0, bookmarkPopup.entries.length - 1))
    : 0;

  return (
    <box flexGrow={1} flexDirection="column" backgroundColor={theme.bg}>
      <TabStrip
        tabs={snapshot.tabs}
        activeId={snapshot.activeId}
        width={width}
        spinner={spinner}
        onActivate={activateTab}
        onClose={closeTab}
        onNewTab={newTab}
        onCycle={cycleTab}
      />
      <box height={1} flexShrink={0}>
        <text fg={theme.border}>{truncate("─".repeat(Math.max(0, width)), width)}</text>
      </box>

      <Toolbar
        width={width}
        address={address}
        addressFocused={addressFocused}
        inputRef={inputRef}
        tab={tab}
        loading={loading}
        bookmarked={bookmarked !== undefined}
        visual={snapshot.visual}
        onAddressChange={setAddress}
        onAddressSubmit={submitAddress}
        onAddressFocus={openAddress}
        onBack={goBack}
        onForward={goForward}
        onReload={reloadPage}
        onStop={stopLoading}
        onHome={goHome}
        onBookmark={toggleBookmark}
        onReader={toggleReader}
        onMenu={openMenu}
      />

      {showBookmarkBar ? (
        <BookmarkBar
          groups={groups}
          width={width}
          compact={compact}
          onOpen={navigateTo}
          onOpenGroup={(group, left) => openBookmarkPopup(group.label || "Bookmarks", group.entries, left)}
          onOpenOverflow={(entries, left) => openBookmarkPopup("More bookmarks", entries, left)}
        />
      ) : null}

      <box flexGrow={1} minHeight={1} flexDirection="column">
        {snapshot.starting ? (
          <LoadingContent
            title="Starting tinybrowser"
            detail="The engine runs in-process; no external browser is launched."
            spinner={spinner}
            width={width}
          />
        ) : snapshot.error && !snapshot.ready ? (
          <ErrorContent
            title="Browser engine unavailable"
            message={snapshot.error}
            hint="Press r to try again. Pages stay in Mimir; no Firefox is launched."
            width={width}
          />
        ) : isBlank ? (
          <StartScreen
            groups={groups}
            total={bookmarks.length}
            selected={bookmarkIndex}
            width={width}
            short={short}
            scrollRef={bookmarksRef}
            onSelect={selectBookmark}
          />
        ) : tab?.status === "loading" ? (
          <LoadingContent
            title="Loading"
            detail="tinybrowser is fetching and laying out the document."
            spinner={spinner}
            width={width}
            target={hostOf(tab.url)}
          />
        ) : tab?.status === "error" && !tab.text ? (
          <ErrorContent
            title="This page did not load"
            message={tab.message ?? "The page did not finish loading."}
            hint="r retry · u another address · o Firefox"
            width={width}
          />
        ) : snapshot.visual ? (
          <box flexGrow={1} minHeight={1}>
            {tab?.preview ? (
              <image
                ref={imageRef}
                source={tab.preview}
                fit="fit"
                flexGrow={1}
                flexBasis={0}
                width="100%"
                minHeight={1}
                onMouseDown={clickPage}
                onMouseMove={hoverPage}
                onMouseScroll={scrollPage}
                onSizeChange={() => {
                  if (active && snapshot.visual) syncViewport();
                }}
              />
            ) : tab?.previewLoading ? (
              <LoadingContent
                title="Rendering viewport"
                detail="tinybrowser is painting the page into the terminal."
                spinner={spinner}
                width={width}
              />
            ) : (
              <ErrorContent
                title="No rendered frame yet"
                message={tab?.previewError ?? "The page is loaded but the viewport has not painted."}
                hint="Shift+V render again · v reader view"
                width={width}
              />
            )}
          </box>
        ) : (
          <ReaderContent
            tab={tab}
            width={width}
            pageText={pageText}
            pageRef={pageRef}
            linksRef={linksRef}
            onFollow={followLink}
          />
        )}
      </box>

      <StatusBar
        width={width}
        compact={compact}
        addressFocused={addressFocused}
        pageFocused={pageFocused}
        menuOpen={menuOpen}
        popupOpen={bookmarkPopup !== null}
        isBlank={isBlank}
        visual={snapshot.visual}
        mode={mode}
        modeColor={modeColor}
        tabCount={snapshot.tabs.length}
        link={link}
        links={tab?.links.length ?? 0}
        httpStatus={tab?.httpStatus}
      />

      {menuOpen ? (
        <FloatingMenu
          title="Browser actions"
          items={actions.map((action) => ({
            label: action.label,
            hint: action.hint,
            disabled: action.disabled,
            run: () => {},
          }))}
          selected={selectedAction}
          right={1}
          top={5}
          width={Math.min(34, Math.max(24, width - 4))}
          height={actionsHeight}
          idPrefix="browser-action"
          onSelect={setMenuIndex}
          onActivate={runAction}
        />
      ) : null}

      {bookmarkPopup ? (
        <FloatingMenu
          title={bookmarkPopup.title}
          items={bookmarkPopup.entries.map((entry) => ({
            label: entry.bookmark.title,
            hint: hostOf(entry.bookmark.url),
            run: () => navigateTo(entry.bookmark.url),
          }))}
          selected={selectedPopup}
          left={popupLeft}
          top={6}
          width={popupWidth}
          height={Math.min(popupHeight, 3 + bookmarkPopup.entries.length)}
          idPrefix="browser-bookmark-popup"
          onSelect={setBookmarkPopupIndex}
          onActivate={(index) => {
            const entry = bookmarkPopup.entries[index];
            if (entry) navigateTo(entry.bookmark.url);
          }}
        />
      ) : null}
    </box>
  );
}

function TabStrip({
  tabs,
  activeId,
  width,
  spinner,
  onActivate,
  onClose,
  onNewTab,
  onCycle,
}: {
  tabs: readonly BrowserTabView[];
  activeId: string | null;
  width: number;
  spinner: string;
  onActivate: (id: string) => void;
  onClose: (id: string) => void;
  onNewTab: () => void;
  onCycle: (delta: number) => void;
}) {
  const activeIndex = Math.max(0, tabs.findIndex((tab) => tab.id === activeId));
  const available = Math.max(TAB_MIN_WIDTH, width - 6);
  const maxVisible = Math.max(1, Math.floor(available / TAB_MIN_WIDTH));
  const window = visibleTabWindow(tabs, activeIndex, maxVisible);
  const hiddenWidth = (window.hiddenBefore > 0 ? 3 : 0) + (window.hiddenAfter > 0 ? 3 : 0);
  const perTab = Math.max(
    TAB_MIN_WIDTH,
    Math.min(TAB_MAX_WIDTH, Math.floor((available - hiddenWidth) / Math.max(1, window.items.length))),
  );

  return (
    <box
      height={1}
      flexShrink={0}
      flexDirection="row"
      backgroundColor={theme.surfaceSoft}
      paddingLeft={1}
      overflow="hidden"
    >
      {window.hiddenBefore > 0 ? (
        <TabCycle direction={-1} count={window.hiddenBefore} onPress={() => onCycle(-1)} />
      ) : null}
      {window.items.map(({ item }) => {
        const active = item.id === activeId;
        const loading = item.status === "loading";
        const error = item.status === "error";
        const showClose = active && tabs.length > 1 && perTab >= 12;
        const closeReserve = perTab >= 12 && tabs.length > 1 ? 2 : 0;
        const titleWidth = Math.max(0, perTab - 4 - closeReserve);
        const badge = error ? "!" : siteMonogram(item.url);
        return (
          <box
            key={item.id}
            width={perTab}
            height={1}
            flexShrink={0}
            flexDirection="row"
            backgroundColor={active ? theme.surface : undefined}
            onMouseDown={(event) => {
              event.stopPropagation();
              onActivate(item.id);
            }}
          >
            <text fg={active ? theme.accent : theme.dim}>{active ? "▎" : " "}</text>
            <text
              fg={loading ? theme.accent : error ? theme.danger : active ? theme.accent : theme.muted}
              bg={active ? theme.surfaceSoft : undefined}
            >
              {loading ? spinner : badge}
            </text>
            <text fg={theme.dim}> </text>
            {titleWidth > 0 ? (
              <text fg={error ? theme.danger : active ? theme.fgStrong : theme.muted}>
                {truncate(item.title || "New tab", titleWidth)}
              </text>
            ) : null}
            {showClose ? (
              <box
                width={2}
                height={1}
                flexShrink={0}
                onMouseDown={(event) => {
                  event.stopPropagation();
                  onClose(item.id);
                }}
              >
                <text fg={theme.dim}> ×</text>
              </box>
            ) : closeReserve > 0 ? (
              <box width={closeReserve} height={1} flexShrink={0} />
            ) : null}
          </box>
        );
      })}
      <box
        width={3}
        height={1}
        flexShrink={0}
        alignItems="center"
        justifyContent="center"
        onMouseDown={(event) => {
          event.stopPropagation();
          onNewTab();
        }}
      >
        <text fg={theme.muted}>+</text>
      </box>
      {window.hiddenAfter > 0 ? (
        <TabCycle direction={1} count={window.hiddenAfter} onPress={() => onCycle(1)} />
      ) : null}
      <box flexGrow={1} />
    </box>
  );
}

function TabCycle({ direction, count, onPress }: { direction: -1 | 1; count: number; onPress: () => void }) {
  return (
    <box
      width={3}
      height={1}
      flexShrink={0}
      alignItems="center"
      justifyContent="center"
      onMouseDown={(event) => {
        event.stopPropagation();
        onPress();
      }}
    >
      <text fg={theme.dim}>{direction < 0 ? `‹${count}` : `${count}›`}</text>
    </box>
  );
}

function Toolbar({
  width,
  address,
  addressFocused,
  inputRef,
  tab,
  loading,
  bookmarked,
  visual,
  onAddressChange,
  onAddressSubmit,
  onAddressFocus,
  onBack,
  onForward,
  onReload,
  onStop,
  onHome,
  onBookmark,
  onReader,
  onMenu,
}: {
  width: number;
  address: string;
  addressFocused: boolean;
  inputRef: RefObject<InputRenderable | null>;
  tab: BrowserTabView | null;
  loading: boolean;
  bookmarked: boolean;
  visual: boolean;
  onAddressChange: (value: string) => void;
  onAddressSubmit: (value: string) => void;
  onAddressFocus: () => void;
  onBack: () => void;
  onForward: () => void;
  onReload: () => void;
  onStop: () => void;
  onHome: () => void;
  onBookmark: () => void;
  onReader: () => void;
  onMenu: () => void;
}) {
  const compact = width < 92;
  const blank = !tab || tab.status === "blank";
  const kind = targetKind(address);
  const security = urlSecurity(tab?.url ?? "");
  const securityGlyph = securityGlyphFor(security);
  const securityColor = securityColorFor(security);
  const rightLabel = addressFocused
    ? kind === "search"
      ? "search ↵"
      : kind === "url"
        ? "url ↵"
        : "↵"
    : "u";
  const showLabel = width >= 64 || addressFocused;

  return (
    <box flexDirection="row" height={3} flexShrink={0} paddingLeft={1} paddingRight={1}>
      <ToolButton label="‹" enabled={tab?.canGoBack === true} width={compact ? 2 : 3} onPress={onBack} />
      <ToolButton label="›" enabled={tab?.canGoForward === true} width={compact ? 2 : 3} onPress={onForward} />
      <ToolButton
        label={loading ? "×" : "⟳"}
        enabled={loading || !blank}
        width={compact ? 2 : 3}
        onPress={loading ? onStop : onReload}
      />
      <ToolButton label="⌂" enabled={!blank} width={compact ? 2 : 3} onPress={onHome} />
      <box width={1} />
      <box
        flexGrow={1}
        minWidth={12}
        height={3}
        border
        borderStyle="single"
        borderColor={addressFocused ? theme.accent : theme.border}
        backgroundColor={theme.surfaceSoft}
        paddingLeft={1}
        paddingRight={1}
        onMouseDown={onAddressFocus}
      >
        <box flexDirection="row" height={1} alignItems="center">
          <text fg={securityColor}>{securityGlyph}</text>
          <box width={1} />
          <input
            ref={inputRef}
            flexGrow={1}
            value={address}
            focused={addressFocused}
            onMouseDown={onAddressFocus}
            placeholder="Search or enter address"
            onInput={onAddressChange}
            onSubmit={onAddressSubmit}
            backgroundColor={theme.surfaceSoft}
            textColor={theme.fg}
            focusedTextColor={theme.fgStrong}
            placeholderColor={theme.dim}
            cursorColor={theme.accent}
          />
          {showLabel ? (
            <text fg={addressFocused ? theme.accent : theme.dim}>{rightLabel}</text>
          ) : (
            <text fg={theme.dim}>{addressFocused ? "↵" : "u"}</text>
          )}
        </box>
      </box>
      <box width={1} />
      <ToolButton
        label={bookmarked ? "★" : "☆"}
        enabled={!blank}
        active={bookmarked}
        width={compact ? 2 : 3}
        onPress={onBookmark}
      />
      <ToolButton
        label="▤"
        enabled={!blank}
        active={!blank && !visual}
        width={compact ? 2 : 3}
        onPress={onReader}
      />
      <ToolButton label="⋯" enabled width={compact ? 2 : 3} onPress={onMenu} />
    </box>
  );
}

function ToolButton({
  label,
  enabled,
  active,
  width,
  onPress,
}: {
  label: string;
  enabled: boolean;
  active?: boolean;
  width: number;
  onPress: () => void;
}) {
  const [hover, setHover] = useState(false);
  return (
    <box
      width={width}
      height={3}
      flexShrink={0}
      alignItems="center"
      justifyContent="center"
      backgroundColor={hover && enabled ? theme.surfaceSoft : undefined}
      onMouseOver={() => setHover(true)}
      onMouseOut={() => setHover(false)}
      onMouseDown={(event) => {
        event.stopPropagation();
        if (enabled) onPress();
      }}
    >
      <text fg={!enabled ? theme.dim : active ? theme.accent : hover ? theme.fgStrong : theme.muted}>{label}</text>
    </box>
  );
}

function securityGlyphFor(security: UrlSecurity): string {
  if (security === "secure") return "⬢";
  if (security === "insecure") return "⬡";
  if (security === "local") return "◇";
  return "○";
}

function securityColorFor(security: UrlSecurity): string {
  if (security === "secure") return theme.accent;
  if (security === "insecure") return theme.warning ?? theme.hot ?? theme.accent;
  return theme.dim;
}

type BarItem =
  | { kind: "folder"; key: string; width: number; label: string; group: BookmarkGroup }
  | { kind: "link"; key: string; width: number; label: string; entry: BookmarkEntry }
  | { kind: "overflow"; key: string; width: number; entries: BookmarkEntry[] };

function BookmarkBar({
  groups,
  width,
  compact,
  onOpen,
  onOpenGroup,
  onOpenOverflow,
}: {
  groups: readonly BookmarkGroup[];
  width: number;
  compact: boolean;
  onOpen: (url: string) => void;
  onOpenGroup: (group: BookmarkGroup, left: number) => void;
  onOpenOverflow: (entries: BookmarkEntry[], left: number) => void;
}) {
  const limit = Math.max(6, width - 2);
  const folders = groups.filter((group) => group.label.length > 0);
  const loose = groups.find((group) => group.label.length === 0)?.entries ?? [];
  const items: BarItem[] = [];
  const hidden: BookmarkEntry[] = [];
  let used = 2;
  let overflowed = false;

  folders.forEach((group, folderIndex) => {
    if (overflowed) {
      hidden.push(...group.entries);
      return;
    }
    const label = truncate(group.label, compact ? 8 : 14);
    const chipWidth = Array.from(label).length + String(group.entries.length).length + 5;
    const advance = chipWidth + (items.length > 0 ? 1 : 0);
    const remaining = folders.length - folderIndex - 1 + (loose.length > 0 ? 1 : 0);
    const reserve = remaining > 0 ? 8 : 0;
    if (used + advance + reserve <= limit) {
      items.push({
        kind: "folder",
        key: `${group.label}-${group.entries[0]?.index ?? folderIndex}`,
        width: chipWidth,
        label,
        group,
      });
      used += advance;
    } else {
      overflowed = true;
      hidden.push(...group.entries);
    }
  });

  if (overflowed) {
    hidden.push(...loose);
  } else {
    for (const entry of loose) {
      const label = truncate(entry.bookmark.title, compact ? 8 : 14);
      const chipWidth = Array.from(label).length + 4;
      const advance = chipWidth + (items.length > 0 ? 1 : 0);
      const reserve = entry.index < loose.length - 1 ? 8 : 0;
      if (used + advance + reserve <= limit) {
        items.push({
          kind: "link",
          key: `${entry.bookmark.url}-${entry.index}`,
          width: chipWidth,
          label,
          entry,
        });
        used += advance;
      } else {
        hidden.push(entry);
      }
    }
  }

  if (hidden.length > 0) {
    const count = String(hidden.length);
    items.push({ kind: "overflow", key: "overflow", width: count.length + 4, entries: hidden });
  }

  return (
    <box
      flexDirection="row"
      height={1}
      flexShrink={0}
      backgroundColor={theme.surfaceSoft}
      paddingLeft={1}
      paddingRight={1}
      overflow="hidden"
    >
      <text fg={theme.accent}>★</text>
      <box width={1} />
      {items.map((item, index) => (
        <box key={item.key} flexDirection="row" flexShrink={0}>
          {index > 0 ? <box width={1} /> : null}
          {item.kind === "folder" ? (
            <BarChip
              width={item.width}
              onPress={(event) => onOpenGroup(item.group, event.x - 2)}
            >
              <text>
                <span fg={theme.accent}>▸</span>
                <span fg={theme.muted}> {item.label}</span>
                <span fg={theme.dim}> {item.group.entries.length}</span>
              </text>
            </BarChip>
          ) : item.kind === "link" ? (
            <BarChip width={item.width} onPress={() => onOpen(item.entry.bookmark.url)}>
              <text>
                <span fg={theme.accent}>{siteMonogram(item.entry.bookmark.url)}</span>
                <span fg={theme.muted}> {item.label}</span>
              </text>
            </BarChip>
          ) : (
            <BarChip
              width={item.width}
              onPress={(event) => onOpenOverflow(item.entries, event.x - 2)}
            >
              <text>
                <span fg={theme.accent}>⋯</span>
                <span fg={theme.dim}> {item.entries.length}</span>
              </text>
            </BarChip>
          )}
        </box>
      ))}
      <box flexGrow={1} />
    </box>
  );
}

function BarChip({
  width,
  children,
  onPress,
}: {
  width: number;
  children: ReactNode;
  onPress: (event: MouseEvent) => void;
}) {
  const [hover, setHover] = useState(false);
  return (
    <box
      width={width}
      height={1}
      flexShrink={0}
      paddingLeft={1}
      paddingRight={1}
      backgroundColor={hover ? theme.surface : undefined}
      onMouseOver={() => setHover(true)}
      onMouseOut={() => setHover(false)}
      onMouseDown={(event) => {
        event.stopPropagation();
        onPress(event);
      }}
    >
      {children}
    </box>
  );
}

function StatusBar({
  width,
  compact,
  addressFocused,
  pageFocused,
  menuOpen,
  popupOpen,
  isBlank,
  visual,
  mode,
  modeColor,
  tabCount,
  link,
  links,
  httpStatus,
}: {
  width: number;
  compact: boolean;
  addressFocused: boolean;
  pageFocused: boolean;
  menuOpen: boolean;
  popupOpen: boolean;
  isBlank: boolean;
  visual: boolean;
  mode: string;
  modeColor: string;
  tabCount: number;
  link?: { url: string };
  links: number;
  httpStatus?: number;
}) {
  let hints: Array<[string, string]>;
  if (menuOpen || popupOpen) {
    hints = [
      ["j k", "move"],
      ["↵", "run"],
      ["esc", "close"],
    ];
  } else if (addressFocused) {
    hints = [
      ["↵", "go"],
      ["esc", "cancel"],
      ["type", "search or URL"],
    ];
  } else if (pageFocused) {
    hints = [
      ["esc", "controls"],
      ["Ctrl+L", "address"],
      ["Shift+V", "refresh"],
    ];
  } else if (isBlank) {
    hints = [
      ["j k", "choose"],
      ["↵", "open"],
      ["u", "address"],
      ["t", "new tab"],
    ];
  } else if (visual) {
    hints = [
      ["f", "page keys"],
      ["u", "address"],
      ["v", "reader"],
      ["m", "actions"],
    ];
  } else {
    hints = [
      ["j k", "links"],
      ["↵", "open"],
      ["v", "viewport"],
      ["m", "actions"],
    ];
  }
  const visibleHints = hints.slice(0, compact ? 3 : hints.length);
  const showDetail = width >= 110;

  return (
    <box
      height={1}
      flexShrink={0}
      flexDirection="row"
      backgroundColor={theme.surfaceSoft}
      paddingLeft={1}
      paddingRight={1}
    >
      <text fg={theme.dim} wrapMode="none">
        {visibleHints.map(([key, label], index) => (
          <span key={`${key}-${label}`}>
            {index > 0 ? " · " : ""}
            <span fg={theme.fgStrong}>{key}</span> {label}
          </span>
        ))}
      </text>
      <box flexGrow={1} />
      <box flexShrink={0} maxWidth={Math.max(12, Math.floor(width / 2))}>
        <text fg={theme.dim} wrapMode="none">
          {link && !isBlank && !visual ? (
            <span fg={theme.dim}>{truncate(link.url, Math.max(8, Math.floor(width / 3)))}</span>
          ) : (
            <span>
              <span fg={theme.accent}>tinybrowser</span>
              <span> · </span>
              <span fg={modeColor}>{mode}</span>
              {showDetail && !isBlank ? (
                <>
                  <span> · {tabCount} tab{tabCount === 1 ? "" : "s"}</span>
                  <span> · {links} links</span>
                </>
              ) : null}
              {showDetail && httpStatus ? <span> · HTTP {httpStatus}</span> : null}
            </span>
          )}
        </text>
      </box>
    </box>
  );
}

function FloatingMenu({
  title,
  items,
  selected,
  left,
  right,
  top,
  width,
  height,
  idPrefix,
  onSelect,
  onActivate,
}: {
  title: string;
  items: readonly MenuItem[];
  selected: number;
  left?: number;
  right?: number;
  top: number;
  width: number;
  height: number;
  idPrefix: string;
  onSelect: (index: number) => void;
  onActivate: (index: number) => void;
}) {
  const scrollRef = useRef<ScrollBoxRenderable | null>(null);
  useEffect(() => {
    scrollRef.current?.scrollChildIntoView(`${idPrefix}-${selected}`, { align: "nearest", inset: 1 });
  }, [idPrefix, selected]);

  return (
    <box
      position="absolute"
      left={left}
      right={right}
      top={top}
      width={width}
      height={height}
      zIndex={60}
      border
      borderStyle="single"
      borderColor={theme.borderActive}
      backgroundColor={theme.surface}
      flexDirection="column"
    >
      <box
        height={1}
        flexShrink={0}
        flexDirection="row"
        backgroundColor={theme.surfaceSoft}
        paddingLeft={1}
        paddingRight={1}
      >
        <text fg={theme.muted}>{truncate(title, Math.max(4, width - 3))}</text>
        <box flexGrow={1} />
        <text fg={theme.dim}>{items.length}</text>
      </box>
      <scrollbox ref={scrollRef} flexGrow={1} minHeight={1} scrollY verticalScrollbarOptions={MENU_SCROLLBAR_OPTIONS}>
        {items.map((item, index) => {
          const active = index === selected;
          const labelWidth = Math.max(4, width - 10 - (item.hint ? Math.min(10, item.hint.length) : 0));
          return (
            <box
              key={`${idPrefix}-${index}`}
              id={`${idPrefix}-${index}`}
              height={1}
              flexShrink={0}
              flexDirection="row"
              backgroundColor={active ? theme.surfaceSoft : undefined}
              paddingLeft={1}
              paddingRight={1}
              onMouseOver={() => onSelect(index)}
              onMouseDown={(event) => {
                event.stopPropagation();
                if (!item.disabled) onActivate(index);
              }}
            >
              <text fg={item.disabled ? theme.dim : active ? theme.fgStrong : theme.fg}>
                <span fg={active ? theme.accent : theme.dim}>{active ? "▸ " : "  "}</span>
                {truncate(item.label, labelWidth)}
              </text>
              {item.hint ? (
                <>
                  <box flexGrow={1} />
                  <text fg={theme.dim}>{truncate(item.hint, 10)}</text>
                </>
              ) : null}
            </box>
          );
        })}
      </scrollbox>
    </box>
  );
}

function StartScreen({
  groups,
  total,
  selected,
  width,
  short,
  scrollRef,
  onSelect,
}: {
  groups: readonly BookmarkGroup[];
  total: number;
  selected: number;
  width: number;
  short: boolean;
  scrollRef: React.RefObject<ScrollBoxRenderable | null>;
  onSelect: (index: number) => void;
}) {
  return (
    <box flexGrow={1} flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1}>
      <box height={1} flexShrink={0} flexDirection="row">
        <text fg={theme.accent}>◍</text>
        <text fg={theme.fgStrong}> New tab</text>
        <box flexGrow={1} />
        <text fg={theme.dim}>tinybrowser</text>
      </box>
      {short ? null : (
        <text fg={theme.muted}>Type an address above, or choose a bookmark.</text>
      )}
      <box height={1} flexShrink={0} flexDirection="row">
        <text fg={theme.dim}>BOOKMARKS</text>
        <text fg={theme.dim}> · {total}</text>
      </box>
      <scrollbox ref={scrollRef} flexGrow={1} minHeight={1} scrollY verticalScrollbarOptions={SCROLLBAR_OPTIONS}>
        {total === 0 ? (
          <text fg={theme.dim}>No bookmarks yet. Open a page and press b to save it.</text>
        ) : (
          <BookmarkGrid groups={groups} selected={selected} width={width} onSelect={onSelect} />
        )}
      </scrollbox>
    </box>
  );
}

function BookmarkGrid({
  groups,
  selected,
  width,
  onSelect,
}: {
  groups: readonly BookmarkGroup[];
  selected: number;
  width: number;
  onSelect: (index: number) => void;
}) {
  const columns = width >= 120 ? 3 : width >= 76 ? 2 : 1;
  const gap = 2;
  const cellWidth = Math.max(14, Math.floor((width - 6 - (columns - 1) * gap) / columns));
  const showHost = cellWidth >= 32 && width >= 76;
  const hostWidth = Math.min(16, Math.max(8, Math.floor(cellWidth / 3)));
  const titleWidth = showHost
    ? Math.max(6, cellWidth - 2 - 4 - hostWidth - 1)
    : Math.max(6, cellWidth - 2 - 4);
  const ordered = groups.flatMap((group) => group.entries);

  return (
    <box flexDirection="column">
      {groups.map((group, groupIndex) => {
        const rows = Array.from({ length: Math.ceil(group.entries.length / columns) }, (_, row) =>
          group.entries.slice(row * columns, row * columns + columns),
        );
        return (
          <box key={`${group.label}-${groupIndex}`} flexDirection="column">
            {groupIndex > 0 ? <box height={1} /> : null}
            {group.label ? (
              <box height={1} flexShrink={0} flexDirection="row">
                <text fg={theme.dim}>{group.label.toUpperCase()}</text>
                <text fg={theme.dim}> · {group.entries.length}</text>
              </box>
            ) : null}
            {rows.map((row, rowIndex) => (
              <box key={rowIndex} flexDirection="row" height={1} gap={gap}>
                {row.map((entry) => {
                  const visualIndex = ordered.indexOf(entry);
                  const active = visualIndex === selected;
                  return (
                    <box
                      key={`${entry.bookmark.url}-${entry.index}`}
                      id={`browser-bookmark-${visualIndex}`}
                      width={cellWidth}
                      height={1}
                      flexShrink={0}
                      flexDirection="row"
                      backgroundColor={active ? theme.surface : undefined}
                      paddingLeft={1}
                      paddingRight={1}
                      onMouseDown={(event) => {
                        event.stopPropagation();
                        onSelect(visualIndex);
                      }}
                    >
                      <text fg={active ? theme.accent : theme.dim}>{active ? "▸ " : "  "}</text>
                      <text fg={active ? theme.accent : theme.muted} bg={active ? theme.surfaceSoft : undefined}>
                        {siteMonogram(entry.bookmark.url)}
                      </text>
                      <text fg={theme.dim}> </text>
                      <text fg={active ? theme.fgStrong : theme.fg}>
                        {truncate(entry.bookmark.title, titleWidth)}
                      </text>
                      {showHost ? (
                        <>
                          <box flexGrow={1} />
                          <text fg={theme.dim}>{truncate(hostOf(entry.bookmark.url), hostWidth)}</text>
                        </>
                      ) : null}
                    </box>
                  );
                })}
                {row.length < columns ? <box flexGrow={1} /> : null}
              </box>
            ))}
          </box>
        );
      })}
    </box>
  );
}

function ReaderContent({
  tab,
  width,
  pageText,
  pageRef,
  linksRef,
  onFollow,
}: {
  tab: BrowserTabView | null;
  width: number;
  pageText: string;
  pageRef: React.RefObject<ScrollBoxRenderable | null>;
  linksRef: React.RefObject<ScrollBoxRenderable | null>;
  onFollow: (index: number) => void;
}) {
  const railWidth = width >= 120 ? 34 : 28;
  const showRail = width >= 86;
  const readingWidth = Math.max(
    30,
    Math.min(100, width - (showRail ? railWidth + 9 : 6)),
  );
  const linkTitleWidth = Math.max(8, railWidth - 7);

  return (
    <box flexGrow={1} flexDirection="column" minHeight={1}>
      <box height={1} flexShrink={0} flexDirection="row" paddingLeft={2} paddingRight={2}>
        <text fg={theme.accent}>▤</text>
        <text fg={theme.fgStrong}> Reader</text>
        <text fg={theme.dim}> · {truncate(hostOf(tab?.url ?? ""), Math.max(12, width - 32))}</text>
        {tab?.textTruncated ? <text fg={theme.dim}> · truncated</text> : null}
        <box flexGrow={1} />
        <text fg={theme.dim}>{tab?.links.length ?? 0} links</text>
      </box>
      <box flexGrow={1} minHeight={1} flexDirection="row" justifyContent="center">
        <box width={readingWidth} flexShrink={0} paddingLeft={2} paddingRight={2}>
          <scrollbox ref={pageRef} flexGrow={1} minHeight={1} scrollY verticalScrollbarOptions={SCROLLBAR_OPTIONS}>
            <text wrapMode="word" fg={theme.fg} bg={theme.bg} selectable>
              {pageText}
            </text>
          </scrollbox>
        </box>
        {showRail ? (
          <>
            <box width={1} flexShrink={0}>
              <text fg={theme.border}>│</text>
            </box>
            <box width={railWidth} flexShrink={0} flexDirection="column" paddingRight={2}>
              <box height={1} flexShrink={0}>
                <text fg={theme.muted}>Links · {tab?.links.length ?? 0}</text>
              </box>
              {tab && tab.links.length > 0 ? (
                <scrollbox ref={linksRef} flexGrow={1} minHeight={1} scrollY verticalScrollbarOptions={SCROLLBAR_OPTIONS}>
                  {tab.links.map((item) => {
                    const active = item.index === tab.selectedLink;
                    return (
                      <box
                        key={`${item.index}-${item.url}`}
                        id={`browser-link-${tab.id}-${item.index}`}
                        height={1}
                        flexShrink={0}
                        backgroundColor={active ? theme.surface : undefined}
                        onMouseDown={(event) => {
                          event.stopPropagation();
                          onFollow(item.index);
                        }}
                      >
                        <text fg={active ? theme.fgStrong : theme.muted}>
                          <span fg={active ? theme.accent : theme.dim}>{active ? "▌ " : "  "}</span>
                          <span fg={theme.dim}>{item.index + 1}. </span>
                          {truncate(item.text, linkTitleWidth)}
                        </text>
                      </box>
                    );
                  })}
                </scrollbox>
              ) : (
                <text fg={theme.dim}>No links on this page.</text>
              )}
            </box>
          </>
        ) : null}
      </box>
    </box>
  );
}

function LoadingContent({
  title,
  detail,
  spinner,
  width,
  target,
}: {
  title: string;
  detail: string;
  spinner: string;
  width: number;
  target?: string;
}) {
  return (
    <box flexGrow={1} minHeight={1} alignItems="center" justifyContent="center" flexDirection="column">
      <box height={1} flexShrink={0} flexDirection="row">
        <text fg={theme.accent}>{spinner}</text>
        <text fg={theme.fgStrong}> {title}</text>
        {target ? <text fg={theme.dim}> {truncate(target, Math.max(8, width - 24))}</text> : null}
      </box>
      <text fg={theme.dim} wrapMode="none">
        {truncate(detail, Math.max(20, width - 8))}
      </text>
    </box>
  );
}

function ErrorContent({
  title,
  message,
  hint,
  width,
}: {
  title: string;
  message: string;
  hint: string;
  width: number;
}) {
  return (
    <box flexGrow={1} minHeight={1} alignItems="center" justifyContent="center" flexDirection="column">
      <box width={Math.min(78, Math.max(28, width - 8))} flexDirection="column">
        <box height={1} flexShrink={0} flexDirection="row">
          <text fg={theme.danger}>!</text>
          <text fg={theme.danger}> {title}</text>
        </box>
        <text fg={theme.muted} wrapMode="word">
          {message}
        </text>
        <box height={1} />
        <text fg={theme.dim} wrapMode="word">
          {hint}
        </text>
      </box>
    </box>
  );
}
