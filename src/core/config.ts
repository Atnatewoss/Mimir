import { TABS } from "../types/tab";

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
   * Chord that enters Workbench prefix mode ("ctrl+g" by default). Deliberately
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
  tabSlots: string[];
}

export interface BrowserBookmark {
  title: string;
  url: string;
}

export interface BrowserConfig {
  /** Command for the explicit "open in Firefox" action; pages stay in Mimir otherwise. */
  command: string;
  bookmarks: BrowserBookmark[];
}

export interface EditorConfig {
  /** "auto" picks $EDITOR, then nvim, vim, nano for note handoff. */
  command: string;
}

export interface NotesConfig {
  /** "auto" uses $XDG_DATA_HOME/mimir/notes. */
  directory: string;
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
    newSession: "ctrl+n",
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
    tabSlots: [
      "alt+1",
      "alt+2",
      "alt+3",
      "alt+4",
      "alt+5",
      "alt+6",
      "alt+7",
      "alt+8",
      "alt+9",
    ],
  },
  browser: {
    command: "xdg-open",
    bookmarks: [
      { title: "GitHub", url: "https://github.com" },
      { title: "YouTube", url: "https://www.youtube.com" },
      { title: "Gmail", url: "https://mail.google.com" },
      { title: "X", url: "https://x.com" },
      { title: "Discord", url: "https://discord.com/app" },
      { title: "Reddit", url: "https://www.reddit.com" },
      { title: "cheat.sh", url: "https://cheat.sh" },
      { title: "w3m", url: "https://w3m.sourceforge.net" },
      { title: "Google Drive", url: "https://drive.google.com" },
      { title: "Browsh", url: "https://www.brow.sh" },
    ],
  },
  editor: {
    command: "auto",
  },
  notes: {
    directory: "auto",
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

function bookmarks(value: unknown, fallback: BrowserBookmark[]): BrowserBookmark[] {
  if (!Array.isArray(value)) return fallback;
  const list: BrowserBookmark[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const title = typeof entry.title === "string" ? entry.title.trim() : "";
    const url = typeof entry.url === "string" ? entry.url.trim() : "";
    if (title && url) list.push({ title, url });
  }
  return list.length > 0 ? list : fallback;
}

const OLD_DEFAULT_BOOKMARKS = [
  "https://github.com",
  "https://www.youtube.com",
  "https://mail.google.com",
  "https://x.com",
  "https://discord.com/app",
  "https://www.reddit.com",
];

/**
 * The first default was Ctrl+W, which swallows Neovim's window prefix. Configs
 * that still carry that default move to the new one; anything else is kept.
 */
function migratePrefix(prefix: string): string {
  return prefix === "ctrl+w" ? DEFAULT_CONFIG.terminal.prefix : prefix;
}

/** Upgrade an untouched old default list without disturbing a curated one. */
function migrateDefaultBookmarks(list: BrowserBookmark[]): BrowserBookmark[] {
  if (list.length !== OLD_DEFAULT_BOOKMARKS.length) return list;
  const urls = new Set(list.map((bookmark) => bookmark.url.replace(/\/$/, "")));
  return OLD_DEFAULT_BOOKMARKS.every((url) => urls.has(url)) ? DEFAULT_CONFIG.browser.bookmarks : list;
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
  const ui = isRecord(root.ui) ? root.ui : {};
  const defaults = DEFAULT_CONFIG;

  const slots = [...strList(keyboard.tabSlots, defaults.keyboard.tabSlots)].slice(0, TABS.length);
  // New tabs keep their default shortcut even when the config predates them.
  for (let index = slots.length; index < TABS.length; index += 1) {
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
      newSession: str(keyboard.newSession, defaults.keyboard.newSession).toLowerCase(),
      closeSession: str(keyboard.closeSession, defaults.keyboard.closeSession).toLowerCase(),
      copySelection: str(keyboard.copySelection, defaults.keyboard.copySelection).toLowerCase(),
      quit: str(keyboard.quit, defaults.keyboard.quit).toLowerCase(),
      help: str(keyboard.help, defaults.keyboard.help).toLowerCase(),
      sessionSwitcher: str(keyboard.sessionSwitcher, defaults.keyboard.sessionSwitcher).toLowerCase(),
      commandPalette: str(keyboard.commandPalette, defaults.keyboard.commandPalette).toLowerCase(),
      toggleTheme: str(keyboard.toggleTheme, defaults.keyboard.toggleTheme).toLowerCase(),
      tabSlots: slots.map((slot) => slot.toLowerCase()),
    },
    browser: {
      command: str(browser.command, defaults.browser.command),
      bookmarks: migrateDefaultBookmarks(bookmarks(browser.bookmarks, defaults.browser.bookmarks)),
    },
    editor: {
      command: str(editor.command, defaults.editor.command),
    },
    notes: {
      directory: str(notes.directory, defaults.notes.directory),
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
