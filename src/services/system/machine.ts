import { readFileSync, statfsSync } from "node:fs";
import { arch, cpus, hostname, release, userInfo } from "node:os";

/**
 * Device, OS and session details for the System section. Everything comes from
 * the local machine; nothing is uploaded. Missing files degrade to "unknown"
 * rather than failing the whole view.
 */

export interface MachineInfo {
  hostname: string;
  user: string;
  os: string;
  kernel: string;
  arch: string;
  deviceVendor: string;
  deviceModel: string;
  board: string;
  cpuModel: string;
  cpuCount: number;
  desktop: string;
  session: string;
  shell: string;
  filesystems: Array<{ mount: string; used: number; total: number }>;
}

function read(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

function osName(): string {
  const raw = read("/etc/os-release") ?? "";
  const values = new Map<string, string>();
  for (const line of raw.split("\n")) {
    const match = /^([A-Z_]+)="?([^"]*)"?$/.exec(line);
    if (match) values.set(match[1]!, match[2]!);
  }
  return values.get("PRETTY_NAME") ?? values.get("NAME") ?? "Linux";
}

function firstLine(path: string): string {
  return (read(path) ?? "").trim().split("\n")[0] ?? "";
}

function cpuModel(): string {
  const raw = read("/proc/cpuinfo") ?? "";
  for (const line of raw.split("\n")) {
    if (line.startsWith("model name")) return line.split(":").slice(1).join(":").trim();
    if (line.startsWith("Model")) return line.split(":").slice(1).join(":").trim();
  }
  return cpus()[0]?.model?.trim() || "unknown CPU";
}

function mounts(): Array<{ mount: string; used: number; total: number }> {
  const raw = read("/proc/mounts") ?? "";
  const seen = new Set<string>();
  const list: Array<{ mount: string; used: number; total: number }> = [];
  for (const line of raw.split("\n")) {
    const [device, mount] = line.split(" ");
    if (!device || !mount || !mount.startsWith("/")) continue;
    if (!device.startsWith("/dev/")) continue;
    if (seen.has(mount)) continue;
    seen.add(mount);
    try {
      const stats = statfsSync(mount);
      const total = stats.blocks * stats.bsize;
      const free = stats.bavail * stats.bsize;
      if (total > 0) list.push({ mount, used: Math.max(0, total - free), total });
    } catch {
      // A stale mount is not an error worth showing.
    }
  }
  return list.slice(0, 6);
}

export function machineInfo(): MachineInfo {
  const desktop = process.env.XDG_CURRENT_DESKTOP?.trim() || process.env.DESKTOP_SESSION?.trim() || "unknown";
  const session = process.env.XDG_SESSION_TYPE?.trim() || (process.env.WAYLAND_DISPLAY ? "wayland" : "unknown");
  return {
    hostname: hostname(),
    user: (() => {
      try {
        return userInfo().username;
      } catch {
        return process.env.USER ?? "unknown";
      }
    })(),
    os: osName(),
    kernel: release(),
    arch: arch(),
    deviceVendor: firstLine("/sys/devices/virtual/dmi/id/sys_vendor") || "unknown",
    deviceModel: firstLine("/sys/devices/virtual/dmi/id/product_name") || "unknown",
    board: firstLine("/sys/devices/virtual/dmi/id/board_name") || "unknown",
    cpuModel: cpuModel(),
    cpuCount: cpus().length || 1,
    desktop,
    session,
    shell: process.env.SHELL?.split("/").pop() ?? "sh",
    filesystems: mounts(),
  };
}
