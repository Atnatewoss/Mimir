import { useModuleKeyboard } from "../../app/modules/hooks";
import { useEffect, useRef, useState } from "react";
import type { ModuleProps } from "../../app/modules/types";
import { theme } from "../../app/theme";
import {
  formatLinkSpeed,
  formatRate,
  primaryAddress,
  sampleNetwork,
  throughputBetween,
  totalTraffic,
  type NetworkAdapter,
  type NetworkSample,
  type Throughput,
} from "../../services/network/sample";

/**
 * Native module: Linux network interfaces and live throughput. Sampling only
 * runs while this tab is visible, and no packets are sent for a speed test.
 */
export function NetworkView({ active, onHelp }: ModuleProps) {
  const [sample, setSample] = useState<NetworkSample | null>(null);
  const [rates, setRates] = useState<Record<string, Throughput>>({});
  const previous = useRef<{ interfaces: NetworkAdapter[]; at: number } | null>(null);

  useEffect(() => {
    if (!active) {
      previous.current = null;
      setRates({});
      return;
    }

    let cancelled = false;
    const tick = () => {
      const next = sampleNetwork();
      const now = Date.now();
      const before = previous.current;
      const measured = before ? throughputBetween(before.interfaces, next.interfaces, (now - before.at) / 1000) : {};
      previous.current = { interfaces: next.interfaces, at: now };
      if (cancelled) return;
      setRates(measured);
      setSample(next);
    };

    tick();
    const timer = setInterval(tick, 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [active]);

  useModuleKeyboard(active, (key) => {
    if (!active || key.eventType === "release") return;
    if (key.name.toLowerCase() === "?") {
      key.stopPropagation();
      onHelp();
    }
  });

  if (!sample) {
    return (
      <box flexGrow={1} alignItems="center" justifyContent="center">
        <text fg={theme.muted}>Reading network state…</text>
      </box>
    );
  }

  const activeAdapter =
    sample.interfaces.find((adapter) => adapter.name === sample.defaultInterface) ?? sample.interfaces[0] ?? null;
  const activeRate = activeAdapter ? rates[activeAdapter.name] : undefined;
  const others = activeAdapter ? sample.interfaces.filter((adapter) => adapter.name !== activeAdapter.name) : [];

  return (
    <box flexGrow={1} flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1}>
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.fgStrong}>Network</text>
        <box width={2} />
        <text fg={theme.dim}>
          {activeAdapter ? `${activeAdapter.name} · ${activeAdapter.state}` : "no external interface"}
          {sample.gateway ? ` · gateway ${sample.gateway}` : ""}
        </text>
        <box flexGrow={1} />
        <text fg={theme.dim}>? keys</text>
      </box>

      <box height={1} />

      {activeAdapter ? (
        <>
          <RateRow label="Download" rate={activeRate?.rxBytesPerSecond} />
          <RateRow label="Upload" rate={activeRate?.txBytesPerSecond} />

          <box height={1} />

          <Row label="Default" value={sample.defaultInterface ?? "none"} />
          <Row label="Address" value={primaryAddress(activeAdapter)} />
          <Row label="Gateway" value={sample.gateway ?? "none"} />
          <Row label="DNS" value={sample.dns.slice(0, 3).join(" · ") || "none"} />
          <Row label="Link" value={formatLinkSpeed(activeAdapter.speedMbps)} />
          {activeAdapter.wireless ? <Row label="Signal" value={formatSignal(activeAdapter)} /> : null}
          <Row label="Traffic" value={totalTraffic(activeAdapter)} />
          <Row
            label="Errors"
            value={`${activeAdapter.rxErrors} rx · ${activeAdapter.txErrors} tx · ${activeAdapter.rxDropped}/${activeAdapter.txDropped} dropped`}
          />
        </>
      ) : (
        <text fg={theme.muted}>No external network interface found. Loopback is not shown.</text>
      )}

      {others.length > 0 ? (
        <>
          <box height={1} />
          <text fg={theme.fgStrong}>Interfaces</text>
          {others.slice(0, 5).map((adapter) => (
            <AdapterRow adapter={adapter} rate={rates[adapter.name]} key={adapter.name} />
          ))}
        </>
      ) : null}

      <box flexGrow={1} />
      <text fg={theme.dim}>Throughput comes from interface byte counters, sampled every second while visible.</text>
      <text fg={theme.dim}>This is current traffic, not an external speed test. Link speed is the negotiated rate.</text>
      <box height={1} />
    </box>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <box flexDirection="row" height={1}>
      <box width={12} flexShrink={0}>
        <text fg={theme.muted}>{label}</text>
      </box>
      <text fg={theme.fg}>{value}</text>
    </box>
  );
}

function RateRow({ label, rate }: { label: string; rate: number | undefined }) {
  return (
    <box flexDirection="row" height={1}>
      <box width={12} flexShrink={0}>
        <text fg={theme.muted}>{label}</text>
      </box>
      <text fg={rate === undefined ? theme.dim : theme.accent}>{rate === undefined ? "measuring…" : formatRate(rate)}</text>
    </box>
  );
}

function AdapterRow({
  adapter,
  rate,
}: {
  adapter: NetworkAdapter;
  rate: Throughput | undefined;
}) {
  const rateText = rate ? `${formatRateShort(rate.rxBytesPerSecond)} ↓  ${formatRateShort(rate.txBytesPerSecond)} ↑` : "-";
  return (
    <box flexDirection="row" height={1}>
      <box width={14} flexShrink={0}>
        <text fg={theme.fg}>{clip(adapter.name, 13)}</text>
      </box>
      <text fg={adapter.state === "up" ? theme.accent : theme.dim}>{clip(adapter.state, 9).padEnd(9)}</text>
      <text fg={theme.muted}>{clip(primaryAddress(adapter), 24)}</text>
      <box flexGrow={1} />
      <text fg={theme.dim}>{rateText}</text>
    </box>
  );
}

function formatSignal(adapter: NetworkAdapter): string {
  const quality = adapter.wireless?.quality;
  const signal = adapter.wireless?.signalDbm;
  const parts = [
    quality !== null && quality !== undefined ? `${Math.round(quality)}%` : null,
    signal !== null && signal !== undefined ? `${Math.round(signal)} dBm` : null,
  ].filter((part): part is string => part !== null);
  return parts.join(" · ") || "unknown";
}

function formatRateShort(bytesPerSecond: number): string {
  return formatRate(bytesPerSecond).split(" · ")[0] ?? "0 B/s";
}

function clip(value: string, max: number): string {
  if (value.length <= max) return value;
  if (max <= 1) return "…";
  return `${value.slice(0, max - 1)}…`;
}
