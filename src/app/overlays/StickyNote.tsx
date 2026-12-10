import type { TextareaRenderable } from "@opentui/core";
import { useEffect, useRef } from "react";
import { theme } from "../theme";

export interface StickyNoteProps {
  /** Unique key - change this to force the textarea to reset (e.g. on day rollover). */
  contentKey: string;
  body: string;
  path: string;
  dateLabel: string;
  timeLabel: string;
  /** Left column where the panel anchors (aligns to the button in the tab bar). */
  anchorLeft: number;
  width: number;
  height: number;
  viewportWidth: number;
  savedLabel: string | null;
  error: string | null;
  /** Configured chord that minimizes the panel, printed in the footer. */
  hideChord: string;
  onChange: (value: string) => void;
  onClose: () => void;
  onSave: () => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function shortenPath(path: string, limit: number): string {
  if (path.length <= limit) return path;
  return `…${path.slice(path.length - limit + 1)}`;
}

/**
 * Daily note panel. Opens directly below the tab bar, anchored to the
 * position of the "d/n" button. No drag; the tab bar button and the hotkey
 * both toggle it.
 */
export function StickyNote({
  contentKey,
  body,
  path,
  dateLabel,
  timeLabel,
  anchorLeft,
  width,
  height,
  viewportWidth,
  savedLabel,
  error,
  hideChord,
  onChange,
  onClose,
  onSave,
}: StickyNoteProps) {
  const inputRef = useRef<TextareaRenderable | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const left = clamp(anchorLeft, 0, Math.max(0, viewportWidth - width));

  return (
    <box
      position="absolute"
      left={left}
      top={2}
      width={width}
      height={height}
      zIndex={9}
      flexDirection="column"
      border
      borderStyle="rounded"
      borderColor={theme.accent}
      backgroundColor={theme.surface}
    >
      {/* header */}
      <box
        flexDirection="row"
        height={1}
        flexShrink={0}
        paddingLeft={1}
        paddingRight={1}
      >
        <text fg={theme.accent}>▤</text>
        <text fg={theme.fgStrong}> {dateLabel}</text>
        <box flexGrow={1} />
        <text fg={theme.dim}>{timeLabel}</text>
        <box
          width={4}
          flexShrink={0}
          onMouseDown={(event) => {
            event.stopPropagation();
            onClose();
          }}
        >
          <text fg={theme.muted}> [×]</text>
        </box>
      </box>

      {/* file path */}
      <box height={1} flexShrink={0} paddingLeft={1} paddingRight={1}>
        <text fg={theme.dim}>{shortenPath(path, Math.max(18, width - 4))}</text>
      </box>

      {/* editor */}
      <box flexGrow={1} minHeight={1} paddingLeft={1} paddingRight={1}>
        <textarea
          key={contentKey}
          ref={inputRef}
          flexGrow={1}
          initialValue={body}
          focused
          wrapMode="word"
          backgroundColor={theme.surface}
          focusedBackgroundColor={theme.surface}
          textColor={theme.fg}
          focusedTextColor={theme.fg}
          cursorColor={theme.accent}
          onContentChange={() => {
            onChange(inputRef.current?.plainText ?? "");
          }}
        />
      </box>

      {/* status bar */}
      <box flexDirection="row" height={1} flexShrink={0} paddingLeft={1} paddingRight={1}>
        <text fg={error ? theme.danger : theme.dim}>
          {error ? `save failed: ${error}` : savedLabel ? `saved ${savedLabel}` : "auto-saves"}
        </text>
        <box flexGrow={1} />
        <text fg={theme.muted}>{`${hideChord} hide`}</text>
        <box onMouseDown={(event) => { event.stopPropagation(); onSave(); }}>
          <text fg={theme.muted}> · Ctrl+S save</text>
        </box>
      </box>
    </box>
  );
}
