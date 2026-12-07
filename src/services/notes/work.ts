import type { MeetingConfig } from "../../core/config";

/**
 * Work-space arithmetic: the office day, the week, the quarter and the monthly
 * hours target.
 *
 * Everything here is pure so the attendance table, the week list and the
 * quarter list cannot disagree about which day a row belongs to. Dates are the
 * user's local calendar days, never UTC, because arriving at the office is a
 * local event.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAY_TOKENS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** "Tuesday, December 8, 2026", the attendance date format. */
export function longDate(date: Date): string {
  return date.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

/** "Mon, Dec 8", for dense lists. */
export function shortDate(date: Date): string {
  return date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

/** "2026-12-08" in local time, used for file names. */
export function isoDay(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** "2026-12", used for the attendance file of a month. */
export function monthKey(date: Date): string {
  return isoDay(date).slice(0, 7);
}

/** "December 2026". */
export function monthTitle(date: Date): string {
  return date.toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

/** "08:05" from a Date. */
export function clockTime(date: Date): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

export function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

/** Shift a month without rolling into the next one on the 31st. */
export function shiftMonth(date: Date, delta: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + delta, 1);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** Monday of the week that contains date. */
export function weekStart(date: Date): Date {
  const day = (date.getDay() + 6) % 7;
  return addDays(new Date(date.getFullYear(), date.getMonth(), date.getDate()), -day);
}

/** ISO-8601 week number and its week-based year. */
export function isoWeek(date: Date): { year: number; week: number } {
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  // Thursday of this week decides the week-based year.
  target.setDate(target.getDate() - ((target.getDay() + 6) % 7) + 3);
  const firstThursday = new Date(target.getFullYear(), 0, 4);
  firstThursday.setDate(firstThursday.getDate() - ((firstThursday.getDay() + 6) % 7) + 3);
  const week = 1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * DAY_MS));
  return { year: target.getFullYear(), week };
}

/** "2026-W49". */
export function weekKey(date: Date): string {
  const { year, week } = isoWeek(date);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

/** "Week 49". */
export function weekLabel(date: Date): string {
  return `Week ${isoWeek(date).week}`;
}

/** "Dec 8 - Dec 14": a hyphen, never a dash. */
export function weekRangeLabel(date: Date): string {
  const start = weekStart(date);
  const end = addDays(start, 6);
  const startText = start.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const endText =
    end.getFullYear() === start.getFullYear()
      ? end.toLocaleDateString("en-US", { month: "short", day: "numeric" })
      : end.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  return `${startText} - ${endText}`;
}

/** Monday to Sunday. */
export function weekDays(date: Date): Date[] {
  const start = weekStart(date);
  return Array.from({ length: 7 }, (_, index) => addDays(start, index));
}

/** "Q4 2026". */
export function quarterLabel(date: Date): string {
  return `Q${Math.floor(date.getMonth() / 3) + 1} ${date.getFullYear()}`;
}

/** Quarter directory name, "2026-Q4". */
export function quarterKey(date: Date): string {
  return `${date.getFullYear()}-Q${Math.floor(date.getMonth() / 3) + 1}`;
}

/** Every week of the quarter that contains date, in order. */
export function quarterWeeks(date: Date): Array<{ key: string; label: string; start: Date; end: Date }> {
  const firstMonth = Math.floor(date.getMonth() / 3) * 3;
  const quarterStart = new Date(date.getFullYear(), firstMonth, 1);
  const quarterEnd = new Date(date.getFullYear(), firstMonth + 3, 0);
  const weeks: Array<{ key: string; label: string; start: Date; end: Date }> = [];
  let cursor = weekStart(quarterStart);
  while (cursor.getTime() <= quarterEnd.getTime()) {
    const start = cursor;
    const end = addDays(start, 6);
    weeks.push({ key: weekKey(start), label: weekLabel(start), start, end });
    cursor = addDays(start, 7);
  }
  return weeks;
}

// --- attendance -----------------------------------------------------------

/** Sort key for a written date label; the weekday prefix is not parsed. */
export function labelTime(label: string): number {
  const withoutWeekday = label.includes(",") ? label.slice(label.indexOf(",") + 1).trim() : label;
  const value = Date.parse(withoutWeekday);
  return Number.isFinite(value) ? value : 0;
}

export interface AttendanceEntry {
  /** The date cell exactly as written, "Tuesday, December 8, 2026". */
  label: string;
  /** "08:05", or null when the day is not closed yet. */
  clockIn: string | null;
  clockOut: string | null;
}

export interface AttendanceRow extends AttendanceEntry {
  /** Worked minutes; 0 until both times are set. */
  spent: number;
}

export interface AttendanceTotals {
  /** Minutes worked in the month. */
  worked: number;
  /** Minutes still needed to reach the monthly target; negative means over. */
  remaining: number;
  /** Target in minutes. */
  target: number;
  /** Days with both times recorded. */
  days: number;
}

const TABLE_HEADER = "| Date | In | Out |";
const TABLE_RULE = "| --- | --- | --- |";

function clockMinutes(value: string | null): number | null {
  if (!value) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/** Normalize a typed clock ("8:5", "08:05") to "08:05", or null. */
export function normalizeClock(value: string): string | null {
  const match = /^(\d{1,2})[:.](\d{1,2})$/.exec(value.trim()) ?? /^(\d{1,2})(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function spentMinutes(entry: AttendanceEntry): number {
  const start = clockMinutes(entry.clockIn);
  const end = clockMinutes(entry.clockOut);
  if (start === null || end === null) return 0;
  // A shift that ends after midnight still counts as one working day.
  return end >= start ? end - start : end + 24 * 60 - start;
}

/** Read the rows of an attendance file. Anything unparseable is skipped. */
export function parseAttendance(text: string): AttendanceEntry[] {
  const entries: AttendanceEntry[] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("|")) continue;
    if (trimmed === TABLE_HEADER || trimmed === TABLE_RULE) continue;
    const cells = trimmed.split("|").slice(1, -1).map((cell) => cell.trim());
    if (cells.length < 3) continue;
    const label = cells[0] ?? "";
    if (!label || /^-+$/.test(label)) continue;
    entries.push({
      label,
      clockIn: normalizeClock(cells[1] ?? ""),
      clockOut: normalizeClock(cells[2] ?? ""),
    });
  }
  return entries;
}

/** Write the file back so it reads as a plain Markdown table in any editor. */
export function buildAttendance(month: Date, entries: AttendanceEntry[]): string {
  const rows = entries.map((entry) =>
    `| ${entry.label} | ${entry.clockIn ?? ""} | ${entry.clockOut ?? ""} |`,
  );
  return [
    `# Attendance, ${monthTitle(month)}`,
    "",
    TABLE_HEADER,
    TABLE_RULE,
    ...rows,
    "",
  ].join("\n");
}

/** Entries with the worked minutes filled in, in calendar order. */
export function attendanceRows(entries: AttendanceEntry[]): AttendanceRow[] {
  return entries.map((entry) => ({ ...entry, spent: spentMinutes(entry) }));
}

export function attendanceTotals(entries: AttendanceEntry[], monthlyHours: number): AttendanceTotals {
  const rows = attendanceRows(entries);
  const worked = rows.reduce((total, row) => total + row.spent, 0);
  const target = Math.max(0, Math.round(monthlyHours * 60));
  const days = rows.filter((row) => row.spent > 0).length;
  return { worked, remaining: target - worked, target, days };
}

/** "7h 32m", "45m", "0m". */
export function formatHours(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (hours === 0) return `${rest}m`;
  return `${hours}h ${String(rest).padStart(2, "0")}m`;
}

/** "+6h 40m" of slack, "-12h 05m" of debt. */
export function formatBalance(minutes: number): string {
  const sign = minutes < 0 ? "-" : "+";
  return `${sign}${formatHours(Math.abs(minutes))}`;
}

/** Replace or append one day's times, keeping the file in date order. */
export function setAttendanceDay(
  entries: AttendanceEntry[],
  day: Date,
  times: { clockIn?: string | null; clockOut?: string | null },
): AttendanceEntry[] {
  const label = longDate(day);
  const index = entries.findIndex((entry) => entry.label === label);
  const next: AttendanceEntry =
    index >= 0
      ? { ...entries[index]!, ...times }
      : {
          label,
          clockIn: times.clockIn ?? null,
          clockOut: times.clockOut ?? null,
        };
  const rest = index >= 0 ? entries.filter((_, position) => position !== index) : [...entries];
  rest.push(next);
  return rest.sort((a, b) => labelTime(a.label) - labelTime(b.label));
}

// --- meetings -------------------------------------------------------------

/** Three-letter weekday token for a date, "mon". */
export function weekdayToken(date: Date): string {
  return WEEKDAY_TOKENS[date.getDay()] ?? "mon";
}

/** Meetings that fall on this date, earliest first. */
export function meetingsOn(meetings: MeetingConfig[], date: Date): MeetingConfig[] {
  const token = weekdayToken(date);
  return meetings
    .filter((meeting) => meeting.days.includes(token))
    .slice()
    .sort((a, b) => a.start.localeCompare(b.start));
}

/** "07:00-08:00". */
export function meetingTime(meeting: MeetingConfig): string {
  return `${meeting.start}-${meeting.end}`;
}

/** "Mon, Fri" from the configured day tokens, in week order. */
export function meetingDays(meeting: MeetingConfig): string {
  const order = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
  const names: Record<string, string> = {
    mon: "Mon",
    tue: "Tue",
    wed: "Wed",
    thu: "Thu",
    fri: "Fri",
    sat: "Sat",
    sun: "Sun",
  };
  return order
    .filter((token) => meeting.days.includes(token))
    .map((token) => names[token] ?? token)
    .join(", ");
}
