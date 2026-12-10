import { describe, expect, test } from "bun:test";
import type { KeyEvent } from "@opentui/core";
import { DEFAULT_CONFIG, normalizeConfig } from "../src/core/config";
import { MODE_TABS } from "../src/types/tab";
import { configIssues } from "../src/core/config-check";
import { Keymap, parseChord, PrefixController } from "../src/core/keyboard-manager";
import { isWorkspaceState } from "../src/modules/terminal/terminal-manager";
import { applyTheme, nextTheme, theme, themes } from "../src/app/theme";
import { normalizeTarget } from "../src/services/integrations/url";
import { deleteLayout, loadLayouts, saveLayout } from "../src/services/state/layout-store";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const TAB_SLOT_COUNT = Math.max(...Object.values(MODE_TABS).map((tabs) => tabs.length));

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

  test("resolves the focus timer chords", () => {
    const keymap = new Keymap(DEFAULT_CONFIG.keyboard);
    // Alt+Space belongs to the window manager, so the toggle is Alt+0.
    expect(keymap.resolve(key("0", { meta: true }))?.action).toBe("timerToggle");
    expect(keymap.resolve(key("space", { meta: true }))).toBeNull();
    expect(keymap.resolve(key("]", { meta: true }))?.action).toBe("timerSkip");
    expect(keymap.resolve(key("r", { meta: true }))?.action).toBe("timerReset");
    expect(keymap.resolve(key("f", { meta: true }))?.action).toBe("focusTimer");
  });

  test("resolves the palette binding", () => {
    const keymap = new Keymap(DEFAULT_CONFIG.keyboard);
    expect(keymap.resolve(key("p", { meta: true }))?.action).toBe("commandPalette");
    expect(keymap.resolve(key("p", { ctrl: true }))).toBeNull();
    expect(keymap.resolve(key(",", { ctrl: true }))?.action).toBe("settings");
  });

  test("leaves Ctrl+N to the program and opens sessions with Alt+N", () => {
    const keymap = new Keymap(DEFAULT_CONFIG.keyboard);
    expect(keymap.resolve(key("n", { ctrl: true }))).toBeNull();
    expect(keymap.resolve(key("n", { meta: true }))?.action).toBe("newSession");
  });
});

describe("config migration", () => {
  test("moves the old Alt+Space timer toggle to the new chord", () => {
    const migrated = normalizeConfig({ keyboard: { timerToggle: "alt+space" } });
    expect(migrated.keyboard.timerToggle).toBe(DEFAULT_CONFIG.keyboard.timerToggle);
  });

  test("keeps a chord the user picked themselves", () => {
    const kept = normalizeConfig({ keyboard: { timerToggle: "alt+g" } });
    expect(kept.keyboard.timerToggle).toBe("alt+g");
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

  test("passes a doubled prefix through to the program", () => {
    const prefix = new PrefixController("ctrl+w");
    prefix.begin();
    expect(prefix.press(key("w", { ctrl: true }))).toEqual({ kind: "literal" });
    expect(prefix.pending).toBe(false);
  });

  test("defaults to a chord Neovim does not use for windows", () => {
    expect(DEFAULT_CONFIG.terminal.prefix).toBe("ctrl+g");
    const prefix = new PrefixController(DEFAULT_CONFIG.terminal.prefix);
    expect(prefix.isPrefix(key("w", { ctrl: true }))).toBe(false);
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
    expect(config.keyboard.settings).toBe("ctrl+,");
    expect(config.keyboard.tabSlots).toHaveLength(TAB_SLOT_COUNT);
    expect(config.ui.theme).toBe("dark");
  });

  test("moves the old Ctrl+N session default to Alt+N", () => {
    expect(normalizeConfig({ keyboard: { newSession: "ctrl+n" } }).keyboard.newSession).toBe("alt+n");
    expect(normalizeConfig({ keyboard: { newSession: "ctrl+t" } }).keyboard.newSession).toBe("ctrl+t");
  });

  test("adds default slots for tabs a saved config predates", () => {
    const config = normalizeConfig({ keyboard: { tabSlots: ["alt+1"] } });
    expect(config.keyboard.tabSlots).toEqual(Array.from({ length: TAB_SLOT_COUNT }, (_, index) => `alt+${index + 1}`));
  });

  test("keeps five saved tab slots and adds the newer tabs", () => {
    const saved = ["alt+1", "alt+2", "alt+3", "alt+4", "alt+5"];
    expect(normalizeConfig({ keyboard: { tabSlots: saved } }).keyboard.tabSlots).toEqual([
      ...saved,
      "alt+6",
    ]);
  });

  test("keeps a full set of custom slots", () => {
    const saved = ["meta+1", "meta+2", "meta+3", "meta+4", "meta+5", "meta+6"];
    expect(normalizeConfig({ keyboard: { tabSlots: saved } }).keyboard.tabSlots).toEqual(saved);
  });

  test("drops saved slots beyond the current tabs", () => {
    const saved = [
      "alt+1",
      "alt+2",
      "alt+3",
      "alt+4",
      "alt+5",
      "alt+6",
      "alt+7",
      "alt+8",
      "alt+9",
      "alt+0",
      "alt+minus",
      "alt+plus",
    ];
    expect(normalizeConfig({ keyboard: { tabSlots: saved } }).keyboard.tabSlots).toEqual(Array.from({ length: TAB_SLOT_COUNT }, (_, index) => saved[index]!));
  });

  test("upgrades the previous default bookmarks but keeps a curated list", () => {
    const previousDefaults = [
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
    ].map((url) => ({ title: url, url }));
    const upgraded = normalizeConfig({ browser: { bookmarks: previousDefaults } }).browser.bookmarks;
    expect(upgraded).toEqual(DEFAULT_CONFIG.browser.bookmarks);
    expect(upgraded.some((bookmark) => bookmark.url === "https://chat.deepseek.com")).toBe(true);
    expect(upgraded.some((bookmark) => bookmark.url === "https://calendar.google.com")).toBe(true);

    const curated = [{ title: "Mine", url: "https://example.com" }];
    expect(normalizeConfig({ browser: { bookmarks: curated } }).browser.bookmarks).toEqual(curated);
  });

  test("accepts built-in and plugin theme ids", () => {
    expect(normalizeConfig({ ui: { theme: "light" } }).ui.theme).toBe("light");
    expect(normalizeConfig({ ui: { theme: "my-plugin" } }).ui.theme).toBe("my-plugin");
    expect(normalizeConfig({ ui: { theme: "  nord  " } }).ui.theme).toBe("nord");
    expect(normalizeConfig({ ui: { theme: 42 } }).ui.theme).toBe("dark");
  });

  test("upgrades the old Ctrl+W prefix but keeps a chosen one", () => {
    expect(normalizeConfig({ terminal: { prefix: "ctrl+w" } }).terminal.prefix).toBe(DEFAULT_CONFIG.terminal.prefix);
    expect(normalizeConfig({ terminal: { prefix: "alt+a" } }).terminal.prefix).toBe("alt+a");
  });

  test("reports collisions with the prefix", () => {
    const config = {
      ...DEFAULT_CONFIG,
      keyboard: { ...DEFAULT_CONFIG.keyboard, newSession: DEFAULT_CONFIG.terminal.prefix },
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

describe("themes", () => {
  test("swaps the live palette in place", () => {
    applyTheme("light");
    expect(theme.bg).toBe(themes.light!.bg);
    expect(theme.fg).toBe(themes.light!.fg);
    expect(nextTheme("dark")).toBe("light");
    applyTheme("dark");
    expect(theme.bg).toBe(themes.dark!.bg);
  });
});

describe("named layouts", () => {
  const state = {
    version: 1 as const,
    activePaneId: "pane-1",
    layout: { kind: "pane" as const, paneId: "pane-1", cwd: "/tmp" },
  };

  test("saves, lists and deletes layouts", () => {
    const path = join(mkdtempSync(join(tmpdir(), "mimir-layouts-")), "layouts.json");
    expect(loadLayouts(path)).toEqual([]);

    saveLayout("api", state, path);
    saveLayout("web", state, path);
    expect(loadLayouts(path).map((layout) => layout.name)).toEqual(["api", "web"]);

    saveLayout("api", { ...state, activePaneId: null }, path);
    const saved = loadLayouts(path).find((layout) => layout.name === "api");
    expect(saved?.state.activePaneId).toBeNull();

    expect(deleteLayout("web", path).map((layout) => layout.name)).toEqual(["api"]);
    expect(loadLayouts(path)).toHaveLength(1);
  });

  test("ignores a corrupt file and blank names", () => {
    const path = join(mkdtempSync(join(tmpdir(), "mimir-layouts-")), "layouts.json");
    writeFileSync(path, "not json");
    expect(loadLayouts(path)).toEqual([]);
    expect(saveLayout("   ", state, path)).toEqual([]);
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
