import type { TextareaRenderable, MouseEvent } from "@opentui/core";
import { useEffect, useRef } from "react";
import { theme } from "../theme";

export interface StickyNoteProps {
  body: string;
  path: string;
  dateLabel: string;
  timeLabel: string;
  left: number;
  top: number;
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
  focused: boolean;
  savedLabel: string | null;
  error: string | null;
  onChange: (value: string) => void;
  onMinimize: () => void;
  onMove: (left: number, top: number) => void;
  onMoveEnd: () => void;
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
 * A floating daily note. The header is the drag handle, the date sits next to
 * the title, and the minimize button leaves a small tab at the top so the note
 * never disappears behind the workspace.
 */
export function StickyNote({
  body,
  path,
  dateLabel,
  timeLabel,
  left,
  top,
  width,
  height,
  viewportWidth,
  viewportHeight,
  focused,
  savedLabel,
  error,
  onChange,
  onMinimize,
  onMove,
  onMoveEnd,
  onSave,
}: StickyNoteProps) {
  const inputRef = useRef<TextareaRenderable | null>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);

  useEffect(() => {
    if (focused) inputRef.current?.focus();
  }, [focused]);

  const startDrag = (event: MouseEvent) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    drag.current = { x: event.x, y: event.y, left, top };
  };

  const dragTo = (event: MouseEvent) => {
    const origin = drag.current;
    if (!origin) return;
    event.stopPropagation();
    onMove(
      clamp(origin.left + event.x - origin.x, 0, Math.max(0, viewportWidth - width)),
      clamp(origin.top + event.y - origin.y, 1, Math.max(1, viewportHeight - height - 2)),
    );
  };

  const endDrag = () => {
    if (!drag.current) return;
    drag.current = null;
    onMoveEnd();
  };

  return (
    <box
      position="absolute"
      left={clamp(left, 0, Math.max(0, viewportWidth - width))}
      top={clamp(top, 1, Math.max(1, viewportHeight - height - 2))}
      width={width}
      height={height}
      zIndex={9}
      flexDirection="column"
      border
      borderStyle="single"
      borderColor={theme.accent}
      backgroundColor={theme.surface}
      title=" daily note "
      titleColor={theme.accent}
      titleAlignment="left"
    >
      <box
        flexDirection="row"
        height={1}
        flexShrink={0}
        paddingLeft={1}
        paddingRight={1}
        onMouseDown={startDrag}
        onMouseDrag={dragTo}
        onMouseDragEnd={endDrag}
      >
        <text fg={theme.accent}>⠿</text>
        <text fg={theme.fgStrong}> {dateLabel}</text>
        <box flexGrow={1} />
        <text fg={theme.dim}>{timeLabel}</text>
        <box
          width={4}
          flexShrink={0}
          onMouseDown={(event) => {
            event.stopPropagation();
            onMinimize();
          }}
        >
          <text fg={theme.muted}> [−]</text>
        </box>
      </box>

      <box flexDirection="row" height={1} flexShrink={0} paddingLeft={1} paddingRight={1}>
        <text fg={theme.dim}>{shortenPath(path, Math.max(18, width - 4))}</text>
      </box>

      <box flexGrow={1} minHeight={1} paddingLeft={1} paddingRight={1} paddingTop={0}>
        <textarea
          ref={inputRef}
          flexGrow={1}
          initialValue={body}
          focused={focused}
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

      <box flexDirection="row" height={1} flexShrink={0} paddingLeft={1} paddingRight={1}>
        <text fg={error ? theme.danger : theme.dim}>
          {error ? `save failed: ${error}` : savedLabel ? `saved ${savedLabel}` : "auto-saves"}
        </text>
        <box flexGrow={1} />
        <box onMouseDown={() => onSave()}>
          <text fg={theme.muted}>Ctrl+S save</text>
        </box>
      </box>
    </box>
  );
}

export interface StickyTabProps {
  left: number;
  top: number;
  width: number;
  viewportWidth: number;
  savedLabel: string | null;
  onOpen: () => void;
}

/** The minimized state: one clickable tab, still on top of the workspace. */
export function StickyTab({ left, top, width, viewportWidth, savedLabel, onOpen }: StickyTabProps) {
  return (
    <box
      position="absolute"
      left={clamp(left, 0, Math.max(0, viewportWidth - width))}
      top={clamp(top, 1, 1)}
      width={width}
      height={3}
      zIndex={9}
      border
      borderStyle="single"
      borderColor={theme.borderActive}
      backgroundColor={theme.surface}
      onMouseDown={onOpen}
    >
      <box flexDirection="row" height={1} paddingLeft={1} paddingRight={1}>
        <text fg={theme.accent}>▤ daily note</text>
        <box flexGrow={1} />
        <text fg={theme.dim}>{savedLabel ? `saved ${savedLabel}` : "open"}</text>
      </box>
      <box flexDirection="row" height={1} paddingLeft={1} paddingRight={1}>
        <text fg={theme.dim}>click or Alt+K to open</text>
      </box>
    </box>
  );
}
