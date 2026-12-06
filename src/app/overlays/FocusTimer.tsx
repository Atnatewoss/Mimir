import type { MouseEvent } from "@opentui/core";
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
  /** Left column where the panel anchors (aligns to the "r t" button in the tab bar). */
  anchorLeft: number;
  width: number;
  viewportWidth: number;
  viewportHeight: number;
  onToggle: () => void;
  onAdvance: () => void;
  onReset: () => void;
  onClose: () => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function progressBar(remaining: number, total: number, width: number): string {
  if (total <= 0 || width <= 0) return "";
  const filled = Math.round(((total - remaining) / total) * width);
  return "█".repeat(filled) + "░".repeat(width - filled);
}

function modeLabel(mode: TimerMode): string {
  return mode === "focus" ? "focus" : "break";
}

function statusHint(status: TimerStatus): string {
  switch (status) {
    case "idle":    return "Space start";
    case "running": return "Space pause";
    case "paused":  return "Space resume";
    case "done":    return "Enter continue";
  }
}

function accentForMode(mode: TimerMode): string {
  return mode === "focus" ? theme.accent : (theme.success ?? theme.accent);
}

/**
 * Focus/break timer panel. Opens directly below the tab bar, anchored to the
 * position of the "r t" button. No drag; the tab bar button and the hotkey
 * both toggle it.
 */
export function FocusTimer({
  mode,
  status,
  remaining,
  total,
  focusCycles,
  focusDuration,
  breakDuration,
  anchorLeft,
  width,
  viewportWidth,
  onToggle,
  onAdvance,
  onReset,
  onClose,
}: FocusTimerProps) {
  const HEIGHT = 7;
  const accent = accentForMode(mode);
  const barWidth = Math.max(0, width - 4);
  const left = clamp(anchorLeft, 0, Math.max(0, viewportWidth - width));

  const cycleHint = focusCycles === 1
    ? "1 done"
    : focusCycles > 1
      ? `${focusCycles} done`
      : "";
  const durationHint = `${focusDuration}m / ${breakDuration}m`;

  return (
    <box
      position="absolute"
      left={left}
      top={2}
      width={width}
      height={HEIGHT}
      zIndex={9}
      flexDirection="column"
      border
      borderStyle="single"
      borderColor={accent}
      backgroundColor={theme.surface}
    >
      {/* header */}
      <box flexDirection="row" height={1} flexShrink={0} paddingLeft={1} paddingRight={1}>
        <text fg={accent}>⏱ {modeLabel(mode)}</text>
        <box flexGrow={1} />
        <text fg={theme.dim}>{durationHint}</text>
        <box
          width={4}
          flexShrink={0}
          onMouseDown={(event: MouseEvent) => {
            event.stopPropagation();
            onClose();
          }}
        >
          <text fg={theme.muted}> [×]</text>
        </box>
      </box>

      {/* countdown + cycles */}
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

      {/* status */}
      <box height={1} flexShrink={0} paddingLeft={1} paddingRight={1}>
        <text fg={theme.dim}>{statusHint(status)}</text>
      </box>

      {/* key hints */}
      <box flexDirection="row" height={1} flexShrink={0} paddingLeft={1} paddingRight={1}>
        <box onMouseDown={(event: MouseEvent) => { event.stopPropagation(); onToggle(); }}>
          <text fg={theme.muted}>Space</text>
        </box>
        <text fg={theme.dim}>  </text>
        <box onMouseDown={(event: MouseEvent) => { event.stopPropagation(); onAdvance(); }}>
          <text fg={theme.muted}>Enter</text>
        </box>
        <text fg={theme.dim}> next  </text>
        <box onMouseDown={(event: MouseEvent) => { event.stopPropagation(); onReset(); }}>
          <text fg={theme.muted}>r</text>
        </box>
        <text fg={theme.dim}> reset</text>
      </box>
    </box>
  );
}
