import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tabAvailableInMode, type AppMode, type TabId } from "../../types/tab";
import { stateDirectory } from "./session-store";

export interface ModeState {
  mode: AppMode;
  lastTab: Record<AppMode, TabId>;
}

export const DEFAULT_MODE_STATE: ModeState = {
  mode: "work",
  lastTab: { work: "terminal", leisure: "movies" },
};

export function modeStatePath(): string {
  return join(stateDirectory(), "mode.json");
}

function isMode(value: unknown): value is AppMode {
  return value === "work" || value === "leisure";
}

export function loadModeState(path = modeStatePath()): ModeState {
  try {
    if (!existsSync(path)) return DEFAULT_MODE_STATE;
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (typeof value !== "object" || value === null) return DEFAULT_MODE_STATE;
    const record = value as { mode?: unknown; lastTab?: unknown };
    const mode = isMode(record.mode) ? record.mode : DEFAULT_MODE_STATE.mode;
    const savedTabs = typeof record.lastTab === "object" && record.lastTab !== null
      ? (record.lastTab as Record<string, unknown>)
      : {};
    const lastTab = { ...DEFAULT_MODE_STATE.lastTab };
    for (const candidateMode of ["work", "leisure"] as const) {
      const candidate = savedTabs[candidateMode];
      if (typeof candidate === "string" && tabAvailableInMode(candidate as TabId, candidateMode)) {
        lastTab[candidateMode] = candidate as TabId;
      }
    }
    return { mode, lastTab };
  } catch {
    return DEFAULT_MODE_STATE;
  }
}

export function saveModeState(state: ModeState, path = modeStatePath()): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  renameSync(temporary, path);
}
