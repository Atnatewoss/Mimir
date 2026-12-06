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

/** Toggle between running and paused. */
export function timerToggle(state: TimerState): TimerState {
  if (state.status === "running") return timerPause(state);
  return timerStart(state);
}

/**
 * Advance the clock by one second. Returns the new state; if the session just
 * reached zero the status is "done" and the caller should notify the user.
 */
export function timerTick(state: TimerState): TimerState {
  if (state.status !== "running") return state;
  const next = state.remaining - 1;
  if (next <= 0) return { ...state, remaining: 0, status: "done" };
  return { ...state, remaining: next };
}

/**
 * Switch to the next mode. If the current focus session just ended, increment
 * focusCycles. The status resets to idle so the user starts the next session
 * deliberately.
 */
export function timerAdvance(state: TimerState, focusMinutes: number, breakMinutes: number): TimerState {
  const nextMode: TimerMode = state.mode === "focus" ? "break" : "focus";
  const minutes = nextMode === "focus" ? focusMinutes : breakMinutes;
  const total = minutes * 60;
  const focusCycles = state.mode === "focus" ? state.focusCycles + 1 : state.focusCycles;
  return { mode: nextMode, status: "idle", remaining: total, total, focusCycles };
}

/** Reset to the first focus session, idle. */
export function timerReset(focusMinutes: number, breakMinutes: number): TimerState {
  return initialTimerState(focusMinutes, breakMinutes);
}

/** "25:00" or "4:07". */
export function formatTimerRemaining(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export interface TimerViewState {
  open: boolean;
  left: number | null;
  top: number | null;
}

export const DEFAULT_TIMER_VIEW: TimerViewState = { open: false, left: null, top: null };
