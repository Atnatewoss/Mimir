import type { KeyEvent } from "@opentui/core";
import type { KeyboardConfig } from "./config";

/**
 * Keyboard handling for Mimir.
 *
 * Ordering matters: OpenTUI delivers renderer-level key listeners before the
 * focused renderable (the embedded terminal). A shortcut that Mimir consumes
 * must call `stopPropagation()`, otherwise the same bytes would also reach the
 * shell. Anything Mimir does not claim is left alone and flows to the shell.
 */

export interface Chord {
  readonly name: string;
  readonly ctrl: boolean;
  readonly shift: boolean;
  readonly alt: boolean;
}

const KEY_ALIASES: Record<string, string> = {
  esc: "escape",
  enter: "return",
  space: "space",
  // Some terminals report the space bar by its character, not by name.
  " ": "space",
  tab: "tab",
  backspace: "backspace",
  delete: "delete",
  up: "up",
  down: "down",
  left: "left",
  right: "right",
};

/** Parse "ctrl+shift+w" / "alt+1" / "?" into a chord description. */
export function parseChord(spec: string): Chord | null {
  const trimmed = spec.trim();
  if (trimmed.length === 0) return null;

  const parts = trimmed.split("+").filter((part) => part.length > 0);
  if (parts.length === 0) return null;

  // "ctrl++" would split into ["ctrl"], so treat a trailing plus explicitly.
  const rawKey = trimmed.endsWith("++") ? "+" : (parts.pop() ?? "");
  const key = rawKey.length === 1 ? rawKey.toLowerCase() : rawKey.toLowerCase();

  let ctrl = false;
  let shift = false;
  let alt = false;
  for (const part of parts) {
    switch (part.toLowerCase()) {
      case "ctrl":
      case "control":
        ctrl = true;
        break;
      case "shift":
        shift = true;
        break;
      case "alt":
      case "meta":
      case "option":
        alt = true;
        break;
      default:
        return null;
    }
  }

  return { name: KEY_ALIASES[key] ?? key, ctrl, shift, alt };
}

function keyName(key: KeyEvent): string {
  const name = key.name.toLowerCase();
  return KEY_ALIASES[name] ?? name;
}

/**
 * Match a chord against a key event.
 *
 * Shift is only compared for letters and digits, because terminals report
 * shifted punctuation inconsistently (e.g. "?" arrives as "/" + shift). For
 * those, the produced sequence decides.
 */
export function matchesChord(chord: Chord, key: KeyEvent): boolean {
  const name = keyName(key);
  const sequence = key.sequence ?? "";
  const symbolic = /^[a-z0-9]+$/.test(chord.name);

  const nameMatches = symbolic ? name === chord.name || sequence.toLowerCase() === chord.name : name === chord.name || sequence === chord.name || name === chord.name.toUpperCase();
  if (!nameMatches) return false;

  if (key.ctrl !== chord.ctrl) return false;
  if ((key.meta || key.option) !== chord.alt) return false;
  if (symbolic && key.shift !== chord.shift) return false;
  // Non-symbolic chords that need shift must not fire without it.
  if (!symbolic && chord.shift && !key.shift) return false;
  return true;
}

export type GlobalAction =
  | "nextTab"
  | "prevTab"
  | "newSession"
  | "closeSession"
  | "copySelection"
  | "quit"
  | "help"
  | "sessionSwitcher"
  | "commandPalette"
  | "toggleTheme"
  | "settings"
  | "stickyNote"
  | "focusTimer"
  | "timerToggle"
  | "timerSkip"
  | "timerReset"
  | "tabSlot";

export interface GlobalBinding {
  readonly action: GlobalAction;
  readonly slot?: number;
}

export class Keymap {
  private readonly bindings: Array<{ chord: Chord; binding: GlobalBinding }> = [];
  private readonly specs = new Map<GlobalAction, string>();

  constructor(keyboard: KeyboardConfig) {
    this.add(keyboard.nextTab, { action: "nextTab" });
    this.add(keyboard.prevTab, { action: "prevTab" });
    this.add(keyboard.newSession, { action: "newSession" });
    this.add(keyboard.closeSession, { action: "closeSession" });
    this.add(keyboard.copySelection, { action: "copySelection" });
    this.add(keyboard.quit, { action: "quit" });
    this.add(keyboard.help, { action: "help" });
    this.add(keyboard.sessionSwitcher, { action: "sessionSwitcher" });
    this.add(keyboard.commandPalette, { action: "commandPalette" });
    this.add(keyboard.toggleTheme, { action: "toggleTheme" });
    this.add(keyboard.settings, { action: "settings" });
    this.add(keyboard.stickyNote, { action: "stickyNote" });
    this.add(keyboard.focusTimer, { action: "focusTimer" });
    this.add(keyboard.timerToggle, { action: "timerToggle" });
    this.add(keyboard.timerSkip, { action: "timerSkip" });
    this.add(keyboard.timerReset, { action: "timerReset" });
    keyboard.tabSlots.forEach((spec, index) => this.add(spec, { action: "tabSlot", slot: index }));
  }

  private add(spec: string, binding: GlobalBinding): void {
    const chord = parseChord(spec);
    if (!chord) return;
    this.bindings.push({ chord, binding });
    this.specs.set(binding.action, spec);
  }

  resolve(key: KeyEvent): GlobalBinding | null {
    for (const { chord, binding } of this.bindings) {
      if (matchesChord(chord, key)) return binding;
    }
    return null;
  }

  spec(action: GlobalAction): string {
    return this.specs.get(action) ?? "";
  }
}

export type PrefixCommand =
  | "splitHorizontal"
  | "splitVertical"
  | "focusLeft"
  | "focusRight"
  | "focusUp"
  | "focusDown"
  | "resizeLeft"
  | "resizeRight"
  | "resizeUp"
  | "resizeDown"
  | "closePane"
  | "scrollPageUp"
  | "scrollPageDown"
  | "scrollTop"
  | "scrollBottom"
  | "nextSession"
  | "prevSession"
  | "sessionSwitcher"
  | "renameSession"
  | "help"
  | "cancel";

export type PrefixResult =
  | { kind: "pending" }
  | { kind: "command"; command: PrefixCommand }
  | { kind: "unknown" }
  | { kind: "literal" }
  | { kind: "not-pending" };

/**
 * tmux-style prefix state machine.
 *
 * The prefix chord is swallowed on its own so Mimir can read what follows.
 * Pressing it twice is the escape hatch: the second press is a literal prefix
 * for the program in the pane, which is how Neovim still gets its own prefix
 * (Ctrl+W for window commands) when someone configures that chord. Any other
 * unknown key is handed back to the caller for the same reason.
 */
export class PrefixController {
  private readonly chord: Chord | null;
  private pendingSince = 0;

  constructor(prefixSpec: string, private readonly timeoutMs = 1500) {
    this.chord = parseChord(prefixSpec);
  }

  get spec(): string {
    return this.chord ? `${this.chord.ctrl ? "ctrl+" : ""}${this.chord.alt ? "alt+" : ""}${this.chord.shift ? "shift+" : ""}${this.chord.name}` : "";
  }

  get pending(): boolean {
    return this.pendingSince > 0;
  }

  /** True when this key event is the prefix chord itself. */
  isPrefix(key: KeyEvent): boolean {
    return this.chord ? matchesChord(this.chord, key) : false;
  }

  begin(): void {
    this.pendingSince = Date.now();
  }

  /** Drop a pending prefix (timeout or explicit cancel). */
  reset(): void {
    this.pendingSince = 0;
  }

  timedOut(now = Date.now()): boolean {
    return this.pending && now - this.pendingSince > this.timeoutMs;
  }

  /** Resolve the key pressed after the prefix. */
  press(key: KeyEvent): PrefixResult {
    if (!this.pending) return { kind: "not-pending" };
    this.reset();

    if (this.isPrefix(key)) return { kind: "literal" };

    const name = keyName(key);
    if (name === "escape") return { kind: "command", command: "cancel" };

    if (key.shift) {
      switch (name) {
        case "g":
          return { kind: "command", command: "scrollBottom" };
        case "h":
          return { kind: "command", command: "resizeLeft" };
        case "l":
          return { kind: "command", command: "resizeRight" };
        case "k":
          return { kind: "command", command: "resizeUp" };
        case "j":
          return { kind: "command", command: "resizeDown" };
        default:
          break;
      }
    }

    switch (name) {
      case "s":
        return { kind: "command", command: "splitHorizontal" };
      case "v":
        return { kind: "command", command: "splitVertical" };
      case "h":
        return { kind: "command", command: "focusLeft" };
      case "l":
        return { kind: "command", command: "focusRight" };
      case "k":
        return { kind: "command", command: "focusUp" };
      case "j":
        return { kind: "command", command: "focusDown" };
      case "q":
        return { kind: "command", command: "closePane" };
      case "[":
        return { kind: "command", command: "scrollPageUp" };
      case "]":
        return { kind: "command", command: "scrollPageDown" };
      case "g":
        return { kind: "command", command: "scrollTop" };
      case "n":
        return { kind: "command", command: "nextSession" };
      case "p":
        return { kind: "command", command: "prevSession" };
      case "w":
        return { kind: "command", command: "sessionSwitcher" };
      case "r":
        return { kind: "command", command: "renameSession" };
      case "?":
      case "/":
        return key.shift ? { kind: "command", command: "help" } : { kind: "unknown" };
      default:
        return { kind: "unknown" };
    }
  }
}

/** Human-readable hint for the status bar while a prefix is pending. */
export function prefixHint(prefixSpec: string): string {
  const chord = parseChord(prefixSpec);
  if (!chord) return "prefix";
  return `${chord.ctrl ? "Ctrl+" : ""}${chord.alt ? "Alt+" : ""}${chord.shift ? "Shift+" : ""}${chord.name.toUpperCase()}`;
}
