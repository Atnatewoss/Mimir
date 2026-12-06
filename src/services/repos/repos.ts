import { existsSync, readdirSync, statSync, type Dirent } from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";

/**
 * Read-only git and GitHub inspection. Authentication stays in the gh CLI;
 * Mimir never reads a token. Local scans look one level below the configured
 * parent, which is the usual "all my checkouts" layout and keeps large home
 * directories from being walked recursively.
 */

export interface LocalCommit {
  hash: string;
  subject: string;
  author: string;
  at: number;
}

export interface LocalRepo {
  id: string;
  name: string;
  path: string;
  branch: string;
  dirty: boolean;
  ahead: number;
  behind: number;
  lastCommit: LocalCommit | null;
  originUrl: string;
  remoteUrl: string;
  ownerRepo: string;
  /** Epoch milliseconds used for recent-first sorting. */
  activity: number;
}

export interface RemoteRepo {
  id: string;
  name: string;
  nameWithOwner: string;
  description: string;
  isFork: boolean;
  isPrivate: boolean;
  url: string;
  stars: number;
  language: string;
  pushedAt: string;
  /** Epoch milliseconds used for recent-first sorting. */
  activity: number;
}

export interface PullRequest {
  number: number;
  title: string;
  state: string;
  isDraft: boolean;
  url: string;
  author: string;
  updatedAt: string;
  activity: number;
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

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value.trim() : fallback;
}

function count(value: unknown, fallback = 0): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function isoTime(value: unknown): number {
  const parsed = Date.parse(text(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

async function run(command: string, args: string[], cwd?: string): Promise<CommandResult> {
  try {
    const process = Bun.spawn([command, ...args], {
      cwd,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(process.stdout).text(),
      new Response(process.stderr).text(),
      process.exited,
    ]);
    return { ok: exitCode === 0, stdout, stderr };
  } catch (cause) {
    return { ok: false, stdout: "", stderr: cause instanceof Error ? cause.message : String(cause) };
  }
}

function commandError(result: CommandResult, fallback: string): string {
  const detail = result.stderr.trim().split("\n").filter(Boolean).at(-1);
  return detail ? detail.slice(0, 300) : fallback;
}

export function expandHome(path: string): string {
  const trimmed = path.trim();
  if (trimmed === "~") return homedir();
  if (trimmed.startsWith("~/")) return join(homedir(), trimmed.slice(2));
  return resolve(trimmed);
}

/** Normalize an SSH or HTTPS git URL into a GitHub owner/repo pair. */
export function parseGithubRemote(raw: string): { ownerRepo: string; url: string } | null {
  const match = /github\.com[/:]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(raw.trim());
  if (!match) return null;
  const owner = match[1]!;
  const repo = match[2]!;
  return { ownerRepo: `${owner}/${repo}`, url: `https://github.com/${owner}/${repo}` };
}

function parseStatus(raw: string): { branch: string; ahead: number; behind: number; dirty: boolean } {
  const lines = raw.split(/\r?\n/).filter((line) => line.length > 0);
  const header = lines[0]?.startsWith("##") ? lines[0] : "";
  let branch = "—";
  if (header.startsWith("## No commits yet on ")) {
    branch = header.slice("## No commits yet on ".length).trim() || branch;
  } else if (header) {
    branch = header.slice(2).split("...")[0]?.trim() || branch;
  }
  return {
    branch,
    ahead: Number(/ahead (\d+)/.exec(header)?.[1] ?? 0),
    behind: Number(/behind (\d+)/.exec(header)?.[1] ?? 0),
    dirty: lines.slice(1).some((line) => line.trim().length > 0),
  };
}

export async function scanRepo(path: string): Promise<LocalRepo> {
  const [log, status, origin] = await Promise.all([
    run("git", ["log", "-1", "--format=%ct%x00%h%x00%s%x00%an"], path),
    run("git", ["status", "--porcelain=v1", "--branch"], path),
    run("git", ["config", "--get", "remote.origin.url"], path),
  ]);

  const fields = log.ok ? log.stdout.trim().split("\u0000") : [];
  const at = Number(fields[0]);
  const lastCommit =
    Number.isFinite(at) && at > 0
      ? { at: at * 1000, hash: fields[1] ?? "", subject: fields[2] ?? "", author: fields[3] ?? "" }
      : null;
  const parsed = parseStatus(status.ok ? status.stdout : "");
  const originUrl = origin.ok ? origin.stdout.trim() : "";
  const github = parseGithubRemote(originUrl);

  let modified = Date.now();
  try {
    modified = statSync(path).mtimeMs;
  } catch {
    // A repo removed during the scan is harmless; the next refresh drops it.
  }

  return {
    id: `local:${path}`,
    name: basename(path),
    path,
    ...parsed,
    lastCommit,
    originUrl,
    remoteUrl: github?.url ?? "",
    ownerRepo: github?.ownerRepo ?? "",
    activity: lastCommit?.at ?? modified,
  };
}

export async function scanLocalRepos(root: string, limit = 80): Promise<LocalRepo[]> {
  const base = expandHome(root);
  if (!base) return [];
  if (Bun.which("git") === null) throw new Error("git is not installed");

  let entries: Dirent[] = [];
  try {
    entries = readdirSync(base, { withFileTypes: true });
  } catch {
    throw new Error(`Cannot read ${base}`);
  }

  const paths: string[] = [];
  if (existsSync(join(base, ".git"))) paths.push(base);
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const path = join(base, entry.name);
    if (existsSync(join(path, ".git"))) paths.push(path);
  }

  const unique = [...new Set(paths)].slice(0, limit);
  const repos = await Promise.all(unique.map(scanRepo));
  return repos.sort((left, right) => right.activity - left.activity);
}

export function normalizeOwner(value: string): string {
  const trimmed = value
    .trim()
    .replace(/^@/, "")
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/^git@github\.com:/i, "")
    .replace(/\/+$/, "");
  return trimmed.split("/")[0] ?? "";
}

export function parseRemoteRepos(raw: string): RemoteRepo[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .map((entry): RemoteRepo | null => {
      const repo = record(entry);
      const nameWithOwner = text(repo.nameWithOwner);
      if (!nameWithOwner.includes("/")) return null;
      const name = nameWithOwner.split("/")[1];
      const language = record(repo.primaryLanguage);
      const pushedAt = text(repo.pushedAt);
      return {
        id: `remote:${nameWithOwner}`,
        name: name ?? nameWithOwner,
        nameWithOwner,
        description: text(repo.description),
        isFork: repo.isFork === true,
        isPrivate: repo.isPrivate === true,
        url: text(repo.url, `https://github.com/${nameWithOwner}`),
        stars: count(repo.stargazerCount),
        language: text(language.name),
        pushedAt,
        activity: isoTime(pushedAt),
      };
    })
    .filter((repo): repo is RemoteRepo => repo !== null)
    .sort((left, right) => right.activity - left.activity);
}

export async function fetchRemoteRepos(ownerInput: string, limit = 50): Promise<RemoteRepo[]> {
  if (Bun.which("gh") === null) throw new Error("GitHub CLI (gh) is not installed");
  const owner = normalizeOwner(ownerInput);
  const args = ["repo", "list"];
  if (owner) args.push(owner);
  args.push(
    "--limit",
    String(Math.max(1, Math.min(100, limit))),
    "--json",
    "nameWithOwner,description,isFork,isPrivate,url,pushedAt,updatedAt,stargazerCount,primaryLanguage",
  );
  const result = await run("gh", args);
  if (!result.ok) throw new Error(commandError(result, "Could not list GitHub repositories"));
  return parseRemoteRepos(result.stdout);
}

export function parsePullRequests(raw: string): PullRequest[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .map((entry): PullRequest | null => {
      const pr = record(entry);
      const number = count(pr.number);
      const url = text(pr.url);
      if (!number || !url) return null;
      const author = record(pr.author);
      const updatedAt = text(pr.updatedAt);
      return {
        number,
        title: text(pr.title, `#${number}`),
        state: text(pr.state, "OPEN"),
        isDraft: pr.isDraft === true,
        url,
        author: text(author.login, "unknown"),
        updatedAt,
        activity: isoTime(updatedAt),
      };
    })
    .filter((pr): pr is PullRequest => pr !== null)
    .sort((left, right) => right.activity - left.activity);
}

export async function fetchPullRequests(ownerRepo: string, limit = 12): Promise<PullRequest[]> {
  if (Bun.which("gh") === null) throw new Error("GitHub CLI (gh) is not installed");
  const result = await run("gh", [
    "pr",
    "list",
    "--repo",
    ownerRepo,
    "--state",
    "all",
    "--limit",
    String(Math.max(1, Math.min(50, limit))),
    "--json",
    "number,title,state,isDraft,url,updatedAt,author",
  ]);
  if (!result.ok) throw new Error(commandError(result, "Could not list pull requests"));
  return parsePullRequests(result.stdout);
}

/** A compact read-only view of status plus staged/unstaged diffs. */
export async function fetchLocalDiff(path: string): Promise<string> {
  const [status, unstaged, staged, patch] = await Promise.all([
    run("git", ["status", "--short"], path),
    run("git", ["diff", "--stat", "--no-color"], path),
    run("git", ["diff", "--cached", "--stat", "--no-color"], path),
    run("git", ["diff", "--no-color", "--unified=2"], path),
  ]);
  const sections: string[] = [];
  if (status.ok && status.stdout.trim()) sections.push(`STATUS\n${status.stdout.trim()}`);
  if (unstaged.ok && unstaged.stdout.trim()) sections.push(`UNSTAGED\n${unstaged.stdout.trim()}`);
  if (staged.ok && staged.stdout.trim()) sections.push(`STAGED\n${staged.stdout.trim()}`);
  if (patch.ok && patch.stdout.trim()) sections.push(`PATCH\n${patch.stdout.trim()}`);
  return sections.length > 0 ? sections.join("\n\n").slice(0, 14_000) : "No staged or unstaged changes.";
}

export function forkUrl(url: string): string {
  return `${url.replace(/\/$/, "")}/fork`;
}

export function cloneUrl(url: string): string {
  return `${url.replace(/\/$/, "")}.git`;
}
