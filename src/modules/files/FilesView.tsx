import type { InputRenderable, NativeImage, ScrollBoxRenderable, VideoMetadata, VideoRenderable } from "@opentui/core";
import { useModuleKeyboard, useModuleSize } from "../../app/modules/hooks";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ModuleProps } from "../../app/modules/types";
import { theme } from "../../app/theme";
import {
  displayPath,
  formatFileSize,
  formatModified,
  homeDirectory,
  listDirectory,
  mediaLabel,
  parentDirectory,
  readTextPreview,
  type FileEntry,
  type FileMedia,
} from "../../services/files/files";
import { openExternal } from "../../services/integrations/exec";

const IMAGE_HINT = "Images are rendered through the terminal graphics protocol.";
const VIDEO_HINT = "Inline playback supports MP4/H.264. Press o for another player.";
const MAX_FILTERED = 500;

function truncate(value: string, max: number): string {
  const chars = Array.from(value);
  if (chars.length <= max) return value;
  if (max <= 1) return "…";
  return `${chars.slice(0, max - 1).join("")}…`;
}

function truncateLeft(value: string, max: number): string {
  const chars = Array.from(value);
  if (chars.length <= max) return value;
  if (max <= 1) return "…";
  return `…${chars.slice(chars.length - max + 1).join("")}`;
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
  const minutes = Math.floor(seconds / 60);
  const rest = Math.floor(seconds % 60).toString().padStart(2, "0");
  return `${minutes}:${rest}`;
}

function iconFor(media: FileMedia): string {
  switch (media) {
    case "directory":
      return "▸";
    case "image":
      return "▧";
    case "video":
      return "▶";
    case "audio":
      return "♪";
    case "text":
      return "≡";
    case "pdf":
      return "▤";
    case "archive":
      return "▣";
    default:
      return "·";
  }
}

function colorFor(media: FileMedia): string {
  if (media === "directory") return theme.accent;
  if (media === "image" || media === "video") return theme.fgStrong;
  return theme.muted;
}

function joinMeta(parts: Array<string | null | undefined>): string {
  return parts.filter((part): part is string => Boolean(part)).join(" · ");
}

interface ImagePreviewState {
  path: string;
  size?: { width: number; height: number };
  error?: string;
}

interface VideoPreviewState {
  path: string;
  meta?: VideoMetadata;
  error?: string;
  playing?: boolean;
}

/**
 * Native file browser: the list is Mimir-rendered, while OpenTUI's native
 * image/video nodes do the real decoding and drawing. Video previews are
 * paused by unloading the node whenever Files is not the visible tab.
 */
export function FilesView({ active, onNotice, onHelp, initialDirectory }: ModuleProps & { initialDirectory?: string }) {
  const { width } = useModuleSize(active);
  const home = useMemo(() => initialDirectory ?? homeDirectory(), [initialDirectory]);
  const [directory, setDirectory] = useState(home);
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState(0);
  const [query, setQuery] = useState("");
  const [inputFocused, setInputFocused] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [textPreview, setTextPreview] = useState("");
  const [imagePreview, setImagePreview] = useState<ImagePreviewState | null>(null);
  const [videoPreview, setVideoPreview] = useState<VideoPreviewState | null>(null);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const inputRef = useRef<InputRenderable | null>(null);
  const listRef = useRef<ScrollBoxRenderable | null>(null);
  const videoRef = useRef<VideoRenderable | null>(null);

  const listWidth = Math.max(28, Math.min(44, Math.floor(width * 0.36)));
  const pathWidth = Math.max(20, width - listWidth - 12);

  const load = useCallback(
    (path: string) => {
      const result = listDirectory(path, showHidden);
      setEntries(result.entries);
      setError(result.error);
      setSelected((index) => Math.min(index, Math.max(0, result.entries.length - 1)));
    },
    [showHidden],
  );

  useEffect(() => {
    if (!active) return;
    load(directory);
  }, [active, directory, load]);

  useEffect(() => {
    if (!active && inputFocused) {
      setInputFocused(false);
      inputRef.current?.blur();
    }
  }, [active, inputFocused]);

  useEffect(() => {
    if (inputFocused && active) inputRef.current?.focus();
  }, [active, inputFocused]);

  useEffect(() => {
    setSelected(0);
  }, [query]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matches = needle ? entries.filter((entry) => entry.name.toLowerCase().includes(needle)) : entries;
    return matches.slice(0, MAX_FILTERED);
  }, [entries, query]);

  const current = filtered[selected];
  const imageSize = imagePreview?.path === current?.path ? (imagePreview?.size ?? null) : null;
  const imageError = imagePreview?.path === current?.path ? (imagePreview?.error ?? null) : null;
  const videoMeta = videoPreview?.path === current?.path ? (videoPreview?.meta ?? null) : null;
  const videoError = videoPreview?.path === current?.path ? (videoPreview?.error ?? null) : null;
  const videoPlaying = videoPreview?.path === current?.path ? (videoPreview?.playing ?? false) : false;

  useEffect(() => {
    setSelected((index) => Math.min(index, Math.max(0, filtered.length - 1)));
  }, [filtered.length]);

  useEffect(() => {
    if (!active || !current) return;
    listRef.current?.scrollChildIntoView(`files-row-${selected}`, { align: "nearest" });
  }, [active, current, filtered.length, selected]);

  useEffect(() => {
    if (!active || !current || current.isDirectory) {
      setTextPreview("");
      return;
    }
    setTextPreview(current.media === "text" ? readTextPreview(current.path) : "");
  }, [active, current?.modifiedAt, current?.path]);

  useEffect(() => {
    if (active) return;
    setImagePreview(null);
    setVideoPreview(null);
  }, [active]);

  const navigate = useCallback(
    (path: string) => {
      setDirectory(path);
      setQuery("");
      setSelected(0);
      setInputFocused(false);
      inputRef.current?.blur();
    },
    [],
  );

  const goUp = useCallback(() => {
    const parent = parentDirectory(directory);
    if (!parent) {
      onNotice("Already at the filesystem root");
      return;
    }
    navigate(parent);
  }, [directory, navigate, onNotice]);

  const openCurrent = useCallback(() => {
    if (!current) return;
    if (current.isDirectory) {
      navigate(current.path);
      return;
    }
    if (openExternal(current.path)) {
      onNotice(`Opened ${current.name}`);
    } else {
      onNotice(`No application is available for ${current.name}`);
    }
  }, [current, navigate, onNotice]);

  const openWithSystem = useCallback(() => {
    if (!current) return;
    if (openExternal(current.path)) {
      onNotice(`Opened ${current.name}`);
    } else {
      onNotice(`No application is available for ${current.name}`);
    }
  }, [current, onNotice]);

  const toggleHidden = useCallback(() => {
    setShowHidden((value) => !value);
    setSelected(0);
  }, []);

  const toggleVideo = useCallback(() => {
    if (!current || current.media !== "video") return;
    const video = videoRef.current;
    if (!video || !video.ready) {
      onNotice("The video is still loading");
      return;
    }
    video.toggle();
  }, [current, onNotice]);

  const toggleAudio = useCallback(() => {
    if (!current || current.media !== "video") return;
    if (videoMeta && !videoMeta.hasAudio) {
      onNotice("This video has no audio track");
      return;
    }
    setAudioEnabled((value) => !value);
  }, [current, onNotice, videoMeta]);

  useModuleKeyboard(active, (key) => {
    if (!active || key.eventType === "release") return;
    const name = key.name.toLowerCase();
    const stop = () => key.stopPropagation();

    if (inputFocused) {
      if (name === "escape") {
        stop();
        setInputFocused(false);
        setQuery("");
        inputRef.current?.blur();
      }
      return;
    }

    const move = (delta: number) => {
      stop();
      setSelected((index) => Math.max(0, Math.min(filtered.length - 1, index + delta)));
    };

    if (name === "?") {
      stop();
      onHelp();
      return;
    }
    if (name === "/") {
      stop();
      setInputFocused(true);
      return;
    }
    if (name === "j" || name === "down") {
      move(1);
      return;
    }
    if (name === "k" || name === "up") {
      move(-1);
      return;
    }
    if (name === "pageup") {
      move(-10);
      return;
    }
    if (name === "pagedown") {
      move(10);
      return;
    }
    if (name === "g" && !key.shift) {
      stop();
      setSelected(0);
      return;
    }
    if (name === "g" && key.shift) {
      stop();
      setSelected(Math.max(0, filtered.length - 1));
      return;
    }
    if (name === "end") {
      stop();
      setSelected(Math.max(0, filtered.length - 1));
      return;
    }
    if (name === "h" && key.shift) {
      stop();
      navigate(home);
      return;
    }
    if (name === "r" && key.shift) {
      stop();
      navigate("/");
      return;
    }
    if (name === "~" || name === "home") {
      stop();
      navigate(home);
      return;
    }
    if (name === "h" || name === "left" || name === "backspace") {
      stop();
      goUp();
      return;
    }
    if (name === "l" || name === "right" || name === "return" || name === "enter") {
      stop();
      openCurrent();
      return;
    }
    if (name === "o") {
      stop();
      openWithSystem();
      return;
    }
    if (name === ".") {
      stop();
      toggleHidden();
      return;
    }
    if (name === "r") {
      stop();
      load(directory);
      return;
    }
    if (name === "space" || name === " ") {
      stop();
      toggleVideo();
      return;
    }
    if (name === "m") {
      stop();
      toggleAudio();
    }
  });

  const meta = current
    ? joinMeta([
        current.broken ? "Broken symlink" : mediaLabel(current.media),
        current.symlink && !current.broken ? "symlink" : null,
        current.isDirectory ? null : formatFileSize(current.size),
        current.isDirectory ? null : formatModified(current.modifiedAt),
        current.media === "image" && imageSize ? `${imageSize.width}×${imageSize.height}` : null,
        current.media === "video" && videoMeta
          ? `${videoMeta.width}×${videoMeta.height} · ${videoMeta.fps ? `${videoMeta.fps} fps` : "video"} · ${formatDuration(videoMeta.duration)}`
          : null,
      ])
    : "";

  const preview = (() => {
    if (!active) return null;
    if (!current) {
      return <text fg={theme.muted}>{entries.length === 0 ? "This folder is empty." : "No files match the filter."}</text>;
    }
    if (current.isDirectory) {
      return (
        <box flexDirection="column">
          <text fg={theme.muted}>Enter or l opens this folder.</text>
        </box>
      );
    }
    if (current.media === "image") {
      if (imageError) {
        return (
          <box flexDirection="column">
            <text fg={theme.danger}>This image could not be decoded.</text>
            <text fg={theme.muted}>{truncate(imageError, 100)}</text>
            <box height={1} />
            <text fg={theme.dim}>{IMAGE_HINT}</text>
          </box>
        );
      }
      return (
        <box flexGrow={1} flexDirection="column" minHeight={1}>
          <image
            key={`${current.path}:${current.modifiedAt}`}
            source={current.path}
            fit="fit"
            width="100%"
            flexGrow={1}
            minHeight={1}
            onLoad={(image: NativeImage) =>
              setImagePreview({ path: current.path, size: { width: image.width, height: image.height } })
            }
            onError={(reason) =>
              setImagePreview({ path: current.path, error: reason instanceof Error ? reason.message : String(reason) })
            }
          />
          <text fg={theme.dim}>{IMAGE_HINT}</text>
        </box>
      );
    }
    if (current.media === "video") {
      if (videoError) {
        return (
          <box flexDirection="column">
            <text fg={theme.danger}>This video cannot be rendered inline.</text>
            <text fg={theme.muted}>{truncate(videoError, 100)}</text>
            <box height={1} />
            <text fg={theme.dim}>{VIDEO_HINT}</text>
          </box>
        );
      }
      return (
        <box flexGrow={1} flexDirection="column" minHeight={1}>
          <video
            key={`${current.path}:${current.modifiedAt}:${audioEnabled ? "audio" : "muted"}`}
            ref={videoRef}
            source={current.path}
            fit="fit"
            width="100%"
            flexGrow={1}
            minHeight={1}
            autoplay
            loop
            audio={audioEnabled}
            muted={!audioEnabled}
            maxFps={30}
            onReady={(metadata) => {
              setVideoPreview({ path: current.path, meta: metadata, playing: true });
            }}
            onPlay={() =>
              setVideoPreview((preview) =>
                preview?.path === current.path ? { ...preview, playing: true } : { path: current.path, playing: true },
              )
            }
            onPause={() =>
              setVideoPreview((preview) =>
                preview?.path === current.path ? { ...preview, playing: false } : { path: current.path, playing: false },
              )
            }
            onError={(reason) => {
              setVideoPreview({
                path: current.path,
                error: reason instanceof Error ? reason.message : String(reason),
                playing: false,
              });
            }}
          />
          <text fg={theme.dim}>
            {videoMeta
              ? `${videoPlaying ? "playing" : "paused"} · ${videoMeta.hasAudio ? (audioEnabled ? "sound on" : "sound off") : "no audio"}`
              : "opening video…"}
          </text>
          <text fg={theme.dim}>space play/pause · m sound · enter/o external</text>
        </box>
      );
    }
    if (current.media === "text") {
      return (
        <box flexGrow={1} flexDirection="column" minHeight={1}>
          <scrollbox flexGrow={1} scrollY>
            <text fg={theme.fg} wrapMode="word">
              {textPreview || "Empty file."}
            </text>
          </scrollbox>
        </box>
      );
    }
    if (current.media === "pdf") {
      return <text fg={theme.muted}>PDF preview is not rendered inline. Press o to open it.</text>;
    }
    if (current.media === "audio") {
      return <text fg={theme.muted}>Audio preview is not rendered inline. Press o to open it.</text>;
    }
    if (current.media === "archive") {
      return <text fg={theme.muted}>Archive. Press o to open it with the system handler.</text>;
    }
    return <text fg={theme.muted}>No inline preview for this file type. Press o to open it.</text>;
  })();

  return (
    <box flexGrow={1} flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1}>
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.fgStrong}>Files</text>
        <box width={2} />
        <text fg={theme.muted}>{truncateLeft(displayPath(directory, home), pathWidth)}</text>
        <box flexGrow={1} />
        <text fg={theme.dim}>
          {filtered.length} {filtered.length === 1 ? "item" : "items"}
          {showHidden ? " · hidden" : ""}
        </text>
      </box>

      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.accent}>› </text>
        <input
          ref={inputRef}
          flexGrow={1}
          value={query}
          focused={inputFocused}
          placeholder="Filter this folder"
          onInput={setQuery}
          onSubmit={() => {
            setInputFocused(false);
            inputRef.current?.blur();
            openCurrent();
          }}
          backgroundColor={theme.bg}
          focusedTextColor={theme.fg}
          cursorColor={theme.accent}
        />
        <text fg={theme.dim}> / filter</text>
      </box>

      <box height={1} flexShrink={0} />

      <box flexDirection="row" flexGrow={1} minHeight={1}>
        <box flexDirection="column" width={listWidth} flexShrink={0} paddingRight={1}>
          {error ? (
            <text fg={theme.danger}>{truncate(error, listWidth - 2)}</text>
          ) : filtered.length === 0 ? (
            <text fg={theme.muted}>{entries.length === 0 ? "Empty folder." : "No matches."}</text>
          ) : (
            <scrollbox ref={listRef} flexGrow={1} scrollY>
              {filtered.map((entry, index) => {
                const selectedRow = index === selected;
                return (
                  <box
                    key={entry.path}
                    id={`files-row-${index}`}
                    flexDirection="row"
                    height={1}
                    width="100%"
                    backgroundColor={selectedRow ? theme.surface : undefined}
                    onMouseDown={() => setSelected(index)}
                  >
                    <text fg={selectedRow ? theme.accent : theme.dim}>{selectedRow ? "▌ " : "  "}</text>
                    <text fg={colorFor(entry.media)}>{iconFor(entry.media)} </text>
                    <text fg={selectedRow ? theme.fgStrong : theme.fg}>
                      {truncate(entry.name, listWidth - 6)}
                      {entry.isDirectory ? "/" : ""}
                      {entry.symlink ? "@" : ""}
                    </text>
                  </box>
                );
              })}
            </scrollbox>
          )}
        </box>

        <box flexGrow={1} flexDirection="column" minWidth={1} paddingLeft={2}>
          {current ? (
            <>
              <text fg={theme.fgStrong}>{truncate(current.name, pathWidth)}</text>
              <text fg={theme.dim}>{meta}</text>
              <text fg={theme.muted}>{truncateLeft(displayPath(current.path, home), pathWidth)}</text>
              <box height={1} flexShrink={0} />
            </>
          ) : null}
          <box flexGrow={1} minHeight={1}>
            {preview}
          </box>
        </box>
      </box>

      <box flexShrink={0} paddingTop={1}>
        <text fg={theme.dim}>
          j k move · enter open · h parent · o external · . hidden · r reload · ? keys
        </text>
      </box>
    </box>
  );
}
