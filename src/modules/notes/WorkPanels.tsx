import type { MeetingConfig } from "../../core/config";
import { theme } from "../../app/theme";
import {
  formatBalance,
  formatHours,
  meetingDays,
  meetingTime,
  type AttendanceRow,
  type AttendanceTotals,
} from "../../services/notes/work";

/**
 * Read-only work panels: the day, the week, the quarter, the timesheet and the
 * meeting schedule. Editing happens in the Markdown file itself, so these views
 * only present what the files say and point at the key that changes them.
 */

function clip(value: string, max: number): string {
  if (max <= 1) return "…";
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

function pad(value: string, width: number): string {
  return value.length >= width ? value : value + " ".repeat(width - value.length);
}

function SectionTitle({ children, right }: { children: string; right?: string }) {
  return (
    <box flexDirection="row" height={1} flexShrink={0}>
      <text fg={theme.fgStrong}>{children}</text>
      <box flexGrow={1} />
      {right ? <text fg={theme.dim}>{right}</text> : null}
    </box>
  );
}

function Empty({ children }: { children: string }) {
  return <text fg={theme.muted}>{children}</text>;
}

function Progress({ value, max, width }: { value: number; max: number; width: number }) {
  if (max <= 0 || width <= 0) return null;
  const filled = Math.max(0, Math.min(width, Math.round((value / max) * width)));
  return <text fg={theme.accent}>{"█".repeat(filled) + "░".repeat(Math.max(0, width - filled))}</text>;
}

export interface AttendanceViewProps {
  monthTitle: string;
  rows: AttendanceRow[];
  totals: AttendanceTotals;
  monthlyHours: number;
  width: number;
}

export function AttendancePanel({ monthTitle, rows, totals, monthlyHours, width }: AttendanceViewProps) {
  return (
    <box flexDirection="column" flexGrow={1} minHeight={1}>
      <SectionTitle right={`${monthlyHours}h target`}>
        {`Attendance · ${monthTitle}`}
      </SectionTitle>
      <box height={1} />
      <box height={1} flexShrink={0}>
        <text fg={theme.dim}>
          {"  "}
          {pad("Date", Math.max(24, Math.min(34, width - 26)))}
          {pad("In", 7)}
          {pad("Out", 7)}
          {"Spent"}
        </text>
      </box>
      <scrollbox flexGrow={1} scrollY>
        {rows.length === 0 ? (
          <Empty>No days recorded this month. Press i to clock in for today.</Empty>
        ) : (
          rows.map((row) => (
            <box key={row.label} flexDirection="row" height={1}>
              <text fg={row.spent > 0 ? theme.fg : theme.muted}>
                {"  "}
                {pad(clip(row.label, Math.max(24, Math.min(34, width - 26))), Math.max(24, Math.min(34, width - 26)))}
              </text>
              <text fg={theme.fg}>{pad(row.clockIn ?? "-", 7)}</text>
              <text fg={theme.fg}>{pad(row.clockOut ?? "-", 7)}</text>
              <text fg={row.spent > 0 ? theme.accent : theme.muted}>
                {row.spent > 0 ? formatHours(row.spent) : "open"}
              </text>
            </box>
          ))
        )}
      </scrollbox>
      <box height={1} flexShrink={0} />
      <box height={1} flexShrink={0}>
        <Progress value={totals.worked} max={totals.target} width={Math.max(10, Math.min(40, width - 4))} />
      </box>
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.fgStrong}>{`${formatHours(totals.worked)} worked`}</text>
        <text fg={theme.dim}>{` · ${totals.days} days · `}</text>
        <text fg={totals.remaining >= 0 ? theme.muted : theme.accent}>
          {totals.remaining >= 0
            ? `${formatHours(totals.remaining)} left of ${monthlyHours}h`
            : `${formatHours(-totals.remaining)} over ${monthlyHours}h`}
        </text>
        <box flexGrow={1} />
        <text fg={theme.dim}>{formatBalance(totals.remaining)}</text>
      </box>
      <box height={1} flexShrink={0} />
      <text fg={theme.dim}>i/o clock now · Shift+I/O a time · [ ] month · e edit the file</text>
    </box>
  );
}

export interface WeekViewProps {
  weekLabel: string;
  range: string;
  rows: Array<{ day: string; spent: number; meetings: string[] }>;
  noteExists: boolean;
}

export function WeekPanel({ weekLabel, range, rows, noteExists }: WeekViewProps) {
  const total = rows.reduce((sum, row) => sum + row.spent, 0);
  return (
    <box flexDirection="column" flexGrow={1} minHeight={1}>
      <SectionTitle right={`${weekLabel} · ${range}`}>{noteExists ? "Week plan" : "Week plan (not started)"}</SectionTitle>
      <box height={1} />
      {rows.map((row) => (
        <box key={row.day} flexDirection="row" height={1}>
          <text fg={theme.fg}>{`  ${pad(row.day, 18)}`}</text>
          <text fg={row.spent > 0 ? theme.accent : theme.muted}>{pad(row.spent > 0 ? formatHours(row.spent) : "-", 9)}</text>
          <text fg={theme.dim}>{clip(row.meetings.join(", ") || "no meetings", 60)}</text>
        </box>
      ))}
      <box height={1} />
      <text fg={theme.fgStrong}>{`  ${formatHours(total)} attended this week`}</text>
      <box height={1} />
      <text fg={theme.dim}>Enter edits this week's note · [ ] previous / next week</text>
    </box>
  );
}

export interface QuarterViewProps {
  label: string;
  weeks: Array<{ key: string; range: string; spent: number; noteExists: boolean }>;
  selected: number;
}

export function QuarterPanel({ label, weeks, selected }: QuarterViewProps) {
  return (
    <box flexDirection="column" flexGrow={1} minHeight={1}>
      <SectionTitle right={`${weeks.length} weeks`}>{label}</SectionTitle>
      <box height={1} />
      <scrollbox flexGrow={1} scrollY>
        {weeks.map((week, index) => {
          const active = index === selected;
          return (
            <box key={week.key} flexDirection="row" height={1} backgroundColor={active ? theme.surface : undefined}>
              <text fg={active ? theme.fgStrong : theme.fg}>
                {`${active ? "▌ " : "  "}${pad(week.key, 9)}`}
              </text>
              <text fg={theme.dim}>{`${pad(week.range, 22)}`}</text>
              <text fg={week.spent > 0 ? theme.accent : theme.muted}>{pad(week.spent > 0 ? formatHours(week.spent) : "-", 9)}</text>
              <text fg={theme.muted}>{week.noteExists ? "note" : ""}</text>
            </box>
          );
        })}
      </scrollbox>
      <box height={1} />
      <text fg={theme.dim}>j k move · Enter opens that week's note</text>
    </box>
  );
}

export interface MeetingsViewProps {
  meetings: MeetingConfig[];
  selected: number;
  occurrences: Array<{ day: string; time: string; title: string; noteExists: boolean }>;
}

export function MeetingsPanel({ meetings, selected, occurrences }: MeetingsViewProps) {
  return (
    <box flexDirection="column" flexGrow={1} minHeight={1}>
      <SectionTitle right="every week">Meetings</SectionTitle>
      <box height={1} />
      {meetings.length === 0 ? (
        <Empty>No recurring meetings. Add them under notes.work.meetings in the config.</Empty>
      ) : (
        meetings.map((meeting, index) => {
          const active = index === selected;
          return (
            <box key={`${meeting.title}-${meeting.start}`} flexDirection="row" height={1}>
              <text fg={active ? theme.accent : theme.fg}>{`${active ? "▌ " : "  "}${pad(clip(meeting.title, 24), 26)}`}</text>
              <text fg={theme.dim}>{`${pad(meetingDays(meeting), 20)}`}</text>
              <text fg={theme.muted}>{meetingTime(meeting)}</text>
            </box>
          );
        })
      )}
      <box height={1} />
      <text fg={theme.fgStrong}>This week</text>
      {occurrences.length === 0 ? (
        <Empty>Nothing scheduled this week.</Empty>
      ) : (
        occurrences.map((item) => (
          <box key={`${item.day}-${item.time}-${item.title}`} flexDirection="row" height={1}>
            <text fg={theme.fg}>{`  ${pad(item.day, 14)}`}</text>
            <text fg={theme.dim}>{pad(item.time, 14)}</text>
            <text fg={theme.fg}>{pad(clip(item.title, 24), 26)}</text>
            <text fg={theme.muted}>{item.noteExists ? "note" : ""}</text>
          </box>
        ))
      )}
      <box height={1} />
      <text fg={theme.dim}>j k move · Enter writes a note for that meeting this week</text>
    </box>
  );
}

export interface TodayViewProps {
  dateLabel: string;
  clockIn: string | null;
  clockOut: string | null;
  spent: number;
  target: string;
  meetings: MeetingConfig[];
  weekNoteExists: boolean;
}

export function TodayPanel({ dateLabel, clockIn, clockOut, spent, target, meetings, weekNoteExists }: TodayViewProps) {
  const state = clockIn && clockOut ? "closed" : clockIn ? "on the clock" : "not clocked in";
  return (
    <box flexDirection="column" flexGrow={1} minHeight={1}>
      <SectionTitle right={state}>{dateLabel}</SectionTitle>
      <box height={1} />
      <box flexDirection="row" height={1}>
        <text fg={theme.dim}>{"In  "}</text>
        <text fg={clockIn ? theme.fgStrong : theme.muted}>{clockIn ?? "-"}</text>
        <text fg={theme.dim}>{"    Out  "}</text>
        <text fg={clockOut ? theme.fgStrong : theme.muted}>{clockOut ?? "-"}</text>
        <text fg={theme.dim}>{"    Spent  "}</text>
        <text fg={spent > 0 ? theme.accent : theme.muted}>{spent > 0 ? formatHours(spent) : "-"}</text>
      </box>
      <text fg={theme.dim}>{target}</text>
      <box height={1} />
      <text fg={theme.fgStrong}>Meetings today</text>
      {meetings.length === 0 ? (
        <Empty>None scheduled.</Empty>
      ) : (
        meetings.map((meeting) => (
          <box key={meeting.title} flexDirection="row" height={1}>
            <text fg={theme.fg}>{`  ${pad(meetingTime(meeting), 14)}`}</text>
            <text fg={theme.fg}>{meeting.title}</text>
          </box>
        ))
      )}
      <box height={1} />
      <text fg={theme.fgStrong}>This week</text>
      <text fg={theme.muted}>{weekNoteExists ? "The week note is written." : "No week note yet. Press w for the week."}</text>
      <box height={1} />
      <text fg={theme.dim}>i/o clock now · Shift+I/O a time · a attendance · m meetings</text>
    </box>
  );
}
