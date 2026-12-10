import type { InputRenderable, KeyEvent, ScrollBoxRenderable } from "@opentui/core";
import { useEffect, useRef, useState } from "react";
import { useModuleKeyboard, useModuleSize } from "../../app/modules/hooks";
import type { BrowserRequest, ModuleProps } from "../../app/modules/types";
import { theme } from "../../app/theme";
import { browserLauncher, openExternal } from "../../services/integrations/exec";
import { searchWeb, type WebSearchResult } from "../../services/browser/search";
import { truncate } from "./browser-ui";

interface SearchBrowserViewProps extends ModuleProps {
  request?: BrowserRequest | null;
  onRequestHandled?: () => void;
}

export function SearchBrowserView({ active, config, request, onRequestHandled }: SearchBrowserViewProps) {
  const { width, height } = useModuleSize(active);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<WebSearchResult[]>([]);
  const [selected, setSelected] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inputFocused, setInputFocused] = useState(true);
  const inputFocusedRef = useRef(true);
  const inputRef = useRef<InputRenderable | null>(null);
  const resultsRef = useRef<ScrollBoxRenderable | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const lastRequestRef = useRef<number | null>(null);

  const focusInput = () => {
    inputFocusedRef.current = true;
    setInputFocused(true);
    inputRef.current?.focus();
  };

  const blurInput = () => {
    inputFocusedRef.current = false;
    setInputFocused(false);
    inputRef.current?.blur();
  };

  const openUrl = (url: string) => {
    const launcher = browserLauncher(config.browser.command);
    if (!launcher) {
      setError("No desktop browser found. Set browser.command in Settings or install xdg-open.");
      return;
    }
    if (!openExternal(url, launcher)) {
      setError(`Could not start ${launcher}. Check that it is installed and available on PATH.`);
      return;
    }
    setError(null);
  };

  const runSearch = async (value = query) => {
    const target = value.trim();
    if (!target) return;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const timeout = setTimeout(() => {
      if (controllerRef.current !== controller) return;
      controller.abort();
      setLoading(false);
      setError("Search timed out. Check your connection, then try again.");
    }, 15_000);
    setQuery(target);
    setSelected(0);
    setLoading(true);
    setError(null);
    blurInput();
    try {
      const found = await searchWeb(target, controller.signal);
      if (controller.signal.aborted) return;
      setResults(found);
    } catch (cause) {
      if (controller.signal.aborted) return;
      setResults([]);
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      clearTimeout(timeout);
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  useEffect(() => {
    if (active && inputFocused) inputRef.current?.focus();
  }, [active, inputFocused]);

  useEffect(() => {
    if (!active || !request || lastRequestRef.current === request.id) return;
    lastRequestRef.current = request.id;
    setQuery(request.url);
    openUrl(request.url);
    onRequestHandled?.();
  }, [active, request, onRequestHandled]);

  useEffect(() => () => controllerRef.current?.abort(), []);

  useEffect(() => {
    if (results.length === 0) return;
    const safe = Math.max(0, Math.min(results.length - 1, selected));
    resultsRef.current?.scrollChildIntoView(`web-result-${safe}`, { align: "nearest", inset: 1 });
  }, [selected, results.length]);

  function handleKey(key: KeyEvent): void {
    if (!active || key.eventType === "release" || key.ctrl || key.meta || key.option) return;
    const name = key.name.toLowerCase();
    if (name === "escape" && inputFocusedRef.current) {
      key.stopPropagation();
      blurInput();
      return;
    }
    if (inputFocusedRef.current) {
      key.stopPropagation();
      return;
    }
    if (name === "/" || name === "u") {
      key.stopPropagation();
      focusInput();
      return;
    }
    if (name === "j" || name === "down") {
      key.stopPropagation();
      setSelected((value) => Math.min(results.length - 1, value + 1));
      return;
    }
    if (name === "k" || name === "up") {
      key.stopPropagation();
      setSelected((value) => Math.max(0, value - 1));
      return;
    }
    if (name === "r") {
      key.stopPropagation();
      void runSearch();
      return;
    }
    if (name === "enter" || name === "return" || name === "o") {
      const result = results[selected];
      if (result) {
        key.stopPropagation();
        openUrl(result.url);
      }
    }
  }

  useModuleKeyboard(active, handleKey);

  const contentWidth = Math.max(12, width - 6);
  const visibleBookmarks = config.browser.bookmarks.slice(0, Math.max(0, Math.min(8, height - 10)));

  return (
    <box flexGrow={1} minWidth={1} flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1}>
      <box height={1} flexShrink={0} flexDirection="row" alignItems="center">
        <text fg={theme.accent}>⌕ </text>
        <text fg={theme.fgStrong}>Search the web</text>
        <box flexGrow={1} />
        <text fg={theme.dim}>DuckDuckGo · opens in your browser</text>
      </box>
      <box height={1} />
      <box
        height={3}
        flexShrink={0}
        flexDirection="row"
        alignItems="center"
        paddingLeft={1}
        paddingRight={1}
        border
        borderStyle="rounded"
        borderColor={inputFocused ? theme.borderActive : theme.border}
        backgroundColor={theme.surface}
      >
        <input
          ref={inputRef}
          flexGrow={1}
          value={query}
          focused={active && inputFocused}
          placeholder="Search the web..."
          onMouseDown={focusInput}
          onInput={(value) => setQuery(value)}
          onSubmit={() => void runSearch()}
          backgroundColor={theme.surface}
          focusedTextColor={theme.fgStrong}
          cursorColor={theme.accent}
        />
        <box width={2} />
        <box onMouseDown={() => void runSearch()}>
          <text fg={theme.accent}>Search</text>
        </box>
      </box>

      {error ? (
        <box flexDirection="row" height={1} flexShrink={0}>
          <text fg={theme.danger}>{truncate(error, Math.max(12, contentWidth - 24))}</text>
          {query ? (
            <box onMouseDown={() => openUrl(`https://duckduckgo.com/?q=${encodeURIComponent(query)}`)}>
              <text fg={theme.accent}> Open search in browser</text>
            </box>
          ) : null}
        </box>
      ) : null}

      {loading ? (
        <box flexGrow={1} justifyContent="center" alignItems="center">
          <text fg={theme.muted}>Searching the web...</text>
        </box>
      ) : results.length > 0 ? (
        <scrollbox ref={resultsRef} flexGrow={1} minHeight={1} scrollY>
          {results.map((result, index) => {
            const isSelected = index === selected;
            return (
              <box
                key={`${result.url}-${index}`}
                id={`web-result-${index}`}
                flexDirection="column"
                paddingLeft={1}
                paddingRight={1}
                backgroundColor={isSelected ? theme.surface : undefined}
                onMouseDown={() => {
                  setSelected(index);
                  openUrl(result.url);
                }}
              >
                <text fg={isSelected ? theme.fgStrong : theme.accent}>
                  {isSelected ? "› " : "  "}{truncate(result.title, contentWidth - 2)}
                </text>
                <text fg={theme.dim}>  {truncate(result.host, contentWidth - 2)}</text>
                {result.snippet ? <text fg={theme.muted}>  {truncate(result.snippet, contentWidth - 2)}</text> : null}
                <box height={1} />
              </box>
            );
          })}
        </scrollbox>
      ) : (
        <box flexGrow={1} minHeight={1} flexDirection="column" justifyContent="center" alignItems="center">
          <text fg={theme.fgStrong}>{query ? "No results yet" : "Find a page, then open it in your browser"}</text>
          <box height={1} />
          <text fg={theme.dim}>{query ? "Press / to edit the search, or Enter to search again." : "Search with Enter. Results stay readable here and open in your normal browser."}</text>
          {!query && visibleBookmarks.length > 0 ? (
            <>
              <box height={2} />
              <text fg={theme.muted}>BOOKMARKS</text>
              <box height={1} />
              {visibleBookmarks.map((bookmark, index) => (
                <box key={`${bookmark.url}-${index}`} onMouseDown={() => openUrl(bookmark.url)}>
                  <text fg={theme.accent}>{bookmark.title}</text>
                  <text fg={theme.dim}>  {truncate(bookmark.url, contentWidth - bookmark.title.length - 2)}</text>
                </box>
              ))}
            </>
          ) : null}
        </box>
      )}

      <box height={1} flexShrink={0}>
        <text fg={theme.dim}>{inputFocused ? "Enter search · Esc results" : "↑↓ or j/k select · Enter or o open · / search · r refresh · ? help"}</text>
      </box>
    </box>
  );
}
