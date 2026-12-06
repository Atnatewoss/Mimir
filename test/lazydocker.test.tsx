import { expect, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ContainersView } from "../src/modules/system/ContainersView";
import { DEFAULT_CONFIG } from "../src/core/config";
import { TerminalWorkspace } from "../src/modules/terminal/terminal-manager";
import { lazydockerStatus } from "../src/services/system/lazydocker";

function script(directory: string, name: string, body: string): string {
  const path = join(directory, name);
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
}

test("lazydocker is detected on PATH", () => {
  const dir = mkdtempSync(join(tmpdir(), "mimir-lazydocker-"));
  const path = script(dir, "lazydocker", "exit 0");
  const original = process.env.PATH;
  process.env.PATH = dir;
  try {
    expect(lazydockerStatus()).toEqual({ available: true, path });
  } finally {
    process.env.PATH = original;
  }
});

test("l opens lazydocker, or explains how to install it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mimir-lazydocker-view-"));
  script(dir, "docker", "exit 0");
  const config = { ...DEFAULT_CONFIG, ui: { ...DEFAULT_CONFIG.ui, hintsDismissed: true } };
  const workspace = new TerminalWorkspace(config, process.cwd());
  const notices: string[] = [];
  const original = process.env.PATH;
  // Keep the shell's absolute path out of the lookup: only the stub docker is here.
  process.env.PATH = dir;
  const setup = await testRender(
    <ContainersView
      active
      config={config}
      workspace={workspace}
      onNotice={(message) => notices.push(message)}
      onHelp={() => {}}
      onOpenTerminal={() => {}}
    />,
    { width: 120, height: 34 },
  );

  try {
    const waitFor = async (predicate: (frame: string) => boolean): Promise<string> => {
      let frame = "";
      for (let i = 0; i < 80; i += 1) {
        await setup.renderOnce();
        frame = setup.captureCharFrame();
        if (predicate(frame)) return frame;
        await Bun.sleep(40);
      }
      return frame;
    };

    await waitFor((frame) => frame.includes("Containers"));
    await setup.mockInput.pressKey("l");
    let frame = await waitFor((f) => f.includes("not installed"));
    expect(frame).toContain("lazydocker");
    expect(frame).toContain("go install github.com/jesseduffield/lazydocker@latest");

    script(dir, "lazydocker", "echo FAKE LAZYDOCKER RESOURCES\nexec sleep 30");
    await setup.mockInput.pressKey("r");
    frame = await waitFor((f) => f.includes("FAKE LAZYDOCKER RESOURCES"));
    expect(frame).toContain("LAZYDOCKER");
    expect(notices.some((message) => message.includes("opened inside Containers"))).toBe(true);
  } finally {
    process.env.PATH = original;
    workspace.dispose();
    await setup.dispose();
  }
}, 30_000);
