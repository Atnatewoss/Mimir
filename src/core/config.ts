import { MODE_TABS } from "../types/tab";

const TAB_SLOT_COUNT = Math.max(...Object.values(MODE_TABS).map((tabs) => tabs.length));

/**
 * Mimir configuration shape and defaults.
 *
 * The config file is JSON at `$XDG_CONFIG_HOME/mimir/config.json`
 * (`~/.config/mimir/config.json`). Missing keys fall back to the defaults
 * below, so an older file keeps working after an upgrade.
 */
export interface TerminalConfig {
  /** Shell command, or "auto" to use $SHELL. */
  shell: string;
  /** Arguments passed to the shell. */
  args: string[];
  /**
   * Chord that enters Terminal prefix mode ("ctrl+g" by default). Deliberately
   * not Ctrl+W, which Neovim uses for window commands; pressing the prefix twice
   * still sends it to the program.
   */
  prefix: string;
  /** Emulator scrollback budget per pane, in bytes. */
  scrollbackBytes: number;
  /** Ask before closing a session that is running a child process. */
  confirmOnActiveWork: boolean;
}

export interface KeyboardConfig {
  nextTab: string;
  prevTab: string;
  newSession: string;
  closeSession: string;
  copySelection: string;
  quit: string;
  help: string;
  sessionSwitcher: string;
  commandPalette: string;
  toggleTheme: string;
  /** Global configuration is outside the top bar; this chord opens it. */
  settings: string;
  /** Opens and minimizes the floating daily note. */
  stickyNote: string;
  /** Opens and minimizes the floating focus timer. */
  focusTimer: string;
  /** Starts, pauses or resumes the current focus/break session. */
  timerToggle: string;
  /** Skips to the next session (focus to break, break to focus). */
  timerSkip: string;
  /** Resets to a fresh, idle focus session. */
  timerReset: string;
  tabSlots: string[];
}

export interface BrowserBookmark {
  title: string;
  url: string;
  /** Optional heading on the start screen; bookmarks keep their order. */
  group?: string;
}

export interface BrowserConfig {
  /**
   * Launcher for the explicit "open in a browser" action. `$BROWSER` wins when
   * it is installed; pages stay in Mimir otherwise.
   */
  command: string;
  bookmarks: BrowserBookmark[];
  /**
   * URLs pinned to the new tab, in order. These are references into
   * `bookmarks`, not a second copy of them; the grid fills the rest of its
   * slots from the library. Empty means the default selection.
   */
  shortcuts: string[];
  /**
   * Ask Google's favicon service when a site publishes no icon Mimir can draw.
   * Turning this off keeps bookmark hostnames on the machine.
   */
  faviconFallback: boolean;
}

export interface EditorConfig {
  /** "auto" picks $EDITOR, then nvim, vim, nano for note handoff. */
  command: string;
}

export interface NotesSpaceConfig {
  /** "auto" is a folder under notes.directory; a path may start with ~. */
  directory: string;
}

export interface MeetingConfig {
  title: string;
  /** Three-letter weekday tokens, "mon" … "sun". */
  days: string[];
  /** "07:00". */
  start: string;
  /** "08:00". */
  end: string;
}

export interface NotesWorkConfig extends NotesSpaceConfig {
  /** Hours the month is expected to reach, for the remaining-time figure. */
  monthlyHours: number;
  /** Recurring meetings the work week is planned around. */
  meetings: MeetingConfig[];
}

export interface NotesConfig {
  /** "auto" uses $XDG_DATA_HOME/mimir/notes; the spaces live below it. */
  directory: string;
  personal: NotesSpaceConfig;
  work: NotesWorkConfig;
}

export interface StickyNoteConfig {
  /** Where daily sticky files go; "auto" uses the notes directory. */
  directory: string;
}

export interface TimerConfig {
  /** Focus session length in minutes (1-120). */
  focusDuration: number;
  /** Break session length in minutes (1-60). */
  breakDuration: number;
}

/** A built-in theme id or a custom theme plugin id. */
export type ThemeName = string;

export interface UiConfig {
  targetFps: number;
  /** Palette used for the interface. */
  theme: ThemeName;
  /** Set after the first-run terminal hints are dismissed. */
  hintsDismissed: boolean;
}

function themeName(value: unknown, fallback: ThemeName): ThemeName {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : fallback;
}

export interface MimirConfig {
  terminal: TerminalConfig;
  keyboard: KeyboardConfig;
  browser: BrowserConfig;
  editor: EditorConfig;
  notes: NotesConfig;
  stickyNote: StickyNoteConfig;
  timer: TimerConfig;
  ui: UiConfig;
}

export const DEFAULT_CONFIG: MimirConfig = {
  terminal: {
    shell: "auto",
    args: ["-l"],
    prefix: "ctrl+g",
    scrollbackBytes: 1_000_000,
    confirmOnActiveWork: true,
  },
  keyboard: {
    nextTab: "ctrl+tab",
    prevTab: "ctrl+shift+tab",
    // Ctrl+N is readline's next-history chord and the second half of Neovim's
    // Ctrl-\ Ctrl-N terminal escape, so it stays with the program.
    newSession: "alt+n",
    // Ctrl+Shift+W is indistinguishable from the Ctrl+W prefix in terminals
    // without the kitty keyboard protocol, so the default avoids it.
    closeSession: "alt+w",
    // Ctrl+Shift+C arrives as Ctrl+C (0x03) in terminals without the kitty
    // keyboard protocol, which would interrupt the shell instead of copying.
    copySelection: "alt+c",
    quit: "alt+q",
    help: "?",
    sessionSwitcher: "alt+s",
    commandPalette: "alt+p",
    toggleTheme: "alt+t",
    settings: "ctrl+,",
    stickyNote: "alt+k",
    focusTimer: "alt+f",
    // Alt+Space is the desktop's window menu, so the chord never reaches the
    // terminal. Alt+0 is the digit slot the six tabs leave free.
    timerToggle: "alt+0",
    timerSkip: "alt+]",
    timerReset: "alt+r",
    tabSlots: [
      "alt+1",
      "alt+2",
      "alt+3",
      "alt+4",
      "alt+5",
      "alt+6",
    ],
  },
  browser: {
    command: "xdg-open",
    shortcuts: [],
    faviconFallback: true,
    bookmarks: [
      { title: "ChatGPT", url: "https://chatgpt.com", group: "AI" },
      { title: "Claude", url: "https://claude.ai", group: "AI" },
      { title: "Grok", url: "https://grok.com", group: "AI" },
      { title: "DeepSeek", url: "https://chat.deepseek.com", group: "AI" },
      { title: "Z.ai · GLM", url: "https://chat.z.ai", group: "AI" },
      { title: "Google Docs", url: "https://docs.google.com", group: "Docs" },
      { title: "Google Calendar", url: "https://calendar.google.com", group: "Docs" },
      { title: "Google Drive", url: "https://drive.google.com", group: "Docs" },
      { title: "Gmail", url: "https://mail.google.com", group: "Docs" },
      { title: "MDN", url: "https://developer.mozilla.org", group: "Reference" },
      { title: "DevDocs", url: "https://devdocs.io", group: "Reference" },
      { title: "Wikipedia", url: "https://en.wikipedia.org", group: "Reference" },
      { title: "cheat.sh", url: "https://cheat.sh", group: "Reference" },
      { title: "GitHub", url: "https://github.com", group: "Work" },
      { title: "Hacker News", url: "https://news.ycombinator.com", group: "Read" },
      { title: "Lobsters", url: "https://lobste.rs", group: "Read" },
      { title: "X", url: "https://x.com", group: "Social" },
      { title: "Reddit", url: "https://www.reddit.com", group: "Social" },
      { title: "Discord", url: "https://discord.com/app", group: "Social" },
      { title: "YouTube", url: "https://www.youtube.com", group: "Social" },
      { title: "w3m", url: "https://w3m.sourceforge.net", group: "Read" },
      { title: "Browsh", url: "https://www.brow.sh", group: "Read" },
    ],
  },
  editor: {
    command: "auto",
  },
  notes: {
    directory: "auto",
    personal: { directory: "auto" },
    work: {
      directory: "auto",
      monthlyHours: 160,
      meetings: [
        { title: "Team sync", days: ["mon", "fri"], start: "07:00", end: "08:00" },
        { title: "Daily standup", days: ["mon", "tue", "wed", "thu", "fri"], start: "13:30", end: "13:45" },
      ],
    },
  },
  stickyNote: {
    directory: "auto",
  },
  timer: {
    focusDuration: 25,
    breakDuration: 5,
  },
  ui: {
    targetFps: 30,
    theme: "dark",
    hintsDismissed: false,
  },
};

type Unknown = Record<string, unknown>;

function isRecord(value: unknown): value is Unknown {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim().length > 0 ? value : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function num(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

const WEEKDAY_TOKENS = new Set(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]);

/** "7:00" and "07:00" both normalize to "07:00"; anything else is rejected. */
function clockSpec(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/** An explicit empty list means no meetings; a missing list keeps the default. */
function meetings(value: unknown, fallback: MeetingConfig[]): MeetingConfig[] {
  if (!Array.isArray(value)) return fallback;
  const list: MeetingConfig[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const title = typeof entry.title === "string" ? entry.title.trim().slice(0, 60) : "";
    const days = Array.isArray(entry.days)
      ? entry.days
          .filter((day): day is string => typeof day === "string")
          .map((day) => day.trim().toLowerCase().slice(0, 3))
          .filter((day) => WEEKDAY_TOKENS.has(day))
      : [];
    const start = clockSpec(entry.start);
    const end = clockSpec(entry.end);
    if (title && days.length > 0 && start && end) list.push({ title, days, start, end });
  }
  return list;
}

function bookmarks(value: unknown, fallback: BrowserBookmark[]): BrowserBookmark[] {
  if (!Array.isArray(value)) return fallback;
  const list: BrowserBookmark[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const title = typeof entry.title === "string" ? entry.title.trim() : "";
    const url = typeof entry.url === "string" ? entry.url.trim() : "";
    const group = typeof entry.group === "string" ? entry.group.trim().slice(0, 24) : "";
    if (title && url) list.push({ title, url, ...(group ? { group } : {}) });
  }
  return list.length > 0 ? list : fallback;
}

/** Default lists shipped before the current one, so untouched configs upgrade. */
const PREVIOUS_DEFAULT_BOOKMARKS: string[][] = [
  [
    "https://github.com",
    "https://www.youtube.com",
    "https://mail.google.com",
    "https://x.com",
    "https://discord.com/app",
    "https://www.reddit.com",
  ],
  [
    "https://github.com",
    "https://www.youtube.com",
    "https://mail.google.com",
    "https://x.com",
    "https://discord.com/app",
    "https://www.reddit.com",
    "https://cheat.sh",
    "https://w3m.sourceforge.net",
    "https://drive.google.com",
    "https://www.brow.sh",
  ],
];

/**
 * The first default was Ctrl+W, which swallows Neovim's window prefix. Configs
 * that still carry that default move to the new one; anything else is kept.
 */
function migratePrefix(prefix: string): string {
  return prefix === "ctrl+w" ? DEFAULT_CONFIG.terminal.prefix : prefix;
}

/**
 * The first default was Ctrl+N, which steals next-history from shells and the
 * Ctrl-\ Ctrl-N escape from Neovim terminal mode. Configs still carrying it
 * move to Alt+N; a deliberate other chord is kept.
 */
function migrateNewSession(chord: string): string {
  return chord === "ctrl+n" ? DEFAULT_CONFIG.keyboard.newSession : chord;
}

/**
 * Alt+Space opens the window menu on most desktops and is never delivered to
 * the terminal, so a config still carrying it moves to the new default.
 */
function migrateTimerToggle(chord: string): string {
  return chord === "alt+space" ? DEFAULT_CONFIG.keyboard.timerToggle : chord;
}

/** Upgrade an untouched old default list without disturbing a curated one. */
function migrateDefaultBookmarks(list: BrowserBookmark[]): BrowserBookmark[] {
  const urls = new Set(list.map((bookmark) => bookmark.url.replace(/\/$/, "")));
  const untouched = PREVIOUS_DEFAULT_BOOKMARKS.some(
    (previous) =>
      previous.length === list.length && previous.every((url) => urls.has(url.replace(/\/$/, ""))),
  );
  return untouched ? DEFAULT_CONFIG.browser.bookmarks : list;
}

function strList(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return fallback;
  const list = value.filter((item): item is string => typeof item === "string" && item.length > 0);
  return list.length > 0 ? list : fallback;
}

/** Merge a parsed config file over the defaults, ignoring invalid entries. */
export function normalizeConfig(raw: unknown): MimirConfig {
  const root = isRecord(raw) ? raw : {};
  const terminal = isRecord(root.terminal) ? root.terminal : {};
  const keyboard = isRecord(root.keyboard) ? root.keyboard : {};
  const browser = isRecord(root.browser) ? root.browser : {};
  const editor = isRecord(root.editor) ? root.editor : {};
  const notes = isRecord(root.notes) ? root.notes : {};
  const stickyNote = isRecord(root.stickyNote) ? root.stickyNote : {};
  const timer = isRecord(root.timer) ? root.timer : {};
  const ui = isRecord(root.ui) ? root.ui : {};
  const defaults = DEFAULT_CONFIG;

  const slots = [...strList(keyboard.tabSlots, defaults.keyboard.tabSlots)].slice(0, TAB_SLOT_COUNT);
  // New tabs keep their default shortcut even when the config predates them.
  // Shortcuts stop at the last default slot; sections added later are reachable
  // from the rail, the palette and Ctrl+Tab without inventing dead chords.
  for (let index = slots.length; index < Math.min(TAB_SLOT_COUNT, defaults.keyboard.tabSlots.length); index += 1) {
    const fallback = defaults.keyboard.tabSlots[index] ?? `alt+${index + 1}`;
    if (!slots.includes(fallback)) slots.push(fallback);
  }

  return {
    terminal: {
      shell: str(terminal.shell, defaults.terminal.shell),
      args: strList(terminal.args, defaults.terminal.args).filter((arg) => arg.length > 0),
      prefix: migratePrefix(str(terminal.prefix, defaults.terminal.prefix).toLowerCase()),
      scrollbackBytes: num(terminal.scrollbackBytes, defaults.terminal.scrollbackBytes, 0, 64 * 1024 * 1024),
      confirmOnActiveWork: bool(terminal.confirmOnActiveWork, defaults.terminal.confirmOnActiveWork),
    },
    keyboard: {
      nextTab: str(keyboard.nextTab, defaults.keyboard.nextTab).toLowerCase(),
      prevTab: str(keyboard.prevTab, defaults.keyboard.prevTab).toLowerCase(),
      newSession: migrateNewSession(str(keyboard.newSession, defaults.keyboard.newSession).toLowerCase()),
      closeSession: str(keyboard.closeSession, defaults.keyboard.closeSession).toLowerCase(),
      copySelection: str(keyboard.copySelection, defaults.keyboard.copySelection).toLowerCase(),
      quit: str(keyboard.quit, defaults.keyboard.quit).toLowerCase(),
      help: str(keyboard.help, defaults.keyboard.help).toLowerCase(),
      sessionSwitcher: str(keyboard.sessionSwitcher, defaults.keyboard.sessionSwitcher).toLowerCase(),
      commandPalette: str(keyboard.commandPalette, defaults.keyboard.commandPalette).toLowerCase(),
      toggleTheme: str(keyboard.toggleTheme, defaults.keyboard.toggleTheme).toLowerCase(),
      settings: str(keyboard.settings, defaults.keyboard.settings).toLowerCase(),
      stickyNote: str(keyboard.stickyNote, defaults.keyboard.stickyNote).toLowerCase(),
      focusTimer: str(keyboard.focusTimer, defaults.keyboard.focusTimer).toLowerCase(),
      timerToggle: migrateTimerToggle(str(keyboard.timerToggle, defaults.keyboard.timerToggle).toLowerCase()),
      timerSkip: str(keyboard.timerSkip, defaults.keyboard.timerSkip).toLowerCase(),
      timerReset: str(keyboard.timerReset, defaults.keyboard.timerReset).toLowerCase(),
      tabSlots: slots.map((slot) => slot.toLowerCase()),
    },
    browser: {
      command: str(browser.command, defaults.browser.command),
      shortcuts: strList(browser.shortcuts, defaults.browser.shortcuts)
        .filter((url) => /^https?:\/\//i.test(url.trim()))
        .map((url) => url.trim())
        .slice(0, 24),
      bookmarks: migrateDefaultBookmarks(bookmarks(browser.bookmarks, defaults.browser.bookmarks)),
      faviconFallback: bool(browser.faviconFallback, defaults.browser.faviconFallback),
    },
    editor: {
      command: str(editor.command, defaults.editor.command),
    },
    notes: {
      directory: str(notes.directory, defaults.notes.directory),
      personal: {
        directory: str(
          isRecord(notes.personal) ? notes.personal.directory : undefined,
          defaults.notes.personal.directory,
        ),
      },
      work: {
        directory: str(
          isRecord(notes.work) ? notes.work.directory : undefined,
          defaults.notes.work.directory,
        ),
        monthlyHours: num(
          isRecord(notes.work) ? notes.work.monthlyHours : undefined,
          defaults.notes.work.monthlyHours,
          1,
          400,
        ),
        meetings: meetings(
          isRecord(notes.work) ? notes.work.meetings : undefined,
          defaults.notes.work.meetings,
        ),
      },
    },
    stickyNote: {
      directory: str(stickyNote.directory, defaults.stickyNote.directory),
    },
    timer: {
      focusDuration: num(timer.focusDuration, defaults.timer.focusDuration, 1, 120),
      breakDuration: num(timer.breakDuration, defaults.timer.breakDuration, 1, 60),
    },
    ui: {
      targetFps: num(ui.targetFps, defaults.ui.targetFps, 10, 120),
      theme: themeName(ui.theme, defaults.ui.theme),
      hintsDismissed: bool(ui.hintsDismissed, defaults.ui.hintsDismissed),
    },
  };
}

/** Render a chord spec for the UI: "ctrl+shift+tab" -> "Ctrl+Shift+Tab". */
export function formatChord(spec: string): string {
  if (spec === "?") return "?";
  const parts = spec.split("+");
  const key = parts.pop() ?? spec;
  const mods = parts.map((part) => {
    switch (part) {
      case "ctrl":
        return "Ctrl";
      case "alt":
        return "Alt";
      case "shift":
        return "Shift";
      case "meta":
        return "Meta";
      default:
        return part.charAt(0).toUpperCase() + part.slice(1);
    }
  });
  const label = key.length === 1 ? key.toUpperCase() : key.charAt(0).toUpperCase() + key.slice(1);
  return [...mods, label].join("+");
}
