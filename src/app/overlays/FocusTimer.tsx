import type { MouseEvent } from "@opentui/core";
import { useRef } from "react";
import {
  formatTimerRemaining,
  type TimerMode,
  type TimerStatus,
} from "../../services/timer/timer";
import { theme } from "../theme";

export interface FocusTimerProps {
  mode: TimerMode;
  status: TimerStatus;
  remaining: number;
  total: number;
  focusCycles: number;
  focusDuration: number;
  breakDuration: number;
  left: number;
  top: number;
  width: number;
  viewportWidth: number;
  viewportHeight: number;
  onToggle: () => void;
  onAdvance: () => void;
  onReset: () => void;
  onMinimize: () => void;
  onMove: (left: number, top: number) => void;
  onMoveEnd: () => void;
}

export interface FocusTimerTabProps {
  mode: TimerMode;
  status: TimerStatus;
  remaining: number;
  left: number;
  top: number;
  width: number;
  viewportWidth: number;
  onOpen: () => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Width of the progress bar in characters, filled to represent elapsed time. */
function progressBar(remaining: number, total: number, width: number): string {
  if (total <= 0 || width <= 0) return "";
  const filled = Math.round(((total - remaining) / total) * width);
  return "█".repeat(filled) + "░".repeat(width - filled);
}

function modeLabel(mode: TimerMode): string {
  return mode === "focus" ? "focus" : "break";
}

function statusLabel(status: TimerStatus): string {
  switch (status) {
    case "idle":
      return "Space to start";
    case "running":
      return "Space to pause";
    case "paused":
      return "Space to resume";
    case "done":
      return "Enter to continue";
  }
}

function accentForMode(mode: TimerMode): string {
  // Break uses the success/green hue when the theme defines one; focus uses
  // the primary accent.
  return mode === "focus" ? theme.accent : (theme.success ?? theme.accent);
}

/**
 * Floating focus/break timer. The header is the drag handle. Space toggles
 * start/pause, Enter advances to the next session, r resets everything.
 */
export function FocusTimer({
  mode,
  status,
  remaining,
  total,
  focusCycles,
  focusDuration,
  breakDuration,
  left,
  top,
  width,
  viewportWidth,
  viewportHeight,
  onToggle,
  onAdvance,
  onReset,
  onMinimize,
  onMove,
  onMoveEnd,
}: FocusTimerProps) {
  const HEIGHT = 7;
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const accent = accentForMode(mode);
  const barWidth = Math.max(0, width - 4);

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
      clamp(origin.top + event.y - origin.y, 1, Math.max(1, viewportHeight - HEIGHT - 2)),
    );
  };

  const endDrag = () => {
    if (!drag.current) return;
    drag.current = null;
    onMoveEnd();
  };

  const cycleHint = focusCycles === 1 ? "1 session done" : focusCycles > 1 ? `${focusCycles} sessions done` : "";
  const durationHint = `${focusDuration}m / ${breakDuration}m`;

  return (
    <box
      position="absolute"
      left={clamp(left, 0, Math.max(0, viewportWidth - width))}
      top={clamp(top, 1, Math.max(1, viewportHeight - HEIGHT - 2))}
      width={width}
      height={HEIGHT}
      zIndex={9}
      flexDirection="column"
      border
      borderStyle="single"
      borderColor={accent}
      backgroundColor={theme.surface}
      title=" timer "
      titleColor={accent}
      titleAlignment="left"
    >
      {/* drag handle row */}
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
        <text fg={accent}>⠿</text>
        <text fg={theme.fgStrong}> {modeLabel(mode)}</text>
        <box flexGrow={1} />
        <text fg={theme.dim}>{durationHint}</text>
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

      {/* countdown */}
      <box flexDirection="row" height={1} flexShrink={0} paddingLeft={1} paddingRight={1}>
        <text fg={status === "done" ? (theme.success ?? accent) : theme.fgStrong}>
          {formatTimerRemaining(remaining)}
        </text>
        <box flexGrow={1} />
        <text fg={theme.dim}>{cycleHint}</text>
      </box>

      {/* progress bar */}
      <box height={1} flexShrink={0} paddingLeft={1} paddingRight={1}>
        <text fg={accent}>{progressBar(remaining, total, barWidth)}</text>
      </box>

      {/* status hint */}
      <box height={1} flexShrink={0} paddingLeft={1} paddingRight={1}>
        <text fg={theme.dim}>{statusLabel(status)}</text>
      </box>

      {/* key hints */}
      <box flexDirection="row" height={1} flexShrink={0} paddingLeft={1} paddingRight={1}>
        <box
          onMouseDown={(event) => {
            event.stopPropagation();
            onToggle();
          }}
        >
          <text fg={theme.muted}>Space</text>
        </box>
        <text fg={theme.dim}> start/pause  </text>
        <box
          onMouseDown={(event) => {
            event.stopPropagation();
            onAdvance();
          }}
        >
          <text fg={theme.muted}>Enter</text>
        </box>
        <text fg={theme.dim}> next  </text>
        <box
          onMouseDown={(event) => {
            event.stopPropagation();
            onReset();
          }}
        >
          <text fg={theme.muted}>r</text>
        </box>
        <text fg={theme.dim}> reset</text>
      </box>
    </box>
  );
}

/** The minimized pill shown when the timer is hidden. */
export function FocusTimerTab({
  mode,
  status,
  remaining,
  left,
  top,
  width,
  viewportWidth,
  onOpen,
}: FocusTimerTabProps) {
  const accent = accentForMode(mode);
  const label = status === "running"
    ? `${modeLabel(mode)} ${formatTimerRemaining(remaining)}`
    : `timer (${modeLabel(mode)})`;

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
        <text fg={accent}>⏱ {label}</text>
        <box flexGrow={1} />
        <text fg={theme.dim}>{status === "running" ? "running" : "paused"}</text>
      </box>
      <box flexDirection="row" height={1} paddingLeft={1} paddingRight={1}>
        <text fg={theme.dim}>click or Alt+F to open</text>
      </box>
    </box>
  );
}
