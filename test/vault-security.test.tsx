import { afterAll, beforeEach, expect, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VaultPanel } from "../src/modules/vault/VaultPanel";
import {
  forgetVaultSession,
  hasVaultSession,
  listVaultItems,
  lockVault,
  readVaultField,
  rejectInheritedSession,
  unlockVault,
  vaultSessionOrigin,
  VaultInheritedError,
  VaultSessionError,
} from "../src/services/vault/vault";

const ITEMS = JSON.stringify([
  {
    id: "item-github",
    name: "GitHub",
    type: 1,
    login: {
      username: "me@example.com",
      password: "  hunter2  ",
      totp: "otpauth://totp/github?secret=ABC",
      uris: [{ uri: "https://github.com/login" }],
    },
  },
  { id: "item-gitlab", name: "GitLab", type: 1, login: { username: "me", password: "hunter3" } },
  { id: "item-bank", name: "Bank", type: 2 },
]);

const SCRIPT = `#!/bin/sh
dir="\${FAKE_DIR:?missing FAKE_DIR}"
printf '%s\\n' "$*" >> "$dir/argv.log"
printf '%s|env=%s|pw=%s\\n' "$1" "\${BW_SESSION:+yes}" "\${MIMIR_BW_PASSWORD:+yes}" >> "$dir/calls.log"
case "$1" in
  status)
    printf '%s' '{"status":"locked","userEmail":"me@example.com","serverUrl":null,"lastSync":null}'
    ;;
  unlock)
    if [ -f "$dir/slow-unlock" ]; then
      rm -f "$dir/slow-unlock"
      sleep 2
      touch "$dir/unlock-finished"
    fi
    if [ "$MIMIR_BW_PASSWORD" = "correct horse" ]; then
      printf 'owned-session-key\\n'
    else
      printf 'Username or password is incorrect.\\n' >&2
      exit 1
    fi
    ;;
  list)
    if [ -f "$dir/transient-list" ]; then
      printf 'Unable to connect to the server.\n' >&2
      exit 1
    fi
    if [ -f "$dir/fail-list" ]; then
      if [ -f "$dir/secret-stdout" ]; then
        printf '%s' '{"login":{"password":"STDOUT-LIST-SECRET"}}'
      fi
      printf 'Vault is locked.\\n' >&2
      exit 1
    fi
    if [ -f "$dir/slow-list" ]; then
      rm -f "$dir/slow-list"
      touch "$dir/list-started"
      sleep 1.5
      printf 'Vault is locked.\\n' >&2
      exit 1
    fi
    printf '%s' '${ITEMS}'
    ;;
  get)
    field="$2"
    if [ -f "$dir/fail-get" ] && { [ "$(cat "$dir/fail-get")" = "all" ] || [ "$(cat "$dir/fail-get")" = "$field" ]; }; then
      if [ -f "$dir/secret-stdout" ]; then
        printf '%s' '{"login":{"password":"STDOUT-GET-SECRET"}}'
      fi
      printf 'Vault is locked.\\n' >&2
      exit 1
    fi
    case "$field" in
      password) printf '  hunter2  \\n' ;;
      username) printf 'me@example.com\\n' ;;
      totp) printf '123456\\n' ;;
      *) exit 1 ;;
    esac
    ;;
  lock)
    if [ -f "$dir/fail-lock" ]; then
      printf 'lock failed\\n' >&2
      exit 1
    fi
    exit 0
    ;;
esac
`;

const root = mkdtempSync(join(tmpdir(), "mimir-vault-security-"));
const binary = join(root, "bw");
writeFileSync(binary, SCRIPT);
chmodSync(binary, 0o755);

const previousBw = process.env.MIMIR_BW;
const previousFakeDir = process.env.FAKE_DIR;
const previousSession = process.env.BW_SESSION;
const previousDisplay = process.env.DISPLAY;
const previousWayland = process.env.WAYLAND_DISPLAY;

process.env.MIMIR_BW = binary;

let dir = "";
let caseNumber = 0;

beforeEach(() => {
  caseNumber += 1;
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = mkdtempSync(join(root, `case-${caseNumber}-`));
  process.env.FAKE_DIR = dir;
  delete process.env.BW_SESSION;
  delete process.env.MIMIR_BW_PASSWORD;
  forgetVaultSession();
});

afterAll(() => {
  if (previousBw === undefined) delete process.env.MIMIR_BW;
  else process.env.MIMIR_BW = previousBw;
  if (previousFakeDir === undefined) delete process.env.FAKE_DIR;
  else process.env.FAKE_DIR = previousFakeDir;
  if (previousSession === undefined) delete process.env.BW_SESSION;
  else process.env.BW_SESSION = previousSession;
  if (previousDisplay === undefined) delete process.env.DISPLAY;
  else process.env.DISPLAY = previousDisplay;
  if (previousWayland === undefined) delete process.env.WAYLAND_DISPLAY;
  else process.env.WAYLAND_DISPLAY = previousWayland;
  forgetVaultSession();
  rmSync(root, { recursive: true, force: true });
});

function writeControl(name: string, content = ""): void {
  writeFileSync(join(dir, name), content);
}

function log(name: "calls.log" | "argv.log"): string {
  const path = join(dir, name);
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

async function waitForFile(path: string, timeoutMs = 4000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (existsSync(path)) return true;
    await Bun.sleep(25);
  }
  return false;
}

type RenderSetup = Awaited<ReturnType<typeof testRender>>;

async function frameUntil(
  setup: RenderSetup,
  predicate: (frame: string) => boolean,
  tries = 140,
): Promise<string> {
  let frame = "";
  for (let i = 0; i < tries; i += 1) {
    await setup.renderOnce();
    frame = setup.captureCharFrame();
    if (predicate(frame)) return frame;
    await Bun.sleep(35);
  }
  return frame;
}

async function waitForNotice(
  setup: RenderSetup,
  notices: string[],
  predicate: (notice: string) => boolean,
  tries = 140,
): Promise<void> {
  for (let i = 0; i < tries; i += 1) {
    await setup.renderOnce();
    if (notices.some(predicate)) return;
    await Bun.sleep(35);
  }
}

test("an inherited session is read-only for Mimir: no lock and no unlock", async () => {
  process.env.BW_SESSION = "external-session-key";
  expect(vaultSessionOrigin()).toBe("inherited");
  expect(hasVaultSession()).toBe(true);

  const items = await listVaultItems();
  expect(items[0]?.name).toBe("GitHub");
  expect(await lockVault()).toBe("inherited");
  expect(vaultSessionOrigin()).toBe("inherited");
  expect(hasVaultSession()).toBe(true);

  await expect(unlockVault("correct horse")).rejects.toBeInstanceOf(VaultInheritedError);

  const calls = log("calls.log");
  expect(calls).toMatch(/^list\|env=yes\|pw=$/m);
  expect(calls).not.toMatch(/^lock\|/m);
  expect(calls).not.toMatch(/^unlock\|/m);
  expect(log("argv.log")).not.toContain("external-session-key");
});

test("an owned session travels by environment, never argv, and can be locked", async () => {
  await unlockVault("correct horse");
  expect(vaultSessionOrigin()).toBe("owned");
  await listVaultItems();
  expect(await readVaultField("item-github", "password")).toBe("  hunter2  ");
  expect(await lockVault()).toBe("locked");
  expect(hasVaultSession()).toBe(false);

  const calls = log("calls.log");
  expect(calls).toMatch(/^unlock\|env=\|pw=yes$/m);
  expect(calls).toMatch(/^list\|env=yes\|pw=$/m);
  expect(calls).toMatch(/^get\|env=yes\|pw=$/m);
  expect(calls).toMatch(/^lock\|env=yes\|pw=$/m);

  const argv = log("argv.log");
  expect(argv).not.toContain("owned-session-key");
  expect(argv).not.toContain("correct horse");
  expect(argv).not.toContain("hunter2");
});

test("a transient list failure keeps the Mimir-owned session", async () => {
  await unlockVault("correct horse");
  writeControl("transient-list");
  let error: unknown;
  try {
    await listVaultItems();
  } catch (cause) {
    error = cause;
  }
  expect(error).toBeInstanceOf(Error);
  expect(error).not.toBeInstanceOf(VaultSessionError);
  expect(hasVaultSession()).toBe(true);
  expect(vaultSessionOrigin()).toBe("owned");
});

test("secret-bearing stdout never becomes an error message", async () => {
  await unlockVault("correct horse");
  writeControl("fail-get", "password");
  writeControl("secret-stdout");

  let message = "";
  try {
    await readVaultField("item-github", "password");
  } catch (cause) {
    message = cause instanceof Error ? cause.message : String(cause);
  }
  expect(message).toBe("Vault is locked.");
  expect(message).not.toContain("STDOUT-GET-SECRET");

  writeControl("fail-list");
  try {
    await listVaultItems();
  } catch (cause) {
    message = cause instanceof Error ? cause.message : String(cause);
  }
  expect(message).not.toContain("STDOUT-LIST-SECRET");
});

test("an invalid inherited session is explained and never falls back to unlock", async () => {
  process.env.BW_SESSION = "external-session-key";
  writeControl("fail-list");
  writeControl("secret-stdout");

  const notices: string[] = [];
  const setup = await testRender(
    <VaultPanel onClose={() => {}} onNotice={(message) => notices.push(message)} />,
    { width: 100, height: 34 },
  );
  try {
    const frame = await frameUntil(setup, (text) => text.includes("externally owned"));
    expect(frame).toContain("BW_SESSION is set in this shell.");
    expect(frame).not.toContain("Master password");
    expect(frame).not.toContain("STDOUT-LIST-SECRET");
    expect(log("calls.log")).not.toMatch(/^unlock\|/m);
    expect(log("calls.log")).not.toMatch(/^lock\|/m);
  } finally {
    await setup.dispose();
  }
});

test("Lock on an inherited session leaves the list and the shell key alone", async () => {
  process.env.BW_SESSION = "external-session-key";
  const notices: string[] = [];
  const setup = await testRender(
    <VaultPanel onClose={() => {}} onNotice={(message) => notices.push(message)} />,
    { width: 100, height: 34 },
  );
  try {
    await frameUntil(setup, (text) => text.includes("GitHub"));
    await setup.mockInput.pressKey("l");
    await waitForNotice(setup, notices, (notice) => notice.includes("BW_SESSION"));
    const frame = setup.captureCharFrame();
    expect(frame).toContain("GitHub");
    expect(frame).not.toContain("Master password");
    expect(vaultSessionOrigin()).toBe("inherited");
    expect(log("calls.log")).not.toMatch(/^lock\|/m);
  } finally {
    await setup.dispose();
  }
});

test("closing during unlock aborts it and commits no session", async () => {
  writeControl("slow-unlock");
  const notices: string[] = [];
  let closed = 0;
  const setup = await testRender(
    <VaultPanel onClose={() => (closed += 1)} onNotice={(message) => notices.push(message)} />,
    { width: 100, height: 34 },
  );
  try {
    await frameUntil(setup, (text) => text.includes("Master password"));
    await setup.mockInput.typeText("correct horse");
    await setup.mockInput.pressEnter();
    await frameUntil(setup, (text) => text.includes("Unlocking"));

    await setup.mockInput.pressEscape();
    for (let i = 0; i < 30 && closed === 0; i += 1) {
      await setup.renderOnce();
      await Bun.sleep(30);
    }
    expect(closed).toBe(1);
    expect(hasVaultSession()).toBe(false);

    // The fake would have taken this long to finish and leave a marker.
    await Bun.sleep(2300);
    expect(existsSync(join(dir, "unlock-finished"))).toBe(false);
    expect(hasVaultSession()).toBe(false);
    expect(notices).not.toContain("Vault unlocked");
  } finally {
    await setup.dispose();
  }
}, 20_000);

test("a stale list failure cannot clear a newer session", async () => {
  const notices: string[] = [];
  const setup = await testRender(
    <VaultPanel onClose={() => {}} onNotice={(message) => notices.push(message)} />,
    { width: 100, height: 34 },
  );
  try {
    await frameUntil(setup, (text) => text.includes("Master password"));
    await setup.mockInput.typeText("correct horse");
    await setup.mockInput.pressEnter();
    await frameUntil(setup, (text) => text.includes("GitHub"));

    writeControl("slow-list");
    await setup.mockInput.pressKey("r");
    expect(await waitForFile(join(dir, "list-started"))).toBe(true);

    await setup.mockInput.pressKey("l");
    await frameUntil(setup, (text) => text.includes("Master password"));
    await setup.mockInput.typeText("correct horse");
    await setup.mockInput.pressEnter();
    await frameUntil(setup, (text) => text.includes("GitHub"));

    await Bun.sleep(1900);
    expect(hasVaultSession()).toBe(true);
    const frame = setup.captureCharFrame();
    expect(frame).toContain("GitHub");
    expect(frame).not.toContain("Master password");
    expect(notices).not.toContain("Vault is locked.");
  } finally {
    await setup.dispose();
  }
}, 25_000);

test("expiry during password, username and TOTP retrieval returns to unlock", async () => {
  const notices: string[] = [];
  const setup = await testRender(
    <VaultPanel onClose={() => {}} onNotice={(message) => notices.push(message)} />,
    { width: 100, height: 34 },
  );
  try {
    await frameUntil(setup, (text) => text.includes("Master password"));
    await setup.mockInput.typeText("correct horse");
    await setup.mockInput.pressEnter();
    await frameUntil(setup, (text) => text.includes("GitHub"));

    const attempts: Array<{ field: string; press: () => void }> = [
      { field: "password", press: () => setup.mockInput.pressEnter() },
      { field: "username", press: () => setup.mockInput.pressKey("u") },
      { field: "totp", press: () => setup.mockInput.pressKey("t") },
    ];

    for (const attempt of attempts) {
      writeControl("fail-get", attempt.field);
      attempt.press();
      const frame = await frameUntil(setup, (text) => text.includes("Master password"));
      expect(frame).toContain("Vault is locked.");
      expect(frame).not.toContain("GitHub");
      expect(hasVaultSession()).toBe(false);
      expect(notices.some((notice) => notice.includes("Vault is locked."))).toBe(true);

      rmSync(join(dir, "fail-get"), { force: true });
      await setup.mockInput.typeText("correct horse");
      await setup.mockInput.pressEnter();
      await frameUntil(setup, (text) => text.includes("GitHub"));
    }
  } finally {
    await setup.dispose();
  }
}, 30_000);

test("the clipboard sink receives the exact secret and notices never contain it", async () => {
  await unlockVault("correct horse");
  const notices: string[] = [];
  const setup = await testRender(
    <VaultPanel onClose={() => {}} onNotice={(message) => notices.push(message)} />,
    { width: 100, height: 34 },
  );
  const copied: string[] = [];
  setup.renderer.copyToClipboardOSC52 = (text: string) => {
    copied.push(text);
    return true;
  };
  delete process.env.WAYLAND_DISPLAY;
  delete process.env.DISPLAY;

  try {
    await frameUntil(setup, (text) => text.includes("GitHub"));
    await setup.mockInput.pressEnter();
    for (let i = 0; i < 80 && copied.length === 0; i += 1) {
      await setup.renderOnce();
      await Bun.sleep(25);
    }
    expect(copied).toEqual(["  hunter2  "]);
    expect(notices.some((notice) => notice.includes("Copied password"))).toBe(true);
    expect(notices.join("\n")).not.toContain("hunter2");
  } finally {
    if (previousWayland === undefined) delete process.env.WAYLAND_DISPLAY;
    else process.env.WAYLAND_DISPLAY = previousWayland;
    if (previousDisplay === undefined) delete process.env.DISPLAY;
    else process.env.DISPLAY = previousDisplay;
    await setup.dispose();
  }
}, 20_000);

test("a secret in get stdout never reaches a notice", async () => {
  await unlockVault("correct horse");
  const notices: string[] = [];
  const setup = await testRender(
    <VaultPanel onClose={() => {}} onNotice={(message) => notices.push(message)} />,
    { width: 100, height: 34 },
  );
  try {
    await frameUntil(setup, (text) => text.includes("GitHub"));
    writeControl("fail-get", "password");
    writeControl("secret-stdout");
    await setup.mockInput.pressEnter();
    await waitForNotice(setup, notices, (notice) => notice.includes("Vault is locked"));
    expect(notices.join("\n")).not.toContain("STDOUT-GET-SECRET");
    expect(setup.captureCharFrame()).not.toContain("STDOUT-GET-SECRET");
  } finally {
    await setup.dispose();
  }
}, 20_000);

test("a rejected inherited session stays rejected and cannot be unlocked", async () => {
  process.env.BW_SESSION = "external-session-key";
  rejectInheritedSession();
  expect(vaultSessionOrigin()).toBe("inherited-invalid");
  expect(hasVaultSession()).toBe(false);
  await expect(listVaultItems()).rejects.toBeInstanceOf(VaultSessionError);
  await expect(unlockVault("correct horse")).rejects.toBeInstanceOf(VaultInheritedError);
  expect(log("calls.log")).not.toContain("unlock");
});
