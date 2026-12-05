import type { InputRenderable } from "@opentui/core";
import { useKeyboard, useTerminalDimensions } from "@opentui/react";
import { useCallback, useEffect, useRef, useState } from "react";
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
import { fetchWeather, type WeatherReport } from "../../services/weather/weather";
import { loadWeatherSettings, saveWeatherSettings } from "../../services/weather/store";

const WEATHER_CACHE_MS = 10 * 60_000;
const WEATHER_TIMEOUT_MS = 9_000;

function clip(value: string, limit: number): string {
  return value.length <= limit ? value : `${value.slice(0, Math.max(0, limit - 1))}…`;
}

/**
 * Native module: the machine's own numbers, read from /proc and /sys. It samples
 * once a second and only while the tab is visible.
 */
export function SystemView({ active, onHelp, onNotice }: ModuleProps) {
  const [sample, setSample] = useState<SystemSample | null>(null);
  const [cpu, setCpu] = useState<number | null>(null);
  const previousTimes = useRef<CpuTimes | null>(null);
  const { width, height } = useTerminalDimensions();
  const [weather, setWeather] = useState<WeatherReport | null>(null);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [location, setLocation] = useState(() => loadWeatherSettings().location);
  const [editingLocation, setEditingLocation] = useState(false);
  const [locationDraft, setLocationDraft] = useState("");
  const locationRef = useRef<InputRenderable | null>(null);
  const weatherCache = useRef<{ key: string; at: number; report: WeatherReport } | null>(null);
  const weatherRequestId = useRef(0);
  const weatherAbort = useRef<AbortController | null>(null);
  const compact = width < 90 || height < 26;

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

  const loadWeather = useCallback(
    async (force = false, target = location) => {
      const key = target.trim();
      const cached = weatherCache.current;
      if (!force && cached?.key === key && Date.now() - cached.at < WEATHER_CACHE_MS) {
        setWeather(cached.report);
        setWeatherError(null);
        return;
      }

      weatherAbort.current?.abort();
      const controller = new AbortController();
      weatherAbort.current = controller;
      const requestId = ++weatherRequestId.current;
      setWeatherLoading(true);
      setWeatherError(null);
      const timeout = setTimeout(() => controller.abort(), WEATHER_TIMEOUT_MS);
      try {
        const report = await fetchWeather(key, controller.signal);
        if (requestId !== weatherRequestId.current) return;
        weatherCache.current = { key, at: Date.now(), report };
        setWeather(report);
      } catch (cause) {
        if (requestId !== weatherRequestId.current) return;
        if (controller.signal.aborted) {
          setWeatherError("Weather request timed out");
        } else {
          setWeatherError(cause instanceof Error ? cause.message : String(cause));
        }
      } finally {
        clearTimeout(timeout);
        if (requestId === weatherRequestId.current) setWeatherLoading(false);
      }
    },
    [location],
  );

  useEffect(() => {
    if (!active) {
      weatherRequestId.current += 1;
      weatherAbort.current?.abort();
      setEditingLocation(false);
      return;
    }
    void loadWeather(false);
    return () => {
      weatherRequestId.current += 1;
      weatherAbort.current?.abort();
    };
  }, [active, loadWeather]);

  useEffect(() => {
    if (active && editingLocation) locationRef.current?.focus();
    else locationRef.current?.blur();
  }, [active, editingLocation]);

  const startLocation = useCallback(() => {
    setLocationDraft(location);
    setEditingLocation(true);
  }, [location]);

  const submitLocation = useCallback(
    (value: string) => {
      const next = value.trim();
      try {
        saveWeatherSettings({ location: next });
      } catch {
        onNotice("Could not save the weather location");
      }
      setLocation(next);
      setEditingLocation(false);
      setLocationDraft("");
      locationRef.current?.blur();
      void loadWeather(true, next);
    },
    [loadWeather, onNotice],
  );

  useKeyboard((key) => {
    if (!active || key.eventType === "release") return;
    const name = key.name.toLowerCase();
    if (editingLocation) {
      if (name === "escape") {
        key.stopPropagation();
        setEditingLocation(false);
        setLocationDraft("");
        locationRef.current?.blur();
      }
      return;
    }
    if (name === "l") {
      key.stopPropagation();
      startLocation();
      return;
    }
    if (name === "r") {
      key.stopPropagation();
      void loadWeather(true);
      return;
    }
    if (name === "?") {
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

      {editingLocation ? (
        <box flexDirection="row" height={1} flexShrink={0}>
          <text fg={theme.accent}>Weather location </text>
          <input
            ref={locationRef}
            flexGrow={1}
            value={locationDraft}
            placeholder="city or postcode · blank for automatic IP lookup"
            onInput={setLocationDraft}
            onSubmit={submitLocation}
            backgroundColor={theme.bg}
            focusedTextColor={theme.fg}
            cursorColor={theme.accent}
          />
        </box>
      ) : null}

      <WeatherPanel
        report={weather}
        error={weatherError}
        loading={weatherLoading}
        location={location}
        compact={compact}
      />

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
      <text fg={theme.dim}>
        Sampled every second while visible. Weather: l location · r refresh.
      </text>
      <box height={1} />
    </box>
  );
}

function WeatherPanel({
  report,
  error,
  loading,
  location,
  compact,
}: {
  report: WeatherReport | null;
  error: string | null;
  loading: boolean;
  location: string;
  compact: boolean;
}) {
  const forecast = report?.forecast.slice(0, compact ? 2 : 3) ?? [];
  return (
    <box
      border
      borderStyle="single"
      borderColor={theme.border}
      title=" Weather "
      titleColor={theme.muted}
      flexDirection="column"
      flexShrink={0}
      paddingLeft={1}
      paddingRight={1}
    >
      {report ? (
        <>
          <box flexDirection="row" height={1}>
            <text fg={theme.fgStrong}>{report.tempC}°C</text>
            <text fg={theme.fg}> {clip(report.description, compact ? 22 : 32)}</text>
            <box flexGrow={1} />
            <text fg={theme.dim}>
              {clip(report.location, compact ? 20 : 34)} · observed {report.observed}
            </text>
          </box>
          <text fg={theme.muted}>
            feels {report.feelsLikeC}°C · humidity {report.humidity}% · wind {report.windKph} km/h · rain{" "}
            {report.precipitationMm} mm
          </text>
          {forecast.length > 0 ? (
            <text fg={theme.dim}>
              {forecast
                .map((day) => `${day.label} ${day.maxC}/${day.minC}° ${day.rainChance}%`)
                .join(" · ")}
            </text>
          ) : null}
          {loading ? <text fg={theme.dim}>refreshing…</text> : null}
          {error ? <text fg={theme.danger}>{clip(error, 80)}</text> : null}
        </>
      ) : loading ? (
        <text fg={theme.muted}>Reading wttr.in…</text>
      ) : error ? (
        <>
          <text fg={theme.danger}>{clip(error, 80)}</text>
          <text fg={theme.dim}>l location · r retry</text>
        </>
      ) : (
        <text fg={theme.dim}>
          {location ? `No weather for ${location} yet.` : "Weather is not loaded yet."} Press r to retry.
        </text>
      )}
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
