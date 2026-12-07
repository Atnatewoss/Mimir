import { expect, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { App } from "../src/app/App";
import { DEFAULT_CONFIG } from "../src/core/config";
import { TerminalWorkspace } from "../src/modules/terminal/terminal-manager";

const hasShell = Bun.which("zsh") !== null || Bun.which("bash") !== null;

test.skipIf(!hasShell)(
  "terminal opens first, system has the only rail, palette reaches notes",
  async () => {
    const notes = mkdtempSync(join(tmpdir(), "mimir-app-notes-"));
    const config = {
      ...DEFAULT_CONFIG,
      ui: { ...DEFAULT_CONFIG.ui, hintsDismissed: true },
      notes: {
        directory: notes,
        personal: { directory: join(notes, "personal") },
        work: { ...DEFAULT_CONFIG.notes.work, directory: join(notes, "work") },
      },
    };
    const workspace = new TerminalWorkspace(config, process.cwd());
    const setup = await testRender(<App config={config} workspace={workspace} onQuit={() => {}} />, {
      width: 100,
      height: 30,
    });
    const { mockInput, captureCharFrame, renderOnce } = setup;

    const waitFor = async (predicate: (frame: string) => boolean, tries = 100): Promise<string> => {
      let frame = "";
      for (let i = 0; i < tries; i += 1) {
        await renderOnce();
        frame = captureCharFrame();
        if (predicate(frame)) return frame;
        await Bun.sleep(50);
      }
      return frame;
    };

    try {
      // Terminal is the default section, and the first shell owns the pane.
      const start = await waitFor(
        (frame) => frame.includes("Movies") && (frame.includes("❯") || frame.includes("$")),
      );
      expect(start).toContain("Terminal");
      expect(start).toContain("System");
      expect(start).not.toContain("Repos");
      expect(workspace.getSnapshot().paneCount).toBe(1);

      // Alt+2 opens System; its rail is the only rail in the app.
      await mockInput.pressKey("2", { meta: true });
      const system = await waitFor((frame) => frame.includes("SYSTEM") && frame.includes("Overview"));
      expect(system).toContain("Processes");
      expect(system).toContain("Containers");
      expect(system).toContain("Network");
      expect(system).toContain("Alt+2 System");

      // The palette opens on actions, project context included, and filters to
      // every section from there.
      await mockInput.pressKey("p", { meta: true });
      let frame = await waitFor((f) => f.includes("palette"));
      expect(frame).toContain("New shell");
      expect(frame).toContain("Project: switch");
      expect(frame).toContain("Settings");

      // Switching projects opens the picker; Esc returns to the shell.
      await mockInput.typeText("switch");
      await waitFor((f) => f.includes("Project: switch"));
      await mockInput.pressEnter();
      frame = await waitFor((f) => f.includes("Filter projects"));
      expect(frame).toContain("project");
      await mockInput.pressEscape();
      await waitFor((f) => !f.includes("Filter projects"));

      await mockInput.pressKey("p", { meta: true });
      await waitFor((f) => f.includes("palette"));
      await renderOnce();
      await mockInput.typeText("notes");
      frame = await waitFor((f) => f.includes("Go to Notes"));
      await renderOnce();
      await mockInput.pressEnter();
      frame = await waitFor((f) => f.includes("NOTES") && f.includes("Journal"));
      expect(frame).toContain("personal");

      await mockInput.pressKey("n");
      await renderOnce();
      await mockInput.typeText("From Test");
      await mockInput.pressEnter();
      await waitFor((f) => f.includes("Created"));
      expect(readdirSync(join(notes, "personal")).some((name) => name.endsWith(".md"))).toBe(true);
    } finally {
      workspace.dispose();
      await setup.dispose();
    }
  },
  45_000,
);
