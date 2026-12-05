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
  /** Chord that enters terminal prefix mode ("ctrl+w" by default). */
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
  tabSlots: string[];
}

export interface UiConfig {
  targetFps: number;
  /** Set after the first-run terminal hints are dismissed. */
  hintsDismissed: boolean;
}

export interface MimirConfig {
  terminal: TerminalConfig;
  keyboard: KeyboardConfig;
  ui: UiConfig;
}

export const DEFAULT_CONFIG: MimirConfig = {
  terminal: {
    shell: "auto",
    args: ["-l"],
    prefix: "ctrl+w",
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
    tabSlots: ["alt+1", "alt+2", "alt+3", "alt+4", "alt+5", "alt+6"],
  },
  ui: {
    targetFps: 30,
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
  const ui = isRecord(root.ui) ? root.ui : {};
  const defaults = DEFAULT_CONFIG;

  const slots = strList(keyboard.tabSlots, defaults.keyboard.tabSlots);

  return {
    terminal: {
      shell: str(terminal.shell, defaults.terminal.shell),
      args: strList(terminal.args, defaults.terminal.args).filter((arg) => arg.length > 0),
      prefix: str(terminal.prefix, defaults.terminal.prefix).toLowerCase(),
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
      tabSlots: slots.map((slot) => slot.toLowerCase()),
    },
    ui: {
      targetFps: num(ui.targetFps, defaults.ui.targetFps, 10, 120),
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
