import { commandExists } from "./exec";

/**
 * The editor is an integration, never an emulated editor. Resolution happens at
 * use time so a missing binary is reported instead of crashing.
 */

export interface EditorCommand {
  command: string;
  args: string[];
}

const CANDIDATES = ["nvim", "vim", "nano", "vi"];

export function resolveEditor(configured: string): EditorCommand | null {
  if (configured && configured !== "auto") {
    return commandExists(configured) ? { command: configured, args: [] } : null;
  }

  const fromEnvironment = process.env.EDITOR?.trim();
  if (fromEnvironment) {
    const [command, ...args] = fromEnvironment.split(/\s+/);
    if (command && commandExists(command)) return { command, args };
  }

  for (const candidate of CANDIDATES) {
    if (commandExists(candidate)) return { command: candidate, args: [] };
  }
  return null;
}
