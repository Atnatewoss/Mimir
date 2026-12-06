import { existsSync } from "node:fs";
import { nodeExtraCaCerts } from "../process/env";

/**
 * Bitwarden Vault, through the `bw` CLI.
 *
 * Mimir is not a password manager and stores nothing from the vault: the
 * session key lives in this module's memory, item searches keep only names,
 * usernames and metadata, and secrets are fetched one at a time, copied and
 * dropped. Nothing is written to disk, logged, or rendered - the master
 * password never reaches a renderable's buffer.
 *
 * Session ownership matters. A key returned by `bw unlock` here is owned by
 * Mimir and may be locked by it. A `BW_SESSION` inherited from the shell is
 * owned by the user: Mimir reads with it, but never runs `bw unlock` (which
 * rotates previous keys) or `bw lock` against it. If it stops working, the
 * panel points at the shell instead of quietly replacing it.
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

export type VaultSessionOrigin = "owned" | "inherited" | "inherited-invalid" | "none";

export type LockOutcome = "locked" | "inherited" | "none" | "unavailable" | "failed";

/** A read failed because the session is locked, expired or rejected. */
export class VaultSessionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VaultSessionError";
  }
}

/** Mimir will not unlock while the shell owns a session. */
export class VaultInheritedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VaultInheritedError";
  }
}

/** The panel closed or aborted an in-flight unlock. */
export class VaultCancelledError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VaultCancelledError";
  }
}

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

/** Set only by {@link unlockVault}; never persisted. */
let ownedSession: string | null = null;
/** The inherited key was rejected by the CLI; do not retry it or save a copy. */
let inheritedRejected = false;

export function bwBinary(): string | null {
  const configured = process.env.MIMIR_BW?.trim();
  if (configured) return existsSync(configured) ? configured : null;
  return Bun.which("bw");
}

function inheritedKey(): string | null {
  return process.env.BW_SESSION?.trim() || null;
}

export function inheritedSessionPresent(): boolean {
  return inheritedKey() !== null;
}

/**
 * The key for read commands, if one is usable. An inherited key is returned
 * only while it has not been rejected; it is never copied into module state.
 */
export function vaultSession(): string | null {
  if (ownedSession) return ownedSession;
  const inherited = inheritedKey();
  return inherited && !inheritedRejected ? inherited : null;
}

export function hasVaultSession(): boolean {
  const origin = vaultSessionOrigin();
  return origin === "owned" || origin === "inherited";
}

export function vaultSessionOrigin(): VaultSessionOrigin {
  if (ownedSession) return "owned";
  if (inheritedSessionPresent()) return inheritedRejected ? "inherited-invalid" : "inherited";
  return "none";
}

/** Forget Mimir-owned knowledge, including a rejection from an earlier run. */
export function forgetVaultSession(): void {
  ownedSession = null;
  inheritedRejected = false;
}

/** An inherited key failed a read; keep it out of the read path without a copy. */
export function rejectInheritedSession(): void {
  inheritedRejected = true;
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

async function run(
  args: string[],
  env: Record<string, string> = {},
  signal?: AbortSignal,
): Promise<CommandResult> {
  const binary = bwBinary();
  if (!binary) throw new Error("Bitwarden CLI (bw) is not installed");
  try {
    const proc = Bun.spawn([binary, ...args], {
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env, ...nodeExtraCaCerts(), ...env },
      signal,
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
 * The CLI's last stderr line is the useful one. Stdout is deliberately excluded
 * from every error: `bw list` stdout contains the vault itself, and a failed
 * command must never move a secret into a notice.
 */
function failureDetail(result: CommandResult, fallback: string): string {
  const line = result.stderr
    .split("\n")
    .map((value) => value.trim())
    .filter(Boolean)
    .at(-1);
  return line ? line.slice(0, 240) : fallback;
}

const AUTH_FAILURE =
  /not logged in|vault is locked|invalid session|session (?:key|has expired|expired)|unauthori[sz]ed|not authenticated/i;

function failureFor(result: CommandResult, fallback: string): Error {
  const message = failureDetail(result, fallback);
  return AUTH_FAILURE.test(result.stderr)
    ? new VaultSessionError(message)
    : new Error(message);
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
 *
 * An inherited `BW_SESSION` makes this throw instead of rotating the user's
 * session. Closing the panel aborts the child and no key is committed.
 */
export async function unlockVault(password: string, options: { signal?: AbortSignal } = {}): Promise<void> {
  if (inheritedSessionPresent()) {
    throw new VaultInheritedError(
      "BW_SESSION is set in this shell; Mimir will not run bw unlock and rotate it",
    );
  }
  if (!password) throw new Error("Enter the master password");
  const result = await run(
    ["unlock", "--raw", "--nointeraction", "--passwordenv", "MIMIR_BW_PASSWORD"],
    { MIMIR_BW_PASSWORD: password },
    options.signal,
  );
  if (options.signal?.aborted) throw new VaultCancelledError("Unlock cancelled");
  if (!result.ok) throw new Error(failureDetail(result, "Could not unlock the vault"));
  const key = result.stdout.trim();
  if (!key) throw new Error("bw returned no session key");
  if (options.signal?.aborted) throw new VaultCancelledError("Unlock cancelled");
  ownedSession = key;
  inheritedRejected = false;
}

/**
 * Lock only a session Mimir created. An inherited key is left untouched and is
 * reported instead; Mimir never runs `bw lock` against the shell's session.
 * The local key is dropped first so the UI locks even if the CLI is slow.
 */
export async function lockVault(): Promise<LockOutcome> {
  const key = ownedSession;
  if (!key) return inheritedSessionPresent() ? "inherited" : "none";
  ownedSession = null;
  if (!bwBinary()) return "unavailable";
  try {
    const result = await run(["lock", "--nointeraction"], { BW_SESSION: key });
    return result.ok ? "locked" : "failed";
  } catch {
    return "failed";
  }
}

function requireSession(): string {
  const key = vaultSession();
  if (!key) throw new VaultSessionError("The vault is locked");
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
  if (!result.ok) throw failureFor(result, "Could not read the vault");
  return parseVaultItems(result.stdout);
}

/** One secret, copied and forgotten. A single trailing newline is not a secret. */
export async function readVaultField(id: string, field: VaultField): Promise<string> {
  const key = requireSession();
  const result = await run(["get", field, id, "--raw", "--nointeraction"], { BW_SESSION: key });
  if (!result.ok) throw failureFor(result, `Could not read the ${field}`);
  const value = result.stdout.replace(/\r?\n$/, "");
  if (!value) throw new Error(`This item has no ${field}`);
  return value;
}
