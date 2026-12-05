import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listProjectFiles } from "../src/services/editor/project-files";
import { editorThemeArgs, editorThemePath, isVimEditor } from "../src/services/editor/theme";
import { classifyFile, displayPath, formatFileSize, listDirectory, parentDirectory, readTextPreview } from "../src/services/files/files";
import { createNote, listNotes, notePreview, readNote } from "../src/services/notes/notes";
import { cpuPercentBetween, formatBytes, formatUptime, readCpuTimes, sampleSystem } from "../src/services/system/sample";

function temporaryDirectory(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

describe("notes", () => {
  test("creates, lists and previews markdown files", () => {
    const directory = temporaryDirectory("mimir-notes-");
    const first = createNote(directory, "First Note");
    const second = createNote(directory, "First Note");
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(first!.path).not.toBe(second!.path);
    expect(readFileSync(first!.path, "utf8")).toContain("# First Note");

    const listed = listNotes(directory);
    expect(listed.map((note) => note.path).sort()).toEqual([first!.path, second!.path].sort());

    writeFileSync(second!.path, "# Second\n\nbody");
    expect(notePreview(second!.path)).toContain("body");
    expect(readNote(second!.path)).toContain("# Second");
  });

  test("uses the configured directory", () => {
    const directory = temporaryDirectory("mimir-notes-dir-");
    createNote(directory, "There");
    expect(listNotes(directory)).toHaveLength(1);
  });
});

describe("project files", () => {
  test("walks a directory without node_modules", () => {
    const root = temporaryDirectory("mimir-files-");
    writeFileSync(join(root, "README.md"), "hi");
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "src", "index.ts"), "");
    mkdirSync(join(root, "node_modules"));
    writeFileSync(join(root, "node_modules", "ignored.js"), "");

    const files = listProjectFiles(root);
    expect(files).toContain("README.md");
    expect(files).toContain(join("src", "index.ts"));
    expect(files.some((file) => file.includes("node_modules"))).toBe(false);
  });
});

describe("files", () => {
  test("lists folders first, filters hidden files and classifies media", () => {
    const root = temporaryDirectory("mimir-device-");
    mkdirSync(join(root, "pictures"));
    writeFileSync(join(root, "notes.txt"), "hello\nworld\n");
    writeFileSync(join(root, "clip.mp4"), "not really a video");
    writeFileSync(join(root, "image.png"), "not really an image");
    writeFileSync(join(root, "data.bin"), Buffer.from([0, 1, 2, 255]));
    writeFileSync(join(root, ".hidden"), "secret");

    const listing = listDirectory(root);
    expect(listing.error).toBeNull();
    expect(listing.entries[0]!.isDirectory).toBe(true);
    expect(listing.entries.map((entry) => entry.name)).toEqual(["pictures", "clip.mp4", "data.bin", "image.png", "notes.txt"]);
    expect(listing.entries.some((entry) => entry.hidden)).toBe(false);
    expect(listDirectory(root, true).entries.some((entry) => entry.name === ".hidden")).toBe(true);

    expect(classifyFile(join(root, "clip.mp4"))).toBe("video");
    expect(classifyFile(join(root, "image.png"))).toBe("image");
    expect(classifyFile(join(root, "notes.txt"))).toBe("text");
    expect(classifyFile(join(root, "data.bin"))).toBe("other");
    expect(readTextPreview(join(root, "notes.txt"))).toContain("world");
    expect(parentDirectory("/")).toBeNull();
    expect(displayPath("/home/ada/notes", "/home/ada")).toBe("~/notes");
    expect(formatFileSize(1024)).toBe("1.0 KB");
  });
});

describe("editor theme", () => {
  test("installs the image palette for Vim and Neovim only", () => {
    const data = temporaryDirectory("mimir-editor-theme-");
    const env = { XDG_DATA_HOME: data };
    const path = editorThemePath(env);

    expect(isVimEditor("nvim")).toBe(true);
    expect(isVimEditor("/usr/bin/vim")).toBe(true);
    expect(isVimEditor("nano")).toBe(false);
    expect(editorThemeArgs("nano", env)).toEqual([]);

    const args = editorThemeArgs("nvim", env);
    expect(args.join(" ")).toContain("termguicolors");
    expect(args.join(" ")).toContain(path);
    const theme = readFileSync(path, "utf8");
    expect(theme).toContain("hi Normal");
    expect(theme).toContain("hi @keyword");
    expect(theme).toContain("#ff79c6");
    expect(theme).toContain("#50fa7b");
  });
});

describe("system sampling", () => {
  test("reads real values from /proc", () => {
    const sample = sampleSystem(42);
    expect(sample.memoryTotal).toBeGreaterThan(0);
    expect(sample.cpuCount).toBeGreaterThanOrEqual(1);
    expect(sample.load).toHaveLength(3);
    expect(sample.uptimeSeconds).toBeGreaterThan(0);
    expect(sample.diskTotal).toBeGreaterThan(0);
  });

  test("computes cpu percentages from ticks", () => {
    expect(cpuPercentBetween({ idle: 100, busy: 100 }, { idle: 150, busy: 150 })).toBe(50);
    expect(cpuPercentBetween({ idle: 100, busy: 100 }, { idle: 200, busy: 100 })).toBe(0);
    const times = readCpuTimes();
    expect(times === null || times.idle >= 0).toBe(true);
  });

  test("formats bytes and uptime", () => {
    expect(formatBytes(1024 * 1024)).toBe("1.0 M");
    expect(formatBytes(0)).toBe("0 B");
    expect(formatUptime(3661)).toBe("1h 1m");
    expect(formatUptime(90061)).toBe("1d 1h");
  });
});
