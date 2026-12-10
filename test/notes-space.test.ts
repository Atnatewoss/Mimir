import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { normalizeConfig } from "../src/core/config";
import {
  decryptText,
  encryptDirectory,
  encryptText,
  hasPassword,
  isEncrypted,
  setPassword,
  unlock,
} from "../src/services/notes/crypto";
import {
  attendancePath,
  clearDraft,
  draftPath,
  draftPending,
  ensureFile,
  journalPath,
  journalTemplate,
  readDraft,
  readText,
  resolveSpaceDirectory,
  weekNotePath,
  writeDraft,
  writeText,
} from "../src/services/notes/spaces";

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "mimir-notes-space-"));
}

describe("personal password", () => {
  test("sets a lock, rejects a wrong password and derives the same key", () => {
    const dir = tempDir();
    expect(hasPassword(dir)).toBe(false);
    const created = setPassword(dir, "correct horse");
    expect(created.ok).toBe(true);
    expect(created.key).toBeDefined();
    expect(hasPassword(dir)).toBe(true);

    expect(unlock(dir, "wrong horse")).toBeNull();
    const key = unlock(dir, "correct horse");
    expect(key).not.toBeNull();
    expect(key!.equals(created.key!)).toBe(true);

    // A space that already has a password keeps it.
    expect(setPassword(dir, "another").ok).toBe(false);
  });

  test("round trips text through AES-GCM and refuses a foreign key", () => {
    const dir = tempDir();
    const key = setPassword(dir, "secret").key!;
    const envelope = encryptText(key, "# Private\n\nbody\n");
    expect(isEncrypted(envelope)).toBe(true);
    expect(envelope).not.toContain("Private");
    expect(decryptText(key, envelope)).toBe("# Private\n\nbody\n");

    const other = setPassword(tempDir(), "different").key!;
    expect(decryptText(other, envelope)).toBeNull();
    expect(decryptText(key, "plain text")).toBeNull();
  });

  test("encrypts the notes already in the folder and leaves other files alone", () => {
    const dir = tempDir();
    writeFileSync(join(dir, "old.md"), "# Old\n", "utf8");
    writeFileSync(join(dir, "photo.png"), "binary", "utf8");
    const key = setPassword(dir, "secret").key!;

    const result = encryptDirectory(dir, key);
    expect(result).toEqual({ encrypted: 1, failed: 0 });
    const onDisk = readFileSync(join(dir, "old.md"), "utf8");
    expect(isEncrypted(onDisk)).toBe(true);
    expect(decryptText(key, onDisk)).toBe("# Old\n");
    expect(readFileSync(join(dir, "photo.png"), "utf8")).toBe("binary");
  });
});

describe("space files", () => {
  test("keeps encrypted text unreadable without the key", () => {
    const dir = tempDir();
    const key = setPassword(dir, "secret").key!;
    const path = join(dir, "note.md");
    expect(writeText(path, "# Title\n", key)).toBe(true);
    expect(readText(path, null)).toBeNull();
    expect(readText(path, key)).toBe("# Title\n");
  });

  test("creates a journal file with its template once", () => {
    const personal = tempDir();
    const date = new Date(2026, 11, 8);
    const path = journalPath(personal, date);
    const created = ensureFile(path, journalTemplate(date), null);
    expect(created.created).toBe(true);
    expect(created.text).toContain("## Morning");
    expect(readText(path, null)).toContain("Journal,");

    const again = ensureFile(path, "not used", null);
    expect(again.created).toBe(false);
    expect(again.text).toContain("## Evening");
  });

  test("names work files by day, week and month", () => {
    const work = "/tmp/work";
    expect(weekNotePath(work, new Date(2026, 11, 8))).toContain("weeks/");
    expect(attendancePath(work, new Date(2026, 11, 8))).toContain("attendance/2026-12.md");
  });

  test("expands ~ and treats auto as the folder under the notes directory", () => {
    expect(resolveSpaceDirectory("auto", "/base/personal", "/home/me")).toBe("/base/personal");
    expect(resolveSpaceDirectory("~/notes", "/base/work", "/home/me")).toBe("/home/me/notes");
    expect(resolveSpaceDirectory("/mnt/notes", "/base/work", "/home/me")).toBe("/mnt/notes");
  });
});

describe("note drafts", () => {
  test("keeps a typed buffer beside the note and drops it on request", () => {
    const dir = tempDir();
    const note = join(dir, "idea.md");
    writeFileSync(note, "# Idea\n\nSaved line\n", "utf8");

    expect(draftPending(note)).toBe(false);
    expect(writeDraft(note, "# Idea\n\nTyped but not saved\n", null)).toBe(true);
    expect(existsSync(draftPath(note))).toBe(true);
    expect(draftPending(note)).toBe(true);
    expect(readDraft(note, null)).toContain("Typed but not saved");

    clearDraft(note);
    expect(existsSync(draftPath(note))).toBe(false);
    expect(readDraft(note, null)).toBeNull();
  });

  test("ignores a draft older than the note it belongs to", () => {
    const dir = tempDir();
    const note = join(dir, "idea.md");
    writeFileSync(note, "# Idea\n\nOlder\n", "utf8");
    writeFileSync(draftPath(note), "# Idea\n\nStale\n", "utf8");
    utimesSync(draftPath(note), new Date(2020, 0, 1), new Date(2020, 0, 1));
    expect(draftPending(note)).toBe(false);
    expect(readDraft(note, null)).toBeNull();
  });

  test("encrypts the draft when the space has a password", () => {
    const dir = tempDir();
    const key = setPassword(dir, "secret").key!;
    const note = join(dir, "private.md");
    expect(writeDraft(note, "# Private\n\nHidden line\n", key)).toBe(true);
    expect(isEncrypted(readFileSync(draftPath(note), "utf8"))).toBe(true);
    expect(readDraft(note, key)).toContain("Hidden line");
    expect(readDraft(note, null)).toBeNull();
  });
});

describe("notes config", () => {
  test("defaults to an unconfigured root and a plain Work notebook", () => {
    const config = normalizeConfig({});
    expect(config.notes.rootConfigured).toBe(false);
    expect(config.notes.personal.directory).toBe("auto");
    expect(config.notes.work.directory).toBe("auto");
    expect(config.notes.work.plannerEnabled).toBe(false);
    expect(config.notes.work.monthlyHours).toBe(160);
    expect(config.notes.work.meetings).toEqual([]);
  });

  test("keeps a chosen folder and drops unusable meetings", () => {
    const config = normalizeConfig({
      notes: {
        personal: { directory: "~/private" },
        work: {
          directory: "/mnt/work",
          monthlyHours: 120,
          meetings: [
            { title: "Standup", days: ["Mon", "tue"], start: "9:00", end: "9:15" },
            { title: "", days: ["mon"], start: "10:00", end: "11:00" },
            { title: "Broken", days: ["mon"], start: "25:00", end: "26:00" },
          ],
        },
      },
    });
    expect(config.notes.personal.directory).toBe("~/private");
    expect(config.notes.rootConfigured).toBe(true);
    expect(config.notes.work.directory).toBe("/mnt/work");
    expect(config.notes.work.monthlyHours).toBe(120);
    expect(config.notes.work.meetings).toEqual([
      { title: "Standup", days: ["mon", "tue"], start: "09:00", end: "09:15" },
    ]);
  });

  test("an explicit empty meeting list means no meetings", () => {
    expect(normalizeConfig({ notes: { work: { meetings: [] } } }).notes.work.meetings).toEqual([]);
  });

  test("keeps the planner as an explicit Work template", () => {
    const config = normalizeConfig({ notes: { work: { plannerEnabled: true, meetings: [{ title: "Review", days: ["fri"], start: "10:00", end: "10:30" }] } } });
    expect(config.notes.work.plannerEnabled).toBe(true);
    expect(config.notes.work.meetings).toEqual([{ title: "Review", days: ["fri"], start: "10:00", end: "10:30" }]);
  });
});
