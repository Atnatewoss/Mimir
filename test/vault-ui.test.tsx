import { afterAll, expect, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VaultPanel } from "../src/modules/vault/VaultPanel";

const ITEMS = JSON.stringify([
  {
    id: "item-github",
    name: "GitHub",
    type: 1,
    login: {
      username: "me@example.com",
      password: "hunter2",
      totp: "otpauth://totp/github?secret=ABC",
      uris: [{ uri: "https://github.com/login" }],
    },
  },
  { id: "item-gitlab", name: "GitLab", type: 1, login: { username: "me", password: "hunter3" } },
  { id: "item-bank", name: "Bank", type: 2 },
]);

const SCRIPT = `#!/bin/sh
case "$1" in
  status)
    printf '%s' '{"status":"locked","userEmail":"me@example.com","serverUrl":null,"lastSync":null}'
    ;;
  unlock)
    if [ "$MIMIR_BW_PASSWORD" = "correct horse" ]; then
      printf 'session-key\\n'
    else
      printf 'Username or password is incorrect.\\n' >&2
      exit 1
    fi
    ;;
  list)
    printf '%s' '${ITEMS}'
    ;;
  get)
    case "$2" in
      password) printf 'hunter2\\n' ;;
      username) printf 'me@example.com\\n' ;;
      totp) printf '123456\\n' ;;
      *) exit 1 ;;
    esac
    ;;
  lock)
    exit 0
    ;;
esac
`;

const directory = mkdtempSync(join(tmpdir(), "mimir-vault-ui-"));
const binary = join(directory, "bw");
writeFileSync(binary, SCRIPT);
chmodSync(binary, 0o755);

const LOGGED_OUT = `#!/bin/sh
case "$1" in
  status) printf '%s' '{"status":"unauthenticated","serverUrl":null,"lastSync":null}' ;;
esac
`;
const loggedOut = join(directory, "bw-logged-out");
writeFileSync(loggedOut, LOGGED_OUT);
chmodSync(loggedOut, 0o755);

const previous = process.env.MIMIR_BW;
process.env.MIMIR_BW = binary;

afterAll(() => {
  if (previous === undefined) delete process.env.MIMIR_BW;
  else process.env.MIMIR_BW = previous;
});

test("vault panel unlocks, filters, copies by notice, locks and closes", async () => {
  const notices: string[] = [];
  let closed = 0;
  const setup = await testRender(
    <VaultPanel onClose={() => (closed += 1)} onNotice={(message) => notices.push(message)} />,
    { width: 100, height: 34 },
  );
  const { mockInput, captureCharFrame, renderOnce } = setup;

  const waitFor = async (predicate: (frame: string) => boolean, tries = 120): Promise<string> => {
    let frame = "";
    for (let i = 0; i < tries; i += 1) {
      await renderOnce();
      frame = captureCharFrame();
      if (predicate(frame)) return frame;
      await Bun.sleep(40);
    }
    return frame;
  };

  try {
    let frame = await waitFor((text) => text.includes("Master password"));
    expect(frame).toContain("me@example.com");

    await mockInput.pasteBracketedText("correct horse");
    await mockInput.pressEnter();
    frame = await waitFor((text) => text.includes("GitHub"));
    expect(frame).toContain("GitLab");
    expect(frame).toContain("3 of 3");

    await mockInput.pressKey("/");
    await waitFor((text) => text.includes("type to filter"));
    await mockInput.typeText("bank");
    frame = await waitFor((text) => text.includes("1 of 3"));
    expect(frame).toContain("Bank");
    expect(frame).not.toContain("GitHub");

    await mockInput.pressEnter();
    frame = await waitFor(() => notices.some((notice) => notice.includes("Bank")));
    expect(frame).toContain("Bank");

    await mockInput.pressEscape();
    frame = await waitFor((text) => text.includes("filter: bank"));
    expect(frame).toContain("Bank");

    await mockInput.pressKey("l");
    frame = await waitFor((text) => text.includes("Master password"));
    expect(notices).toContain("Vault locked");

    await mockInput.pressEscape();
    for (let i = 0; i < 20 && closed === 0; i += 1) {
      await renderOnce();
      await Bun.sleep(30);
    }
    expect(closed).toBe(1);
  } finally {
    await setup.dispose();
  }
}, 30_000);

test("vault panel points at bw login when the account is logged out", async () => {
  process.env.MIMIR_BW = loggedOut;
  const setup = await testRender(
    <VaultPanel onClose={() => {}} onNotice={() => {}} />,
    { width: 100, height: 30 },
  );
  try {
    let frame = "";
    for (let i = 0; i < 80; i += 1) {
      await setup.renderOnce();
      frame = setup.captureCharFrame();
      if (frame.includes("Not logged in")) break;
      await Bun.sleep(40);
    }
    expect(frame).toContain("Not logged in");
    expect(frame).toContain("bw login");
  } finally {
    await setup.dispose();
  }
}, 20_000);

test("vault panel reports a missing bw instead of pretending to unlock", async () => {
  process.env.MIMIR_BW = join(directory, "does-not-exist");
  const setup = await testRender(
    <VaultPanel onClose={() => {}} onNotice={() => {}} />,
    { width: 100, height: 30 },
  );
  try {
    let frame = "";
    for (let i = 0; i < 80; i += 1) {
      await setup.renderOnce();
      frame = setup.captureCharFrame();
      if (frame.includes("not installed")) break;
      await Bun.sleep(40);
    }
    expect(frame).toContain("not installed");
  } finally {
    await setup.dispose();
  }
}, 20_000);
