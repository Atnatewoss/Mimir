import type { InputRenderable } from "@opentui/core";
import { useKeyboard } from "@opentui/react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ModuleProps } from "../../app/modules/types";
import { theme } from "../../app/theme";
import { commandExists, openExternal } from "../../services/integrations/exec";
import { normalizeTarget } from "../../services/integrations/url";

/**
 * Integration: Mimir is the address bar and bookmark shelf; the page renders in
 * the real browser. No web engine, no fake page.
 */
export function BrowserView({ active, config, onNotice, onHelp }: ModuleProps) {
  const [url, setUrl] = useState("");
  const [selected, setSelected] = useState(0);
  const [inputFocused, setInputFocused] = useState(false);
  const [opened, setOpened] = useState<string[]>([]);
  const inputRef = useRef<InputRenderable | null>(null);
  const bookmarks = config.browser.bookmarks;

  useEffect(() => {
    if (!active && inputFocused) {
      setInputFocused(false);
      inputRef.current?.blur();
    }
  }, [active, inputFocused]);

  useEffect(() => {
    if (inputFocused && active) inputRef.current?.focus();
  }, [inputFocused, active]);

  const open = useCallback(
    (target: string) => {
      const trimmed = target.trim();
      if (trimmed.length === 0) return;
      const resolved = normalizeTarget(trimmed);
      if (!commandExists(config.browser.command)) {
        onNotice(`${config.browser.command} is not installed`);
        return;
      }
      if (!openExternal(resolved, config.browser.command)) {
        onNotice(`Could not open ${resolved}`);
        return;
      }
      setOpened((history) => [resolved, ...history.filter((item) => item !== resolved)].slice(0, 6));
      onNotice(`Opened in the browser`);
    },
    [config.browser.command, onNotice],
  );

  const openSelected = useCallback(() => {
    if (inputFocused) {
      open(url);
      return;
    }
    const bookmark = bookmarks[selected];
    if (bookmark) open(bookmark.url);
  }, [bookmarks, inputFocused, open, selected, url]);

  useKeyboard((key) => {
    if (!active || key.eventType === "release") return;
    const name = key.name.toLowerCase();

    if (inputFocused) {
      if (name === "escape") {
        key.stopPropagation();
        setInputFocused(false);
        inputRef.current?.blur();
      }
      return;
    }

    if (name === "?") {
      key.stopPropagation();
      onHelp();
      return;
    }
    if (name === "/") {
      key.stopPropagation();
      setInputFocused(true);
      return;
    }
    if (name === "j" || name === "down") {
      key.stopPropagation();
      setSelected((index) => Math.min(Math.max(0, bookmarks.length - 1), index + 1));
      return;
    }
    if (name === "k" || name === "up") {
      key.stopPropagation();
      setSelected((index) => Math.max(0, index - 1));
      return;
    }
    if (name === "return" || name === "o") {
      key.stopPropagation();
      openSelected();
    }
  });

  return (
    <box flexGrow={1} flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1}>
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.fgStrong}>Browser</text>
        <box width={2} />
        <text fg={theme.dim}>opens in your desktop browser via {config.browser.command}</text>
        <box flexGrow={1} />
        <text fg={theme.dim}>/ address · ? keys</text>
      </box>

      <box height={1} />
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.accent}>› </text>
        <input
          ref={inputRef}
          flexGrow={1}
          value={url}
          focused={inputFocused}
          placeholder="https://github.com  ·  search words  ·  Enter opens"
          onInput={setUrl}
          onSubmit={(value) => {
            open(value);
            setInputFocused(false);
            inputRef.current?.blur();
          }}
          backgroundColor={theme.bg}
          focusedTextColor={theme.fg}
          cursorColor={theme.accent}
        />
      </box>

      <box height={2} />

      <text fg={theme.muted}>Bookmarks</text>
      <box flexDirection="column" paddingTop={1}>
        {bookmarks.map((bookmark, index) => {
          const isSelected = index === selected && !inputFocused;
          return (
            <box key={bookmark.url} flexDirection="row" height={1} onMouseDown={() => setSelected(index)}>
              <text fg={isSelected ? theme.accent : theme.dim}>{isSelected ? "▌ " : "  "}</text>
              <box width={18} flexShrink={0}>
                <text fg={isSelected ? theme.fgStrong : theme.fg}>{bookmark.title}</text>
              </box>
              <text fg={theme.dim}>{bookmark.url}</text>
            </box>
          );
        })}
      </box>

      {opened.length > 0 ? (
        <>
          <box height={2} />
          <text fg={theme.muted}>Opened this session</text>
          <box flexDirection="column" paddingTop={1}>
            {opened.map((target) => (
              <text key={target} fg={theme.dim}>
                {"  "}
                {target}
              </text>
            ))}
          </box>
        </>
      ) : null}

      <box flexGrow={1} />
      <text fg={theme.dim}>Enter or o opens · Esc leaves the address field</text>
      <box height={1} />
    </box>
  );
}

