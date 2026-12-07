import type { InputRenderable } from "@opentui/core";
import { useModuleKeyboard, useModuleSize } from "../../app/modules/hooks";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ModuleProps } from "../../app/modules/types";
import { healthColor, theme } from "../../app/theme";
import { machineInfo, type MachineInfo } from "../../services/system/machine";
import { listProcesses, type ProcessInfo } from "../../services/system/processes";
import {
  batteryLevel,
  healthBar,
  healthLabel,
  healthLevel,
  loadPercent,
  type HealthLevel,
} from "../../services/system/health";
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
 * Native module: the machine's own numbers, read from /proc and /sys.
 *
 * Health is shown three ways at once - number, bar and a labeled severity - so
 * the color is a hint rather than the only signal. Sampling runs once a second
 * and only while the section is visible.
 */
export function SystemView({ active, onHelp, onNotice, onOpenSection }: ModuleProps) {
  const [sample, setSample] = useState<SystemSample | null>(null);
  const [cpu, setCpu] = useState<number | null>(null);
  const previousTimes = useRef<CpuTimes | null>(null);
  const { width, height } = useModuleSize(active);
  const [machine, setMachine] = useState<MachineInfo | null>(null);
  const [topTasks, setTopTasks] = useState<Array<Omit<ProcessInfo, "cpuPercent">>>([]);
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

  const wide = width >= 112 && height >= 26;
  const compact = width < 88 || height < 24;

  const refreshMachine = useCallback(() => setMachine(machineInfo()), []);

  useEffect(() => {
    if (!active) return;
    refreshMachine();
    let cancelled = false;

    // A compact preview of the process table, refreshed gently: the full
    // Processes section owns sorting and filtering.
    const sampleTasks = () => {
      const tasks = listProcesses()
        .sort((a, b) => b.memoryBytes - a.memoryBytes)
        .slice(0, 5);
      if (!cancelled) setTopTasks(tasks);
    };
    sampleTasks();
    const taskTimer = setInterval(sampleTasks, 3000);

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
      clearInterval(taskTimer);
    };
  }, [active, refreshMachine]);

  const loadWeather = useCallback(
    async (force = false, target = location) => {
      const key = target.trim();
      // An empty location means no network request: resolving the caller's
      // position from their IP address is opt-in via `l`.
      if (!key) {
        weatherAbort.current?.abort();
        weatherRequestId.current += 1;
        weatherCache.current = null;
        setWeather(null);
        setWeatherError(null);
        setWeatherLoading(false);
        return;
      }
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

  useModuleKeyboard(active, (key) => {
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
      refreshMachine();
      void loadWeather(true);
      return;
    }
    if (name === "p" && onOpenSection) {
      key.stopPropagation();
      onOpenSection("processes");
      return;
    }
    if (name === "n" && onOpenSection) {
      key.stopPropagation();
      onOpenSection("network");
      return;
    }
    if (name === "?") {
      key.stopPropagation();
      onHelp();
    }
  });

  const memoryPercent = sample && sample.memoryTotal > 0 ? (sample.memoryUsed / sample.memoryTotal) * 100 : 0;
  const swapPercent = sample && sample.swapTotal > 0 ? (sample.swapUsed / sample.swapTotal) * 100 : null;
  const diskPercent = sample && sample.diskTotal > 0 ? (sample.diskUsed / sample.diskTotal) * 100 : 0;
  const cores = machine?.cpuCount ?? sample?.cpuCount ?? 1;
  const load = sample?.load[0] ?? null;
  const loadLevel = healthLevel("load", load === null ? null : loadPercent(load, cores));
  const weatherLine = useMemo(() => (weather ? `${weather.tempC}°C ${weather.description}` : null), [weather]);

  if (!sample) {
    return (
      <box flexGrow={1} alignItems="center" justifyContent="center">
        <text fg={theme.muted}>Reading system state…</text>
      </box>
    );
  }

  const batteryHealth = sample.battery ? batteryLevel(sample.battery.percent) : null;

  const healthBlocks = (
    <>
        <SectionTitle text="Health" hint="green good · red critical" />
        <Meter
          label="CPU"
          percent={cpu}
          detail={cpu === null ? "sampling" : `${cpu}% · ${cores}c`}
          level={healthLevel("cpu", cpu)}
        />
        <Meter
          label="Memory"
          percent={memoryPercent}
          detail={`${formatBytes(sample.memoryUsed)}/${formatBytes(sample.memoryTotal)}`}
          level={healthLevel("memory", memoryPercent)}
        />
        <Meter
          label="Swap"
          percent={swapPercent}
          detail={sample.swapTotal > 0 ? `${formatBytes(sample.swapUsed)}/${formatBytes(sample.swapTotal)}` : "none"}
          level={healthLevel("swap", swapPercent)}
        />
        <Meter
          label="Disk /"
          percent={diskPercent}
          detail={`${formatBytes(sample.diskUsed)}/${formatBytes(sample.diskTotal)}`}
          level={healthLevel("disk", diskPercent)}
        />
        {sample.temperatureC !== null ? (
          <Meter
            label="Temp"
            percent={Math.min(100, (sample.temperatureC / 100) * 100)}
            detail={`${sample.temperatureC}°C`}
            level={healthLevel("temperature", sample.temperatureC)}
          />
        ) : null}
        {sample.battery && batteryHealth ? (
          <Meter
            label="Battery"
            percent={sample.battery.percent}
            detail={`${sample.battery.percent}%`}
            level={batteryHealth}
          />
        ) : null}

        <box height={1} flexShrink={0} />
        <SectionTitle text="Device" />
        <Detail label="Device" value={deviceName(machine)} />
        <Detail label="Board" value={machine?.board ?? "unknown"} />
        <Detail label="CPU" value={cleanCpuName(machine?.cpuModel)} />
        <Detail label="Kernel" value={`${machine?.kernel ?? sample.kernel} · ${machine?.arch ?? ""}`} />
        <Detail
          label="Session"
          value={`${machine?.session ?? "unknown"} · ${machine?.desktop ?? "unknown"} · ${machine?.shell ?? "sh"}`}
        />

        {machine && machine.filesystems.some((fs) => fs.mount !== "/") ? (
          <>
            <box height={1} flexShrink={0} />
            <SectionTitle text="Other disks" />
            {machine.filesystems.filter((fs) => fs.mount !== "/").map((fs) => (
              <Meter
                key={fs.mount}
                label={fs.mount}
                percent={(fs.used / fs.total) * 100}
                detail={`${formatBytes(fs.used)}/${formatBytes(fs.total)}`}
                level={healthLevel("disk", (fs.used / fs.total) * 100)}
                barWidth={compact ? 10 : 14}
              />
            ))}
          </>
        ) : null}
    </>
  );

  const sideBlocks = (
    <>
        <SectionTitle text="Load" />
        <Detail
          label="1 min"
          value={`${sample.load[0].toFixed(2)} · ${loadPercent(sample.load[0], cores) ?? 0}%`}
          tone={healthColor(loadLevel)}
        />
        <Detail label="5 min" value={sample.load[1].toFixed(2)} />
        <Detail label="15 min" value={sample.load[2].toFixed(2)} />
        <Detail label="Tasks" value={`${sample.processes} processes`} />
        <box height={1} flexShrink={0} />

        <SectionTitle text="Top tasks" hint="by memory" />
        {topTasks.map((task) => (
          <box key={task.pid} flexDirection="row" height={1}>
            <box width={7} flexShrink={0}>
              <text fg={theme.dim}>{task.pid}</text>
            </box>
            <text fg={theme.fg}>{clip(task.name, wide ? 16 : 12)}</text>
            <box flexGrow={1} />
            <text fg={theme.muted}>{formatBytes(task.memoryBytes)}</text>
          </box>
        ))}
        <text fg={theme.dim}>p opens the full task list</text>
        <box height={1} flexShrink={0} />

        <SectionTitle text="Weather" />
        <WeatherPanel
          report={weather}
          error={weatherError}
          loading={weatherLoading}
          location={location}
          compact={compact}
        />

    </>
  );

  return (
    <box flexGrow={1} flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1}>
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.fgStrong}>System</text>
        <box width={2} />
        <text fg={theme.muted}>{machine?.hostname ?? sample.hostname}</text>
        <text fg={theme.dim}> · up {formatUptime(sample.uptimeSeconds)}</text>
        <box flexGrow={1} />
        {weatherLine ? <text fg={theme.dim}>{clip(weatherLine, compact ? 18 : 34)}</text> : null}
      </box>
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.dim}>{clip(machine?.os ?? "Linux", compact ? 46 : 70)}</text>
        <box flexGrow={1} />
        <text fg={theme.dim}>{width}×{height}</text>
      </box>

      <box height={1} flexShrink={0} />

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

      {wide ? (
        <box flexDirection="row" flexGrow={1} minHeight={1}>
          <box flexDirection="column" flexGrow={3} minWidth={1} paddingRight={3}>
            {healthBlocks}
          </box>
          <box flexDirection="column" flexGrow={2} minWidth={1}>
            {sideBlocks}
            <box flexGrow={1} minHeight={1} />
          </box>
        </box>
      ) : (
        <scrollbox flexGrow={1} scrollY>
          <box flexDirection="column" flexShrink={0} paddingRight={1}>
            {healthBlocks}
            <box height={1} flexShrink={0} />
            {sideBlocks}
          </box>
        </scrollbox>
      )}

      <text fg={theme.dim} flexShrink={0}>
        l weather · p tasks · n network · r refresh · ? keys
      </text>
      <box height={1} flexShrink={0} />
    </box>
  );
}

function SectionTitle({ text, hint }: { text: string; hint?: string }) {
  return (
    <box flexDirection="row" height={1} flexShrink={0} marginTop={0}>
      <text fg={theme.fgStrong}>{text.toUpperCase()}</text>
      {hint ? (
        <>
          <text fg={theme.dim}> · </text>
          <text fg={theme.dim}>{hint}</text>
        </>
      ) : null}
    </box>
  );
}

function cleanCpuName(model: string | undefined): string {
  if (!model) return "unknown";
  return model
    .replace(/\((R|TM)\)/gi, "")
    .replace(/\bCPU\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

function deviceName(machine: MachineInfo | null): string {
  if (!machine) return "unknown";
  const vendor = machine.deviceVendor.trim();
  const model = machine.deviceModel.trim();
  if (!vendor || vendor === "unknown") return model || "unknown";
  if (!model || model === "unknown") return vendor;
  return model.toLowerCase().startsWith(vendor.toLowerCase()) ? model : `${vendor} ${model}`;
}

function Detail({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <box flexDirection="row" height={1}>
      <box width={10} flexShrink={0}>
        <text fg={theme.muted}>{label}</text>
      </box>
      <text fg={tone ?? theme.fg} wrapMode="none">
        {value}
      </text>
    </box>
  );
}

function Meter({
  label,
  percent,
  detail,
  level,
  barWidth,
}: {
  label: string;
  percent: number | null;
  detail: string;
  level: HealthLevel;
  barWidth?: number;
}) {
  return (
    <box flexDirection="row" height={1}>
      <box width={10} flexShrink={0}>
        <text fg={theme.muted}>{clip(label, 9)}</text>
      </box>
      <text fg={healthColor(level)}>{healthBar(percent, barWidth ?? 14)}</text>
      <box width={1} />
      <box flexGrow={1} minWidth={1}>
        <text fg={theme.fg}>{detail}</text>
      </box>
      <box width={9} flexShrink={0}>
        <text fg={healthColor(level)}>{clip(healthLabel(level), 9)}</text>
      </box>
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
  const forecast = report?.forecast.slice(0, 2) ?? [];
  if (!report) {
    return (
      <box flexDirection="column">
        {loading ? (
          <text fg={theme.muted}>Reading wttr.in…</text>
        ) : error ? (
          <>
            <text fg={theme.danger}>{clip(error, 60)}</text>
            <text fg={theme.dim}>l location · r retry</text>
          </>
        ) : (
          <text fg={theme.dim}>
            {location ? `No weather for ${location} yet. Press r to retry.` : "Set a location with l to load weather."}
          </text>
        )}
      </box>
    );
  }
  return (
    <box flexDirection="column">
      <box flexDirection="row" height={1}>
        <text fg={theme.fgStrong}>{report.tempC}°C</text>
        <text fg={theme.fg}> · {clip(report.description, compact ? 18 : 24)}</text>
        <box flexGrow={1} />
        <text fg={theme.dim}>{clip(report.location, compact ? 14 : 22)}</text>
      </box>
      <text fg={theme.muted}>
        feels {report.feelsLikeC}°C · {report.humidity}% · {report.windKph} km/h
      </text>
      {forecast.length > 0 ? (
        <text fg={theme.dim}>{forecast.map((day) => `${day.label} ${day.maxC}/${day.minC}°`).join(" · ")}</text>
      ) : null}
      {loading ? <text fg={theme.dim}>refreshing…</text> : null}
      {error ? <text fg={theme.danger}>{clip(error, 60)}</text> : null}
    </box>
  );
}
