import type {
  ImageRenderable,
  InputRenderable,
  KeyEvent,
  MouseEvent,
  ScrollBoxRenderable,
} from "@opentui/core";
import { useModuleKeyboard, useModuleSize } from "../../app/modules/hooks";
import type { ReactNode, RefObject } from "react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { BrowserRequest, ModuleProps } from "../../app/modules/types";
import type { BrowserBookmark } from "../../core/config";
import { theme } from "../../app/theme";
import { saveConfig } from "../../services/config/store";
import { commandExists, openExternal } from "../../services/integrations/exec";
import { targetKind } from "../../services/integrations/url";
import type { BrowserKeyInput, BrowserViewport } from "../../services/browser/backend";
import { BrowserWorkspace, type BrowserTabView } from "./browser-workspace";
import {
  findBookmark,
  groupBookmarks,
  hostOf,
  shortcutColumns,
  shortcutEntries,
  siteMonogram,
  truncate,
  urlSecurity,
  type BookmarkGroup,
  type UrlSecurity,
} from "./browser-ui";
import { useFavicons, type FaviconEntry } from "./favicon-store";

const VIEWPORT_REFRESH_MS = 600;
const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const SCROLLBAR_OPTIONS = {
  showArrows: false,
  trackOptions: { foregroundColor: theme.borderActive, backgroundColor: theme.bg },
};
const RAIL_SCROLLBAR_OPTIONS = {
  showArrows: false,
  trackOptions: { foregroundColor: theme.borderActive, backgroundColor: theme.surfaceSoft },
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

/** One line of the bookmark rail: a folder heading or a bookmark. */
type RailRow =
  | { kind: "group"; label: string; count: number }
  | { kind: "bookmark"; entry: { bookmark: BrowserBookmark; index: number } };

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
  // The new tab shows a curated grid; `a` widens it to the whole library.
  const [showAll, setShowAll] = useState(false);
  // The rail is the bookmark library, so it gets its own cursor and fold state.
  const [railFocus, setRailFocus] = useState(false);
  const [railIndex, setRailIndex] = useState(0);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const [pinned, setPinned] = useState<string[]>(() => [...(config.browser.shortcuts ?? [])]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuIndex, setMenuIndex] = useState(0);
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
  const groups = useMemo(() => groupBookmarks(bookmarks), [bookmarks]);
  // The start screen draws groups in first-occurrence order, so keyboard
  // selection follows that order too, not the raw configuration index.
  const orderedBookmarks = useMemo(() => groups.flatMap((group) => group.entries), [groups]);
  const shortcutList = useMemo(() => shortcutEntries(bookmarks, pinned), [bookmarks, pinned]);
  const gridEntries = showAll ? orderedBookmarks : shortcutList;
  const hosts = useMemo(() => bookmarks.map((bookmark) => hostOf(bookmark.url)), [bookmarks]);
  const icons = useFavicons(hosts, config.browser.faviconFallback);
  const pinnedSet = useMemo(() => new Set(pinned), [pinned]);
  const railRows = useMemo(() => {
    const rows: RailRow[] = [];
    for (const group of groups) {
      if (group.label) rows.push({ kind: "group", label: group.label, count: group.entries.length });
      if (group.label && collapsed.has(group.label)) continue;
      for (const entry of group.entries) rows.push({ kind: "bookmark", entry });
    }
    return rows;
  }, [groups, collapsed]);

  const tab = snapshot.tabs.find((item) => item.id === snapshot.activeId) ?? null;
  const isBlank = !tab || tab.status === "blank";
  const link = tab?.links[tab.selectedLink];
  const compact = width < 96;
  const short = height < 24;
  const spinner = SPINNER[spinnerFrame % SPINNER.length] ?? "⠋";
  const loading = tab?.status === "loading";
  const bookmarked = tab ? findBookmark(bookmarks, tab.url) : undefined;
  // The rail holds tabs and bookmarks; the page keeps the rest of the width.
  const sidebarWidth = Math.min(30, Math.max(18, Math.round(width * 0.24)));
  const contentWidth = Math.max(20, width - sidebarWidth);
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
    setBookmarkIndex((index) => Math.min(Math.max(0, gridEntries.length - 1), index));
  }, [gridEntries.length]);

  useEffect(() => {
    setRailIndex((index) => Math.min(Math.max(0, railRows.length - 1), index));
  }, [railRows.length]);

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
    bookmarksRef.current?.scrollChildIntoView(`browser-shortcut-${bookmarkIndex}`, {
      align: "nearest",
      inset: 2,
    });
  }, [active, isBlank, bookmarkIndex]);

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
      const entry = gridEntries[index];
      if (!entry) return;
      setBookmarkIndex(index);
      navigateTo(entry.bookmark.url);
    },
    [navigateTo, gridEntries],
  );

  const toggleGroup = useCallback((label: string) => {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });
  }, []);

  const activateRailRow = useCallback(
    (index: number) => {
      const row = railRows[index];
      if (!row) return;
      if (row.kind === "group") toggleGroup(row.label);
      else {
        setRailFocus(false);
        navigateTo(row.entry.bookmark.url);
      }
    },
    [navigateTo, railRows, toggleGroup],
  );

  // The pin list holds URLs, not copies of the bookmarks, so the grid and the
  // library can never drift apart.
  const togglePin = useCallback(
    (url: string | undefined) => {
      if (!url) return;
      const pinnedBefore = pinned.includes(url);
      const next = pinnedBefore ? pinned.filter((item) => item !== url) : [...pinned, url];
      setPinned(next);
      try {
        saveConfig({ ...config, browser: { ...config.browser, shortcuts: next } });
        onNotice(pinnedBefore ? "Removed from the new tab" : "Pinned to the new tab");
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        onNotice(`Could not save the shortcut: ${message}`);
      }
    },
    [config, onNotice, pinned],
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
    setMenuIndex(0);
    setMenuOpen(true);
  }, [setAddressFocus]);

  const clearData = useCallback(() => {
    void browser
      .clearData()
      .then(() => {
        setPinned([...(config.browser.shortcuts ?? [])]);
        setShowAll(false);
        onNotice("Browser data cleared");
      })
      .catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        onNotice(`Could not clear browser data: ${message}`);
      });
  }, [browser, config.browser.shortcuts, onNotice]);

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
    { label: "Clear browsing data", hint: "cookies · tabs", disabled: false, run: clearData },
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
    // On a blank tab the arrows belong to the shortcuts and the rail, so back
    // and forward keep h and l only while a page is open.
    if ((name === "h" || name === "left") && !isBlank) {
      key.stopPropagation();
      goBack();
      return;
    }
    if ((name === "l" || name === "right") && !isBlank) {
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

    // Tab is taken by the renderer's focus traversal, so the rail cursor has
    // its own key and keeps the address field reachable.
    if (name === "s" && !key.shift) {
      key.stopPropagation();
      setRailFocus((focused) => !focused);
      return;
    }

    // The rail cursor walks the same rows the sidebar draws, including the
    // folder headings, so folding a folder and opening a bookmark use one key.
    if (railFocus) {
      key.stopPropagation();
      if (name === "escape") {
        setRailFocus(false);
        return;
      }
      if (name === "j" || name === "down") {
        setRailIndex((index) => Math.min(railRows.length - 1, index + 1));
        return;
      }
      if (name === "k" || name === "up") {
        setRailIndex((index) => Math.max(0, index - 1));
        return;
      }
      const row = railRows[railIndex];
      if (name === "h" || name === "left") {
        if (row?.kind === "group" && !collapsed.has(row.label)) toggleGroup(row.label);
        return;
      }
      if (name === "l" || name === "right") {
        if (row?.kind === "group" && collapsed.has(row.label)) toggleGroup(row.label);
        return;
      }
      if (name === "return" || name === "e") {
        activateRailRow(railIndex);
        return;
      }
      if (name === "u" || name === "/") {
        openAddress();
        return;
      }
      return;
    }

    if (isBlank) {
      const columns = shortcutColumns(contentWidth);
      if (name === "j" || name === "down") {
        key.stopPropagation();
        setBookmarkIndex((index) => Math.min(gridEntries.length - 1, index + columns));
        return;
      }
      if (name === "k" || name === "up") {
        key.stopPropagation();
        setBookmarkIndex((index) => Math.max(0, index - columns));
        return;
      }
      if (name === "l" || name === "right") {
        key.stopPropagation();
        setBookmarkIndex((index) => Math.min(gridEntries.length - 1, index + 1));
        return;
      }
      if (name === "h" || name === "left") {
        key.stopPropagation();
        setBookmarkIndex((index) => Math.max(0, index - 1));
        return;
      }
      if (name === "a") {
        key.stopPropagation();
        setShowAll((all) => !all);
        setBookmarkIndex(0);
        return;
      }
      if (key.shift && name === "p") {
        key.stopPropagation();
        togglePin(gridEntries[bookmarkIndex]?.bookmark.url);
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
  const actionsHeight = Math.max(3, Math.min(9, height - 8)) + 3;
  const selectedAction = Math.min(menuIndex, Math.max(0, actions.length - 1));

  return (
    <box flexGrow={1} flexDirection="column" backgroundColor={theme.bg}>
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

      <box flexGrow={1} minHeight={1} flexDirection="row">
        <Sidebar
          tabs={snapshot.tabs}
          activeId={snapshot.activeId}
          activeUrl={tab?.url ?? null}
          spinner={spinner}
          rows={railRows}
          icons={icons}
          collapsed={collapsed}
          total={bookmarks.length}
          width={sidebarWidth}
          railFocus={railFocus}
          railIndex={railIndex}
          onFocus={() => setRailFocus(true)}
          onActivate={activateTab}
          onClose={closeTab}
          onNewTab={newTab}
          onOpen={navigateTo}
          onToggleGroup={toggleGroup}
        />
        <box width={1} flexShrink={0} backgroundColor={theme.border} />

        <box flexGrow={1} minWidth={1} minHeight={1} flexDirection="column">
          {snapshot.starting ? (
            <LoadingContent
              title="Starting tinybrowser"
              detail="The engine runs in-process; no external browser is launched."
              spinner={spinner}
              width={contentWidth}
            />
          ) : snapshot.error && !snapshot.ready ? (
            <ErrorContent
              title="Browser engine unavailable"
              message={snapshot.error}
              hint="Press r to try again. Pages stay in Mimir; no Firefox is launched."
              width={contentWidth}
            />
          ) : isBlank ? (
            <NewTabPage
              entries={gridEntries}
              total={bookmarks.length}
              showingAll={showAll}
              selected={bookmarkIndex}
              icons={icons}
              pinned={pinnedSet}
              width={contentWidth}
              short={short}
              addressFocused={addressFocused}
              scrollRef={bookmarksRef}
              onSelect={setBookmarkIndex}
              onOpen={selectBookmark}
              onToggleAll={() => {
                setShowAll((all) => !all);
                setBookmarkIndex(0);
              }}
              onSearchFocus={openAddress}
            />
          ) : tab?.status === "loading" ? (
            <LoadingContent
              title="Loading"
              detail="tinybrowser is fetching and laying out the document."
              spinner={spinner}
              width={contentWidth}
              target={hostOf(tab.url)}
            />
          ) : tab?.status === "error" && !tab.text ? (
            <ErrorContent
              title="This page did not load"
              message={tab.message ?? "The page did not finish loading."}
              hint="r retry · u another address · o Firefox"
              width={contentWidth}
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
                  width={contentWidth}
                />
              ) : (
                <ErrorContent
                  title="No rendered frame yet"
                  message={tab?.previewError ?? "The page is loaded but the viewport has not painted."}
                  hint="Shift+V render again · v reader view"
                  width={contentWidth}
                />
              )}
            </box>
          ) : (
            <ReaderContent
              tab={tab}
              width={contentWidth}
              pageText={pageText}
              pageRef={pageRef}
              linksRef={linksRef}
              onFollow={followLink}
            />
          )}
        </box>
      </box>

      <StatusBar
        width={width}
        compact={compact}
        addressFocused={addressFocused}
        pageFocused={pageFocused}
        railFocus={railFocus}
        menuOpen={menuOpen}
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

    </box>
  );
}

/**
 * Vertical rail: tabs on top, bookmarks below. It replaces the horizontal tab
 * strip and bookmark bar, so long tab titles stay readable and the page keeps
 * the full height of the section.
 */
function Sidebar({
  tabs,
  activeId,
  activeUrl,
  spinner,
  rows,
  icons,
  collapsed,
  total,
  width,
  railFocus,
  railIndex,
  onFocus,
  onActivate,
  onClose,
  onNewTab,
  onOpen,
  onToggleGroup,
}: {
  tabs: readonly BrowserTabView[];
  activeId: string | null;
  activeUrl: string | null;
  spinner: string;
  rows: readonly RailRow[];
  icons: ReadonlyMap<string, FaviconEntry>;
  collapsed: ReadonlySet<string>;
  total: number;
  width: number;
  railFocus: boolean;
  railIndex: number;
  onFocus: () => void;
  onActivate: (id: string) => void;
  onClose: (id: string) => void;
  onNewTab: () => void;
  onOpen: (url: string) => void;
  onToggleGroup: (label: string) => void;
}) {
  const tabsRef = useRef<ScrollBoxRenderable | null>(null);
  const railRef = useRef<ScrollBoxRenderable | null>(null);
  const titleWidth = Math.max(4, width - 6);
  const tabIndex = tabs.findIndex((item) => item.id === activeId);

  useEffect(() => {
    if (tabIndex < 0) return;
    tabsRef.current?.scrollChildIntoView(`browser-rail-tab-${activeId}`, { align: "nearest", inset: 1 });
  }, [activeId, tabIndex, tabs.length]);

  useEffect(() => {
    if (!railFocus) return;
    railRef.current?.scrollChildIntoView(`browser-rail-row-${railIndex}`, { align: "nearest", inset: 1 });
  }, [railFocus, railIndex]);

  return (
    <box
      width={width}
      flexShrink={0}
      flexDirection="column"
      backgroundColor={theme.surfaceSoft}
      paddingLeft={1}
      paddingRight={1}
    >
      <box height={1} flexShrink={0} flexDirection="row">
        <text fg={theme.dim}>TABS</text>
        <text fg={theme.dim}> {tabs.length}</text>
        <box flexGrow={1} />
        <box
          onMouseDown={(event) => {
            event.stopPropagation();
            onNewTab();
          }}
        >
          <text fg={theme.muted}>+</text>
        </box>
      </box>

      <scrollbox
        ref={tabsRef}
        height={Math.min(8, Math.max(1, tabs.length))}
        flexShrink={0}
        scrollY
        verticalScrollbarOptions={RAIL_SCROLLBAR_OPTIONS}
      >
        {tabs.map((item) => {
          const active = item.id === activeId;
          const loading = item.status === "loading";
          const error = item.status === "error";
          const badge = error ? "!" : siteMonogram(item.url);
          return (
            <box
              key={item.id}
              id={`browser-rail-tab-${item.id}`}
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
              >
                {loading ? spinner : badge}
              </text>
              <text fg={theme.dim}> </text>
              <text fg={error ? theme.danger : active ? theme.fgStrong : theme.muted}>
                {truncate(item.title || "New tab", titleWidth)}
              </text>
              <box flexGrow={1} />
              {active && tabs.length > 1 ? (
                <box
                  onMouseDown={(event) => {
                    event.stopPropagation();
                    onClose(item.id);
                  }}
                >
                  <text fg={theme.dim}>×</text>
                </box>
              ) : null}
            </box>
          );
        })}
      </scrollbox>

      <text fg={theme.border}>{truncate("─".repeat(Math.max(0, width - 2)), width - 2)}</text>

      <box
        height={1}
        flexShrink={0}
        flexDirection="row"
        onMouseDown={(event) => {
          event.stopPropagation();
          onFocus();
        }}
      >
        <text fg={theme.dim}>BOOKMARKS</text>
        <text fg={theme.dim}> {total}</text>
        <box flexGrow={1} />
        <text fg={railFocus ? theme.accent : theme.dim}>{railFocus ? "▸" : "s"}</text>
      </box>

      <scrollbox ref={railRef} flexGrow={1} minHeight={1} scrollY verticalScrollbarOptions={RAIL_SCROLLBAR_OPTIONS}>
        {total === 0 ? (
          <text fg={theme.dim}>Press b to save a page.</text>
        ) : (
          rows.map((row, index) => {
            if (row.kind === "group") {
              return (
                <box
                  key={`group-${row.label}`}
                  id={`browser-rail-row-${index}`}
                  height={1}
                  flexShrink={0}
                  flexDirection="row"
                  backgroundColor={railFocus && railIndex === index ? theme.surface : undefined}
                  onMouseDown={(event) => {
                    event.stopPropagation();
                    onToggleGroup(row.label);
                  }}
                >
                  <text fg={railFocus && railIndex === index ? theme.accent : theme.dim}>
                    {collapsed.has(row.label) ? "▸ " : "▾ "}
                  </text>
                  <text fg={theme.muted}>{truncate(row.label.toUpperCase(), Math.max(6, width - 8))}</text>
                  <text fg={theme.dim}>{` ${row.count}`}</text>
                </box>
              );
            }
            return (
              <BookmarkRow
                key={`${row.entry.bookmark.url}-${row.entry.index}`}
                id={`browser-rail-row-${index}`}
                title={row.entry.bookmark.title || hostOf(row.entry.bookmark.url)}
                host={hostOf(row.entry.bookmark.url)}
                icons={icons}
                active={activeUrl !== null && activeUrl === row.entry.bookmark.url}
                selected={railFocus && railIndex === index}
                width={width}
                onOpen={() => onOpen(row.entry.bookmark.url)}
              />
            );
          })
        )}
      </scrollbox>
    </box>
  );
}

/**
 * One favicon cell. The image keeps a fixed two-cell width so square and wide
 * icons start their label at the same column; a host without an icon of a
 * format the terminal can decode gets a neutral dot, not a drawn letter.
 */
function Favicon({
  path,
  width = 2,
  height = 1,
}: {
  path: string | null;
  width?: number;
  height?: number;
}) {
  return (
    <box width={width} height={height} flexShrink={0} alignItems="center" justifyContent="center">
      {path ? <image source={path} width={width} height={height} fit="fit" /> : <text fg={theme.dim}>·</text>}
    </box>
  );
}

function BookmarkRow({
  id,
  title,
  host,
  icons,
  active,
  selected,
  width,
  onOpen,
}: {
  id: string;
  title: string;
  host: string;
  icons: ReadonlyMap<string, FaviconEntry>;
  active: boolean;
  selected: boolean;
  width: number;
  onOpen: () => void;
}) {
  const [hover, setHover] = useState(false);
  const icon = icons.get(host)?.path ?? null;
  const focused = selected || hover;
  return (
    <box
      id={id}
      height={1}
      flexShrink={0}
      flexDirection="row"
      backgroundColor={focused ? theme.surface : undefined}
      onMouseOver={() => setHover(true)}
      onMouseOut={() => setHover(false)}
      onMouseDown={(event) => {
        event.stopPropagation();
        onOpen();
      }}
    >
      <text fg={active ? theme.accent : theme.dim}>{active ? "▎" : " "}</text>
      <Favicon path={icon} />
      <text fg={theme.dim}> </text>
      <text fg={focused || active ? theme.fgStrong : theme.muted}>{truncate(title, Math.max(6, width - 6))}</text>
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

function StatusBar({
  width,
  compact,
  addressFocused,
  pageFocused,
  railFocus,
  menuOpen,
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
  railFocus: boolean;
  menuOpen: boolean;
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
  if (menuOpen) {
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
  } else if (railFocus) {
    hints = [
      ["j k", "bookmarks"],
      ["enter", "open or fold"],
      ["s esc", "page"],
    ];
  } else if (isBlank) {
    // Four entries keep the row readable at 110 columns; Shift+P is in help.
    hints = [
      ["j k h l", "choose"],
      ["enter", "open"],
      ["a", "all"],
      ["s", "rail"],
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

interface GridEntry {
  bookmark: BrowserBookmark;
  index: number;
}

/**
 * The new tab: a search field that hands the keyboard to the address bar, then
 * a grid of shortcuts. The grid stays a curated selection until `a` widens it
 * to the whole library, so the page is useful without listing every bookmark.
 */
function NewTabPage({
  entries,
  total,
  showingAll,
  selected,
  icons,
  pinned,
  width,
  short,
  addressFocused,
  scrollRef,
  onSelect,
  onOpen,
  onToggleAll,
  onSearchFocus,
}: {
  entries: readonly GridEntry[];
  total: number;
  showingAll: boolean;
  selected: number;
  icons: ReadonlyMap<string, FaviconEntry>;
  pinned: ReadonlySet<string>;
  width: number;
  short: boolean;
  addressFocused: boolean;
  scrollRef: React.RefObject<ScrollBoxRenderable | null>;
  onSelect: (index: number) => void;
  onOpen: (index: number) => void;
  onToggleAll: () => void;
  onSearchFocus: () => void;
}) {
  const innerWidth = Math.max(28, Math.min(width - 4, 96));
  return (
    <box flexGrow={1} flexDirection="column" alignItems="center" paddingTop={short ? 0 : 1}>
      <box width={innerWidth} flexGrow={1} minHeight={1} flexDirection="column">
        <box height={1} flexShrink={0} flexDirection="row">
          <text fg={theme.accent}>◈</text>
          <text fg={theme.fgStrong}> Mimir Browser</text>
          <box flexGrow={1} />
          <text fg={theme.dim}>new tab</text>
        </box>
        {short ? null : (
          <text fg={theme.muted}>Everything you reach for, one key away.</text>
        )}
        <box height={1} flexShrink={0} />
        <box
          height={3}
          flexShrink={0}
          border
          borderStyle="single"
          borderColor={addressFocused ? theme.accent : theme.border}
          backgroundColor={theme.surfaceSoft}
          paddingLeft={2}
          paddingRight={2}
          onMouseDown={(event) => {
            event.stopPropagation();
            onSearchFocus();
          }}
        >
          <box flexDirection="row" height={1} alignItems="center">
            <text fg={theme.accent}>⌕</text>
            <box width={1} />
            <text fg={theme.dim}>Search the web, or type an address</text>
            <box flexGrow={1} />
            <text fg={theme.muted}>u</text>
          </box>
        </box>
        <box height={1} flexShrink={0} />
        <box
          height={1}
          flexShrink={0}
          flexDirection="row"
          onMouseDown={(event) => {
            event.stopPropagation();
            onToggleAll();
          }}
        >
          <text fg={theme.accent}>▍</text>
          <text fg={theme.fgStrong}>{showingAll ? "All bookmarks" : "Your bookmarks"}</text>
          <text fg={theme.dim}>{` ${showingAll ? total : entries.length}`}</text>
          <box flexGrow={1} />
          <text fg={theme.muted}>{showingAll ? "shortcuts · a" : `view all ${total} · a`}</text>
        </box>
        <box height={1} flexShrink={0} />
        <scrollbox ref={scrollRef} flexGrow={1} minHeight={1} scrollY verticalScrollbarOptions={SCROLLBAR_OPTIONS}>
          {entries.length === 0 ? (
            <text fg={theme.dim}>No bookmarks yet. Open a page and press b to save it.</text>
          ) : (
            <ShortcutGrid
              entries={entries}
              selected={selected}
              width={innerWidth}
              icons={icons}
              pinned={pinned}
              onSelect={onSelect}
              onOpen={onOpen}
            />
          )}
        </scrollbox>
      </box>
    </box>
  );
}

function ShortcutGrid({
  entries,
  selected,
  width,
  icons,
  pinned,
  onSelect,
  onOpen,
}: {
  entries: readonly GridEntry[];
  selected: number;
  width: number;
  icons: ReadonlyMap<string, FaviconEntry>;
  pinned: ReadonlySet<string>;
  onSelect: (index: number) => void;
  onOpen: (index: number) => void;
}) {
  const columns = shortcutColumns(width);
  const gap = 2;
  const cellWidth = Math.max(10, Math.floor((width - (columns - 1) * gap) / columns));
  const rows: GridEntry[][] = [];
  for (let index = 0; index < entries.length; index += columns) {
    rows.push(entries.slice(index, index + columns) as GridEntry[]);
  }
  return (
    <box flexDirection="column">
      {rows.map((row, rowIndex) => (
        <box key={`row-${rowIndex}`} flexDirection="column">
          {rowIndex > 0 ? <box height={1} flexShrink={0} /> : null}
          <box flexDirection="row" gap={gap}>
            {row.map((entry, columnIndex) => {
              const index = rowIndex * columns + columnIndex;
              const host = hostOf(entry.bookmark.url);
              return (
                <ShortcutCell
                  key={`${entry.bookmark.url}-${entry.index}`}
                  id={`browser-shortcut-${index}`}
                  title={entry.bookmark.title || host}
                  icon={icons.get(host)?.path ?? null}
                  active={index === selected}
                  pinned={pinned.has(entry.bookmark.url)}
                  width={cellWidth}
                  onSelect={() => onSelect(index)}
                  onOpen={() => onOpen(index)}
                />
              );
            })}
            <box flexGrow={1} />
          </box>
        </box>
      ))}
    </box>
  );
}

function ShortcutCell({
  id,
  title,
  icon,
  active,
  pinned,
  width,
  onSelect,
  onOpen,
}: {
  id: string;
  title: string;
  icon: string | null;
  active: boolean;
  pinned: boolean;
  width: number;
  onSelect: () => void;
  onOpen: () => void;
}) {
  const [hover, setHover] = useState(false);
  const focused = active || hover;
  return (
    <box
      id={id}
      width={width}
      height={3}
      flexShrink={0}
      flexDirection="column"
      backgroundColor={focused ? theme.surface : undefined}
      paddingLeft={1}
      paddingRight={1}
      onMouseOver={() => {
        if (!hover) {
          setHover(true);
          onSelect();
        }
      }}
      onMouseOut={() => setHover(false)}
      onMouseDown={(event) => {
        event.stopPropagation();
        onSelect();
        onOpen();
      }}
    >
      <box height={1} flexShrink={0} flexDirection="row" alignItems="center">
        <Favicon path={icon} width={2} height={1} />
        <box flexGrow={1} />
        {pinned ? <text fg={theme.accent}>*</text> : null}
      </box>
      <text fg={focused ? theme.fgStrong : theme.muted}>{truncate(title, Math.max(4, width - 2))}</text>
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
