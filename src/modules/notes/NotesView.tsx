import {
  RGBA,
  SyntaxStyle,
  type InputRenderable,
  type ScrollBoxRenderable,
  type TextareaRenderable,
} from "@opentui/core";
import { useRenderer } from "@opentui/react";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useModuleKeyboard, useModuleSize } from "../../app/modules/hooks";
import type { ModuleProps } from "../../app/modules/types";
import { theme } from "../../app/theme";
import { copyText } from "../../services/clipboard/clipboard";
import { editorThemeArgs } from "../../services/editor/theme";
import { openExternal } from "../../services/integrations/exec";
import { resolveEditor } from "../../services/integrations/editor";
import { encryptDirectory, hasPassword, setPassword, unlock } from "../../services/notes/crypto";
import {
  createNote,
  formatForPath,
  formatNoteDate,
  formatNoteTime,
  isEditableNote,
  listFolders,
  listNotes,
  noteAge,
  noteFormatLabel,
  notesDirectory,
  parentFolder,
  type NoteEntry,
} from "../../services/notes/notes";
import { saveConfig } from "../../services/config/store";
import {
  attendancePath,
  clearDraft,
  draftPending,
  ensureFile,
  journalPath,
  journalTemplate,
  meetingNotePath,
  meetingTemplate,
  readDraft,
  readText,
  spaceDirectory,
  spaceLabel,
  weekNotePath,
  weekTemplate,
  writeDraft,
  writeText,
  type NoteSpaceId,
} from "../../services/notes/spaces";
import {
  attendanceRows,
  attendanceTotals,
  buildAttendance,
  clockTime,
  formatHours,
  longDate,
  normalizeClock,
  meetingTime,
  meetingsOn,
  monthTitle,
  parseAttendance,
  quarterLabel,
  quarterWeeks,
  setAttendanceDay,
  shortDate,
  startOfMonth,
  shiftMonth,
  weekDays,
  weekLabel,
  weekRangeLabel,
  weekStart,
  addDays,
  type AttendanceEntry,
} from "../../services/notes/work";
import { AttendancePanel, MeetingsPanel, QuarterPanel, TodayPanel, WeekPanel } from "./WorkPanels";

/** One syntax style per renderer; Markdown needs it for inline code and fences. */
const syntaxStyles = new WeakMap<object, SyntaxStyle>();

function syntaxStyleFor(renderer: ReturnType<typeof useRenderer>): SyntaxStyle {
  const existing = syntaxStyles.get(renderer);
  if (existing) return existing;
  const created = SyntaxStyle.fromStyles(
    {
      default: { fg: RGBA.fromHex(theme.fg) },
      keyword: { fg: RGBA.fromHex(theme.accent), bold: true },
      string: { fg: RGBA.fromHex("#9ece6a") },
      comment: { fg: RGBA.fromHex(theme.muted), italic: true },
      number: { fg: RGBA.fromHex("#e0af68") },
    },
    renderer.nativeScene!,
  );
  syntaxStyles.set(renderer, created);
  return created;
}

function clip(value: string, max: number): string {
  if (max <= 1) return "…";
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** A local image reference, or an https link the terminal can fetch. */
function firstImageSource(text: string, notePath: string): string | null {
  const match = /!\[[^\]]*\]\(\s*([^)\s]+)[^)]*\)/.exec(text);
  const target = match?.[1];
  if (!target) return null;
  if (/^https?:\/\//.test(target)) return target;
  if (target.startsWith("file://")) return target.slice("file://".length);
  const clean = target.split(/[?#]/)[0] ?? target;
  return isAbsolute(clean) ? clean : resolve(dirname(notePath), clean);
}

function firstLink(text: string): string | null {
  const markdown = /\[[^\]]*\]\(\s*(https?:\/\/[^)\s]+)[^)]*\)/.exec(text);
  if (markdown?.[1]) return markdown[1];
  const bare = /(^|\s)(https?:\/\/[^\s)]+)/.exec(text);
  return bare?.[2] ?? null;
}

type SpaceSelection =
  | { kind: "journal" }
  | { kind: "today" }
  | { kind: "week"; offset: number }
  | { kind: "quarter" }
  | { kind: "attendance" }
  | { kind: "meetings" }
  | { kind: "note"; path: string; title: string };

interface RailItem {
  /** Stable id for the scroll box and the highlight. */
  id: string;
  label: string;
  meta: string;
  /** A second, quieter line: the first words of a note. */
  sub?: string;
  selection: SpaceSelection;
}

interface RailGroup {
  title: string | null;
  items: RailItem[];
}

interface EditingState {
  path: string;
  title: string;
  text: string;
  /** The text came from an interrupted session, not from the note itself. */
  restored?: boolean;
}

/** How long typing settles before the draft beside the note is rewritten. */
const DRAFT_DELAY_MS = 300;

/**
 * Notes as two notebooks.
 *
 * Personal is private: it can carry a password, and then its text files are
 * encrypted at rest. Work is a plain folder, because a timesheet is not a
 * secret and the files should read well from another editor. Both are ordinary
 * Markdown on disk, under a directory the config chooses.
 *
 * The rail is the navigation: Personal offers the daily journal and its notes,
 * Work offers the day, the week, the quarter, attendance and the meeting
 * schedule, then its notes. Everything else (editing, preview, $EDITOR) works
 * the same in both spaces.
 */
export function NotesView({ active, config, workspace, onNotice, onHelp }: ModuleProps) {
  const base = useMemo(() => notesDirectory(config.notes.directory), [config.notes.directory]);
  // A notebook can be pointed at a folder that already holds notes. The choice
  // is kept for the session and written to the config, so the next launch opens
  // the same folder rather than asking again.
  const [chosenDirs, setChosenDirs] = useState<Partial<Record<NoteSpaceId, string>>>({});
  const [rootConfigured, setRootConfigured] = useState(config.notes.rootConfigured);
  const personalDir = useMemo(
    () => chosenDirs.personal ?? spaceDirectory(config, "personal", base, homedir()),
    [base, chosenDirs.personal, config],
  );
  const workDir = useMemo(
    () => chosenDirs.work ?? spaceDirectory(config, "work", base, homedir()),
    [base, chosenDirs.work, config],
  );
  const monthlyHours = config.notes.work.monthlyHours;
  const meetings = config.notes.work.meetings;
  const plannerEnabled = config.notes.work.plannerEnabled;

  const { width, height } = useModuleSize(active);
  const renderer = useRenderer();
  const syntaxStyle = useMemo(() => syntaxStyleFor(renderer), [renderer]);

  const [space, setSpace] = useState<NoteSpaceId>("personal");
  const [today, setToday] = useState(() => new Date());
  const [selected, setSelected] = useState(0);
  const [search, setSearch] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [notes, setNotes] = useState<NoteEntry[]>([]);
  const [tick, setTick] = useState(0);
  const [editing, setEditing] = useState<EditingState | null>(null);
  const [dirty, setDirty] = useState(false);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState("");
  // Personal is the only space that can be locked; the key lives in memory for
  // this session and is never written anywhere.
  const [personalKey, setPersonalKey] = useState<Buffer | null>(null);
  const [promptMode, setPromptMode] = useState<"unlock" | "set" | null>(null);
  const [passwordDraft, setPasswordDraft] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  // Manual clock entry, for a shift that started before Mimir opened or a time
  // that needs correcting after the fact.
  const [clockPrompt, setClockPrompt] = useState<"in" | "out" | null>(null);
  const [clockDraft, setClockDraft] = useState("");
  const [clockError, setClockError] = useState<string | null>(null);
  // The draft is buffered in a ref as well: key repeat beats the render loop,
  // so a closure over the state would drop the characters typed between frames.
  const clockDraftRef = useRef("");
  const [monthAnchor, setMonthAnchor] = useState(() => startOfMonth(new Date()));
  const [quarterCursor, setQuarterCursor] = useState(0);
  const [meetingCursor, setMeetingCursor] = useState(0);
  const [weekOffset, setWeekOffset] = useState(0);
  // The folder picker keeps its state in a ref as well: two keys can arrive
  // before React commits, and the second one must see the folder the first one
  // moved to rather than the render that started before it.
  const [folderPicker, setFolderPicker] = useState<{ path: string; index: number } | null>(null);
  const folderPickerRef = useRef<{ path: string; index: number } | null>(null);
  const updatePicker = useCallback((next: { path: string; index: number } | null) => {
    folderPickerRef.current = next;
    setFolderPicker(next);
  }, []);

  const inputRef = useRef<InputRenderable | null>(null);
  const searchRef = useRef<InputRenderable | null>(null);
  const editorRef = useRef<TextareaRenderable | null>(null);
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The last text the editor reported, with the note it belongs to. A teardown
  // can happen after the textarea is gone, so the draft cannot depend on
  // reading the widget back at save time.
  const draftBuffer = useRef<{ path: string; text: string } | null>(null);
  const listRef = useRef<ScrollBoxRenderable | null>(null);
  const previewRef = useRef<ScrollBoxRenderable | null>(null);

  const wide = width >= 104;
  const railWidth = wide ? Math.max(30, Math.min(36, Math.floor(width * 0.29))) : 25;
  const locked = useMemo(() => hasPassword(personalDir), [personalDir, tick]);
  const spaceLocked = space === "personal" && locked && !personalKey;

  const refresh = useCallback(() => setTick((value) => value + 1), []);

  const directory = space === "personal" ? personalDir : workDir;
  const rootSetup = !rootConfigured;
  // Planner files are reserved only when the user explicitly enables that
  // template. A plain notebook can open an existing vault without hiding files.
  const skipFolders = useMemo(
    () => (space === "work" && plannerEnabled ? ["weeks", "meetings", "attendance"] : []),
    [plannerEnabled, space],
  );

  useEffect(() => {
    if (!active) return;
    setToday(new Date());
  }, [active]);

  useEffect(() => {
    if (!rootConfigured) {
      setNotes([]);
      return;
    }
    setNotes(listNotes(directory, { skip: skipFolders }));
  }, [directory, rootConfigured, skipFolders, tick]);

  useEffect(() => {
    if (config.notes.rootConfigured) setRootConfigured(true);
  }, [config.notes.rootConfigured]);

  useEffect(() => {
    if (active && !rootConfigured && !folderPickerRef.current) {
      updatePicker({ path: process.env.HOME || homedir(), index: 0 });
    }
  }, [active, rootConfigured, updatePicker]);

  useEffect(() => {
    setEditing(null);
    setCreating(false);
    setDraft("");
    setClockPrompt(null);
    clockDraftRef.current = "";
    setClockDraft("");
    setClockError(null);
    setSelected(0);
    setWeekOffset(0);
  }, [space]);

  useEffect(() => {
    if (creating) inputRef.current?.focus();
    else inputRef.current?.blur();
  }, [creating]);

  /** Personal is encrypted whenever it is unlocked with a key. */
  const keyFor = useCallback(
    (path: string) => (path.startsWith(personalDir) ? personalKey : null),
    [personalDir, personalKey],
  );

  const saveDraft = useCallback(() => {
    const buffer = draftBuffer.current;
    if (!buffer) return;
    writeDraft(buffer.path, buffer.text, keyFor(buffer.path));
  }, [keyFor]);

  const scheduleDraft = useCallback(() => {
    if (draftTimer.current) clearTimeout(draftTimer.current);
    draftTimer.current = setTimeout(() => {
      draftTimer.current = null;
      saveDraft();
    }, DRAFT_DELAY_MS);
  }, [saveDraft]);

  // Leaving the section, or closing Mimir, keeps the last keystrokes too, not
  // only the ones before the debounce fired.
  useEffect(() => {
    if (active) return;
    if (draftTimer.current) {
      clearTimeout(draftTimer.current);
      draftTimer.current = null;
    }
    saveDraft();
  }, [active, saveDraft]);

  useEffect(
    () => () => {
      if (draftTimer.current) clearTimeout(draftTimer.current);
      saveDraft();
    },
    [saveDraft],
  );

  const weekDate = useMemo(() => addDays(weekStart(today), weekOffset * 7), [today, weekOffset]);

  const attendanceText = useMemo(
    () => (space === "work" ? readText(attendancePath(workDir, monthAnchor), null) ?? "" : ""),
    [space, workDir, monthAnchor, tick],
  );
  const attendanceEntries = useMemo<AttendanceEntry[]>(
    () => (attendanceText ? parseAttendance(attendanceText) : []),
    [attendanceText],
  );
  const totals = useMemo(() => attendanceTotals(attendanceEntries, monthlyHours), [attendanceEntries, monthlyHours]);
  const todayRow = useMemo(
    () => attendanceRows(attendanceEntries).find((row) => row.label === longDate(today)),
    [attendanceEntries, today],
  );

  const rail = useMemo<RailGroup[]>(() => {
    // One rail group per folder, the way a vault reads: the folder name and its
    // count, then the notes inside it, newest first.
    const byFolder = new Map<string, RailItem[]>();
    for (const note of notes) {
      const items = byFolder.get(note.folder) ?? [];
      items.push({
        id: `note-${note.path}`,
        label: note.name,
        meta: noteAge(note.modifiedAt),
        sub: note.snippet,
        selection: { kind: "note", path: note.path, title: note.name },
      });
      byFolder.set(note.folder, items);
    }
    const noteRails: RailGroup[] = [...byFolder.entries()]
      .sort(([left], [right]) => (left === "" ? -1 : right === "" ? 1 : left.localeCompare(right)))
      .map(([folder, items]) => ({
        title: folder ? `${folder} · ${items.length}` : `notes · ${items.length}`,
        items,
      }));
    // An empty folder still gets its heading; a blank rail would not say which
    // folder is being read.
    if (noteRails.length === 0) noteRails.push({ title: "notes · 0", items: [] });
    if (space === "work" && plannerEnabled) {
      return [
        {
          title: null,
          items: [
            { id: "today", label: "Today", meta: shortDate(today), selection: { kind: "today" } },
            {
              id: "week",
              label: weekLabel(weekDate),
              meta: weekOffset === 0 ? "this week" : weekRangeLabel(weekDate),
              selection: { kind: "week", offset: weekOffset },
            },
            { id: "quarter", label: quarterLabel(today), meta: "weeks", selection: { kind: "quarter" } },
            {
              id: "attendance",
              label: "Attendance",
              meta: `${formatHours(totals.worked)} / ${monthlyHours}h`,
              selection: { kind: "attendance" },
            },
            { id: "meetings", label: "Meetings", meta: `${meetings.length} recurring`, selection: { kind: "meetings" } },
          ],
        },
        ...noteRails,
      ];
    }
    return noteRails;
  }, [notes, space, plannerEnabled, today, weekDate, weekOffset, totals.worked, monthlyHours, meetings.length]);

  const filteredRail = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return rail;
    return rail.map((group) => ({
      ...group,
      items: group.items.filter((item) => `${item.label} ${item.meta} ${item.sub ?? ""} ${group.title ?? ""}`.toLowerCase().includes(query)),
    })).filter((group) => group.items.length > 0);
  }, [rail, search]);
  const flat = useMemo(() => filteredRail.flatMap((group) => group.items), [filteredRail]);
  const index = Math.min(selected, Math.max(0, flat.length - 1));
  const current = flat[index];

  useEffect(() => {
    if (!active || !current) return;
    listRef.current?.scrollChildIntoView(current.id, { align: "nearest" });
  }, [active, current]);

  const selection = current?.selection ?? null;

  useEffect(() => {
    if (searchFocused) searchRef.current?.focus();
    else searchRef.current?.blur();
  }, [searchFocused]);

  const attendanceFor = useCallback(
    (date: Date): AttendanceEntry[] => {
      const text = readText(attendancePath(workDir, date), null);
      return text ? parseAttendance(text) : [];
    },
    [workDir],
  );

  const weekRows = useMemo(() => {
    if (selection?.kind !== "week") return [];
    return weekDays(weekDate).map((day) => {
      const entry = attendanceFor(day).find((item) => item.label === longDate(day));
      return {
        day: shortDate(day),
        spent: entry ? attendanceRows([entry])[0]!.spent : 0,
        meetings: meetingsOn(meetings, day).map((meeting) => `${meetingTime(meeting)} ${meeting.title}`),
      };
    });
  }, [selection, weekDate, attendanceFor, meetings]);

  const quarterWeekRows = useMemo(() => {
    if (selection?.kind !== "quarter") return [];
    return quarterWeeks(today).map((week) => {
      const spent = weekDays(week.start).reduce((total, day) => {
        const entry = attendanceFor(day).find((item) => item.label === longDate(day));
        return total + (entry ? attendanceRows([entry])[0]!.spent : 0);
      }, 0);
      return {
        key: week.key,
        range: weekRangeLabel(week.start),
        spent,
        noteExists: existsSync(weekNotePath(workDir, week.start)),
      };
    });
  }, [selection, today, attendanceFor, workDir]);

  const weekOccurrences = useMemo(() => {
    const days = weekDays(today);
    return days.flatMap((day) =>
      meetingsOn(meetings, day).map((meeting) => ({
        day: shortDate(day),
        time: meetingTime(meeting),
        title: meeting.title,
        noteExists: existsSync(meetingNotePath(workDir, meeting.title, day)),
        path: meetingNotePath(workDir, meeting.title, day),
        date: day,
        meeting,
      })),
    );
  }, [today, meetings, workDir]);

  const weekNotePathForSelection = selection?.kind === "week" ? weekNotePath(workDir, weekDate) : null;
  const weekNoteExists = weekNotePathForSelection ? existsSync(weekNotePathForSelection) : false;

  const notePath =
    selection?.kind === "note"
      ? selection.path
      : selection?.kind === "journal"
        ? journalPath(personalDir, today)
        : weekNotePathForSelection;

  const noteText = useMemo(() => {
    if (!notePath) return "";
    if (editing?.path === notePath) return editing.text;
    return readText(notePath, keyFor(notePath)) ?? "";
  }, [notePath, keyFor, tick, editing]);

  // A note with text waiting in a draft says so before it is reopened, so an
  // interrupted session is visible rather than silent.
  const draftWaiting = useMemo(
    () => (notePath && !editing ? draftPending(notePath) : false),
    [notePath, editing, tick],
  );

  const imageSource = useMemo(
    () => (notePath ? firstImageSource(noteText, notePath) : null),
    [noteText, notePath],
  );
  const linkTarget = useMemo(() => firstLink(noteText), [noteText]);

  // --- prompts -------------------------------------------------------------

  const finishPassword = useCallback(
    (value: string) => {
      if (promptMode === "unlock") {
        const key = unlock(personalDir, value);
        if (!key) {
          setPasswordError("That password does not open this space");
          setPasswordDraft("");
          return;
        }
        setPersonalKey(key);
        setPromptMode(null);
        setPasswordError(null);
        setPasswordDraft("");
        onNotice("Personal unlocked");
        return;
      }
      if (promptMode === "set") {
        const result = setPassword(personalDir, value);
        if (!result.ok || !result.key) {
          setPasswordError(result.error ?? "Could not set the password");
          return;
        }
        const migrated = encryptDirectory(personalDir, result.key);
        setPersonalKey(result.key);
        setPromptMode(null);
        setPasswordError(null);
        setPasswordDraft("");
        refresh();
        onNotice(
          migrated.encrypted > 0
            ? `Password set · ${migrated.encrypted} notes encrypted`
            : "Password set · personal is encrypted",
        );
      }
    },
    [promptMode, personalDir, onNotice, refresh],
  );

  const clockAt = useCallback(
    (which: "in" | "out", value: string) => {
      const time = normalizeClock(value);
      if (!time) {
        setClockError("Type a time as HH:MM, such as 08:05");
        return false;
      }
      const path = attendancePath(workDir, today);
      const existing = readText(path, null) ?? "";
      const entries = parseAttendance(existing);
      const next = setAttendanceDay(entries, today, which === "in" ? { clockIn: time } : { clockOut: time });
      if (!writeText(path, buildAttendance(today, next), null)) {
        onNotice("Could not write the attendance file");
        return false;
      }
      refresh();
      onNotice(which === "in" ? `Clocked in at ${time}` : `Clocked out at ${time}`);
      return true;
    },
    [workDir, today, onNotice, refresh],
  );

  const clockNow = useCallback(
    (which: "in" | "out") => clockAt(which, clockTime(new Date())),
    [clockAt],
  );

  // --- editing -------------------------------------------------------------

  const openEditable = useCallback(
    (path: string, template: string, title: string) => {
      const key = keyFor(path);
      const ensured = ensureFile(path, template, key);
      // What was typed but not saved comes back instead of being replaced by
      // the file on disk.
      const draft = readDraft(path, key);
      setEditing({ path, title, text: draft ?? ensured.text, ...(draft !== null ? { restored: true } : {}) });
      setDirty(draft !== null);
      if (ensured.created) {
        refresh();
        onNotice(`Created ${title}`);
      }
      if (draft !== null) onNotice(`Restored the unsaved draft of ${title}`);
    },
    [keyFor, refresh, onNotice],
  );

  const saveEditing = useCallback(() => {
    if (!editing) return;
    const text = editorRef.current?.plainText ?? "";
    if (!writeText(editing.path, text, keyFor(editing.path))) {
      onNotice(`Could not save ${editing.title}`);
      return;
    }
    if (draftTimer.current) {
      clearTimeout(draftTimer.current);
      draftTimer.current = null;
    }
    draftBuffer.current = null;
    clearDraft(editing.path);
    setDirty(false);
    setEditing(null);
    refresh();
    onNotice(`Saved ${editing.title}`);
  }, [editing, keyFor, refresh, onNotice]);

  /**
   * Point the notebook at a folder that already holds notes. Its subfolders
   * come with it, so choosing a vault shows the notes inside it instead of an
   * empty list.
   */
  const chooseFolder = useCallback(
    (path: string) => {
      updatePicker(null);
      const workPath = join(path, "Work");
      if (rootSetup) {
        setChosenDirs({ personal: path, work: workPath });
        setRootConfigured(true);
      } else {
        setChosenDirs((current) => ({ ...current, [space]: path }));
      }
      setEditing(null);
      setSelected(0);
      try {
        const notesConfig = rootSetup
          ? {
              ...config.notes,
              directory: path,
              rootConfigured: true,
              personal: { ...config.notes.personal, directory: path },
              work: { ...config.notes.work, directory: workPath },
            }
          : space === "personal"
            ? { ...config.notes, personal: { ...config.notes.personal, directory: path } }
            : { ...config.notes, work: { ...config.notes.work, directory: path } };
        saveConfig({ ...config, notes: notesConfig });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        onNotice(`Reading ${path} for this session; saving it failed: ${message}`);
        return;
      }
      refresh();
      onNotice(rootSetup ? `Notes folder set to ${path}` : `${spaceLabel(space)} now reads ${path}`);
    },
    [config, onNotice, refresh, rootSetup, space, updatePicker],
  );

  // --- keys ----------------------------------------------------------------

  useModuleKeyboard(active, (key) => {
    if (!active || key.eventType === "release") return;
    const name = key.name.toLowerCase();

    // The password prompt is drawn by this view rather than a text input: a
    // focused input would swallow the keys that have to keep working here
    // (Escape, w for Work), and a passphrase is short enough to type by hand.
    if (promptMode) {
      key.stopPropagation();
      if (name === "escape") {
        setPromptMode(null);
        setPasswordDraft("");
        setPasswordError(null);
        return;
      }
      if (name === "return" || name === "enter") {
        finishPassword(passwordDraft);
        return;
      }
      if (name === "backspace" || name === "delete") {
        setPasswordDraft((value) => value.slice(0, -1));
        return;
      }
      const typed = key.sequence ?? "";
      if (!key.ctrl && !key.meta && !key.option && typed.length === 1 && typed >= " " && typed !== "\u007f") {
        setPasswordDraft((value) => value + typed);
      }
      return;
    }

    // The clock prompt takes the keyboard the same way the password one does:
    // a focused input would swallow Escape and the space switch.
    if (clockPrompt) {
      key.stopPropagation();
      const resetDraft = () => {
        clockDraftRef.current = "";
        setClockDraft("");
        setClockError(null);
      };
      if (name === "escape") {
        setClockPrompt(null);
        resetDraft();
        return;
      }
      if (name === "return" || name === "enter") {
        // An empty prompt keeps the current time, which is what the plain key
        // would have written.
        const value = clockDraftRef.current || clockTime(new Date());
        if (clockAt(clockPrompt, value)) {
          setClockPrompt(null);
          resetDraft();
        }
        return;
      }
      if (name === "backspace" || name === "delete") {
        const next = clockDraftRef.current.slice(0, -1);
        clockDraftRef.current = next;
        setClockDraft(next);
        setClockError(null);
        return;
      }
      // Take the digits and the separators from whatever the terminal sends,
      // so a pasted time lands the same way as a typed one.
      const typed = (key.sequence ?? "").replace(/[^0-9:.]/g, "");
      if (!key.ctrl && !key.meta && !key.option && typed) {
        const next = (clockDraftRef.current + typed).slice(0, 5);
        clockDraftRef.current = next;
        setClockDraft(next);
        setClockError(null);
      }
      return;
    }

    // The folder picker owns the keyboard while it is open, so the tree can be
    // walked without the rail moving underneath it.
    const picker = folderPickerRef.current;
    if (picker) {
      key.stopPropagation();
      const folders = listFolders(picker.path);
      if (name === "escape" && rootSetup) return;
      if (name === "escape" || name === "f") {
        if (!rootSetup) updatePicker(null);
        return;
      }
      if (name === "j" || name === "down") {
        updatePicker({ path: picker.path, index: Math.min(folders.length, picker.index + 1) });
        return;
      }
      if (name === "k" || name === "up") {
        updatePicker({ path: picker.path, index: Math.max(0, picker.index - 1) });
        return;
      }
      if (name === "h" || name === "left" || name === "backspace") {
        updatePicker({ path: parentFolder(picker.path), index: 0 });
        return;
      }
      if (name === "return" || name === "l" || name === "right") {
        // Row 0 is the parent folder, so the rows below it are the folders in
        // the current one.
        const target = folders[picker.index - 1];
        updatePicker(target ? { path: target.path, index: 0 } : { path: parentFolder(picker.path), index: 0 });
        return;
      }
      if (name === "c") chooseFolder(picker.path);
      return;
    }

    if (editing) {
      if (name === "escape") {
        key.stopPropagation();
        if (draftTimer.current) {
          clearTimeout(draftTimer.current);
          draftTimer.current = null;
        }
        // Esc is a deliberate discard, so the draft goes with the buffer;
        // otherwise the text would return the next time the note is opened.
        draftBuffer.current = null;
        clearDraft(editing.path);
        if (dirty) onNotice("Unsaved changes discarded");
        setEditing(null);
        setDirty(false);
        return;
      }
      if ((key.ctrl || key.meta) && name === "s") {
        key.stopPropagation();
        saveEditing();
      }
      return;
    }

    if (creating) {
      if (name === "escape") {
        key.stopPropagation();
        setCreating(false);
        setDraft("");
      }
      return;
    }

    if (searchFocused) {
      key.stopPropagation();
      if (name === "escape" || name === "enter" || name === "return") {
        setSearchFocused(false);
      }
      return;
    }

    if (name === "[" || name === "]") {
      key.stopPropagation();
      setSpace((current) => current === "personal" ? "work" : "personal");
      return;
    }

    // A locked space owns nothing but navigation: nothing may be created or
    // opened before the key is available, or a plain file would land in an
    // encrypted folder.
    if (spaceLocked) {
      if (name === "return" || (key.shift && name === "p")) {
        key.stopPropagation();
        setPromptMode("unlock");
        return;
      }
      if (name === "?") {
        key.stopPropagation();
        onHelp();
        return;
      }
      if (name === "r") {
        key.stopPropagation();
        setToday(new Date());
        refresh();
        return;
      }
      return;
    }

    if (key.shift && name === "p") {
      key.stopPropagation();
      if (space !== "personal") {
        onNotice("Only Personal can have a password");
      } else if (locked) {
        onNotice("Personal already has a password");
      } else {
        setPromptMode("set");
        setPasswordDraft("");
        setPasswordError(null);
      }
      return;
    }
    if (name === "?" || (key.shift && name === "/")) {
      key.stopPropagation();
      onHelp();
      return;
    }
    if (name === "r") {
      key.stopPropagation();
      setToday(new Date());
      refresh();
      return;
    }
    if (name === "/") {
      key.stopPropagation();
      setSearchFocused(true);
      return;
    }
    if (name === "d" && space === "personal") {
      key.stopPropagation();
      openEditable(journalPath(personalDir, today), journalTemplate(today), `Journal, ${longDate(today)}`);
      return;
    }
    if (name === "a" && space === "work") {
      key.stopPropagation();
      setSelected(Math.max(0, flat.findIndex((item) => item.selection.kind === "attendance")));
      return;
    }
    if (name === "m" && space === "work") {
      key.stopPropagation();
      setSelected(Math.max(0, flat.findIndex((item) => item.selection.kind === "meetings")));
      return;
    }
    if (name === "t" && space === "work") {
      key.stopPropagation();
      setSelected(Math.max(0, flat.findIndex((item) => item.selection.kind === "today")));
      return;
    }

    if (name === "j" || name === "down") {
      key.stopPropagation();
      setSelected(Math.min(flat.length - 1, index + 1));
      return;
    }
    if (name === "k" || name === "up") {
      key.stopPropagation();
      setSelected(Math.max(0, index - 1));
      return;
    }
    if (name === "g" && key.shift) {
      key.stopPropagation();
      setSelected(Math.max(0, flat.length - 1));
      return;
    }
    if (name === "g") {
      key.stopPropagation();
      setSelected(0);
      return;
    }

    if (name === "," || name === ".") {
      const delta = name === "." ? 1 : -1;
      if (selection?.kind === "attendance") {
        key.stopPropagation();
        setMonthAnchor((anchor) => shiftMonth(anchor, delta));
        return;
      }
      if (selection?.kind === "week") {
        key.stopPropagation();
        setWeekOffset((offset) => offset + delta);
        return;
      }
      if (selection?.kind === "quarter") {
        key.stopPropagation();
        setQuarterCursor((cursor) => Math.max(0, Math.min(quarterWeekRows.length - 1, cursor + delta)));
        return;
      }
      if (selection?.kind === "meetings") {
        key.stopPropagation();
        setMeetingCursor((cursor) => Math.max(0, Math.min(meetings.length - 1, cursor + delta)));
        return;
      }
    }

    const onTimesheet = space === "work" && (selection?.kind === "attendance" || selection?.kind === "today");
    if ((name === "i" || name === "o") && onTimesheet) {
      key.stopPropagation();
      const which = name === "i" ? "in" : "out";
      // The plain key still writes the current time. Shift opens the same row
      // as a prompt filled with it, so correcting a time or back-dating the
      // start of a shift costs one key more rather than a file edit.
      if (key.shift) {
        setClockPrompt(which);
        clockDraftRef.current = "";
        setClockDraft("");
        setClockError(null);
      } else {
        clockNow(which);
      }
      return;
    }

    if (name === "l") {
      key.stopPropagation();
      if (linkTarget) {
        void copyText(renderer, linkTarget).then((result) => {
          onNotice(result === "failed" ? "Could not copy link" : "Copied link");
        });
      } else {
        onNotice("This note has no link to open");
      }
      return;
    }

    if (name === "n") {
      key.stopPropagation();
      setCreating(true);
      return;
    }

    if (name === "f") {
      key.stopPropagation();
      updatePicker({ path: directory, index: 0 });
      return;
    }

    if (name === "return" || name === "e") {
      key.stopPropagation();
      if (!selection) return;
      if (selection.kind === "journal") {
        openEditable(journalPath(personalDir, today), journalTemplate(today), `Journal, ${longDate(today)}`);
        return;
      }
      if (selection.kind === "week") {
        openEditable(weekNotePath(workDir, weekDate), weekTemplate(weekDate), weekLabel(weekDate));
        return;
      }
      if (selection.kind === "attendance") {
        openEditable(
          attendancePath(workDir, monthAnchor),
          buildAttendance(monthAnchor, attendanceEntries),
          `Attendance, ${monthTitle(monthAnchor)}`,
        );
        return;
      }
      if (selection.kind === "quarter") {
        const week = quarterWeeks(today)[quarterCursor];
        if (!week) return;
        openEditable(weekNotePath(workDir, week.start), weekTemplate(week.start), week.key);
        return;
      }
      if (selection.kind === "meetings") {
        const picked = meetings[meetingCursor];
        if (!picked) return;
        const day = weekDays(today).find((candidate) => meetingsOn([picked], candidate).length > 0);
        if (!day) {
          onNotice(`${picked.title} has no slot this week`);
          return;
        }
        openEditable(
          meetingNotePath(workDir, picked.title, day),
          meetingTemplate(picked, day),
          `${picked.title}, ${shortDate(day)}`,
        );
        return;
      }
      // A loose note: text opens in place, everything else goes to its app.
      if (selection.kind === "note") {
        const entry = notes.find((note) => note.path === selection.path);
        if (!entry) return;
        if (!isEditableNote(entry.format)) {
          if (readText(entry.path, keyFor(entry.path)) === null) {
            onNotice("Encrypted notes open inside Mimir only");
          } else if (openExternal(entry.path)) onNotice(`Opened ${entry.fileName} in its app`);
          else onNotice(`No application is available for ${entry.fileName}`);
          return;
        }
        openEditable(entry.path, "", entry.name);
      }
      return;
    }

    if (name === "o" && selection?.kind === "note") {
      key.stopPropagation();
      const entry = notes.find((note) => note.path === selection.path);
      if (!entry) return;
      if (keyFor(entry.path)) {
        onNotice("Encrypted notes stay inside Mimir");
        return;
      }
      if (openExternal(entry.path)) onNotice(`Opened ${entry.fileName} in its app`);
      else onNotice(`No application is available for ${entry.fileName}`);
      return;
    }

    if (name === "x" && selection?.kind === "note" && !personalKey) {
      key.stopPropagation();
      const entry = notes.find((note) => note.path === selection.path);
      if (!entry) return;
      const editor = resolveEditor(config.editor.command);
      if (!editor) {
        onNotice("No editor found - set $EDITOR or editor.command");
        return;
      }
      workspace.openCommand(editor.command, [...editor.args, ...editorThemeArgs(editor.command), entry.path], {
        cwd: directory,
        title: entry.name,
      });
      onNotice(`Opened ${entry.fileName} in ${editor.command}`);
    }
  });

  const submitDraft = useCallback(
    (submitted?: string) => {
      const title = (submitted ?? draft).trim();
      if (title.length === 0) return;
      const created = createNote(directory, title);
      setDraft("");
      setCreating(false);
      if (!created) {
        onNotice("Could not create the note");
        return;
      }
      if (personalKey) {
        const plain = readText(created.path, null) ?? "";
        writeText(created.path, plain, personalKey);
      }
      refresh();
      setEditing({ path: created.path, title: created.name, text: readText(created.path, keyFor(created.path)) ?? "" });
      setDirty(false);
      onNotice(`Created ${created.fileName}`);
    },
    [draft, directory, onNotice, personalKey, keyFor, refresh],
  );

  // --- rendering -----------------------------------------------------------

  const entryKind: SpaceSelection["kind"] | "" = selection?.kind ?? "";
  const selectedNote = selection?.kind === "note" ? notes.find((note) => note.path === selection.path) : undefined;
  const binaryNote = selectedNote && !isEditableNote(selectedNote.format) ? selectedNote : undefined;

  const openBinary = useCallback(
    (note: NoteEntry) => {
      if (personalKey) {
        onNotice("Encrypted notes stay inside Mimir");
        return;
      }
      if (openExternal(note.path)) onNotice(`Opened ${note.fileName} in its app`);
      else onNotice(`No application is available for ${note.fileName}`);
    },
    [personalKey, onNotice],
  );

  const openBinaryInEditor = useCallback(
    (note: NoteEntry) => {
      const editor = resolveEditor(config.editor.command);
      if (!editor) {
        onNotice("No editor found - set $EDITOR or editor.command");
        return;
      }
      workspace.openCommand(editor.command, [...editor.args, ...editorThemeArgs(editor.command), note.path], {
        cwd: directory,
        title: note.name,
      });
      onNotice(`Opened ${note.fileName} in ${editor.command}`);
    },
    [config.editor.command, directory, onNotice, workspace],
  );

  const editorHeight = Math.max(6, height - 14);
  const paneWidth = Math.max(20, width - railWidth - 6);
  // A note is text, so it keeps a measured column instead of stretching across
  // a wide terminal, the way a page does in a writing app.
  const readingWidth = Math.max(30, Math.min(88, paneWidth));
  const noteTitle =
    selection?.kind === "note"
      ? selection.title
      : selection?.kind === "journal"
        ? `Journal, ${longDate(today)}`
        : `${weekLabel(weekDate)} plan`;
  return (
    <box flexGrow={1} flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1}>
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.fgStrong}>Notes</text>
        <box width={2} />
        <box paddingLeft={1} paddingRight={1} backgroundColor={space === "personal" ? theme.accentSoft : undefined} onMouseDown={() => setSpace("personal")}>
          <text fg={space === "personal" ? theme.fgStrong : theme.muted}>Personal</text>
        </box>
        <box paddingLeft={1} paddingRight={1} backgroundColor={space === "work" ? theme.accentSoft : undefined} onMouseDown={() => setSpace("work")}>
          <text fg={space === "work" ? theme.fgStrong : theme.muted}>Work</text>
        </box>
        <box flexGrow={1} />
        <input ref={searchRef} value={search} placeholder="Search notes" onMouseDown={() => setSearchFocused(true)} onInput={(value) => { setSearch(value); setSelected(0); }} width={Math.min(40, Math.max(20, Math.floor(width * 0.32)))}
          backgroundColor={theme.bg} focusedTextColor={theme.fg} cursorColor={theme.accent} />
        <box width={2} />
        <box onMouseDown={() => { setCreating(true); setDraft(""); }}><text fg={theme.accent}>+ New</text></box>
        {space === "personal" && locked ? <text fg={theme.dim}>  locked</text> : null}
      </box>
      <box height={1} flexShrink={0} />

      {creating ? (
        <box flexDirection="row" height={1} flexShrink={0}>
          <text fg={theme.accent}>New note </text>
          <input
            ref={inputRef}
            flexGrow={1}
            value={draft}
            placeholder="Title, then Enter"
            onInput={(value) => setDraft(value)}
            onSubmit={(value) => submitDraft(value)}
            backgroundColor={theme.bg}
            focusedTextColor={theme.fg}
            cursorColor={theme.accent}
          />
        </box>
      ) : promptMode ? (
        <box flexDirection="row" height={1} flexShrink={0}>
          <text fg={theme.accent}>{promptMode === "unlock" ? "Password " : "New password "}</text>
          <text fg={theme.fgStrong}>{"●".repeat(passwordDraft.length)}</text>
          <text fg={theme.accent}>▏</text>
          <text fg={passwordError ? theme.danger : theme.dim}>
            {passwordError ? `  ${passwordError}` : "  Enter to confirm · Esc cancels"}
          </text>
        </box>
      ) : clockPrompt ? (
        <box flexDirection="row" height={1} flexShrink={0}>
          <text fg={theme.accent}>{clockPrompt === "in" ? "Clock in " : "Clock out "}</text>
          <text fg={clockDraft ? theme.fgStrong : theme.dim}>
            {clockDraft || clockTime(new Date())}
          </text>
          <text fg={theme.accent}>▏</text>
          <text fg={clockError ? theme.danger : theme.dim}>
            {clockError ? `  ${clockError}` : "  HH:MM, or Enter for now · Esc cancels"}
          </text>
        </box>
      ) : null}

      <box flexDirection="row" flexGrow={1} minHeight={1}>
        <box flexDirection="column" width={railWidth} flexShrink={0} paddingRight={2}>
          <scrollbox ref={listRef} flexGrow={1} scrollY>
            {filteredRail.map((group) => (
              <box key={group.title ?? "pinned"} flexDirection="column">
                {group.title ? (
                  <>
                    <text fg={theme.dim}>{`  ${group.title.toUpperCase()}`}</text>
                  </>
                ) : null}
                {group.items.map((item) => {
                  const isSelected = item.id === current?.id;
                  return (
                    <box
                      key={item.id}
                      id={item.id}
                      flexDirection="column"
                      height={item.sub && wide ? 2 : 1}
                      flexShrink={0}
                      backgroundColor={isSelected ? theme.accentSoft : undefined}
                      onMouseDown={() => {
                        setSelected(flat.findIndex((candidate) => candidate.id === item.id));
                        setEditing(null);
                      }}
                    >
                      <box flexDirection="row" height={1}>
                        <text fg={isSelected ? theme.accent : theme.dim}>{isSelected ? "▌" : " "}</text>
                        <text fg={isSelected ? theme.fgStrong : theme.fg}>
                          {` ${clip(item.label, Math.max(6, railWidth - 14))}`}
                        </text>
                        <box flexGrow={1} />
                        <text fg={theme.dim}>{clip(item.meta, 10)}</text>
                      </box>
                      {item.sub && wide ? (
                        <box flexDirection="row" height={1}>
                          <text fg={theme.muted}>{`   ${clip(item.sub, Math.max(6, railWidth - 4))}`}</text>
                        </box>
                      ) : null}
                    </box>
                  );
                })}
              </box>
            ))}
          </scrollbox>
        </box>

        <box flexGrow={1} flexDirection="column" minWidth={1} paddingLeft={2}>
          {spaceLocked ? (
            <box flexDirection="column" flexGrow={1} border borderStyle="rounded" borderColor={theme.border} paddingLeft={2} paddingRight={2} paddingTop={1}>
              <text fg={theme.fgStrong}>Personal is locked</text>
              <text fg={theme.muted}>Every note in this folder is encrypted on disk.</text>
              <box height={1} />
              <text fg={theme.dim}>Enter to unlock · Esc to cancel</text>
            </box>
          ) : editing ? (
            <box flexGrow={1} minHeight={1} flexDirection="row" justifyContent="center">
              <box width={readingWidth} flexShrink={0} flexDirection="column" minHeight={1}>
                <box flexDirection="row" height={1} flexShrink={0}>
                  <text fg={theme.accent}>editing</text>
                  <text fg={theme.dim}>
                    {`  ${editing.path.endsWith(".md") ? "Markdown" : "Text"} · ${
                      dirty ? (editing.restored ? "draft restored" : "unsaved") : "saved"
                    }`}
                  </text>
                  <box flexGrow={1} />
                  <text fg={theme.dim}>{dirty ? "Ctrl+S saves" : "saved"}</text>
                </box>
                <box height={1} flexShrink={0} />
                <box height={1} flexShrink={0} flexDirection="row">
                  <text fg={theme.fgStrong}>{clip(editing.title, readingWidth)}</text>
                </box>
                <box height={1} flexShrink={0}>
                  <text fg={theme.dim}> </text>
                </box>
                <textarea
                  key={editing.path}
                  ref={editorRef}
                  flexGrow={1}
                  height={editorHeight}
                  initialValue={editing.text}
                  focused
                  wrapMode="word"
                  backgroundColor={theme.bg}
                  focusedBackgroundColor={theme.bg}
                  textColor={theme.fg}
                  focusedTextColor={theme.fg}
                  cursorColor={theme.accent}
                  onContentChange={() => {
                    const text = editorRef.current?.plainText;
                    if (text !== undefined) draftBuffer.current = { path: editing.path, text };
                    setDirty(true);
                    scheduleDraft();
                  }}
                />
              </box>
            </box>
          ) : selection?.kind === "today" ? (
            <TodayPanel
              dateLabel={longDate(today)}
              clockIn={todayRow?.clockIn ?? null}
              clockOut={todayRow?.clockOut ?? null}
              spent={todayRow?.spent ?? 0}
              target={`${formatHours(totals.worked)} of ${monthlyHours}h this month · ${formatHours(Math.abs(totals.remaining))} ${totals.remaining >= 0 ? "left" : "over"}`}
              meetings={meetingsOn(meetings, today)}
              weekNoteExists={existsSync(weekNotePath(workDir, today))}
            />
          ) : selection?.kind === "attendance" ? (
            <AttendancePanel
              monthTitle={monthTitle(monthAnchor)}
              rows={attendanceRows(attendanceEntries)}
              totals={totals}
              monthlyHours={monthlyHours}
              width={width - railWidth}
            />
          ) : selection?.kind === "week" ? (
            <WeekPanel
              weekLabel={weekLabel(weekDate)}
              range={weekRangeLabel(weekDate)}
              rows={weekRows}
              noteExists={weekNoteExists}
            />
          ) : selection?.kind === "quarter" ? (
            <QuarterPanel label={quarterLabel(today)} weeks={quarterWeekRows} selected={quarterCursor} />
          ) : selection?.kind === "meetings" ? (
            <MeetingsPanel meetings={meetings} selected={meetingCursor} occurrences={weekOccurrences} />
          ) : binaryNote ? (
            <BinaryNote
              note={binaryNote}
              onOpen={() => openBinary(binaryNote)}
              onEditor={() => openBinaryInEditor(binaryNote)}
            />
          ) : notePath ? (
            <>
              <box height={1} flexShrink={0} flexDirection="row">
                <text fg={theme.fgStrong}>{clip(noteTitle, readingWidth)}</text>
              </box>
              {draftWaiting ? <text fg={theme.accent}>Unsaved draft</text> : null}
              {noteText ? (
                <box flexDirection="row" flexGrow={1} flexBasis={0} minHeight={1} justifyContent="center">
                  <scrollbox ref={previewRef} flexGrow={0} flexShrink={1} minHeight={1} width={readingWidth} maxWidth={readingWidth} scrollY>
                    {formatForPath(notePath) === "markdown" ? (
                      <markdown content={noteText} syntaxStyle={syntaxStyle} fg={theme.fg} bg={theme.bg} />
                    ) : (
                      <text fg={theme.fg} wrapMode="word">
                        {noteText}
                      </text>
                    )}
                    {imageSource ? (
                      <box flexDirection="column" paddingTop={1} height={Math.max(6, Math.min(16, Math.floor(height * 0.35)))}>
                        <image key={imageSource} source={imageSource} fit="fit" width="100%" flexGrow={1} minHeight={1} />
                        <text fg={theme.dim}>{clip(imageSource, readingWidth)}</text>
                      </box>
                    ) : null}
                  </scrollbox>
                </box>
              ) : (
                <box flexDirection="column">
                  <text fg={theme.muted}>
                    {entryKind === "journal" || entryKind === "week"
                      ? "No entry yet. Press Enter to start one."
                      : "This note is empty."}
                  </text>
                </box>
              )}
            </>
          ) : (
            <box flexDirection="column" flexGrow={1} justifyContent="center" paddingLeft={2}>
              <text fg={theme.fgStrong}>No notes yet</text>
              <box height={1} />
              <text fg={theme.muted}>Press n or choose + New to create a note.</text>
            </box>
          )}
        </box>
      </box>

      {folderPicker ? (
        <FolderPicker
          path={folderPicker.path}
          selected={folderPicker.index}
          title={rootSetup ? "Choose your Notes folder" : "Choose a folder"}
          allowCancel={!rootSetup}
          height={Math.min(20, Math.max(9, height - 6))}
          onSelect={(index) => {
            const current = folderPickerRef.current;
            if (current) updatePicker({ ...current, index });
          }}
          onChoose={() => {
            const current = folderPickerRef.current;
            if (current) chooseFolder(current.path);
          }}
        />
      ) : null}
    </box>
  );
}

/**
 * A folder browser for choosing a notebook root. It walks directories that
 * already exist, so a folder that holds notes is one pick away instead of a
 * path that has to be typed into the config.
 */
function FolderPicker({
  path,
  selected,
  height,
  title,
  allowCancel,
  onSelect,
  onChoose,
}: {
  path: string;
  selected: number;
  height: number;
  title: string;
  allowCancel: boolean;
  onSelect: (index: number) => void;
  onChoose: () => void;
}) {
  const folders = useMemo(() => listFolders(path), [path]);
  const scrollRef = useRef<ScrollBoxRenderable | null>(null);
  const up = parentFolder(path);

  useEffect(() => {
    scrollRef.current?.scrollChildIntoView(selected === 0 ? "folder-up" : `folder-${selected - 1}`, {
      align: "nearest",
    });
  }, [selected, path]);

  return (
    <box
      position="absolute"
      left={2}
      right={2}
      top={2}
      height={height}
      zIndex={60}
      border
      borderStyle="rounded"
      borderColor={theme.borderActive}
      backgroundColor={theme.surface}
      flexDirection="column"
    >
      <box
        height={1}
        flexShrink={0}
        flexDirection="row"
        backgroundColor={theme.surfaceSoft}
        paddingLeft={1}
        paddingRight={1}
      >
        <text fg={theme.fgStrong}>{title}</text>
        <box flexGrow={1} />
        <text fg={theme.dim}>{clip(path, 44)}</text>
      </box>
      <scrollbox ref={scrollRef} flexGrow={1} minHeight={1} scrollY>
        <box
          id="folder-up"
          height={1}
          paddingLeft={1}
          backgroundColor={selected === 0 ? theme.surfaceSoft : undefined}
          onMouseDown={() => onSelect(0)}
        >
          <text fg={selected === 0 ? theme.fgStrong : theme.muted}>{`..  ${up}`}</text>
        </box>
        {folders.map((folder, index) => {
          const active = selected === index + 1;
          return (
            <box
              key={folder.path}
              id={`folder-${index}`}
              height={1}
              paddingLeft={1}
              backgroundColor={active ? theme.surfaceSoft : undefined}
              onMouseDown={() => onSelect(index + 1)}
            >
              <text fg={active ? theme.fgStrong : theme.fg}>
                <span fg={active ? theme.accent : theme.dim}>{active ? "▸ " : "  "}</span>
                {folder.name}
              </text>
            </box>
          );
        })}
        {folders.length === 0 ? <text fg={theme.dim}>  No sub-folders here.</text> : null}
      </scrollbox>
      <box height={1} flexShrink={0} flexDirection="row" paddingLeft={1} paddingRight={1}>
        <text fg={theme.dim} wrapMode="none">
          j/k move · Enter open · h up {allowCancel ? "· Esc cancel" : "· C choose root"}
        </text>
        <box flexGrow={1} />
        <box onMouseDown={onChoose}>
          <text fg={theme.accent}>c use this folder</text>
        </box>
      </box>
    </box>
  );
}

function BinaryNote({ note, onOpen, onEditor }: { note: NoteEntry; onOpen: () => void; onEditor: () => void }) {
  return (
    <box flexDirection="column" border borderStyle="rounded" borderColor={theme.border} paddingLeft={2} paddingRight={2} paddingTop={1}>
      <text fg={theme.fgStrong}>
        {noteFormatLabel(note.format)} · {sizeLabel(note.size)}
      </text>
      <text fg={theme.muted}>
        {formatNoteDate(note.modifiedAt)} at {formatNoteTime(note.modifiedAt)}
      </text>
      <box height={1} />
      <text fg={theme.fg}>This format is not text, so Mimir will not edit its bytes.</text>
      <text fg={theme.muted}>
        It opens in the application registered for .{note.fileName.split(".").pop() ?? "this"} files.
      </text>
      <box height={1} />
      <box flexDirection="row" gap={3}>
        <box onMouseDown={onOpen}>
          <text fg={theme.accent}>o open in its app</text>
        </box>
        <box onMouseDown={onEditor}>
          <text fg={theme.dim}>x open $EDITOR</text>
        </box>
      </box>
      <box flexGrow={1} />
    </box>
  );
}
