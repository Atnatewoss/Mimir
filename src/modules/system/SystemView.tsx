import { useKeyboard } from "@opentui/react";
import { useEffect, useRef, useState } from "react";
import type { ModuleProps } from "../../app/modules/types";
import { theme } from "../../app/theme";
import {
  cpuPercentBetween,
  formatBytes,
  formatUptime,
  readCpuTimes,
  sampleSystem,
  type CpuTimes,
  type SystemSample,
} from "../../services/system/sample";

/**
 * Native module: the machine's own numbers, read from /proc and /sys. It samples
 * once a second and only while the tab is visible.
 */
export function SystemView({ active, onHelp }: ModuleProps) {
  const [sample, setSample] = useState<SystemSample | null>(null);
  const [cpu, setCpu] = useState<number | null>(null);
  const previousTimes = useRef<CpuTimes | null>(null);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;

    const tick = () => {
      const times = readCpuTimes();
      let percent: number | null = null;
      if (times) {
        if (previousTimes.current) percent = cpuPercentBetween(previousTimes.current, times);
        previousTimes.current = times;
      }
      if (cancelled) return;
      setCpu(percent);
      setSample(sampleSystem(percent));
    };

    tick();
    const timer = setInterval(tick, 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [active]);

  useKeyboard((key) => {
    if (!active || key.eventType === "release") return;
    if (key.name.toLowerCase() === "?") {
      key.stopPropagation();
      onHelp();
    }
  });

  if (!sample) {
    return (
      <box flexGrow={1} alignItems="center" justifyContent="center">
        <text fg={theme.muted}>Reading system state…</text>
      </box>
    );
  }

  const memoryPercent = sample.memoryTotal > 0 ? (sample.memoryUsed / sample.memoryTotal) * 100 : 0;
  const swapPercent = sample.swapTotal > 0 ? (sample.swapUsed / sample.swapTotal) * 100 : 0;
  const diskPercent = sample.diskTotal > 0 ? (sample.diskUsed / sample.diskTotal) * 100 : 0;

  return (
    <box flexGrow={1} flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1}>
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.fgStrong}>System</text>
        <box width={2} />
        <text fg={theme.dim}>
          {sample.hostname} · {sample.kernel} · up {formatUptime(sample.uptimeSeconds)}
        </text>
        <box flexGrow={1} />
        <text fg={theme.dim}>? keys</text>
      </box>

      <box height={1} />

      <Meter label="CPU" value={`${cpu === null ? "—" : `${cpu}%`}  ${sample.cpuCount} cores`} percent={cpu ?? 0} />
      <Meter
        label="Memory"
        value={`${formatBytes(sample.memoryUsed)} / ${formatBytes(sample.memoryTotal)}`}
        percent={memoryPercent}
      />
      <Meter
        label="Swap"
        value={sample.swapTotal > 0 ? `${formatBytes(sample.swapUsed)} / ${formatBytes(sample.swapTotal)}` : "none"}
        percent={swapPercent}
      />
      <Meter
        label="Disk /"
        value={`${formatBytes(sample.diskUsed)} / ${formatBytes(sample.diskTotal)}`}
        percent={diskPercent}
      />

      <box height={1} />

      <Row label="Load" value={`${sample.load[0].toFixed(2)}  ${sample.load[1].toFixed(2)}  ${sample.load[2].toFixed(2)}`} />
      <Row label="Processes" value={String(sample.processes)} />
      {sample.temperatureC !== null ? <Row label="Temp" value={`${sample.temperatureC}°C`} /> : null}
      {sample.battery ? <Row label="Battery" value={`${sample.battery.percent}%  ${sample.battery.status.toLowerCase()}`} /> : null}

      <box flexGrow={1} />
      <text fg={theme.dim}>Sampled every second while this tab is visible. No background polling.</text>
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

function Meter({ label, value, percent }: { label: string; value: string; percent: number }) {
  const width = 32;
  const filled = Math.max(0, Math.min(width, Math.round((percent / 100) * width)));
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <box flexDirection="row" height={1}>
      <box width={12} flexShrink={0}>
        <text fg={theme.muted}>{label}</text>
      </box>
      <text fg={theme.accent}>{"█".repeat(filled)}</text>
      <text fg={theme.dim}>{"░".repeat(width - filled)}</text>
      <box width={2} />
      <text fg={theme.fg}>{value}</text>
      <box width={1} />
      <text fg={theme.dim}>{`${Math.round(clamped)}%`}</text>
    </box>
  );
}
