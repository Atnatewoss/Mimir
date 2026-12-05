import { describe, expect, test } from "bun:test";
import type { KeyEvent } from "@opentui/core";
import { DEFAULT_CONFIG, normalizeConfig } from "../src/core/config";
import { configIssues } from "../src/core/config-check";
import { Keymap, parseChord, PrefixController } from "../src/core/keyboard-manager";
import { isWorkspaceState } from "../src/modules/terminal/terminal-manager";
import { normalizeTarget } from "../src/services/integrations/url";

function key(
  name: string,
  mods: { ctrl?: boolean; shift?: boolean; meta?: boolean; option?: boolean } = {},
): KeyEvent {
  return {
    name,
    ctrl: mods.ctrl ?? false,
    shift: mods.shift ?? false,
    meta: mods.meta ?? false,
    option: mods.option ?? false,
    sequence: "",
    eventType: "press",
  } as unknown as KeyEvent;
}

describe("chords", () => {
  test("parses modifiers case-insensitively", () => {
    expect(parseChord("Ctrl+Shift+W")).toEqual({ name: "w", ctrl: true, shift: true, alt: false });
    expect(parseChord("alt+1")).toEqual({ name: "1", ctrl: false, shift: false, alt: true });
  });

  test("resolves the palette binding", () => {
    const keymap = new Keymap(DEFAULT_CONFIG.keyboard);
    expect(keymap.resolve(key("p", { meta: true }))?.action).toBe("commandPalette");
    expect(keymap.resolve(key("p", { ctrl: true }))).toBeNull();
  });
});

describe("prefix", () => {
  test("maps scroll keys", () => {
    const prefix = new PrefixController("ctrl+w");
    prefix.begin();
    expect(prefix.press(key("["))).toEqual({ kind: "command", command: "scrollPageUp" });
    prefix.begin();
    expect(prefix.press(key("]"))).toEqual({ kind: "command", command: "scrollPageDown" });
    prefix.begin();
    expect(prefix.press(key("g"))).toEqual({ kind: "command", command: "scrollTop" });
    prefix.begin();
    expect(prefix.press(key("g", { shift: true }))).toEqual({ kind: "command", command: "scrollBottom" });
  });

  test("hands unknown keys back", () => {
    const prefix = new PrefixController("ctrl+w");
    prefix.begin();
    expect(prefix.press(key("z"))).toEqual({ kind: "unknown" });
    expect(prefix.pending).toBe(false);
  });
});

describe("config", () => {
  test("defaults are consistent", () => {
    expect(configIssues(DEFAULT_CONFIG)).toEqual([]);
  });

  test("missing sections fall back to defaults", () => {
    const config = normalizeConfig({});
    expect(config.browser.bookmarks.length).toBeGreaterThan(0);
    expect(config.editor.command).toBe("auto");
    expect(config.notes.directory).toBe("auto");
    expect(config.keyboard.commandPalette).toBe("alt+p");
  });

  test("reports collisions with the prefix", () => {
    const config = {
      ...DEFAULT_CONFIG,
      keyboard: { ...DEFAULT_CONFIG.keyboard, newSession: "ctrl+w" },
    };
    expect(configIssues(config).some((issue) => issue.includes("prefix"))).toBe(true);
  });

  test("reports shifted chords that need the kitty protocol", () => {
    const config = {
      ...DEFAULT_CONFIG,
      keyboard: { ...DEFAULT_CONFIG.keyboard, copySelection: "ctrl+shift+c" },
    };
    expect(configIssues(config).some((issue) => issue.includes("kitty"))).toBe(true);
  });
});

describe("workspace state", () => {
  const valid = {
    version: 1,
    activePaneId: "pane-1",
    layout: {
      kind: "split",
      axis: "row",
      ratio: 0.5,
      first: { kind: "pane", paneId: "pane-1", cwd: "/tmp" },
      second: { kind: "pane", paneId: "pane-2", cwd: "/tmp" },
    },
  };

  test("accepts a saved layout", () => {
    expect(isWorkspaceState(valid)).toBe(true);
  });

  test("rejects malformed state", () => {
    expect(isWorkspaceState(null)).toBe(false);
    expect(isWorkspaceState({ ...valid, version: 2 })).toBe(false);
    expect(isWorkspaceState({ version: 1, layout: { kind: "pane" } })).toBe(false);
  });
});

describe("browser targets", () => {
  test("normalizes addresses and searches", () => {
    expect(normalizeTarget("github.com")).toBe("https://github.com");
    expect(normalizeTarget("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
    expect(normalizeTarget("how do loops work")).toBe("https://duckduckgo.com/?q=how%20do%20loops%20work");
  });
});
