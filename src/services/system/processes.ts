import { readdirSync, readFileSync } from "node:fs";

/**
 * A small read-only process table built from /proc.
 *
 * `top`-style percentages need two samples: a process's CPU share is the change
 * in its own ticks over the change in all CPU ticks between samples. Mimir
 * samples only while the section is visible, so nothing polls in the
 * background.
 */

export interface ProcessInfo {
  pid: number;
  user: string;
  name: string;
  command: string;
  state: string;
  threads: number;
  memoryBytes: number;
  /** Ticks of CPU time, for rate calculations. */
  cpuTicks: number;
  /** Percent of one core's time since the previous sample. */
  cpuPercent: number;
}

export interface ProcessSnapshot {
  processes: ProcessInfo[];
  /** Total CPU ticks read with this sample. */
  totalTicks: number;
  threads: number;
  at: number;
}

const MAX_PROCESSES = 600;

function read(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

export function totalCpuTicks(): number {
  const stat = read("/proc/stat");
  if (!stat) return 0;
  const line = stat.split("\n").find((entry) => entry.startsWith("cpu "));
  if (!line) return 0;
  return line
    .trim()
    .split(/\s+/)
    .slice(1)
    .reduce((sum, value) => sum + (Number(value) || 0), 0);
}

const userCache = new Map<number, string>();

function userForUid(uid: number): string {
  const cached = userCache.get(uid);
  if (cached) return cached;
  const passwd = read("/etc/passwd") ?? "";
  for (const line of passwd.split("\n")) {
    const fields = line.split(":");
    if (fields.length > 2 && Number(fields[2]) === uid) {
      userCache.set(uid, fields[0]!);
      return fields[0]!;
    }
  }
  userCache.set(uid, String(uid));
  return String(uid);
}

interface ParsedStat {
  state: string;
  cpuTicks: number;
  threads: number;
  memoryBytes: number;
  startTicks: number;
}

/** Field 2 (`comm`) can contain spaces and parentheses, so split after it. */
function parseStat(raw: string): ParsedStat | null {
  const close = raw.lastIndexOf(")");
  const open = raw.indexOf("(");
  if (open < 0 || close < 0) return null;
  const fields = raw.slice(close + 2).trim().split(/\s+/);
  // After comm: 0 state, 1 ppid, ... 11 utime, 12 stime, 17 priority, 18 nice,
  // 19 threads, 21 starttime, ... 21 rss.
  const utime = Number(fields[11]) || 0;
  const stime = Number(fields[12]) || 0;
  const rssPages = Number(fields[21]) || 0;
  return {
    state: fields[0] ?? "?",
    cpuTicks: utime + stime,
    threads: Number(fields[17]) || 1,
    memoryBytes: rssPages * 4096,
    startTicks: Number(fields[19]) || 0,
  };
}

const PAGE_CACHE_TTL_MS = 60_000;
let pidsCache: { at: number; pids: number[] } | null = null;

function pids(): number[] {
  if (pidsCache && Date.now() - pidsCache.at < PAGE_CACHE_TTL_MS) return pidsCache.pids;
  let list: number[] = [];
  try {
    list = readdirSync("/proc")
      .filter((name) => /^\d+$/.test(name))
      .slice(0, MAX_PROCESSES)
      .map(Number);
  } catch {
    list = [];
  }
  pidsCache = { at: Date.now(), pids: list };
  return list;
}

export function listProcesses(): Omit<ProcessInfo, "cpuPercent">[] {
  const found: Omit<ProcessInfo, "cpuPercent">[] = [];
  for (const pid of pids()) {
    const stat = read(`/proc/${pid}/stat`);
    if (!stat) continue;
    const parsed = parseStat(stat);
    if (!parsed) continue;
    const open = stat.indexOf("(");
    const close = stat.lastIndexOf(")");
    const name = open >= 0 && close > open ? stat.slice(open + 1, close) : "?";
    const status = read(`/proc/${pid}/status`) ?? "";
    const uidMatch = /^Uid:\s+(\d+)/m.exec(status);
    const command = (read(`/proc/${pid}/cmdline`) ?? "").replace(/\0/g, " ").trim() || name;
    found.push({
      pid,
      user: userForUid(uidMatch ? Number(uidMatch[1]) : 0),
      name,
      command,
      state: parsed.state,
      threads: parsed.threads,
      memoryBytes: parsed.memoryBytes,
      cpuTicks: parsed.cpuTicks,
    });
  }
  return found;
}

/** Build a table with CPU shares relative to the previous snapshot. */
export function sampleProcesses(previous: ProcessSnapshot | null): ProcessSnapshot {
  const totalTicks = totalCpuTicks();
  const raw = listProcesses();
  const elapsedTicks = previous ? Math.max(0, totalTicks - previous.totalTicks) : 0;
  const before = new Map(previous?.processes.map((entry) => [entry.pid, entry]) ?? []);

  const processes: ProcessInfo[] = raw.map((entry) => {
    const earlier = before.get(entry.pid);
    let cpuPercent = 0;
    if (earlier && elapsedTicks > 0) {
      const used = Math.max(0, entry.cpuTicks - earlier.cpuTicks);
      cpuPercent = Math.round((used / elapsedTicks) * 1000) / 10;
    }
    return { ...entry, cpuPercent };
  });

  return {
    processes,
    totalTicks,
    threads: processes.reduce((sum, entry) => sum + entry.threads, 0),
    at: Date.now(),
  };
}

export type ProcessSort = "cpu" | "memory" | "name" | "pid";

export function sortProcesses(processes: ProcessInfo[], sort: ProcessSort): ProcessInfo[] {
  const list = [...processes];
  switch (sort) {
    case "cpu":
      return list.sort((a, b) => b.cpuPercent - a.cpuPercent || b.memoryBytes - a.memoryBytes);
    case "memory":
      return list.sort((a, b) => b.memoryBytes - a.memoryBytes);
    case "pid":
      return list.sort((a, b) => a.pid - b.pid);
    case "name":
      return list.sort((a, b) => a.name.localeCompare(b.name));
  }
}

/** Human label for a process state letter from /proc/<pid>/stat. */
export function stateLabel(state: string): string {
  switch (state) {
    case "R":
      return "running";
    case "S":
      return "sleep";
    case "D":
      return "disk";
    case "T":
      return "stopped";
    case "Z":
      return "zombie";
    case "I":
      return "idle";
    default:
      return state.toLowerCase();
  }
}
