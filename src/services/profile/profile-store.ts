import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { configPath } from "../config/store";

/**
 * Accounts are metadata only. Passwords, OAuth tokens and API values are never
 * read or written here; the user's existing keychain, CLI or browser owns them.
 */

export const ACCOUNT_CATEGORIES = ["email", "social", "developer", "ai", "other"] as const;
export type AccountCategory = (typeof ACCOUNT_CATEGORIES)[number];

export const ACCOUNT_SCOPES = ["local", "remote"] as const;
export type AccountScope = (typeof ACCOUNT_SCOPES)[number];

export type AccountSource = "manual" | "git" | "github" | "thunderbird";

export interface ProfileAccount {
  id: string;
  name: string;
  provider: string;
  handle: string;
  category: AccountCategory;
  scope: AccountScope;
  url: string;
  note: string;
  favorite: boolean;
  source: AccountSource;
}

export interface ProfileSettings {
  detectGit: boolean;
  detectGithub: boolean;
  detectThunderbird: boolean;
  detectOllama: boolean;
  detectProviders: boolean;
  defaultScope: AccountScope;
}

export interface ProfileState {
  accounts: ProfileAccount[];
  settings: ProfileSettings;
}

export const DEFAULT_PROFILE_SETTINGS: ProfileSettings = {
  detectGit: true,
  detectGithub: true,
  detectThunderbird: true,
  detectOllama: true,
  detectProviders: true,
  defaultScope: "local",
};

export function profileStorePath(): string {
  return join(dirname(configPath()), "profiles.json");
}

function text(value: unknown, fallback = "", limit = 500): string {
  return typeof value === "string" ? value.slice(0, limit) : fallback;
}

function category(value: unknown): AccountCategory {
  return ACCOUNT_CATEGORIES.includes(value as AccountCategory) ? (value as AccountCategory) : "other";
}

function scope(value: unknown): AccountScope {
  return ACCOUNT_SCOPES.includes(value as AccountScope) ? (value as AccountScope) : "local";
}

function source(value: unknown): AccountSource {
  return value === "git" || value === "github" || value === "thunderbird" ? value : "manual";
}

function normalizeAccount(raw: unknown): ProfileAccount | null {
  if (typeof raw !== "object" || raw === null) return null;
  const entry = raw as Record<string, unknown>;
  const name = text(entry.name).trim();
  if (!name) return null;
  return {
    id: text(entry.id, randomUUID(), 80) || randomUUID(),
    name,
    provider: text(entry.provider, "Other", 80),
    handle: text(entry.handle, "", 200),
    category: category(entry.category),
    scope: scope(entry.scope),
    url: text(entry.url, "", 500),
    note: text(entry.note, "", 500),
    favorite: entry.favorite === true,
    source: source(entry.source),
  };
}

export function defaultProfileState(): ProfileState {
  return { accounts: [], settings: { ...DEFAULT_PROFILE_SETTINGS } };
}

export function loadProfileState(path = profileStorePath()): ProfileState {
  try {
    if (!existsSync(path)) return defaultProfileState();
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (typeof parsed !== "object" || parsed === null) return defaultProfileState();
    const root = parsed as Record<string, unknown>;
    const accounts = Array.isArray(root.accounts)
      ? root.accounts.map(normalizeAccount).filter((entry): entry is ProfileAccount => entry !== null)
      : [];
    const rawSettings = typeof root.settings === "object" && root.settings !== null ? (root.settings as Record<string, unknown>) : {};
    return {
      accounts,
      settings: {
        detectGit: rawSettings.detectGit !== false,
        detectGithub: rawSettings.detectGithub !== false,
        detectThunderbird: rawSettings.detectThunderbird !== false,
        detectOllama: rawSettings.detectOllama !== false,
        detectProviders: rawSettings.detectProviders !== false,
        defaultScope: scope(rawSettings.defaultScope),
      },
    };
  } catch {
    return defaultProfileState();
  }
}

export function saveProfileState(state: ProfileState, path = profileStorePath()): void {
  mkdirSync(dirname(path), { recursive: true });
  const accounts = state.accounts.filter((account) => account.source === "manual");
  const temporary = `${path}.tmp`;
  writeFileSync(
    temporary,
    `${JSON.stringify({ version: 1, accounts, settings: state.settings }, null, 2)}\n`,
    { encoding: "utf8", mode: 0o600 },
  );
  renameSync(temporary, path);
}

export interface NewProfileAccount {
  name: string;
  provider: string;
  handle: string;
  category: AccountCategory;
  scope: AccountScope;
  url: string;
  note: string;
  favorite: boolean;
}

export function createProfileAccount(input: NewProfileAccount): ProfileAccount {
  return { ...input, id: randomUUID(), source: "manual" };
}

export function isDetected(account: ProfileAccount): boolean {
  return account.source !== "manual";
}

export function accountSearchText(account: ProfileAccount): string {
  return [account.name, account.provider, account.handle, account.note, account.category, account.scope]
    .join(" ")
    .toLowerCase();
}
