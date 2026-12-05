import type { InputRenderable } from "@opentui/core";
import { useKeyboard } from "@opentui/react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ModuleProps } from "../../app/modules/types";
import { theme } from "../../app/theme";
import { commandExists, launchDetached, openExternal } from "../../services/integrations/exec";
import { formatDuration, searchYouTube, youtubeUrl, type VideoResult } from "../../services/youtube/ytdlp";

/**
 * Integration: discovery is native (a list Mimir owns), playback belongs to mpv.
 * Nothing here pretends to render video into terminal cells.
 */
export function YouTubeView({ active, config, onNotice, onHelp }: ModuleProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<VideoResult[]>([]);
  const [selected, setSelected] = useState(0);
  const [queue, setQueue] = useState<VideoResult[]>([]);
  const [nowPlaying, setNowPlaying] = useState<VideoResult | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);
  const inputRef = useRef<InputRenderable | null>(null);
  const requestId = useRef(0);

  const hasYtDlp = commandExists("yt-dlp");
  const hasMpv = commandExists("mpv");

  useEffect(() => {
    if (!active && inputFocused) {
      setInputFocused(false);
      inputRef.current?.blur();
    }
  }, [active, inputFocused]);

  useEffect(() => {
    if (inputFocused && active) inputRef.current?.focus();
  }, [inputFocused, active]);

  const search = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (trimmed.length === 0) return;
      if (!hasYtDlp) {
        setStatus("yt-dlp is not installed");
        onNotice("yt-dlp is not installed");
        return;
      }
      const id = requestId.current + 1;
      requestId.current = id;
      setBusy(true);
      setStatus(`Searching “${trimmed}”…`);
      const outcome = await searchYouTube(trimmed);
      if (requestId.current !== id) return;
      setBusy(false);
      if (!outcome.ok) {
        setResults([]);
        setStatus(outcome.error ?? "Search failed");
        return;
      }
      setResults(outcome.results);
      setSelected(0);
      setStatus(`${outcome.results.length} results`);
    },
    [hasYtDlp, onNotice],
  );

  const play = useCallback(
    (video: VideoResult | undefined) => {
      if (!video) return;
      if (!hasMpv) {
        onNotice("mpv is not installed — press o to open it in the browser");
        setStatus("mpv is not installed");
        return;
      }
      const started = launchDetached("mpv", ["--no-terminal", "--really-quiet", "--force-window=yes", video.url]);
      if (!started) {
        onNotice("mpv failed to start");
        return;
      }
      setNowPlaying(video);
      setStatus(`Playing in mpv`);
      onNotice(`Playing ${video.title}`);
    },
    [hasMpv, onNotice],
  );

  const openInBrowser = useCallback(
    (video: VideoResult | undefined) => {
      if (!video) return;
      if (!openExternal(video.url || youtubeUrl(video.id), config.browser.command)) {
        onNotice("Could not open the browser");
        return;
      }
      onNotice("Opened in the browser");
    },
    [config.browser.command, onNotice],
  );

  const current = results[selected];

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
      setSelected((index) => Math.min(Math.max(0, results.length - 1), index + 1));
      return;
    }
    if (name === "k" || name === "up") {
      key.stopPropagation();
      setSelected((index) => Math.max(0, index - 1));
      return;
    }
    if (name === "return") {
      key.stopPropagation();
      play(current);
      return;
    }
    if (name === "a") {
      key.stopPropagation();
      if (current) setQueue((items) => [...items, current]);
      return;
    }
    if (name === "o") {
      key.stopPropagation();
      openInBrowser(current);
      return;
    }
    if (name === "p" && key.shift) {
      key.stopPropagation();
      const [next, ...rest] = queue;
      if (next) {
        setQueue(rest);
        play(next);
      }
    }
  });

  return (
    <box flexGrow={1} flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1}>
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.fgStrong}>YouTube</text>
        <box width={2} />
        <text fg={theme.dim}>search yt-dlp · play mpv</text>
        <box flexGrow={1} />
        <text fg={hasYtDlp ? theme.muted : theme.danger}>yt-dlp {hasYtDlp ? "✓" : "✗"}</text>
        <box width={2} />
        <text fg={hasMpv ? theme.muted : theme.danger}>mpv {hasMpv ? "✓" : "✗"}</text>
        <box width={2} />
        <text fg={theme.dim}>/ search</text>
      </box>

      <box height={1} />
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.accent}>› </text>
        <input
          ref={inputRef}
          flexGrow={1}
          value={query}
          focused={inputFocused}
          placeholder="Search YouTube, then Enter"
          onInput={setQuery}
          onSubmit={(value) => {
            setInputFocused(false);
            inputRef.current?.blur();
            void search(value);
          }}
          backgroundColor={theme.bg}
          focusedTextColor={theme.fg}
          cursorColor={theme.accent}
        />
      </box>

      <box height={1} />
      <text fg={busy ? theme.accent : theme.dim}>{status ?? "No search yet."}</text>

      <box flexDirection="column" flexGrow={1} paddingTop={1}>
        {results.map((video, index) => {
          const isSelected = index === selected;
          return (
            <box key={video.id} flexDirection="column" paddingBottom={1} onMouseDown={() => setSelected(index)}>
              <box flexDirection="row">
                <text fg={isSelected ? theme.accent : theme.dim}>{isSelected ? "▌ " : "  "}</text>
                <text fg={isSelected ? theme.fgStrong : theme.fg}>{video.title}</text>
              </box>
              <text fg={theme.dim}>
                {"    "}
                {video.uploader} · {formatDuration(video.durationSeconds)}
              </text>
            </box>
          );
        })}
      </box>

      {nowPlaying ? (
        <box flexDirection="column" flexShrink={0}>
          <text fg={theme.muted}>Now playing in mpv</text>
          <text fg={theme.fg}>{nowPlaying.title}</text>
        </box>
      ) : null}

      <box flexShrink={0} paddingTop={1}>
        <text fg={theme.dim}>
          Enter play · a queue ({queue.length}) · Shift+P next · o browser · ? keys
        </text>
      </box>
      <box height={1} />
    </box>
  );
}
