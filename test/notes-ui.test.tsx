import { expect, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONFIG, type MimirConfig } from "../src/core/config";
import { NotesView } from "../src/modules/notes/NotesView";
import { setPassword } from "../src/services/notes/crypto";
import { attendancePath, journalPath } from "../src/services/notes/spaces";

function configFor(personal: string, work: string): MimirConfig {
  return {
    ...DEFAULT_CONFIG,
    ui: { ...DEFAULT_CONFIG.ui, hintsDismissed: true },
    notes: {
      directory: personal,
      personal: { directory: personal },
      work: { ...DEFAULT_CONFIG.notes.work, directory: work },
    },
  };
}

async function renderNotes(config: MimirConfig, width = 112, height = 34) {
  const setup = await testRender(
    <NotesView
      active
      config={config}
      workspace={null as never}
      onNotice={() => {}}
      onHelp={() => {}}
      onOpenTerminal={() => {}}
    />,
    { width, height },
  );
  const { renderOnce, captureCharFrame } = setup;
  const waitFor = async (predicate: (frame: string) => boolean, tries = 80): Promise<string> => {
    let frame = "";
    for (let i = 0; i < tries; i += 1) {
      await renderOnce();
      frame = captureCharFrame();
      if (predicate(frame)) return frame;
      await Bun.sleep(25);
    }
    return frame;
  };
  return { setup, renderOnce, waitFor };
}

test("personal and work are separate notebooks in one rail", async () => {
  const personal = mkdtempSync(join(tmpdir(), "mimir-notes-personal-"));
  const work = mkdtempSync(join(tmpdir(), "mimir-notes-work-"));
  const { setup, waitFor } = await renderNotes(configFor(personal, work));
  try {
    const start = await waitFor((frame) => frame.includes("NOTES") && frame.includes("Journal"));
    expect(start).toContain("personal");
    expect(start).toContain("work");
    expect(start).toContain("no password");

    // w moves to the work notebook, which carries the day, the week and the timesheet.
    await setup.mockInput.pressKey("w");
    const workFrame = await waitFor((frame) => frame.includes("Attendance") && frame.includes("Meetings"));
    expect(workFrame).toContain("Today");
    expect(workFrame).toContain("160h target");

    // The journal hotkey lives in Personal and creates today's file.
    await setup.mockInput.pressKey("p");
    await waitFor((frame) => frame.includes("Journal"));
    await setup.mockInput.pressKey("d");
    await waitFor((frame) => frame.includes("Morning"));
    expect(existsSync(journalPath(personal, new Date()))).toBe(true);
  } finally {
    await setup.dispose();
  }
}, 30_000);

test("clocking in writes today's timesheet row and shows the month", async () => {
  const personal = mkdtempSync(join(tmpdir(), "mimir-notes-personal-"));
  const workDir = mkdtempSync(join(tmpdir(), "mimir-notes-work-"));
  const { setup, waitFor } = await renderNotes(configFor(personal, workDir));
  try {
    await waitFor((frame) => frame.includes("NOTES"));
    await setup.mockInput.pressKey("w");
    await setup.mockInput.pressKey("a");
    const attendance = await waitFor((frame) => frame.includes("Attendance ·") && frame.includes("target"));
    expect(attendance).toContain("clock now");

    await setup.mockInput.pressKey("i");
    const today = new Date();
    await waitFor(() => existsSync(attendancePath(workDir, today)));
    const text = readFileSync(attendancePath(workDir, today), "utf8");
    expect(text).toContain("| In | Out |");
    expect(text).toContain(today.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }));
  } finally {
    await setup.dispose();
  }
}, 30_000);

test("shift clock in takes a time you type", async () => {
  const personal = mkdtempSync(join(tmpdir(), "mimir-notes-personal-"));
  const workDir = mkdtempSync(join(tmpdir(), "mimir-notes-work-"));
  const { setup, waitFor } = await renderNotes(configFor(personal, workDir));
  try {
    await waitFor((frame) => frame.includes("NOTES"));
    await setup.mockInput.pressKey("w");
    await setup.mockInput.pressKey("a");
    await waitFor((frame) => frame.includes("Attendance ·"));

    // Shift+I opens the prompt instead of writing the clock, so the start of a
    // shift that has already begun can be typed in.
    await setup.mockInput.pressKey("i", { shift: true });
    const prompt = await waitFor((frame) => frame.includes("Clock in") && frame.includes("Enter for now"));
    expect(prompt).not.toContain("Clock in at");

    for (const name of ["7", ":", "4", "5"]) {
      await setup.mockInput.pressKey(name);
    }
    await setup.mockInput.pressEnter();
    const path = attendancePath(workDir, new Date());
    await waitFor(() => existsSync(path));
    await waitFor((frame) => !frame.includes("Clock in "));
    expect(readFileSync(path, "utf8")).toContain("| 07:45 |");
  } finally {
    await setup.dispose();
  }
}, 30_000);

test("a password-locked personal space hides its notes behind the prompt", async () => {
  const personal = mkdtempSync(join(tmpdir(), "mimir-notes-locked-"));
  const workDir = mkdtempSync(join(tmpdir(), "mimir-notes-work-"));
  setPassword(personal, "open sesame");
  const { setup, waitFor } = await renderNotes(configFor(personal, workDir));
  try {
    const frame = await waitFor((text) => text.includes("Personal is locked"));
    expect(frame).toContain("encrypted");
    expect(frame).toContain("Press Enter or Shift+P");

    // Work stays readable without a password.
    await setup.mockInput.pressKey("w");
    const workFrame = await waitFor((text) => text.includes("Attendance") && text.includes("Today"));
    expect(workFrame).not.toContain("Personal is locked");

    // Enter asks for the password, and the right one opens the notebook.
    await setup.mockInput.pressKey("p");
    await waitFor((text) => text.includes("Personal is locked"));
    await setup.mockInput.pressEnter();
    await waitFor((text) => text.includes("Enter to confirm"));
    await setup.mockInput.typeText("open sesame");
    await setup.mockInput.pressEnter();
    const unlocked = await waitFor((text) => !text.includes("Personal is locked"));
    expect(unlocked).toContain("Journal");
    expect(unlocked).toContain("encrypted");
  } finally {
    await setup.dispose();
  }
}, 30_000);
