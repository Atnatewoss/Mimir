import { expect, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MimirConfig } from "../src/core/config";
import { ProfileView } from "../src/modules/profile/ProfileView";
import type { TerminalWorkspace } from "../src/modules/terminal/terminal-manager";

const CONFIG = {} as MimirConfig;
const WORKSPACE = {} as TerminalWorkspace;

function seedProfile(): { root: string; path: string; previous: string | undefined } {
  const root = mkdtempSync(join(tmpdir(), "mimir-profile-ui-"));
  const directory = join(root, "mimir");
  mkdirSync(directory);
  const path = join(directory, "profiles.json");
  writeFileSync(
    path,
    JSON.stringify({
      version: 1,
      accounts: [
        {
          id: "local-mail",
          name: "Work mail",
          provider: "Fastmail",
          handle: "atn@fastmail.com",
          category: "email",
          scope: "local",
          url: "",
          note: "primary",
          favorite: true,
          source: "manual",
        },
        {
          id: "remote-code",
          name: "Forge",
          provider: "Codeberg",
          handle: "atn",
          category: "developer",
          scope: "remote",
          url: "https://codeberg.org/atn",
          note: "",
          favorite: false,
          source: "manual",
        },
      ],
      settings: {
        detectGit: false,
        detectGithub: false,
        detectThunderbird: false,
        detectOllama: false,
        detectProviders: false,
        defaultScope: "local",
      },
    }),
  );
  const previous = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = root;
  return { root, path, previous };
}

function restoreEnv(previous: string | undefined): void {
  if (previous === undefined) delete process.env.XDG_CONFIG_HOME;
  else process.env.XDG_CONFIG_HOME = previous;
}

test(
  "profile tab inventories accounts, switches views and adds an account",
  async () => {
    const seed = seedProfile();
    const notices: string[] = [];
    const setup = await testRender(
      <ProfileView
        active
        config={CONFIG}
        workspace={WORKSPACE}
        onNotice={(message) => notices.push(message)}
        onHelp={() => {}}
        onOpenTerminal={() => {}}
      />,
      { width: 100, height: 32 },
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
      let frame = await waitFor((text) => text.includes("IDENTITIES") && text.includes("Work mail"));
      expect(frame).toContain("Identity & AI");
      expect(frame).toContain("LOCAL");
      expect(frame).toContain("REMOTE");
      expect(frame).toContain("Codeberg");

      await mockInput.pressKey("2");
      frame = await waitFor((text) => text.includes("Remote providers"));
      expect(frame).toContain("Provider key scanning is off in Settings");
      expect(frame).toContain("Local model detection is off");

      await mockInput.pressKey("3");
      frame = await waitFor((text) => text.includes("Detect git identity"));
      expect(frame).toContain("Identities store");
      await mockInput.pressKey(" ");
      await renderOnce();
      await Bun.sleep(50);
      expect(JSON.parse(readFileSync(seed.path, "utf8")).settings.detectGit).toBe(true);

      await mockInput.pressKey("1");
      await waitFor((text) => text.includes("Work mail"));
      await mockInput.pressKey("n");
      frame = await waitFor((text) => text.includes("New account"));
      expect(frame).toContain("Save account");
      await mockInput.typeText("GitLab");
      await mockInput.pressEnter();
      await renderOnce();
      await mockInput.typeText("GitLab");
      await mockInput.pressEnter();
      await renderOnce();
      await mockInput.typeText("atn");
      await renderOnce();
      await mockInput.pressKey("s", { ctrl: true });
      frame = await waitFor((text) => text.includes("GitLab") && text.includes("LOCAL"));
      expect(frame).toContain("GitLab");
      const saved = JSON.parse(readFileSync(seed.path, "utf8"));
      expect(saved.accounts.some((account: { name: string }) => account.name === "GitLab")).toBe(true);
      expect(notices).toContain("Account added");
    } finally {
      await setup.dispose();
      restoreEnv(seed.previous);
    }
  },
  30_000,
);

test(
  "profile tab keeps its header usable in a narrow terminal",
  async () => {
    const seed = seedProfile();
    const setup = await testRender(
      <ProfileView
        active
        config={CONFIG}
        workspace={WORKSPACE}
        onNotice={() => {}}
        onHelp={() => {}}
        onOpenTerminal={() => {}}
      />,
      { width: 80, height: 24 },
    );
    const { captureCharFrame, renderOnce } = setup;

    try {
      let frame = "";
      for (let i = 0; i < 30; i += 1) {
        await renderOnce();
        frame = captureCharFrame();
        if (frame.includes("IDENTITIES")) break;
        await Bun.sleep(50);
      }
      expect(frame).toContain("IDENTITIES");
      expect(frame).toContain("Accounts");
      expect(frame).toContain("AI Models");
      expect(frame).toContain("Settings");
    } finally {
      await setup.dispose();
      restoreEnv(seed.previous);
    }
  },
  20_000,
);
