import { existsSync } from "node:fs";

/**
 * Bitwarden Vault, through the `bw` CLI.
 *
 * Mimir is not a password manager and stores nothing from the vault: the
 * session key lives in this module's memory, item searches keep only names,
 * usernames and metadata, and secrets are fetched one at a time, copied and
 * dropped. Nothing is written to disk, logged, or rendered — the master
 * password never reaches a renderable's buffer.
 */

export type VaultState = "unavailable" | "unauthenticated" | "locked" | "unlocked" | "error";

export interface VaultStatus {
  state: VaultState;
  email: string;
  serverUrl: string;
  lastSync: number | null;
  error: string | null;
}

export type VaultKind = "login" | "note" | "card" | "identity" | "item";

export type VaultField = "password" | "username" | "totp";

export interface VaultItem {
  id: string;
  name: string;
  username: string;
  kind: VaultKind;
  /** First URI reduced to its host, for the list's right-hand column. */
  host: string;
  hasPassword: boolean;
  hasTotp: boolean;
  favorite: boolean;
}

const KINDS: Record<number, VaultKind> = { 1: "login", 2: "note", 3: "card", 4: "identity" };

/** Set by unlocking in this process; never persisted. */
let session: string | null = null;
/** An inherited `BW_SESSION` this process has invalidated or been rejected by. */
let ignoredEnvironmentSession: string | null = null;

export function bwBinary(): string | null {
  const configured = process.env.MIMIR_BW?.trim();
  if (configured) return existsSync(configured) ? configured : null;
  return Bun.which("bw");
}

/**
 * The in-memory key, or one the user already exported. Honouring `BW_SESSION`
 * means a Mimir started from an unlocked shell needs no second unlock (and does
 * not rotate the other session's key).
 */
export function vaultSession(): string | null {
  if (session) return session;
  const inherited = process.env.BW_SESSION?.trim() || null;
  return inherited && inherited !== ignoredEnvironmentSession ? inherited : null;
}

export function hasVaultSession(): boolean {
  return vaultSession() !== null;
}

export function forgetVaultSession(): void {
  session = null;
  const inherited = process.env.BW_SESSION?.trim() || null;
  if (inherited) ignoredEnvironmentSession = inherited;
}

interface CommandResult {
  ok: boolean;
  stdout: string;
  stderr: string;
}

type Unknown = Record<string, unknown>;

function record(value: unknown): Unknown {
  return typeof value === "object" && value !== null ? (value as Unknown) : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

async function run(args: string[], env: Record<string, string> = {}): Promise<CommandResult> {
  const binary = bwBinary();
  if (!binary) throw new Error("Bitwarden CLI (bw) is not installed");
  try {
    const proc = Bun.spawn([binary, ...args], {
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env, ...env },
    });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    return { ok: exitCode === 0, stdout, stderr };
  } catch (cause) {
    return { ok: false, stdout: "", stderr: cause instanceof Error ? cause.message : String(cause) };
  }
}

/**
 * The CLI's last line is the useful one; earlier lines are progress noise.
 * Commands that handle secrets keep stdout out of error text, so a partially
 * written secret can never end up in a notice.
 */
function failureDetail(result: CommandResult, fallback: string, includeStdout = true): string {
  const lines = includeStdout
    ? [...result.stderr.split("\n"), ...result.stdout.split("\n")]
    : result.stderr.split("\n");
  const line = lines.map((value) => value.trim()).filter(Boolean).at(-1);
  return line ? line.slice(0, 240) : fallback;
}

export function parseVaultStatus(raw: string): VaultStatus | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const status = record(parsed);
  const state = text(status.status);
  if (state !== "unauthenticated" && state !== "locked" && state !== "unlocked") return null;
  const lastSync = Date.parse(text(status.lastSync));
  return {
    state,
    email: text(status.userEmail),
    serverUrl: text(status.serverUrl),
    lastSync: Number.isFinite(lastSync) && lastSync > 0 ? lastSync : null,
    error: null,
  };
}

/** Read `bw status`; a missing CLI is a state, not an exception. */
export async function readVaultStatus(): Promise<VaultStatus> {
  if (!bwBinary()) {
    return { state: "unavailable", email: "", serverUrl: "", lastSync: null, error: null };
  }
  const result = await run(["status"]);
  if (!result.ok) {
    return {
      state: "error",
      email: "",
      serverUrl: "",
      lastSync: null,
      error: failureDetail(result, "Could not read the vault status"),
    };
  }
  const status = parseVaultStatus(result.stdout);
  if (!status) {
    return {
      state: "error",
      email: "",
      serverUrl: "",
      lastSync: null,
      error: "Unexpected output from bw status",
    };
  }
  return status;
}

/**
 * Unlock and keep the session key in memory. The password travels in the
 * child's environment (`--passwordenv`), not in argv, so it does not show up in
 * another process's command line.
 */
export async function unlockVault(password: string): Promise<void> {
  if (!password) throw new Error("Enter the master password");
  const result = await run(
    ["unlock", "--raw", "--nointeraction", "--passwordenv", "MIMIR_BW_PASSWORD"],
    { MIMIR_BW_PASSWORD: password },
  );
  if (!result.ok) throw new Error(failureDetail(result, "Could not unlock the vault", false));
  const key = result.stdout.trim();
  if (!key) throw new Error("bw returned no session key");
  session = key;
  // Unlocking rotates the session; an inherited BW_SESSION is now stale.
  const inherited = process.env.BW_SESSION?.trim() || null;
  if (inherited) ignoredEnvironmentSession = inherited;
}

/** Drop the key first: the UI must lock even if the CLI is slow or fails. */
export async function lockVault(): Promise<void> {
  const key = vaultSession();
  session = null;
  if (!key || !bwBinary()) return;
  try {
    await run(["lock", "--nointeraction"], { BW_SESSION: key });
  } catch {
    // The local session is gone either way.
  }
}

function requireSession(): string {
  const key = vaultSession();
  if (!key) throw new Error("The vault is locked");
  return key;
}

export function hostOf(uri: string): string {
  const trimmed = uri.trim();
  if (!trimmed) return "";
  try {
    return new URL(trimmed).hostname.replace(/^www\./i, "");
  } catch {
    return trimmed.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").split(/[/?#]/)[0]?.replace(/^www\./i, "") ?? "";
  }
}

/**
 * Keep summaries only. Passwords, TOTP seeds and notes in `bw list` output are
 * dropped here rather than travelling into React state.
 */
export function parseVaultItems(raw: string): VaultItem[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .map((entry): VaultItem | null => {
      const item = record(entry);
      const id = text(item.id);
      const name = text(item.name);
      if (!id || !name) return null;
      const login = record(item.login);
      const uris = Array.isArray(login.uris) ? login.uris : [];
      const firstUri = uris.map((uri) => text(record(uri).uri)).find(Boolean) ?? "";
      const kind = KINDS[Number(item.type)] ?? "item";
      return {
        id,
        name,
        username: text(login.username),
        kind,
        host: hostOf(firstUri),
        hasPassword: kind === "login",
        hasTotp: text(login.totp).length > 0,
        favorite: item.favorite === true,
      };
    })
    .filter((item): item is VaultItem => item !== null);
}

export async function listVaultItems(query = ""): Promise<VaultItem[]> {
  const key = requireSession();
  const args = ["list", "items", "--nointeraction"];
  const needle = query.trim();
  if (needle) args.push("--search", needle);
  const result = await run(args, { BW_SESSION: key });
  if (!result.ok) throw new Error(failureDetail(result, "Could not read the vault"));
  return parseVaultItems(result.stdout);
}

/** One secret, copied and forgotten. A single trailing newline is not a secret. */
export async function readVaultField(id: string, field: VaultField): Promise<string> {
  const key = requireSession();
  const result = await run(["get", field, id, "--raw", "--nointeraction"], { BW_SESSION: key });
  if (!result.ok) throw new Error(failureDetail(result, `Could not read the ${field}`, false));
  const value = result.stdout.replace(/\r?\n$/, "");
  if (!value) throw new Error(`This item has no ${field}`);
  return value;
}
