/**
 * Focus/break timer state machine.
 *
 * The caller owns the tick loop (a setInterval in the React layer). This module
 * holds only plain data and pure transitions so it stays testable without a
 * DOM or a renderer.
 */

export type TimerMode = "focus" | "break";
export type TimerStatus = "idle" | "running" | "paused" | "done";

export interface TimerState {
  mode: TimerMode;
  status: TimerStatus;
  /** Remaining seconds in the current session. */
  remaining: number;
  /** Total seconds for the current session, used to draw the progress bar. */
  total: number;
  /** Number of focus sessions completed since the timer was last reset. */
  focusCycles: number;
}

export function initialTimerState(focusMinutes: number, breakMinutes: number): TimerState {
  const total = focusMinutes * 60;
  return { mode: "focus", status: "idle", remaining: total, total, focusCycles: 0 };
}

/** Start or resume the current session. */
export function timerStart(state: TimerState): TimerState {
  if (state.status === "done" || state.status === "running") return state;
  return { ...state, status: "running" };
}

/** Pause a running session. */
export function timerPause(state: TimerState): TimerState {
  if (state.status !== "running") return state;
  return { ...state, status: "paused" };
}

/** Toggle between running and paused. Only acts when idle, running, or paused. */
export function timerToggle(state: TimerState): TimerState {
  if (state.status === "running") return timerPause(state);
  if (state.status === "idle" || state.status === "paused") return timerStart(state);
  return state;
}

/**
 * Advance the clock by one second. Returns the new state. When the session
 * reaches zero the status becomes "done"; the caller is responsible for calling
 * timerAdvance to move to the next mode.
 */
export function timerTick(state: TimerState): TimerState {
  if (state.status !== "running") return state;
  const next = state.remaining - 1;
  if (next <= 0) return { ...state, remaining: 0, status: "done" };
  return { ...state, remaining: next };
}

/**
 * Move to the next mode (focus->break or break->focus). Pass autoStart=true to
 * begin the next session immediately without requiring a Space press, which is
 * the behaviour when a session expires naturally.
 */
export function timerAdvance(
  state: TimerState,
  focusMinutes: number,
  breakMinutes: number,
  autoStart = false,
): TimerState {
  const nextMode: TimerMode = state.mode === "focus" ? "break" : "focus";
  const minutes = nextMode === "focus" ? focusMinutes : breakMinutes;
  const total = minutes * 60;
  const focusCycles = state.mode === "focus" ? state.focusCycles + 1 : state.focusCycles;
  const status: TimerStatus = autoStart ? "running" : "idle";
  return { mode: nextMode, status, remaining: total, total, focusCycles };
}

/** Reset to the first focus session, idle. */
export function timerReset(focusMinutes: number, breakMinutes: number): TimerState {
  return initialTimerState(focusMinutes, breakMinutes);
}

/** Rebuild the current session total when durations change mid-session. */
export function timerApplyDurations(
  state: TimerState,
  focusMinutes: number,
  breakMinutes: number,
): TimerState {
  const minutes = state.mode === "focus" ? focusMinutes : breakMinutes;
  const newTotal = minutes * 60;
  // A paused or running session keeps its remaining time, capped at the new total.
  if (state.status === "idle" || state.status === "done") {
    return { ...state, remaining: newTotal, total: newTotal };
  }
  const remaining = Math.min(state.remaining, newTotal);
  return { ...state, remaining, total: newTotal };
}

/** "25:00" or "4:07". */
export function formatTimerRemaining(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}
