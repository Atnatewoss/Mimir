import { useModuleKeyboard, useModuleSize } from "../../app/modules/hooks";
import { useEffect, useState } from "react";
import type { ModuleProps } from "../../app/modules/types";
import { theme } from "../../app/theme";
import {
  formatDuration,
  totalSeconds,
  type ScreenTimeRecord,
  type ScreenTimeDay,
} from "../../services/screentime/screentime";
import { SECTIONS, type TabId } from "../../types/tab";

/** Provided by App via an extra prop so the view reads from the shared tracker. */
export interface ScreenTimeViewProps extends ModuleProps {
  getToday: () => ScreenTimeRecord;
  getSession: () => ScreenTimeRecord;
  getAllDays: () => ScreenTimeDay[];
}

type ViewMode = "today" | "session" | "history";

const TAB_ORDER: TabId[] = [
  "terminal",
  "browser",
  "files",
  "notes",
  "movies",
  "system",
  "processes",
  "containers",
  "network",
  "profile",
  "settings",
];

function labelFor(id: TabId): string {
  return SECTIONS.find((s) => s.id === id)?.label ?? id;
}

/** A single row: label, bar, duration. */
function Row({
  label,
  seconds,
  maxSeconds,
  barWidth,
}: {
  label: string;
  seconds: number;
  maxSeconds: number;
  barWidth: number;
}) {
  const filled = maxSeconds > 0 ? Math.round((seconds / maxSeconds) * barWidth) : 0;
  const bar = "█".repeat(filled) + "░".repeat(Math.max(0, barWidth - filled));
  const dur = formatDuration(seconds);
  const col = Math.max(2, barWidth);

  return (
    <box flexDirection="row" height={1} flexShrink={0}>
      <text fg={theme.muted}>{label.padEnd(10).slice(0, 10)}</text>
      <text fg={theme.dim}> </text>
      <text fg={seconds > 0 ? theme.accent : theme.border}>{bar.slice(0, col)}</text>
      <text fg={theme.dim}> </text>
      <text fg={seconds > 0 ? theme.fgStrong : theme.dim}>{dur.padStart(7)}</text>
    </box>
  );
}

function recordRows(record: ScreenTimeRecord, barWidth: number) {
  const max = Math.max(1, ...Object.values(record).map((v) => v ?? 0));
  return TAB_ORDER.filter((id) => id !== "screentime").map((id) => ({
    id,
    seconds: record[id] ?? 0,
    max,
    barWidth,
  }));
}

/** "Mon Dec 6" from a YYYY-MM-DD key. */
function formatDayKey(key: string): string {
  try {
    const [y, m, d] = key.split("-").map(Number) as [number, number, number];
    return new Date(y, m - 1, d).toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
    });
  } catch {
    return key;
  }
}

/**
 * Screen time breakdown for the System rail. Shows time spent per section
 * with proportional bars.
 *
 * Keys: Tab cycles today / session / history. j/k scroll history.
 */
export function ScreenTimeView({
  active,
  getToday,
  getSession,
  getAllDays,
  onHelp,
}: ScreenTimeViewProps) {
  const { width } = useModuleSize(active);
  const [mode, setMode] = useState<ViewMode>("today");
  const [historyIndex, setHistoryIndex] = useState(0);
  const [tick, setTick] = useState(0);

  // Refresh every 5 seconds while visible so numbers update live.
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setTick((n) => n + 1), 5000);
    return () => clearInterval(id);
  }, [active]);

  // Reset to today view on each open.
  useEffect(() => {
    if (active) setMode("today");
  }, [active]);

  const barWidth = Math.max(10, width - 24);

  const today = getToday();
  const session = getSession();
  const allDays = getAllDays();
  const histDays = [...allDays].reverse(); // most recent first
  const histDay = histDays[historyIndex] ?? null;

  // Keep historyIndex in bounds when days change.
  useEffect(() => {
    setHistoryIndex((i) => Math.min(i, Math.max(0, histDays.length - 1)));
  }, [histDays.length]);

  const todayTotal = totalSeconds(today);
  const sessionTotal = totalSeconds(session);

  useModuleKeyboard(active, (key) => {
    if (!active || key.eventType === "release") return;
    const name = key.name.toLowerCase();
    if (name === "tab") {
      key.stopPropagation();
      setMode((m) => (m === "today" ? "session" : m === "session" ? "history" : "today"));
      return;
    }
    if (name === "?") {
      key.stopPropagation();
      onHelp();
      return;
    }
    if (mode === "history") {
      if (name === "j" || name === "down") {
        key.stopPropagation();
        setHistoryIndex((i) => Math.min(histDays.length - 1, i + 1));
      } else if (name === "k" || name === "up") {
        key.stopPropagation();
        setHistoryIndex((i) => Math.max(0, i - 1));
      }
    }
  });

  // Suppress unused variable warning from tick usage.
  void tick;

  const modeLabel =
    mode === "today"
      ? `today  ${formatDuration(todayTotal)}`
      : mode === "session"
        ? `session  ${formatDuration(sessionTotal)}`
        : histDay
          ? `${formatDayKey(histDay.date)}  ${formatDuration(totalSeconds(histDay.seconds))}`
          : "history";

  const record: ScreenTimeRecord =
    mode === "today" ? today : mode === "session" ? session : (histDay?.seconds ?? {});

  const rows = recordRows(record, barWidth);

  return (
    <box flexDirection="column" flexGrow={1} paddingLeft={2} paddingRight={2} paddingTop={1}>
      {/* header */}
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.fgStrong}>Screen time</text>
        <box flexGrow={1} />
        <text fg={theme.accent}>{modeLabel}</text>
      </box>
      <box height={1} flexShrink={0} />

      {/* rows */}
      {rows.map(({ id, seconds, max, barWidth: bw }) => (
        <Row
          key={id}
          label={labelFor(id)}
          seconds={seconds}
          maxSeconds={max}
          barWidth={bw}
        />
      ))}

      <box flexGrow={1} />

      {/* key hints */}
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.dim}>Tab mode  </text>
        {mode === "history" ? <text fg={theme.dim}>j k day  </text> : null}
        <text fg={theme.dim}>? shortcuts</text>
      </box>
    </box>
  );
}
