/**
 * Resource health, kept separate from the palette so the thresholds mean the
 * same thing in every theme. Colors only describe severity; the number and bar
 * stay visible next to them, so a colorblind reading still works.
 */

export type HealthLevel = "good" | "warm" | "hot" | "critical";

export interface Thresholds {
  /** Above this the reading is worth a glance. */
  warm: number;
  /** Above this it is genuinely busy. */
  hot: number;
  /** Above this it needs attention now. */
  critical: number;
}

export type HealthMetric = "cpu" | "memory" | "swap" | "disk" | "temperature" | "battery" | "load";

/**
 * Thresholds follow common desktop expectations: a short CPU spike is normal,
 * sustained memory or disk pressure is not, and swap use is always a warning
 * because the machine is already out of RAM.
 */
export const THRESHOLDS: Record<HealthMetric, Thresholds> = {
  cpu: { warm: 60, hot: 80, critical: 95 },
  memory: { warm: 65, hot: 80, critical: 92 },
  swap: { warm: 5, hot: 25, critical: 60 },
  disk: { warm: 70, hot: 85, critical: 94 },
  temperature: { warm: 65, hot: 80, critical: 90 },
  battery: { warm: 40, hot: 20, critical: 10 },
  load: { warm: 70, hot: 100, critical: 150 },
};

export function healthLevel(metric: HealthMetric, value: number | null): HealthLevel {
  if (value === null || !Number.isFinite(value)) return "good";
  const limits = THRESHOLDS[metric];
  if (value >= limits.critical) return "critical";
  if (value >= limits.hot) return "hot";
  if (value >= limits.warm) return "warm";
  return "good";
}

/** Battery is inverted: a low charge is the concerning direction. */
export function batteryLevel(percent: number | null): HealthLevel {
  if (percent === null || !Number.isFinite(percent)) return "good";
  const limits = THRESHOLDS.battery;
  if (percent <= limits.critical) return "critical";
  if (percent <= limits.hot) return "hot";
  if (percent <= limits.warm) return "warm";
  return "good";
}

export function healthLabel(level: HealthLevel): string {
  switch (level) {
    case "good":
      return "good";
    case "warm":
      return "elevated";
    case "hot":
      return "high";
    case "critical":
      return "critical";
  }
}

/** A compact bar that keeps its shape at any width. */
export function healthBar(percent: number | null, width = 18): string {
  const clamped = Math.max(0, Math.min(100, percent ?? 0));
  const filled = Math.round((clamped / 100) * width);
  return `${"█".repeat(filled)}${"░".repeat(Math.max(0, width - filled))}`;
}

/** Load average relative to core count, as a percentage of all cores. */
export function loadPercent(load: number, cores: number): number | null {
  if (!Number.isFinite(load) || cores <= 0) return null;
  return Math.round((load / cores) * 100);
}
