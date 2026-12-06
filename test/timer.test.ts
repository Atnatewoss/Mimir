import { describe, expect, test } from "bun:test";
import {
  formatTimerRemaining,
  initialTimerState,
  timerAdvance,
  timerApplyDurations,
  timerReset,
  timerTick,
  timerToggle,
} from "../src/services/timer/timer";

describe("timer", () => {
  test("starts idle, toggles to running, pauses and resumes", () => {
    const idle = initialTimerState(25, 5);
    expect(idle).toEqual({ mode: "focus", status: "idle", remaining: 1500, total: 1500, focusCycles: 0 });

    const running = timerToggle(idle);
    expect(running.status).toBe("running");

    expect(timerTick(running).remaining).toBe(1499);
    expect(timerToggle(running).status).toBe("paused");
    expect(timerTick({ ...running, status: "paused" }).remaining).toBe(1500);
  });

  test("reaching zero marks the session done", () => {
    const state = { ...initialTimerState(1, 1), status: "running" as const, remaining: 1 };
    expect(timerTick(state)).toMatchObject({ remaining: 0, status: "done" });
    // Done sessions do not toggle back into running; advance or reset instead.
    const done = timerTick(state);
    expect(timerToggle(done)).toEqual(done);
  });

  test("advance starts the next session on its own when asked", () => {
    const done = { ...initialTimerState(25, 5), status: "done" as const, remaining: 0 };
    const breakState = timerAdvance(done, 25, 5, true);
    expect(breakState).toMatchObject({ mode: "break", status: "running", remaining: 300, total: 300, focusCycles: 1 });

    const focusState = timerAdvance(breakState, 25, 5, true);
    expect(focusState).toMatchObject({ mode: "focus", status: "running", remaining: 1500, focusCycles: 1 });

    expect(timerAdvance(done, 25, 5).status).toBe("idle");
  });

  test("duration edits rebuild the current total and cap time left", () => {
    const running = { ...initialTimerState(25, 5), status: "running" as const, remaining: 900, total: 1500 };
    expect(timerApplyDurations(running, 10, 5)).toMatchObject({ remaining: 600, total: 600 });
    expect(timerApplyDurations(running, 5, 5)).toMatchObject({ remaining: 300, total: 300 });
    expect(timerApplyDurations(initialTimerState(25, 5), 15, 5)).toMatchObject({ remaining: 900, total: 900 });
  });

  test("reset returns to a fresh idle focus session", () => {
    expect(timerReset(50, 10)).toEqual({
      mode: "focus",
      status: "idle",
      remaining: 3000,
      total: 3000,
      focusCycles: 0,
    });
  });

  test("formats remaining seconds", () => {
    expect(formatTimerRemaining(1500)).toBe("25:00");
    expect(formatTimerRemaining(247)).toBe("4:07");
  });
});
