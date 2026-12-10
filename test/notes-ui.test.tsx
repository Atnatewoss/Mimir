import { expect, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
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
      rootConfigured: true,
      personal: { directory: personal },
      work: { ...DEFAULT_CONFIG.notes.work, directory: work, plannerEnabled: true },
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

test("Personal and Work are separate notebooks in one navigation rail", async () => {
  const personal = mkdtempSync(join(tmpdir(), "mimir-notes-personal-"));
  const work = mkdtempSync(join(tmpdir(), "mimir-notes-work-"));
  const { setup, waitFor } = await renderNotes(configFor(personal, work));
  try {
    const start = await waitFor((frame) => frame.includes("NOTES") && frame.includes("No notes yet"));
    expect(start).toContain("Personal");
    expect(start).toContain("Work");
    expect(start).not.toContain("Attendance");

    // w moves to the work notebook, which carries the day, the week and the timesheet.
    await setup.mockInput.pressKey("]");
    const workFrame = await waitFor((frame) => frame.includes("Attendance") && frame.includes("Meetings"));
    expect(workFrame).toContain("Today");
    expect(workFrame).toContain("0m / 160h");

    // The journal hotkey lives in Personal and creates today's file.
    await setup.mockInput.pressKey("[");
    await waitFor((frame) => frame.includes("Personal"));
    await setup.mockInput.pressKey("d");
    await waitFor((frame) => frame.includes("Morning"));
    expect(existsSync(journalPath(personal, new Date()))).toBe(true);
  } finally {
    await setup.dispose();
  }
}, 30_000);

test("first Notes use chooses and remembers an existing Markdown root", async () => {
  const home = mkdtempSync(join(tmpdir(), "mimir-notes-home-"));
  const vault = join(home, "Obsidian vault");
  mkdirSync(vault);
  writeFileSync(join(vault, "welcome.md"), "# Welcome\n\nOpened in place\n", "utf8");
  const configHome = mkdtempSync(join(tmpdir(), "mimir-notes-config-"));
  const previousHome = process.env.HOME;
  const previousConfigHome = process.env.XDG_CONFIG_HOME;
  process.env.HOME = home;
  process.env.XDG_CONFIG_HOME = configHome;
  const config = {
    ...DEFAULT_CONFIG,
    notes: { ...DEFAULT_CONFIG.notes, rootConfigured: false },
  };
  const { setup, waitFor } = await renderNotes(config);
  try {
    const prompt = await waitFor((frame) => frame.includes("Choose your Notes folder"));
    expect(prompt).not.toContain("welcome.md");

    await setup.mockInput.pressKey("j");
    await setup.mockInput.pressEnter();
    await waitFor((frame) => frame.includes("Obsidian vault"));
    await setup.mockInput.pressKey("c");

    const opened = await waitFor((frame) => frame.includes("Welcome") && frame.includes("Opened in place"));
    expect(opened).toContain("Personal");
    const saved = JSON.parse(readFileSync(join(configHome, "mimir", "config.json"), "utf8"));
    expect(saved.notes.rootConfigured).toBe(true);
    expect(saved.notes.directory).toBe(vault);
    expect(saved.notes.personal.directory).toBe(vault);
    expect(saved.notes.work.directory).toBe(join(vault, "Work"));
  } finally {
    await setup.dispose();
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    if (previousConfigHome === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = previousConfigHome;
  }
}, 30_000);

test("a notebook can adopt an existing folder and list what is inside it", async () => {
  const state = mkdtempSync(join(tmpdir(), "mimir-notes-config-"));
  const previousConfig = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = state;
  const root = mkdtempSync(join(tmpdir(), "mimir-notes-vault-"));
  const personal = join(root, "vault");
  mkdirSync(join(personal, "projects"), { recursive: true });
  writeFileSync(join(personal, "ideas.md"), "# Ideas\n\nA quieter reader\n", "utf8");
  writeFileSync(join(personal, "projects", "alpha.md"), "# Alpha\n\nShipping the reader\n", "utf8");
  const { setup, waitFor } = await renderNotes(configFor(personal, join(root, "work")));
  try {
    // A folder that already holds notes is listed by folder, not flattened or
    // left empty because the files sit one level down.
    const tree = await waitFor(
      (frame) => frame.includes("PROJECTS · 1") && frame.includes("Shipping the reader"),
    );
    expect(tree).toContain("NOTES · 1");

    await setup.mockInput.pressKey("f");
    const picker = await waitFor((frame) => frame.includes("Choose a folder"));
    expect(picker).toContain("vault");

    // Walk into projects and adopt it: the notebook root is now that folder.
    await setup.mockInput.pressKey("j");
    await setup.mockInput.pressEnter();
    await waitFor((frame) => frame.includes("No sub-folders here"));
    await setup.mockInput.pressKey("c");
    const chosen = await waitFor((frame) => !frame.includes("PROJECTS · 1") && frame.includes("alpha"));
    expect(chosen).not.toContain("A quieter reader");

    const savedConfig = JSON.parse(readFileSync(join(state, "mimir", "config.json"), "utf8"));
    expect(savedConfig.notes.personal.directory).toBe(join(personal, "projects"));
  } finally {
    await setup.dispose();
    if (previousConfig === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = previousConfig;
  }
}, 30_000);

test("keeps what was typed in a draft and restores it after a restart", async () => {
  const personal = mkdtempSync(join(tmpdir(), "mimir-notes-draft-"));
  const workDir = mkdtempSync(join(tmpdir(), "mimir-notes-work-"));
  const notePath = join(personal, "draft.md");
  const draftFile = join(personal, ".draft.md.draft");
  writeFileSync(notePath, "# Draft\n\nSaved line\n", "utf8");

  const first = await renderNotes(configFor(personal, workDir));
  try {
    await first.waitFor((frame) => frame.includes("Saved line"));
    await first.setup.mockInput.pressKey("j");
    await first.renderOnce();
    await first.setup.mockInput.pressEnter();
    await first.waitFor((frame) => frame.includes("editing"));
    await first.setup.mockInput.typeText("typed but not saved ");
    // The buffer lands beside the note without waiting for Ctrl+S.
    await first.waitFor((frame) => frame.includes("typed but not saved"));
    await Bun.sleep(600);
    expect(existsSync(draftFile)).toBe(true);
    expect(readFileSync(draftFile, "utf8")).toContain("typed but not saved");
  } finally {
    await first.setup.dispose();
  }

  // A session that starts after a crash or a quit opens the draft, not the file.
  const second = await renderNotes(configFor(personal, workDir));
  try {
    await second.waitFor((frame) => frame.includes("Saved line"));
    await second.setup.mockInput.pressKey("j");
    await second.renderOnce();
    await second.setup.mockInput.pressEnter();
    const restored = await second.waitFor((frame) => frame.includes("draft restored"));
    expect(restored).toContain("typed but not saved");

    await second.setup.mockInput.pressKey("s", { ctrl: true });
    await Bun.sleep(200);
    expect(readFileSync(notePath, "utf8")).toContain("typed but not saved");
    expect(existsSync(draftFile)).toBe(false);
  } finally {
    await second.setup.dispose();
  }
}, 30_000);

test("clocking in writes today's timesheet row and shows the month", async () => {
  const personal = mkdtempSync(join(tmpdir(), "mimir-notes-personal-"));
  const workDir = mkdtempSync(join(tmpdir(), "mimir-notes-work-"));
  const { setup, waitFor } = await renderNotes(configFor(personal, workDir));
  try {
    await waitFor((frame) => frame.includes("NOTES"));
    await setup.mockInput.pressKey("]");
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
    await setup.mockInput.pressKey("]");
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
    expect(frame).toContain("Enter to unlock");

    // Work stays readable without a password.
    await setup.mockInput.pressKey("]");
    const workFrame = await waitFor((text) => text.includes("Attendance") && text.includes("Today"));
    expect(workFrame).not.toContain("Personal is locked");

    // Enter asks for the password, and the right one opens the notebook.
    await setup.mockInput.pressKey("[");
    await waitFor((text) => text.includes("Personal is locked"));
    await setup.mockInput.pressEnter();
    await waitFor((text) => text.includes("Enter to confirm"));
    await setup.mockInput.typeText("open sesame");
    await waitFor((text) => text.includes("●●●●●●●●●●"));
    await setup.mockInput.pressEnter();
    const unlocked = await waitFor((text) => !text.includes("Personal is locked") && !text.includes("Password"));
    expect(unlocked).not.toContain("Journal");
    expect(unlocked).toContain("No notes yet");
    expect(unlocked).not.toContain("Personal is locked");
  } finally {
    await setup.dispose();
  }
}, 30_000);
