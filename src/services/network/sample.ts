import { networkInterfaces } from "node:os";
import { readFileSync } from "node:fs";

/**
 * Linux exposes everything the Network tab needs without an external probe:
 * interface counters in /proc/net/dev, the IPv4 default route in
 * /proc/net/route, addresses from the OS, and link details in /sys/class/net.
 *
 * There is no active speed test here. "Throughput" is the change in byte
 * counters between two samples, which is the current traffic rate.
 */

export interface NetworkAddress {
  family: string;
  address: string;
  cidr: string | null;
}

export interface WirelessInfo {
  quality: number | null;
  signalDbm: number | null;
}

export interface NetworkAdapter {
  name: string;
  state: string;
  carrier: boolean | null;
  speedMbps: number | null;
  mtu: number | null;
  mac: string | null;
  addresses: NetworkAddress[];
  rxBytes: number;
  txBytes: number;
  rxPackets: number;
  txPackets: number;
  rxErrors: number;
  txErrors: number;
  rxDropped: number;
  txDropped: number;
  wireless: WirelessInfo | null;
}

export interface NetworkSample {
  interfaces: NetworkAdapter[];
  /** Interface named by the IPv4 default route, if there is one. */
  defaultInterface: string | null;
  gateway: string | null;
  dns: string[];
}

export interface Throughput {
  rxBytesPerSecond: number;
  txBytesPerSecond: number;
}

export interface AdapterCounters {
  rxBytes: number;
  txBytes: number;
  rxPackets: number;
  txPackets: number;
  rxErrors: number;
  txErrors: number;
  rxDropped: number;
  txDropped: number;
}

export interface DefaultRoute {
  interfaceName: string;
  gateway: string | null;
}

function readText(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

function readNumber(path: string): number | null {
  const raw = readText(path);
  if (raw === null) return null;
  const value = Number(raw.trim());
  return Number.isFinite(value) ? value : null;
}

function readString(path: string): string | null {
  return readText(path)?.trim() || null;
}

function isLoopbackDns(server: string): boolean {
  return server === "::1" || server.startsWith("127.");
}

/** /proc/net/dev: rx bytes, packets, errs, drop, ... then the same for tx. */
export function parseNetworkDev(raw: string): Record<string, AdapterCounters> {
  const counters: Record<string, AdapterCounters> = {};
  for (const line of raw.split("\n")) {
    const separator = line.indexOf(":");
    if (separator < 0) continue;
    const name = line.slice(0, separator).trim();
    if (!name) continue;
    const fields = line.slice(separator + 1).trim().split(/\s+/).map(Number);
    const value = (index: number) => (Number.isFinite(fields[index]) ? fields[index]! : 0);
    counters[name] = {
      rxBytes: value(0),
      rxPackets: value(1),
      rxErrors: value(2),
      rxDropped: value(3),
      txBytes: value(8),
      txPackets: value(9),
      txErrors: value(10),
      txDropped: value(11),
    };
  }
  return counters;
}

/** /proc/net/route stores IPv4 addresses as little-endian hex. */
export function ipv4FromHex(hex: string): string | null {
  if (!/^[0-9a-fA-F]{8}$/.test(hex)) return null;
  const value = Number.parseInt(hex, 16);
  return [value & 255, (value >>> 8) & 255, (value >>> 16) & 255, (value >>> 24) & 255].join(".");
}

export function parseDefaultRoute(raw: string): DefaultRoute | null {
  let best: { interfaceName: string; gateway: string | null; metric: number } | null = null;
  for (const line of raw.split("\n").slice(1)) {
    const fields = line.trim().split(/\s+/);
    if (fields.length < 8 || fields[1] !== "00000000") continue;
    const interfaceName = fields[0];
    if (!interfaceName) continue;
    const flags = Number.parseInt(fields[3] ?? "", 16);
    if (!Number.isFinite(flags) || (flags & 1) === 0) continue;
    const gateway = ipv4FromHex(fields[2] ?? "");
    const metric = Number(fields[6]) || 0;
    if (!best || metric < best.metric) {
      best = { interfaceName, gateway: gateway === "0.0.0.0" ? null : gateway, metric };
    }
  }
  return best ? { interfaceName: best.interfaceName, gateway: best.gateway } : null;
}

/** /proc/net/wireless: link quality and signal level, when the driver exports them. */
export function parseWireless(raw: string): Record<string, WirelessInfo> {
  const wireless: Record<string, WirelessInfo> = {};
  for (const line of raw.split("\n")) {
    const match = /^\s*(\S+):\s+(.+)$/.exec(line);
    if (!match) continue;
    const fields = match[2]!.trim().split(/\s+/);
    const quality = Number.parseFloat(fields[1] ?? "");
    const signal = Number.parseFloat(fields[2] ?? "");
    wireless[match[1]!] = {
      quality: Number.isFinite(quality) ? quality : null,
      signalDbm: Number.isFinite(signal) ? signal : null,
    };
  }
  return wireless;
}

export function parseDns(raw: string): string[] {
  const servers: string[] = [];
  for (const line of raw.split("\n")) {
    const match = /^\s*nameserver\s+(\S+)/.exec(line);
    if (match && !servers.includes(match[1]!)) servers.push(match[1]!);
  }
  return servers;
}

function addressesFor(name: string): NetworkAddress[] {
  try {
    const entries = networkInterfaces()[name] ?? [];
    return entries.map((entry) => ({
      family: entry.family,
      address: entry.address,
      cidr: entry.cidr ?? null,
    }));
  } catch {
    return [];
  }
}

export function sampleNetwork(): NetworkSample {
  const counters = parseNetworkDev(readText("/proc/net/dev") ?? "");
  const route = parseDefaultRoute(readText("/proc/net/route") ?? "");
  const wireless = parseWireless(readText("/proc/net/wireless") ?? "");
  let dns = parseDns(readText("/etc/resolv.conf") ?? "");
  // systemd-resolved exposes its upstream servers separately; prefer those
  // over the 127.0.0.53 stub so the tab shows where DNS actually goes.
  if (dns.length === 0 || dns.every(isLoopbackDns)) {
    const upstream = parseDns(readText("/run/systemd/resolve/resolv.conf") ?? "");
    if (upstream.length > 0) dns = upstream;
  }

  const interfaces: NetworkAdapter[] = Object.keys(counters)
    .filter((name) => name !== "lo")
    .map((name) => {
      const base = `/sys/class/net/${name}`;
      const carrierValue = readNumber(`${base}/carrier`);
      let state = readString(`${base}/operstate`) ?? "unknown";
      if (carrierValue === 0 && state === "unknown") state = "down";
      const speed = readNumber(`${base}/speed`);
      const mtu = readNumber(`${base}/mtu`);
      return {
        name,
        state,
        carrier: carrierValue === null ? null : carrierValue === 1,
        speedMbps: speed !== null && speed > 0 ? speed : null,
        mtu: mtu !== null && mtu > 0 ? mtu : null,
        mac: readString(`${base}/address`),
        addresses: addressesFor(name),
        ...counters[name]!,
        wireless: wireless[name] ?? null,
      };
    });

  interfaces.sort((left, right) => {
    if (left.name === route?.interfaceName) return -1;
    if (right.name === route?.interfaceName) return 1;
    if (left.state !== right.state) return left.state === "up" ? -1 : 1;
    return left.name.localeCompare(right.name);
  });

  return {
    interfaces,
    defaultInterface: route?.interfaceName ?? null,
    gateway: route?.gateway ?? null,
    dns,
  };
}

export function throughputBetween(
  previous: readonly NetworkAdapter[],
  current: readonly NetworkAdapter[],
  elapsedSeconds: number,
): Record<string, Throughput> {
  const rates: Record<string, Throughput> = {};
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0) return rates;
  const before = new Map(previous.map((adapter) => [adapter.name, adapter]));
  for (const adapter of current) {
    const old = before.get(adapter.name);
    if (!old) continue;
    rates[adapter.name] = {
      rxBytesPerSecond: Math.max(0, adapter.rxBytes - old.rxBytes) / elapsedSeconds,
      txBytesPerSecond: Math.max(0, adapter.txBytes - old.txBytes) / elapsedSeconds,
    };
  }
  return rates;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const exponent = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** exponent;
  return `${value >= 10 || exponent === 0 ? Math.round(value) : value.toFixed(1)} ${units[exponent]}`;
}

export function formatRate(bytesPerSecond: number): string {
  return `${formatBytes(bytesPerSecond)}/s · ${formatBitrate(bytesPerSecond * 8)}`;
}

export function formatBitrate(bitsPerSecond: number): string {
  if (!Number.isFinite(bitsPerSecond) || bitsPerSecond <= 0) return "0 bps";
  const units = ["bps", "Kbps", "Mbps", "Gbps", "Tbps"];
  const exponent = Math.min(units.length - 1, Math.floor(Math.log(bitsPerSecond) / Math.log(1000)));
  const value = bitsPerSecond / 1000 ** exponent;
  return `${value >= 10 || exponent === 0 ? Math.round(value) : value.toFixed(1)} ${units[exponent]}`;
}

export function formatLinkSpeed(mbps: number | null): string {
  if (mbps === null || !Number.isFinite(mbps) || mbps <= 0) return "unknown";
  if (mbps >= 1000) return `${(mbps / 1000).toFixed(mbps >= 10_000 ? 0 : 1)} Gbps`;
  return `${Math.round(mbps)} Mbps`;
}

export function primaryAddress(adapter: NetworkAdapter | null): string {
  if (!adapter) return "-";
  const ipv4 = adapter.addresses.find((address) => address.family === "IPv4" && !address.address.startsWith("169.254."));
  const ipv6 = adapter.addresses.find((address) => address.family === "IPv6" && !address.address.startsWith("fe80:"));
  const selected = ipv4 ?? ipv6 ?? adapter.addresses[0];
  if (!selected) return "-";
  return selected.cidr ?? selected.address;
}

export function totalTraffic(adapter: NetworkAdapter | null): string {
  if (!adapter) return "-";
  return `↓ ${formatBytes(adapter.rxBytes)}  ↑ ${formatBytes(adapter.txBytes)}`;
}
