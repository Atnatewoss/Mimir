import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { TabId } from "../../types/tab";

/**
 * Screen-time tracking.
 *
 * Records how many seconds have been spent on each section, broken down by
 * calendar day. The day key is local time (YYYY-MM-DD) so the data follows
 * the user's clock. Two totals are kept:
 *
 * - today: the current local calendar day
 * - session: since the process started (always a subset of today or yesterday
 *   if Mimir spans midnight)
 *
 * Data is persisted to XDG_STATE_HOME/mimir/screentime.json. Writes are
 * debounced; the caller flushes on tab change and on quit.
 */

export type ScreenTimeRecord = Partial<Record<TabId, number>>;

export interface ScreenTimeDay {
  date: string;
  seconds: ScreenTimeRecord;
}

export interface ScreenTimeData {
  days: ScreenTimeDay[];
}

function statePath(env: NodeJS.ProcessEnv = process.env): string {
  const base = env.XDG_STATE_HOME?.trim() || join(homedir(), ".local", "state");
  return join(base, "mimir", "screentime.json");
}

function todayKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function loadData(env: NodeJS.ProcessEnv = process.env): ScreenTimeData {
  const path = statePath(env);
  if (!existsSync(path)) return { days: [] };
  try {
    const raw = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    const days = Array.isArray(raw.days) ? raw.days : [];
    return {
      days: days
        .filter(
          (d): d is ScreenTimeDay =>
            typeof d === "object" &&
            d !== null &&
            typeof (d as Record<string, unknown>).date === "string" &&
            typeof (d as Record<string, unknown>).seconds === "object",
        )
        .map((d) => ({
          date: d.date,
          seconds: d.seconds as ScreenTimeRecord,
        })),
    };
  } catch {
    return { days: [] };
  }
}

function saveData(data: ScreenTimeData, env: NodeJS.ProcessEnv = process.env): void {
  const path = statePath(env);
  mkdirSync(dirname(path), { recursive: true });
  // Keep only the last 30 days to bound file size.
  const trimmed: ScreenTimeData = {
    days: data.days.slice(-30),
  };
  writeFileSync(path, `${JSON.stringify(trimmed, null, 2)}\n`, "utf8");
}

export class ScreenTimeTracker {
  private readonly data: ScreenTimeData;
  private readonly sessionSeconds: ScreenTimeRecord = {};
  private activeTab: TabId | null = null;
  private activeStart: number | null = null;
  private readonly env: NodeJS.ProcessEnv;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    this.env = env;
    this.data = loadData(env);
  }

  /** Call whenever the active tab changes. Pass null when Mimir is quitting. */
  setTab(tab: TabId | null): void {
    this.flush();
    this.activeTab = tab;
    this.activeStart = tab !== null ? Date.now() : null;
  }

  /**
   * Flush elapsed time for the current tab into the in-memory records.
   * Does not write to disk; call persist() for that.
   */
  flush(): void {
    if (this.activeTab === null || this.activeStart === null) return;
    const elapsed = Math.floor((Date.now() - this.activeStart) / 1000);
    if (elapsed <= 0) return;

    const date = todayKey();
    let day = this.data.days.find((d) => d.date === date);
    if (!day) {
      day = { date, seconds: {} };
      this.data.days.push(day);
    }

    const tab = this.activeTab;
    day.seconds[tab] = (day.seconds[tab] ?? 0) + elapsed;
    this.sessionSeconds[tab] = (this.sessionSeconds[tab] ?? 0) + elapsed;

    // Reset so the next flush only counts new time.
    this.activeStart = Date.now();
  }

  persist(): void {
    this.flush();
    try {
      saveData(this.data, this.env);
    } catch {
      // Non-fatal: screen time is best-effort.
    }
  }

  /** Seconds per tab for the current local calendar day. */
  todaySeconds(): ScreenTimeRecord {
    this.flush();
    const date = todayKey();
    return { ...(this.data.days.find((d) => d.date === date)?.seconds ?? {}) };
  }

  /** Seconds per tab accumulated in the current process lifetime. */
  sessionSeconds_(): ScreenTimeRecord {
    this.flush();
    return { ...this.sessionSeconds };
  }

  /** All stored days, oldest first. */
  allDays(): ScreenTimeDay[] {
    this.flush();
    return [...this.data.days];
  }
}

/** Format a second count as "2h 14m" or "45m" or "< 1m". */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return "< 1m";
  const m = Math.floor(seconds / 60);
  const h = Math.floor(m / 60);
  if (h === 0) return `${m}m`;
  return `${h}h ${m % 60}m`;
}

/** Total seconds across all tabs in a record. */
export function totalSeconds(record: ScreenTimeRecord): number {
  return Object.values(record).reduce((sum, v) => sum + (v ?? 0), 0);
}
