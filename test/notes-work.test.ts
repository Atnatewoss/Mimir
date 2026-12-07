import { describe, expect, test } from "bun:test";
import {
  attendanceRows,
  attendanceTotals,
  buildAttendance,
  formatBalance,
  formatHours,
  isoDay,
  labelTime,
  longDate,
  meetingDays,
  meetingTime,
  meetingsOn,
  monthKey,
  monthTitle,
  normalizeClock,
  parseAttendance,
  quarterLabel,
  quarterWeeks,
  setAttendanceDay,
  shiftMonth,
  shortDate,
  spentMinutes,
  startOfMonth,
  weekDays,
  weekKey,
  weekLabel,
  weekRangeLabel,
  weekStart,
} from "../src/services/notes/work";

const attendance = `# Attendance, December 2026

| Date | In | Out |
| --- | --- | --- |
| Tuesday, December 8, 2026 | 08:05 | 16:40 |
| Wednesday, December 9, 2026 | 9:00 | |
`;

describe("work dates", () => {
  test("formats an attendance date with the weekday first", () => {
    const date = new Date(2026, 11, 8);
    const weekday = date.toLocaleDateString("en-US", { weekday: "long" });
    expect(longDate(date)).toBe(`${weekday}, December 8, 2026`);
    expect(shortDate(date)).toBe("Tue, Dec 8");
    expect(isoDay(new Date(2026, 0, 5))).toBe("2026-01-05");
    expect(monthKey(new Date(2026, 11, 8))).toBe("2026-12");
    expect(monthTitle(new Date(2026, 11, 8))).toBe("December 2026");
  });

  test("starts weeks on Monday and labels them by ISO week", () => {
    const date = new Date(2026, 11, 8);
    const start = weekStart(date);
    expect(start.getDay()).toBe(1);
    expect(weekDays(date)).toHaveLength(7);
    expect(weekDays(date)[6]!.getDay()).toBe(0);
    // Monday and the Sunday that closes the week share a key; the next Monday does not.
    expect(weekKey(start)).toBe(weekKey(weekDays(date)[6]!));
    expect(weekKey(date)).toMatch(/^\d{4}-W\d{2}$/);
    expect(weekKey(date)).not.toBe(weekKey(new Date(2026, 11, 15)));
    expect(weekLabel(date)).toMatch(/^Week \d{1,2}$/);
    expect(weekRangeLabel(date)).toContain(" - ");
  });

  test("lists every week of a quarter once", () => {
    const date = new Date(2026, 11, 8);
    expect(quarterLabel(date)).toBe("Q4 2026");
    const weeks = quarterWeeks(date);
    expect(weeks.length).toBeGreaterThanOrEqual(13);
    expect(weeks.length).toBeLessThanOrEqual(14);
    const keys = new Set(weeks.map((week) => week.key));
    expect(keys.size).toBe(weeks.length);
    // Every listed week is a Monday.
    for (const week of weeks) expect(week.start.getDay()).toBe(1);
  });

  test("shifts months without rolling past the end of a short month", () => {
    const january = new Date(2026, 0, 31);
    expect(isoDay(startOfMonth(january))).toBe("2026-01-01");
    expect(isoDay(shiftMonth(january, 1))).toBe("2026-02-01");
    expect(isoDay(shiftMonth(january, -1))).toBe("2025-12-01");
  });
});

describe("attendance", () => {
  test("reads the table rows and ignores the header", () => {
    expect(parseAttendance(attendance)).toEqual([
      { label: "Tuesday, December 8, 2026", clockIn: "08:05", clockOut: "16:40" },
      { label: "Wednesday, December 9, 2026", clockIn: "09:00", clockOut: null },
    ]);
  });

  test("accepts a typed clock and rejects nonsense", () => {
    expect(normalizeClock("8:5")).toBe("08:05");
    expect(normalizeClock("17:30")).toBe("17:30");
    expect(normalizeClock("0805")).toBe("08:05");
    expect(normalizeClock("25:10")).toBeNull();
    expect(normalizeClock("noon")).toBeNull();
  });

  test("works out the day and the month", () => {
    const entries = parseAttendance(attendance);
    expect(spentMinutes(entries[0]!)).toBe(8 * 60 + 35);
    expect(spentMinutes(entries[1]!)).toBe(0);
    // A shift that runs past midnight still counts once.
    expect(spentMinutes({ label: "x", clockIn: "22:00", clockOut: "02:00" })).toBe(240);

    const rows = attendanceRows(entries);
    expect(rows[0]!.spent).toBe(515);

    const totals = attendanceTotals(entries, 160);
    expect(totals.worked).toBe(515);
    expect(totals.target).toBe(9600);
    expect(totals.remaining).toBe(9085);
    expect(totals.days).toBe(1);
    expect(formatHours(totals.worked)).toBe("8h 35m");
    expect(formatHours(45)).toBe("45m");
    expect(formatBalance(totals.remaining)).toBe("+151h 25m");
    expect(formatBalance(-80)).toBe("-1h 20m");
  });

  test("writes a table it can read back", () => {
    const entries = parseAttendance(attendance);
    const text = buildAttendance(new Date(2026, 11, 1), entries);
    expect(text).toContain("# Attendance, December 2026");
    expect(parseAttendance(text)).toEqual(entries);
  });

  test("records a day once and keeps the table in date order", () => {
    const later = new Date(2026, 11, 9);
    const earlier = new Date(2026, 11, 8);
    const empty: never[] = [];
    const first = setAttendanceDay(empty, later, { clockIn: "09:00" });
    expect(first).toHaveLength(1);
    const second = setAttendanceDay(first, earlier, { clockIn: "08:00", clockOut: "16:00" });
    expect(second.map((entry) => entry.label)).toEqual([longDate(earlier), longDate(later)]);
    const updated = setAttendanceDay(second, later, { clockOut: "17:00" });
    expect(updated).toHaveLength(2);
    expect(updated[1]!.clockOut).toBe("17:00");
    expect(labelTime(longDate(later))).toBeGreaterThan(labelTime(longDate(earlier)));
  });
});

describe("meetings", () => {
  const meetings = [
    { title: "Team sync", days: ["mon", "fri"], start: "07:00", end: "08:00" },
    { title: "Daily standup", days: ["mon", "tue", "wed", "thu", "fri"], start: "13:30", end: "13:45" },
  ];

  test("picks the meetings of a weekday, earliest first", () => {
    const monday = new Date(2026, 11, 7);
    expect(monday.getDay()).toBe(1);
    expect(meetingsOn(meetings, monday).map((meeting) => meeting.title)).toEqual(["Team sync", "Daily standup"]);
    expect(meetingsOn(meetings, new Date(2026, 11, 12))).toHaveLength(0);
    expect(meetingTime(meetings[0]!)).toBe("07:00-08:00");
    expect(meetingDays(meetings[0]!)).toBe("Mon, Fri");
  });
});
