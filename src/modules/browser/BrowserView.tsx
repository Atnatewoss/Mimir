import type { ImageRenderable, InputRenderable, KeyEvent, MouseEvent, ScrollBoxRenderable } from "@opentui/core";
import { useModuleKeyboard, useModuleSize } from "../../app/modules/hooks";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { BrowserRequest, ModuleProps } from "../../app/modules/types";
import { theme } from "../../app/theme";
import { commandExists, openExternal } from "../../services/integrations/exec";
import type { BrowserKeyInput, BrowserViewport } from "../../services/browser/backend";
import { BrowserWorkspace, type BrowserTabView } from "./browser-workspace";

const VIEWPORT_REFRESH_MS = 600;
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

function truncate(text: string, limit: number): string {
  if (text.length <= limit) return text;
  return `${text.slice(0, Math.max(0, limit - 1))}…`;
}

function hostOf(url: string): string {
  if (!url || url === "about:blank") return "new tab";
  try {
    return new URL(url).hostname || url;
  } catch {
    return url;
  }
}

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
  return {
    x: clamp(((localX - offsetX) / fitted.width) * viewport.width, 0, viewport.width - 1),
    y: clamp(((localY - offsetY) / fitted.height) * viewport.height, 0, viewport.height - 1),
  };
}

function statusDetail(tab: BrowserTabView | null): string {
  if (!tab) return "";
  if (tab.status === "loading") return "loading…";
  if (tab.status === "error") return tab.message ?? "failed";
  if (tab.status === "blank") return "no page yet";
  const parts: string[] = [];
  parts.push(tab.httpStatus ? `HTTP ${tab.httpStatus}` : "page");
  parts.push(`${tab.links.length} links`);
  if (tab.accessibilityNodes !== undefined) parts.push(`ax ${tab.accessibilityNodes}`);
  return parts.join(" · ");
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
  const bookmarks = config.browser.bookmarks;

  const tab = snapshot.tabs.find((item) => item.id === snapshot.activeId) ?? null;
  const isBlank = !tab || tab.status === "blank";
  const link = tab?.links[tab.selectedLink];
  const compact = width < 96;
  const secure = tab?.url.startsWith("https://") === true;

  useEffect(() => {
    if (active) void browser.ensureStarted();
  }, [active, browser]);

  useEffect(() => {
    if (!active || !request) return;
    void browser.navigate(request.url);
    onRequestHandled?.();
  }, [active, browser, onRequestHandled, request?.id]);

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

  useEffect(() => {
    if (!active) setPageFocused(false);
  }, [active]);

  useEffect(() => {
    setPageFocused(false);
  }, [tab?.id, snapshot.visual]);

  const setAddressFocus = useCallback((focused: boolean) => {
    addressFocusedRef.current = focused;
    setAddressFocused(focused);
    if (!focused) inputRef.current?.blur();
  }, []);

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

  const blurAddress = useCallback(() => {
    setAddressFocus(false);
  }, [setAddressFocus]);

  const openAddress = useCallback(() => {
    setPageFocused(false);
    setAddressFocus(true);
  }, [setAddressFocus]);

  const submitAddress = useCallback(
    (value: string) => {
      const target = value.trim();
      if (target.length === 0) return;
      void browser.navigate(target);
      setPageFocused(false);
      // Keep the field focused for the rest of this key event; otherwise the
      // same Enter could reach the page handler after focus is released.
      setTimeout(() => {
        if (addressFocusedRef.current) setAddressFocus(false);
      }, 0);
    },
    [browser, setAddressFocus],
  );

  const newTab = useCallback(() => {
    setPageFocused(false);
    void browser.newTab().then((created) => {
      if (!created) return;
      setAddress("");
      openAddress();
    });
  }, [browser, openAddress]);

  const openInFirefox = useCallback(() => {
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
  }, [config.browser.command, onNotice, tab?.url]);

  const selectBookmark = useCallback(
    (index: number) => {
      const bookmark = bookmarks[index];
      if (!bookmark) return;
      setBookmarkIndex(index);
      setPageFocused(false);
      void browser.navigate(bookmark.url);
    },
    [bookmarks, browser],
  );

  const clickPage = useCallback(
    (event: MouseEvent) => {
      const point = imagePoint(event, imageRef.current, snapshot.viewport);
      if (!point) return;
      event.preventDefault();
      event.stopPropagation();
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
    [browser, setAddressFocus, snapshot.viewport],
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
      const step = Math.max(1, event.scroll.delta) * 120;
      const deltaX = event.scroll.direction === "left" ? -step : event.scroll.direction === "right" ? step : 0;
      const deltaY = event.scroll.direction === "up" ? -step : event.scroll.direction === "down" ? step : 0;
      setPageFocused(true);
      browser.wheel(point.x, point.y, deltaX, deltaY);
    },
    [browser, snapshot.viewport],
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
      if (tab) browser.closeTab(tab.id);
      return;
    }
    if (name === "[") {
      key.stopPropagation();
      browser.cycleTab(-1);
      return;
    }
    if (name === "]") {
      key.stopPropagation();
      browser.cycleTab(1);
      return;
    }
    if (/^[1-9]$/.test(name)) {
      key.stopPropagation();
      browser.activateIndex(Number(name) - 1);
      return;
    }
    if (name === "v" && key.shift) {
      key.stopPropagation();
      if (browser.refreshPreview()) onNotice("Refreshing viewport");
      else onNotice("Open a page before refreshing the viewport");
      return;
    }
    if (name === "v") {
      key.stopPropagation();
      if (isBlank) {
        onNotice("Open a page before switching views");
        return;
      }
      const visual = browser.toggleVisual();
      setPageFocused(false);
      onNotice(visual ? "Interactive viewport" : "Reader view");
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
      if (snapshot.error) void browser.ensureStarted();
      else void browser.reload();
      return;
    }
    if (name === "h" || name === "left") {
      key.stopPropagation();
      void browser.back();
      return;
    }
    if (name === "l" || name === "right") {
      key.stopPropagation();
      void browser.forward();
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

  return (
    <box flexGrow={1} flexDirection="column" paddingLeft={2} paddingRight={2}>
      <box flexDirection="row" height={1} flexShrink={0} backgroundColor={theme.surfaceSoft} paddingLeft={1} paddingRight={1}>
        <text fg={theme.fgStrong}>Browser</text>
        <text fg={theme.dim}> · tinybrowser{snapshot.visual ? " · viewport" : " · reader"}</text>
        {snapshot.visual && pageFocused ? <text fg={theme.accent}> · page keys</text> : null}
        <box flexGrow={1} />
        <text fg={tab?.status === "error" ? theme.danger : theme.dim}>{statusDetail(tab)}</text>
      </box>

      <box flexDirection="row" height={1} flexShrink={0} backgroundColor={theme.surface} paddingLeft={1} paddingRight={1}>
        {snapshot.tabs.map((item, index) => (
          <box key={item.id} flexDirection="row" backgroundColor={item.active ? theme.bg : undefined}>
            <box
              paddingLeft={1}
              paddingRight={item.active && snapshot.tabs.length > 1 ? 0 : 1}
              onMouseDown={() => {
                blurAddress();
                setPageFocused(false);
                void browser.activateTab(item.id);
              }}
            >
              <text fg={item.active ? theme.fgStrong : theme.muted}>
                <span fg={item.active ? theme.accent : theme.dim}>{item.status === "loading" ? "◌" : "●"}</span>{" "}
                <span fg={theme.dim}>{index + 1}</span> {truncate(item.title || "New tab", compact ? 14 : 22)}
              </text>
            </box>
            {item.active && snapshot.tabs.length > 1 ? (
              <box
                paddingLeft={1}
                paddingRight={1}
                onMouseDown={() => {
                  blurAddress();
                  setPageFocused(false);
                  browser.closeTab(item.id);
                }}
              >
                <text fg={theme.dim}>×</text>
              </box>
            ) : null}
          </box>
        ))}
        <box paddingLeft={1} onMouseDown={newTab}>
          <text fg={theme.dim}>+</text>
        </box>
        <box flexGrow={1} />
        <text fg={theme.dim}>{snapshot.tabs.length} tab{snapshot.tabs.length === 1 ? "" : "s"}</text>
      </box>

      <box height={1} flexShrink={0} />
      <box flexDirection="row" height={3} flexShrink={0}>
        <BrowserButton
          label="‹"
          enabled={tab?.canGoBack === true}
          onPress={() => void browser.back()}
        />
        <BrowserButton
          label="›"
          enabled={tab?.canGoForward === true}
          onPress={() => void browser.forward()}
        />
        <BrowserButton
          label="⟳"
          enabled={!isBlank}
          onPress={() => {
            if (snapshot.error) void browser.ensureStarted();
            else void browser.reload();
          }}
        />
        <BrowserButton
          label="⌂"
          enabled={!isBlank}
          onPress={() => void browser.navigate("about:blank")}
        />
        <box
          flexGrow={1}
          height={3}
          border
          borderStyle="single"
          borderColor={addressFocused ? theme.borderActive : theme.border}
          backgroundColor={theme.surfaceSoft}
          paddingLeft={1}
          paddingRight={1}
          onMouseDown={openAddress}
        >
          <box flexDirection="row" height={1} alignItems="center">
            <text fg={secure ? theme.accent : theme.dim}>{secure ? "●" : "○"}</text>
            <box width={1} />
            <input
              ref={inputRef}
              flexGrow={1}
              value={address}
              focused={addressFocused}
              onMouseDown={openAddress}
              placeholder="Search or enter address"
              onInput={setAddress}
              onSubmit={submitAddress}
              backgroundColor={theme.surfaceSoft}
              focusedTextColor={theme.fg}
              cursorColor={theme.accent}
            />
            <text fg={theme.dim}>{addressFocused ? "↵" : "u"}</text>
          </box>
        </box>
      </box>

      <box height={1} flexShrink={0} />
      {tab?.message ? (
        <text fg={tab.status === "error" ? theme.danger : theme.muted}>{truncate(tab.message, width - 6)}</text>
      ) : (
        <box height={1} />
      )}

      {snapshot.starting ? (
        <box flexGrow={1} paddingTop={1}>
          <text fg={theme.muted}>Starting the browser engine…</text>
        </box>
      ) : snapshot.error && !snapshot.ready ? (
        <box flexGrow={1} paddingTop={1} flexDirection="column">
          <text fg={theme.danger}>{snapshot.error}</text>
          <box height={1} />
          <text fg={theme.dim}>Press r to try again. The reader stays in reader mode; no Firefox is launched.</text>
        </box>
      ) : isBlank ? (
        <box flexGrow={1} flexDirection="column" paddingTop={1}>
          <text fg={theme.fgStrong}>Start a page</text>
          <text fg={theme.dim}>Type an address with u, or open a quick link with Enter.</text>
          <box height={2} />
          <text fg={theme.muted}>QUICK LINKS</text>
          <box height={1} />
          <scrollbox flexGrow={1} scrollY minHeight={1}>
            <BookmarkGrid
              bookmarks={bookmarks}
              selected={bookmarkIndex}
              width={width}
              onSelect={selectBookmark}
            />
          </scrollbox>
          <text fg={theme.dim}>j k choose · Enter open · t new browser tab · o Firefox</text>
        </box>
      ) : tab?.status === "loading" ? (
        <box flexGrow={1} paddingTop={1} flexDirection="column">
          <text fg={theme.accent}>Loading {truncate(hostOf(tab.url), width - 12)}…</text>
          <box height={1} />
          <text fg={theme.dim}>tinybrowser is fetching and laying out the document.</text>
        </box>
      ) : tab?.status === "error" && !tab.text ? (
        <box flexGrow={1} paddingTop={1} flexDirection="column">
          <text fg={theme.danger}>{tab.message ?? "This page did not load."}</text>
          <box height={1} />
          <text fg={theme.dim}>Press r to retry, or u for another address. Firefox is not launched automatically.</text>
        </box>
      ) : snapshot.visual ? (
        <box flexGrow={1} flexDirection="column" paddingTop={1}>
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
            />
          ) : tab?.previewLoading ? (
            <text fg={theme.muted}>Rendering the page viewport…</text>
          ) : (
            <box flexDirection="column">
              <text fg={theme.danger}>{tab?.previewError ?? "No rendered frame yet."}</text>
              <text fg={theme.dim}>Press Shift+V to render again, or v for reader view.</text>
            </box>
          )}
        </box>
      ) : (
        <box flexDirection="row" flexGrow={1} paddingTop={1} minHeight={1}>
          <scrollbox ref={pageRef} flexGrow={1} scrollY minWidth={1}>
            <text wrapMode="word" fg={theme.fg} bg={theme.bg} selectable>
              {pageText || "Loading page…"}
            </text>
          </scrollbox>

          <box width={2} flexShrink={0} />

          <box width={compact ? 28 : 36} flexShrink={0} flexDirection="column">
            <text fg={theme.muted}>Links · {tab?.links.length ?? 0}</text>
            <box height={1} />
            {tab && tab.links.length > 0 ? (
              <scrollbox ref={linksRef} flexGrow={1} scrollY>
                {tab.links.map((item) => {
                  const selected = item.index === tab.selectedLink;
                  return (
                    <box
                      key={item.url}
                      id={`browser-link-${tab.id}-${item.index}`}
                      height={1}
                      onMouseDown={() => {
                        browser.selectLinkIndex(item.index);
                        void browser.followSelected();
                      }}
                    >
                      <text fg={selected ? theme.accent : theme.muted}>
                        {selected ? "▌ " : "  "}
                        {item.index + 1}. {truncate(item.text, compact ? 22 : 30)}
                      </text>
                    </box>
                  );
                })}
              </scrollbox>
            ) : (
              <text fg={theme.dim}>No links on this page.</text>
            )}
          </box>
        </box>
      )}

      <box height={1} />
      <box flexShrink={0} backgroundColor={theme.surfaceSoft} paddingLeft={1} paddingRight={1}>
        <text fg={theme.dim}>
          {link && !isBlank && !snapshot.visual
            ? `${truncate(link.url, width - 8)}`
            : snapshot.visual
              ? pageFocused
                ? "page keys · Esc controls · Ctrl+L address · Shift+V refresh"
                : "click page · f page keys · h l history · t w tabs · v reader · o Firefox"
              : "Enter link · j k select · h l history · r reload · t w tabs · [ ] switch · v viewport · o Firefox"}
        </text>
      </box>
      <box height={1} />
    </box>
  );
}

function BrowserButton({
  label,
  enabled,
  onPress,
}: {
  label: string;
  enabled: boolean;
  onPress: () => void;
}) {
  return (
    <box
      paddingLeft={1}
      paddingRight={1}
      height={3}
      alignItems="center"
      justifyContent="center"
      onMouseDown={() => {
        if (enabled) onPress();
      }}
    >
      <text fg={enabled ? theme.fg : theme.dim}>{label}</text>
    </box>
  );
}

function BookmarkGrid({
  bookmarks,
  selected,
  width,
  onSelect,
}: {
  bookmarks: ReadonlyArray<{ title: string; url: string; group?: string }>;
  selected: number;
  width: number;
  onSelect: (index: number) => void;
}) {
  const columns = width >= 76 ? 2 : 1;
  const gap = 2;
  const cardWidth = Math.max(24, Math.floor((width - 8 - (columns - 1) * gap) / columns));

  // Keep the configured order, breaking the grid at each new group heading.
  const groups: Array<{ label: string; entries: Array<{ index: number; bookmark: (typeof bookmarks)[number] }> }> = [];
  bookmarks.forEach((bookmark, index) => {
    const label = bookmark.group ?? "";
    const last = groups[groups.length - 1];
    if (!last || last.label !== label) groups.push({ label, entries: [{ index, bookmark }] });
    else last.entries.push({ index, bookmark });
  });

  return (
    <box flexDirection="column">
      {groups.map((group, groupIndex) => {
        const rows = Array.from({ length: Math.ceil(group.entries.length / columns) }, (_, row) =>
          group.entries.slice(row * columns, row * columns + columns),
        );
        return (
          <box key={`${group.label}-${groupIndex}`} flexDirection="column">
            {group.label ? (
              <box height={1} flexShrink={0} paddingTop={groupIndex > 0 ? 1 : 0}>
                <text fg={theme.dim}>{group.label.toUpperCase()}</text>
              </box>
            ) : null}
            {rows.map((row, rowIndex) => (
              <box key={rowIndex} flexDirection="row" height={2} gap={gap}>
                {row.map(({ index, bookmark }) => {
                  const active = index === selected;
                  return (
                    <box
                      key={`${bookmark.title}-${bookmark.url}`}
                      width={cardWidth}
                      height={2}
                      flexDirection="column"
                      backgroundColor={active ? theme.surface : theme.surfaceSoft}
                      paddingLeft={1}
                      onMouseDown={() => onSelect(index)}
                    >
                      <text fg={active ? theme.fgStrong : theme.fg}>
                        {active ? "▸ " : "  "}
                        {truncate(bookmark.title, Math.max(12, cardWidth - 4))}
                      </text>
                      <text fg={active ? theme.accent : theme.dim}>
                        {"  "}
                        {truncate(hostOf(bookmark.url), Math.max(12, cardWidth - 4))}
                      </text>
                    </box>
                  );
                })}
              </box>
            ))}
          </box>
        );
      })}
    </box>
  );
}
