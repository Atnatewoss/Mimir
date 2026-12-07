import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONFIG } from "../src/core/config";
import { loadConfig, saveConfig } from "../src/services/config/store";

const directories: string[] = [];

function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "mimir-config-"));
  directories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("config store", () => {
  test("creates a missing config from the defaults", () => {
    const path = join(temporaryDirectory(), "mimir", "config.json");
    const loaded = loadConfig(path);
    expect(loaded.config).toEqual(DEFAULT_CONFIG);
    expect(loaded.warning).toBeUndefined();
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual(DEFAULT_CONFIG);
  });

  test("saves through a temp file and leaves no partial file behind", () => {
    const path = join(temporaryDirectory(), "config.json");
    saveConfig({ ...DEFAULT_CONFIG, ui: { ...DEFAULT_CONFIG.ui, theme: "nord" } }, path);
    expect(JSON.parse(readFileSync(path, "utf8")).ui.theme).toBe("nord");
    expect(existsSync(`${path}.tmp`)).toBe(false);
  });

  test("keeps a corrupt file intact and falls back to defaults", () => {
    const path = join(temporaryDirectory(), "config.json");
    writeFileSync(path, '{"ui": {"theme": "nord"', "utf8");
    const loaded = loadConfig(path);
    expect(loaded.warning).toContain("Could not read");
    expect(loaded.config).toEqual(DEFAULT_CONFIG);
    // The user's bytes are still there for a manual repair.
    expect(readFileSync(path, "utf8")).toBe('{"ui": {"theme": "nord"');
  });

  test("a failed save does not replace the existing file", () => {
    const path = join(temporaryDirectory(), "config.json");
    saveConfig(DEFAULT_CONFIG, path);
    const before = readFileSync(path, "utf8");
    // Occupy the temp path so the write fails before the rename.
    mkdirSync(`${path}.tmp`);
    expect(() => saveConfig({ ...DEFAULT_CONFIG, ui: { ...DEFAULT_CONFIG.ui, theme: "light" } }, path)).toThrow();
    expect(readFileSync(path, "utf8")).toBe(before);
  });
});
