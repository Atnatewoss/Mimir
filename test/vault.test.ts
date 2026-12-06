import { afterAll, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  forgetVaultSession,
  hasVaultSession,
  hostOf,
  listVaultItems,
  lockVault,
  parseVaultItems,
  parseVaultStatus,
  readVaultField,
  readVaultStatus,
  unlockVault,
} from "../src/services/vault/vault";

const ITEMS = JSON.stringify([
  {
    id: "item-github",
    name: "GitHub",
    type: 1,
    favorite: true,
    login: {
      username: "me@example.com",
      password: "hunter2",
      totp: "otpauth://totp/github?secret=ABC",
      uris: [{ uri: "https://www.github.com/login" }],
    },
  },
  { id: "item-bank", name: "Bank", type: 2, notes: "not loaded" },
  { id: "item-passport", name: "Passport", type: 4 },
  { name: "No id", type: 1 },
]);

const SCRIPT = `#!/bin/sh
case "$1" in
  status)
    printf '%s' '{"status":"locked","userEmail":"me@example.com","serverUrl":"https://vault.bitwarden.com","lastSync":"2026-12-01T10:00:00.000Z"}'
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

const directory = mkdtempSync(join(tmpdir(), "mimir-vault-"));
const binary = join(directory, "bw");
writeFileSync(binary, SCRIPT);
chmodSync(binary, 0o755);

const previous = process.env.MIMIR_BW;
process.env.MIMIR_BW = binary;

afterAll(() => {
  if (previous === undefined) delete process.env.MIMIR_BW;
  else process.env.MIMIR_BW = previous;
  forgetVaultSession();
});

beforeEach(() => {
  forgetVaultSession();
});

test("parseVaultStatus reads the account and rejects unknown output", () => {
  const status = parseVaultStatus(
    '{"status":"locked","userEmail":"me@example.com","serverUrl":"https://vault.bitwarden.com","lastSync":"2026-12-01T10:00:00.000Z"}',
  );
  expect(status?.state).toBe("locked");
  expect(status?.email).toBe("me@example.com");
  expect(status?.lastSync).toBe(Date.parse("2026-12-01T10:00:00.000Z"));
  expect(parseVaultStatus('{"status":"unauthenticated","serverUrl":null}')?.state).toBe("unauthenticated");
  expect(parseVaultStatus("not json")).toBeNull();
  expect(parseVaultStatus('{"status":"something-new"}')).toBeNull();
});

test("parseVaultItems keeps summaries and drops secrets", () => {
  const items = parseVaultItems(ITEMS);
  expect(items.map((item) => item.name)).toEqual(["GitHub", "Bank", "Passport"]);

  const github = items[0]!;
  expect(github).toEqual({
    id: "item-github",
    name: "GitHub",
    username: "me@example.com",
    kind: "login",
    host: "github.com",
    hasPassword: true,
    hasTotp: true,
    favorite: true,
  });
  expect(JSON.stringify(github)).not.toContain("hunter2");
  expect(JSON.stringify(github)).not.toContain("otpauth");

  expect(items[1]).toMatchObject({ kind: "note", hasPassword: false, hasTotp: false, host: "" });
  expect(items[2]?.kind).toBe("identity");
});

test("hostOf reduces URIs and bare hostnames", () => {
  expect(hostOf("https://www.github.com/login")).toBe("github.com");
  expect(hostOf("github.com")).toBe("github.com");
  expect(hostOf("")).toBe("");
});

test("a session unlocks, reads one field at a time and locks", async () => {
  expect((await readVaultStatus()).email).toBe("me@example.com");

  await expect(unlockVault("wrong")).rejects.toThrow("Username or password is incorrect");
  expect(hasVaultSession()).toBe(false);

  await unlockVault("correct horse");
  expect(hasVaultSession()).toBe(true);

  const items = await listVaultItems();
  expect(items).toHaveLength(3);

  expect(await readVaultField("item-github", "password")).toBe("hunter2");
  expect(await readVaultField("item-github", "totp")).toBe("123456");

  await lockVault();
  expect(hasVaultSession()).toBe(false);
  await expect(listVaultItems()).rejects.toThrow("The vault is locked");
});
