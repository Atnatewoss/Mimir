import { expect, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ProjectPanel } from "../src/modules/project/ProjectPanel";

const hasGit = Bun.which("git") !== null;

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), "mimir-panel-"));
  const run = (args: string[]) => Bun.spawnSync(["git", ...args], { cwd: dir, stdout: "ignore", stderr: "ignore" });
  run(["init"]);
  run(["config", "user.email", "test@example.com"]);
  run(["config", "user.name", "Test"]);
  writeFileSync(join(dir, "readme.md"), "hello\n");
  run(["add", "."]);
  run(["commit", "-m", "first commit"]);
  return dir;
}

test.skipIf(!hasGit)(
  "project panel reads status, opens the diff and closes with Escape",
  async () => {
    const path = repo();
    let closed = 0;
    const setup = await testRender(
      <ProjectPanel path={path} onClose={() => (closed += 1)} onOpenBrowser={() => {}} onNotice={() => {}} />,
      { width: 90, height: 30 },
    );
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
      let frame = await waitFor((text) => text.includes("first commit"));
      expect(frame).toContain("in sync with its upstream");
      expect(frame).toContain(path);

      await mockInput.pressKey("d");
      frame = await waitFor((text) => text.includes("No staged or unstaged changes."));
      expect(frame).toContain("Working tree");

      await mockInput.pressEscape();
      frame = await waitFor((text) => !text.includes("Working tree"));
      expect(frame).toContain("first commit");

      await mockInput.pressEscape();
      for (let i = 0; i < 20 && closed === 0; i += 1) {
        await renderOnce();
        await Bun.sleep(30);
      }
      expect(closed).toBe(1);
    } finally {
      await setup.dispose();
    }
  },
  30_000,
);
