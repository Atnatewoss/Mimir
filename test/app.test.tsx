import { afterAll, expect, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { App } from "../src/app/App";
import { DEFAULT_CONFIG } from "../src/core/config";
import { TerminalWorkspace } from "../src/modules/terminal/terminal-manager";

const hasShell = Bun.which("zsh") !== null || Bun.which("bash") !== null;
const previousStateHome = process.env.XDG_STATE_HOME;

test.skipIf(!hasShell)(
  "compact top navigation reaches mode sections and palette actions",
  async () => {
    process.env.XDG_STATE_HOME = mkdtempSync(join(tmpdir(), "mimir-app-state-"));
    const notes = mkdtempSync(join(tmpdir(), "mimir-app-notes-"));
    const config = {
      ...DEFAULT_CONFIG,
      ui: { ...DEFAULT_CONFIG.ui, hintsDismissed: true },
      notes: {
        directory: notes,
        rootConfigured: true,
        personal: { directory: join(notes, "personal") },
        work: { ...DEFAULT_CONFIG.notes.work, directory: join(notes, "work") },
      },
    };
    const workspace = new TerminalWorkspace(config, process.cwd());
    const setup = await testRender(<App config={config} workspace={workspace} onQuit={() => {}} />, {
      width: 132,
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
        (frame) => frame.includes("Terminal") && (frame.includes("❯") || frame.includes("$")),
      );
      expect(start).toContain("Terminal");
      expect(start).toContain("System");
      expect(start).not.toContain("Repos");
      expect(workspace.getSnapshot().paneCount).toBe(1);

      // Alt+2 opens System and its views stay inside the workspace.
      await mockInput.pressKey("2", { meta: true });
      const system = await waitFor((frame) => frame.includes("System") && frame.includes("Processes"));
      expect(system).toContain("Processes");
      expect(system).toContain("Containers");
      expect(system).toContain("Network");
      expect(system).toContain("Screen time");

      // The palette filters to the mode's available sections.
      await mockInput.pressKey("p", { meta: true });
      let frame = await waitFor((f) => f.includes("Type an action"));
      expect(frame).toContain("New shell");
      expect(frame).toContain("Project: switch");
      await renderOnce();
      await mockInput.typeText("notes");
      frame = await waitFor((f) => f.includes("Go to Notes"));
      await renderOnce();
      await mockInput.pressEnter();
      frame = await waitFor((f) => f.includes("NOTES") && f.includes("No notes yet"));
      expect(frame).toContain("Personal");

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

afterAll(() => {
  if (previousStateHome === undefined) delete process.env.XDG_STATE_HOME;
  else process.env.XDG_STATE_HOME = previousStateHome;
});
