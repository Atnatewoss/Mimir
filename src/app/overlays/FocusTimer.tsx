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
  anchorLeft: number;
  width: number;
  viewportWidth: number;
  viewportHeight: number;
  /** Configured chords, shown in the hint rows. */
  toggleChord: string;
  skipChord: string;
  resetChord: string;
  hideChord: string;
  onToggle: () => void;
  onAdvance: () => void;
  onReset: () => void;
  onClose: () => void;
  onChangeDurations: (focusMinutes: number, breakMinutes: number) => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function progressBar(remaining: number, total: number, width: number): string {
  if (total <= 0 || width <= 0) return "";
  const filled = Math.round(((total - remaining) / total) * width);
  return "█".repeat(filled) + "░".repeat(Math.max(0, width - filled));
}

function accentForMode(mode: TimerMode): string {
  return mode === "focus" ? theme.accent : (theme.success ?? theme.accent);
}

function modeLabel(mode: TimerMode): string {
  return mode === "focus" ? "focus" : "break";
}

function Step({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <box onMouseDown={(event: MouseEvent) => { event.stopPropagation(); onPress(); }}>
      <text fg={theme.muted}>{label}</text>
    </box>
  );
}

/**
 * Focus/break timer panel. Opens directly below the tab bar, anchored to the
 * position of the "r t" button. No drag; the tab bar button and the hotkey
 * both toggle it.
 *
 * Every control is a button: [start]/[pause], [skip], [reset], and the -/+
 * steps beside each duration. Each one has a global hotkey as well, printed at
 * the bottom so the panel explains itself. When a session ends the next one
 * starts on its own, so a focus session flows straight into its break.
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
  toggleChord,
  skipChord,
  resetChord,
  hideChord,
  onToggle,
  onAdvance,
  onReset,
  onClose,
  onChangeDurations,
}: FocusTimerProps) {
  const HEIGHT = 11;
  const accent = accentForMode(mode);
  const barWidth = Math.max(0, width - 4);
  const left = clamp(anchorLeft, 0, Math.max(0, viewportWidth - width));

  const cycleText = focusCycles > 0
    ? `${focusCycles} session${focusCycles === 1 ? "" : "s"} done`
    : "";

  const toggleLabel = status === "running" ? "pause" : status === "paused" ? "resume" : "start";

  const setFocus = (delta: number) =>
    onChangeDurations(clamp(focusDuration + delta, 1, 120), breakDuration);
  const setBreak = (delta: number) =>
    onChangeDurations(focusDuration, clamp(breakDuration + delta, 1, 60));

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
      borderStyle="rounded"
      borderColor={accent}
      backgroundColor={theme.surface}
    >
      {/* header: mode + cycles + close */}
      <box flexDirection="row" height={1} flexShrink={0} paddingLeft={1} paddingRight={1}>
        <text fg={accent}>⏱ {modeLabel(mode)}</text>
        {cycleText ? <text fg={theme.dim}>  {cycleText}</text> : null}
        <box flexGrow={1} />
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

      {/* countdown */}
      <box flexDirection="row" height={1} flexShrink={0} paddingLeft={1} paddingRight={1}>
        <text fg={status === "running" ? theme.fgStrong : theme.fg}>
          {formatTimerRemaining(remaining)}
        </text>
        <box flexGrow={1} />
        <text fg={theme.dim}>{status}</text>
      </box>

      {/* progress bar */}
      <box height={1} flexShrink={0} paddingLeft={1} paddingRight={1}>
        <text fg={accent}>{progressBar(remaining, total, barWidth)}</text>
      </box>

      {/* action buttons */}
      <box flexDirection="row" height={1} flexShrink={0} paddingLeft={1} paddingRight={1}>
        <box
          onMouseDown={(event: MouseEvent) => {
            event.stopPropagation();
            onToggle();
          }}
        >
          <text fg={theme.fgStrong}>{`[ ${toggleLabel} ]`}</text>
        </box>
        <text fg={theme.dim}>  </text>
        <box
          onMouseDown={(event: MouseEvent) => {
            event.stopPropagation();
            onAdvance();
          }}
        >
          <text fg={theme.muted}>[skip]</text>
        </box>
        <text fg={theme.dim}>  </text>
        <box
          onMouseDown={(event: MouseEvent) => {
            event.stopPropagation();
            onReset();
          }}
        >
          <text fg={theme.muted}>[reset]</text>
        </box>
      </box>

      {/* hints: every action has a hotkey, so the panel names them */}
      <box height={1} flexShrink={0} paddingLeft={1} paddingRight={1}>
        <text fg={theme.dim}>{`${toggleChord} start · ${skipChord} skip`}</text>
      </box>
      <box height={1} flexShrink={0} paddingLeft={1} paddingRight={1}>
        <text fg={theme.dim}>{`${resetChord} reset · ${hideChord} hide`}</text>
      </box>

      {/* separator */}
      <box height={1} flexShrink={0} paddingLeft={1} paddingRight={1}>
        <text fg={theme.border}>{"─".repeat(Math.max(1, width - 2))}</text>
      </box>

      {/* durations */}
      <box flexDirection="row" height={1} flexShrink={0} paddingLeft={1} paddingRight={1}>
        <text fg={theme.dim}>Focus </text>
        <text fg={theme.fgStrong}>{focusDuration}m</text>
        <Step label=" [-]" onPress={() => setFocus(-5)} />
        <Step label=" [+]" onPress={() => setFocus(5)} />
      </box>
      <box flexDirection="row" height={1} flexShrink={0} paddingLeft={1} paddingRight={1}>
        <text fg={theme.dim}>Break </text>
        <text fg={theme.fgStrong}>{breakDuration}m</text>
        <Step label=" [-]" onPress={() => setBreak(-5)} />
        <Step label=" [+]" onPress={() => setBreak(5)} />
      </box>
    </box>
  );
}
