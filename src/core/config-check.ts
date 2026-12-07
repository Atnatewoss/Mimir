import { parseChord } from "./keyboard-manager";
import type { MimirConfig } from "./config";

/**
 * Static checks for a config file. These catch the failures that otherwise only
 * show up as a shortcut that silently never fires.
 */

function chordKey(spec: string): string | null {
  const chord = parseChord(spec);
  if (!chord) return null;
  return `${chord.ctrl ? "c" : ""}${chord.alt ? "a" : ""}${chord.shift ? "s" : ""}:${chord.name}`;
}

export function configIssues(config: MimirConfig): string[] {
  const issues: string[] = [];
  const bindings: Array<[string, string]> = [
    ["nextTab", config.keyboard.nextTab],
    ["prevTab", config.keyboard.prevTab],
    ["newSession", config.keyboard.newSession],
    ["closeSession", config.keyboard.closeSession],
    ["copySelection", config.keyboard.copySelection],
    ["quit", config.keyboard.quit],
    ["help", config.keyboard.help],
    ["sessionSwitcher", config.keyboard.sessionSwitcher],
    ["commandPalette", config.keyboard.commandPalette],
    ["toggleTheme", config.keyboard.toggleTheme],
    ["settings", config.keyboard.settings],
    ["stickyNote", config.keyboard.stickyNote],
    ["focusTimer", config.keyboard.focusTimer],
    ["timerToggle", config.keyboard.timerToggle],
    ["timerSkip", config.keyboard.timerSkip],
    ["timerReset", config.keyboard.timerReset],
    ...config.keyboard.tabSlots.map((spec, index): [string, string] => [`tabSlots[${index}]`, spec]),
  ];

  const seen = new Map<string, string>();
  for (const [name, spec] of bindings) {
    const key = chordKey(spec);
    if (!key) {
      issues.push(`${name}: "${spec}" is not a valid chord`);
      continue;
    }
    const existing = seen.get(key);
    if (existing) {
      issues.push(`${name} and ${existing} both use "${spec}"`);
    } else {
      seen.set(key, name);
    }
  }

  const prefixKey = chordKey(config.terminal.prefix);
  if (!prefixKey) {
    issues.push(`terminal.prefix: "${config.terminal.prefix}" is not a valid chord`);
  } else {
    for (const [name, spec] of bindings) {
      if (chordKey(spec) === prefixKey) {
        issues.push(`${name} ("${spec}") collides with the terminal prefix`);
      }
    }
  }

  // Shifted letters are indistinguishable from unshifted ones without the kitty
  // keyboard protocol; warn rather than silently accepting a dead shortcut.
  for (const [name, spec] of bindings) {
    if (/ctrl\+shift\+[a-z]$/.test(spec)) {
      issues.push(`${name}: "${spec}" needs a terminal with the kitty keyboard protocol`);
    }
  }

  return issues;
}
