import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { configPath } from "../config/store";

export interface WeatherSettings {
  location: string;
}

export function weatherStorePath(): string {
  return join(dirname(configPath()), "weather.json");
}

export function loadWeatherSettings(path = weatherStorePath()): WeatherSettings {
  try {
    if (!existsSync(path)) return { location: "" };
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (typeof parsed !== "object" || parsed === null) return { location: "" };
    const location = (parsed as Record<string, unknown>).location;
    return { location: typeof location === "string" ? location.trim().slice(0, 160) : "" };
  } catch {
    return { location: "" };
  }
}

export function saveWeatherSettings(settings: WeatherSettings, path = weatherStorePath()): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  writeFileSync(
    temporary,
    `${JSON.stringify({ version: 1, location: settings.location.trim().slice(0, 160) }, null, 2)}\n`,
    { encoding: "utf8", mode: 0o600 },
  );
  renameSync(temporary, path);
}
