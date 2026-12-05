import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ProfileAccount, ProfileSettings } from "./profile-store";

/**
 * Detection is intentionally conservative and local:
 * - git global identity
 * - accounts reported by the authenticated GitHub CLI
 * - email identities in Thunderbird prefs
 * - Ollama models
 * - whether known AI provider environment variables are set (names only)
 *
 * No token, password or key value is returned or persisted.
 */

export interface AiModel {
  id: string;
  name: string;
  provider: string;
  scope: "local" | "remote";
  detail: string;
}

export interface AiProvider {
  id: string;
  name: string;
  configured: boolean;
  envVars: readonly string[];
  url: string;
}

export interface AiInventory {
  models: AiModel[];
  providers: AiProvider[];
  ollamaAvailable: boolean;
}

export const AI_PROVIDERS: readonly Omit<AiProvider, "configured">[] = [
  { id: "openai", name: "OpenAI", envVars: ["OPENAI_API_KEY"], url: "https://platform.openai.com" },
  { id: "anthropic", name: "Anthropic", envVars: ["ANTHROPIC_API_KEY"], url: "https://console.anthropic.com" },
  { id: "google", name: "Google Gemini", envVars: ["GEMINI_API_KEY", "GOOGLE_API_KEY"], url: "https://aistudio.google.com" },
  { id: "groq", name: "Groq", envVars: ["GROQ_API_KEY"], url: "https://console.groq.com" },
  { id: "openrouter", name: "OpenRouter", envVars: ["OPENROUTER_API_KEY"], url: "https://openrouter.ai" },
  { id: "mistral", name: "Mistral", envVars: ["MISTRAL_API_KEY"], url: "https://console.mistral.ai" },
  { id: "deepseek", name: "DeepSeek", envVars: ["DEEPSEEK_API_KEY"], url: "https://platform.deepseek.com" },
];

function runCommand(command: string, args: string[]): string | null {
  try {
    const result = Bun.spawnSync([command, ...args], {
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });
    if (result.exitCode !== 0) return null;
    return new TextDecoder().decode(result.stdout);
  } catch {
    return null;
  }
}

function detected(
  id: string,
  name: string,
  provider: string,
  handle: string,
  category: ProfileAccount["category"],
  scope: ProfileAccount["scope"],
  url: string,
  note: string,
  source: ProfileAccount["source"],
): ProfileAccount {
  return { id, name, provider, handle, category, scope, url, note, favorite: false, source };
}

export function parseGhAuthStatus(raw: string): ProfileAccount[] {
  const accounts: ProfileAccount[] = [];
  const seen = new Set<string>();
  for (const line of raw.split("\n")) {
    const match = /Logged in to\s+(\S+)\s+account\s+(\S+)/.exec(line);
    if (!match) continue;
    const host = match[1]!;
    const username = match[2]!;
    const key = `${host}:${username}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const provider = host === "github.com" ? "GitHub" : host;
    accounts.push(
      detected(
        `detected:github:${key}`,
        `@${username}`,
        provider,
        username,
        "developer",
        "remote",
        `https://${host}/${username}`,
        "github CLI session",
        "github",
      ),
    );
  }
  return accounts;
}

export function parseThunderbirdPrefs(raw: string): ProfileAccount[] {
  const emails = new Map<string, string>();
  const names = new Map<string, string>();
  for (const line of raw.split("\n")) {
    const emailMatch = /user_pref\("mail\.identity\.(id\d+)\.useremail",\s*"([^"]+)"\)/.exec(line);
    if (emailMatch) {
      emails.set(emailMatch[1]!, emailMatch[2]!);
      continue;
    }
    const nameMatch = /user_pref\("mail\.identity\.(id\d+)\.fullName",\s*"([^"]+)"\)/.exec(line);
    if (nameMatch) names.set(nameMatch[1]!, nameMatch[2]!);
  }
  return Array.from(emails.entries())
    .map(([id, email]) => ({ email, name: names.get(id) ?? "" }))
    .filter((identity) => identity.email.includes("@"))
    .map((identity) =>
      detected(
        `detected:thunderbird:${identity.email}`,
        identity.name || identity.email,
        "Thunderbird",
        identity.email,
        "email",
        "remote",
        "",
        "Thunderbird profile",
        "thunderbird",
      ),
    );
}

export function parseOllamaList(raw: string): AiModel[] {
  const models: AiModel[] = [];
  for (const line of raw.split("\n")) {
    const fields = line.trim().split(/\s+/);
    if (fields.length < 4 || fields[0] === "NAME") continue;
    const name = fields[0]!;
    const size = fields[2] && fields[3] ? `${fields[2]} ${fields[3]}` : "";
    models.push({
      id: `ollama:${name}`,
      name,
      provider: "Ollama",
      scope: "local",
      detail: size,
    });
  }
  return models;
}

function detectGit(): ProfileAccount[] {
  const email = runCommand("git", ["config", "--global", "--get", "user.email"])?.trim();
  if (!email) return [];
  const name = runCommand("git", ["config", "--global", "--get", "user.name"])?.trim() || email;
  return [
    detected(
      `detected:git:${email}`,
      name,
      "Git",
      email,
      "developer",
      "local",
      "",
      "Global git identity",
      "git",
    ),
  ];
}

function detectGithub(): ProfileAccount[] {
  const output = runCommand("gh", ["auth", "status"]);
  return output ? parseGhAuthStatus(output) : [];
}

function thunderbirdRoots(home: string): string[] {
  return [join(home, ".thunderbird"), join(home, "snap", "thunderbird", "common", ".thunderbird")];
}

function detectThunderbird(home = homedir()): ProfileAccount[] {
  const accounts: ProfileAccount[] = [];
  for (const root of thunderbirdRoots(home)) {
    if (!existsSync(root)) continue;
    let entries: string[] = [];
    try {
      entries = readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name);
    } catch {
      continue;
    }
    for (const entry of entries) {
      try {
        const raw = readFileSync(join(root, entry, "prefs.js"), "utf8");
        accounts.push(...parseThunderbirdPrefs(raw));
      } catch {
        // Profiles without prefs.js are not usable.
      }
    }
  }
  return accounts;
}

export function detectAccounts(settings: ProfileSettings, home = homedir()): ProfileAccount[] {
  const accounts: ProfileAccount[] = [];
  if (settings.detectGit) accounts.push(...detectGit());
  if (settings.detectGithub) accounts.push(...detectGithub());
  if (settings.detectThunderbird) accounts.push(...detectThunderbird(home));
  return accounts;
}

export function sampleAiInventory(settings: ProfileSettings): AiInventory {
  const ollamaAvailable = settings.detectOllama && Bun.which("ollama") !== null;
  const models = settings.detectOllama ? parseOllamaList(runCommand("ollama", ["list"]) ?? "") : [];
  const providers = settings.detectProviders
    ? AI_PROVIDERS.map((provider) => ({
        ...provider,
        configured: provider.envVars.some((name) => Object.prototype.hasOwnProperty.call(process.env, name)),
      }))
    : [];
  return { models, providers, ollamaAvailable };
}
