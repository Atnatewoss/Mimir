import { readdirSync, readFileSync, statfsSync } from "node:fs";
import { hostname, release } from "node:os";

/**
 * One pass over Linux's own interfaces. No polling lives here: the view decides
 * when to sample, and only while it is visible.
 */

export interface CpuTimes {
  /** idle + iowait, in USER_HZ ticks. */
  idle: number;
  /** Everything else. */
  busy: number;
}

export interface SystemSample {
  hostname: string;
  kernel: string;
  uptimeSeconds: number;
  load: [number, number, number];
  cpuPercent: number | null;
  cpuCount: number;
  processes: number;
  memoryUsed: number;
  memoryTotal: number;
  swapUsed: number;
  swapTotal: number;
  diskUsed: number;
  diskTotal: number;
  battery: { percent: number; status: string } | null;
  temperatureC: number | null;
}

function readText(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

export function readCpuTimes(): CpuTimes | null {
  const stat = readText("/proc/stat");
  if (!stat) return null;
  const line = stat.split("\n").find((entry) => entry.startsWith("cpu "));
  if (!line) return null;
  const fields = line.trim().split(/\s+/).slice(1).map(Number);
  const idle = (fields[3] ?? 0) + (fields[4] ?? 0);
  const total = fields.reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0);
  return { idle, busy: Math.max(0, total - idle) };
}

export function cpuPercentBetween(previous: CpuTimes, current: CpuTimes): number {
  const idle = current.idle - previous.idle;
  const busy = current.busy - previous.busy;
  const total = idle + busy;
  if (total <= 0) return 0;
  return Math.round((busy / total) * 100);
}

function memory(): { used: number; total: number; swapUsed: number; swapTotal: number } {
  const raw = readText("/proc/meminfo") ?? "";
  const values = new Map<string, number>();
  for (const line of raw.split("\n")) {
    const match = /^(\w+):\s+(\d+) kB/.exec(line);
    if (match) values.set(match[1]!, Number(match[2]) * 1024);
  }
  const total = values.get("MemTotal") ?? 0;
  const available = values.get("MemAvailable") ?? values.get("MemFree") ?? 0;
  const swapTotal = values.get("SwapTotal") ?? 0;
  const swapFree = values.get("SwapFree") ?? 0;
  return { used: Math.max(0, total - available), total, swapUsed: Math.max(0, swapTotal - swapFree), swapTotal };
}

function disk(): { used: number; total: number } {
  try {
    const stats = statfsSync("/");
    const total = stats.blocks * stats.bsize;
    const free = stats.bavail * stats.bsize;
    return { used: Math.max(0, total - free), total };
  } catch {
    return { used: 0, total: 0 };
  }
}

function processCount(): number {
  try {
    return readdirSync("/proc").filter((name) => /^\d+$/.test(name)).length;
  } catch {
    return 0;
  }
}

function battery(): { percent: number; status: string } | null {
  try {
    const entries = readdirSync("/sys/class/power_supply").filter((name) => name.startsWith("BAT"));
    for (const entry of entries) {
      const capacity = readText(`/sys/class/power_supply/${entry}/capacity`);
      if (capacity) {
        return {
          percent: Number(capacity.trim()),
          status: (readText(`/sys/class/power_supply/${entry}/status`) ?? "").trim() || "unknown",
        };
      }
    }
  } catch {
    // Desktops have no battery; that is not an error.
  }
  return null;
}

function temperature(): number | null {
  try {
    const zones = readdirSync("/sys/class/thermal").filter((name) => name.startsWith("thermal_zone"));
    for (const zone of zones) {
      const raw = readText(`/sys/class/thermal/${zone}/temp`);
      const value = raw ? Number(raw.trim()) : Number.NaN;
      if (Number.isFinite(value) && value > 0) return Math.round(value / 100) / 10;
    }
  } catch {
    // No thermal zones exposed.
  }
  return null;
}

export function sampleSystem(cpuPercent: number | null): SystemSample {
  const uptime = Number((readText("/proc/uptime") ?? "0").split(" ")[0]);
  const load = (readText("/proc/loadavg") ?? "0 0 0").split(" ").slice(0, 3).map(Number);
  const mem = memory();
  const space = disk();
  return {
    hostname: hostname(),
    kernel: release(),
    uptimeSeconds: Number.isFinite(uptime) ? uptime : 0,
    load: [load[0] ?? 0, load[1] ?? 0, load[2] ?? 0],
    cpuPercent,
    cpuCount: (readText("/proc/cpuinfo") ?? "").split("\n").filter((line) => line.startsWith("processor")).length || 1,
    processes: processCount(),
    memoryUsed: mem.used,
    memoryTotal: mem.total,
    swapUsed: mem.swapUsed,
    swapTotal: mem.swapTotal,
    diskUsed: space.used,
    diskTotal: space.total,
    battery: battery(),
    temperatureC: temperature(),
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "K", "M", "G", "T"];
  const exponent = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** exponent;
  return `${value >= 10 || exponent === 0 ? Math.round(value) : value.toFixed(1)} ${units[exponent]}`;
}

export function formatUptime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}
