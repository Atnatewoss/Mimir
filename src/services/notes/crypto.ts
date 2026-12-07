import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";

/**
 * Password protection for the personal notes space.
 *
 * The password itself is never stored. A lock file keeps a random salt and a
 * hash of the key derived from it, so a wrong password is rejected without a
 * secret on disk, and the same key decrypts the notes. Text is written with
 * AES-256-GCM: the bytes on disk are useless until the space is unlocked, and
 * the auth tag catches a truncated or edited file instead of showing garbage.
 */

const HEADER = "mimir-notes-v1";
const LOCK_FILE = ".mimir-lock.json";
const SALT_BYTES = 16;
const KEY_BYTES = 32;
const IV_BYTES = 12;
// About 50 ms on a laptop: slow enough to matter for guessing, fast enough to
// unlock without a visible pause.
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 } as const;

/** Text formats that are encrypted inside a password-protected space. */
const TEXT_EXTENSIONS = new Set([".md", ".markdown", ".mdx", ".txt", ".text", ".log", ".org", ".rst", ".adoc"]);

export interface LockFile {
  version: 1;
  /** Base64 salt for scrypt. */
  salt: string;
  /** SHA-256 of the derived key, hex. */
  verifier: string;
  createdAt: number;
}

export function lockFilePath(directory: string): string {
  return join(directory, LOCK_FILE);
}

export function deriveKey(password: string, salt: Buffer): Buffer {
  return scryptSync(password, salt, KEY_BYTES, SCRYPT);
}

function verifierForKey(key: Buffer): string {
  return createHash("sha256").update(key).digest("hex");
}

export function readLock(directory: string): LockFile | null {
  const path = lockFilePath(directory);
  if (!existsSync(path)) return null;
  try {
    const value = JSON.parse(readFileSync(path, "utf8")) as Partial<LockFile>;
    if (value.version !== 1) return null;
    if (typeof value.salt !== "string" || typeof value.verifier !== "string") return null;
    return {
      version: 1,
      salt: value.salt,
      verifier: value.verifier,
      createdAt: typeof value.createdAt === "number" ? value.createdAt : 0,
    };
  } catch {
    return null;
  }
}

export function hasPassword(directory: string): boolean {
  return readLock(directory) !== null;
}

/** Set the password for a space that has none, and return the key it derives. */
export function setPassword(directory: string, password: string): { ok: boolean; key?: Buffer; error?: string } {
  if (password.length === 0) return { ok: false, error: "the password is empty" };
  if (hasPassword(directory)) return { ok: false, error: "this space already has a password" };
  const salt = randomBytes(SALT_BYTES);
  const key = deriveKey(password, salt);
  const lock: LockFile = {
    version: 1,
    salt: salt.toString("base64"),
    verifier: verifierForKey(key),
    createdAt: Date.now(),
  };
  try {
    writeFileSync(lockFilePath(directory), `${JSON.stringify(lock, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  return { ok: true, key };
}

/** Derive the key for a password, or null when it does not match the lock file. */
export function unlock(directory: string, password: string): Buffer | null {
  const lock = readLock(directory);
  if (!lock) return null;
  let key: Buffer;
  try {
    key = deriveKey(password, Buffer.from(lock.salt, "base64"));
  } catch {
    return null;
  }
  const candidate = Buffer.from(verifierForKey(key), "hex");
  const expected = Buffer.from(lock.verifier, "hex");
  if (candidate.length !== expected.length) return null;
  return timingSafeEqual(candidate, expected) ? key : null;
}

export function isEncrypted(text: string): boolean {
  return text.startsWith(`${HEADER}\n`);
}

export function encryptText(key: Buffer, text: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return [
    HEADER,
    iv.toString("base64"),
    cipher.getAuthTag().toString("base64"),
    body.toString("base64"),
  ].join("\n");
}

export function decryptText(key: Buffer, envelope: string): string | null {
  if (!isEncrypted(envelope)) return null;
  const lines = envelope.split("\n");
  const iv = lines[1];
  const tag = lines[2];
  const body = lines[3];
  if (!iv || !tag || body === undefined) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(body, "base64")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/**
 * Encrypt the text files already sitting in a space. Setting a password on a
 * folder of plain Markdown should not leave the old notes readable, so the
 * switch encrypts in place. Non-text files keep their bytes: a PDF or a photo
 * cannot be read in Mimir anyway, and rewriting them would corrupt them.
 */
export function encryptDirectory(directory: string, key: Buffer): { encrypted: number; failed: number } {
  let encrypted = 0;
  let failed = 0;
  let entries: string[] = [];
  try {
    entries = readdirSync(directory);
  } catch {
    return { encrypted, failed };
  }
  for (const name of entries) {
    if (!TEXT_EXTENSIONS.has(extname(name).toLowerCase())) continue;
    const path = join(directory, name);
    try {
      const text = readFileSync(path, "utf8");
      if (isEncrypted(text)) continue;
      writeFileSync(path, encryptText(key, text), "utf8");
      encrypted += 1;
    } catch {
      failed += 1;
    }
  }
  return { encrypted, failed };
}
