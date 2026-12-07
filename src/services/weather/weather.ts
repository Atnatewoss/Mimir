import { oneLine } from "../../core/text";

/**
 * Weather from wttr.in. The free endpoint needs no key. An empty query asks
 * wttr.in to resolve the caller's approximate location from its IP address;
 * the System view passes a location the user set, so no request is made
 * without one.
 */

export interface WeatherForecastDay {
  label: string;
  minC: number;
  maxC: number;
  rainChance: number;
  description: string;
}

export interface WeatherReport {
  location: string;
  observed: string;
  tempC: number;
  feelsLikeC: number;
  description: string;
  humidity: number;
  windKph: number;
  precipitationMm: number;
  forecast: WeatherForecastDay[];
}

type Unknown = Record<string, unknown>;

function record(value: unknown): Unknown {
  return typeof value === "object" && value !== null ? (value as Unknown) : {};
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function first(value: unknown): unknown {
  return list(value)[0];
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? oneLine(value) : fallback;
}

function num(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function dayLabel(date: string, index: number): string {
  if (index === 0) return "Today";
  if (index === 1) return "Tomorrow";
  const parsed = new Date(`${date}T12:00:00`);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toLocaleDateString("en", { weekday: "short" });
  }
  return date;
}

function description(value: unknown): string {
  return str(record(first(value)).value);
}

export function parseWeather(raw: unknown): WeatherReport {
  const root = record(raw);
  const current = record(first(root.current_condition));
  const area = record(first(root.nearest_area));
  const areaName = str(record(first(area.areaName)).value);
  const country = str(record(first(area.country)).value);
  const forecast = list(root.weather)
    .slice(0, 3)
    .map((entry, index): WeatherForecastDay => {
      const day = record(entry);
      const hourly = list(day.hourly).map(record);
      const rainChance = hourly.reduce((highest, hour) => Math.max(highest, num(hour.chanceofrain)), 0);
      const noon = hourly[4] ?? hourly[0] ?? {};
      return {
        label: dayLabel(str(day.date), index),
        minC: num(day.mintempC),
        maxC: num(day.maxtempC),
        rainChance,
        description: description(noon.weatherDesc),
      };
    });

  return {
    location: [areaName, country].filter(Boolean).join(", ") || "current location",
    observed: str(current.observation_time),
    tempC: num(current.temp_C),
    feelsLikeC: num(current.FeelsLikeC),
    description: description(current.weatherDesc) || "-",
    humidity: num(current.humidity),
    windKph: num(current.windspeedKmph),
    precipitationMm: num(current.precipMM),
    forecast,
  };
}

/** Fetch a report; an empty location resolves from the network's IP address. */
export async function fetchWeather(location: string, signal?: AbortSignal): Promise<WeatherReport> {
  const query = location.trim();
  const path = query ? `/${encodeURIComponent(query).replace(/%20/g, "+")}` : "/";
  const response = await fetch(`https://wttr.in${path}?format=j1`, {
    signal,
    headers: { Accept: "application/json", "User-Agent": "mimir-weather" },
  });
  if (!response.ok) throw new Error(`wttr.in returned HTTP ${response.status}`);
  return parseWeather(await response.json());
}
