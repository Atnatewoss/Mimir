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
  "shell renders, palette switches tabs, notes are created",
  async () => {
    const notes = mkdtempSync(join(tmpdir(), "mimir-app-notes-"));
    const config = {
      ...DEFAULT_CONFIG,
      ui: { ...DEFAULT_CONFIG.ui, hintsDismissed: true },
      notes: { directory: notes },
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
      // Machine is the default top tab; its rail lists only machine sections.
      const rail = await waitFor((frame) => frame.includes("MACHINE") && frame.includes("Workbench"));
      expect(rail).toContain("System");
      expect(rail).toContain("Network");
      expect(rail).toContain("Processes");
      expect(rail).toContain("Containers");
      expect(rail).not.toContain("Movies");
      expect(workspace.getSnapshot().paneCount).toBe(1);

      await mockInput.pressKey("2", { meta: true });
      const shell = await waitFor((frame) => frame.includes("❯") || frame.includes("$"));
      expect(shell).toContain("Workbench");

      await mockInput.pressKey("p", { meta: true });
      let frame = await waitFor((f) => f.includes("palette"));
      expect(frame).toContain("Go to Workbench");

      await mockInput.typeText("notes");
      frame = await waitFor((f) => f.includes("Go to Notes"));
      await mockInput.pressEnter();
      frame = await waitFor((f) => f.includes("No notes yet"));
      expect(frame).toContain("No notes yet");

      await mockInput.pressKey("n");
      await renderOnce();
      await mockInput.typeText("From Test");
      await mockInput.pressEnter();
      await waitFor((f) => f.includes("Created"));
      expect(readdirSync(notes).some((name) => name.endsWith(".md"))).toBe(true);
    } finally {
      workspace.dispose();
      await setup.dispose();
    }
  },
  45_000,
);
