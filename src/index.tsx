#!/usr/bin/env bun
import { createCliRenderer } from "@opentui/core";
import { createRoot } from "@opentui/react";
import { App } from "./app/App";
import { theme } from "./app/theme";
import { configIssues } from "./core/config-check";
import { TerminalWorkspace } from "./modules/terminal/terminal-manager";
import { loadConfig } from "./services/config/store";
import { loadWorkspaceState, saveWorkspaceState, statePath } from "./services/state/session-store";

/**
 * Application entry point.
 *
 * The renderer owns the terminal; the workspace owns PTYs. Both are released on
 * every shutdown path, including signals, so no shell is left behind.
 */

const args = process.argv.slice(2);
const { config, path: configFile, warning } = loadConfig();

if (args.includes("--help") || args.includes("-h")) {
  console.log(`mimir — a keyboard-first terminal workspace

usage: mimir [--fresh] [--check-config] [--help]

  --fresh         start a new workspace instead of restoring the last layout
  --check-config  validate the config file and exit
  --help          show this text

config: ${configFile}
state:  ${statePath()}`);
  process.exit(0);
}

if (args.includes("--check-config")) {
  const issues = configIssues(config);
  console.log(`config: ${configFile}`);
  if (issues.length === 0) {
    console.log("ok: no problems found");
  } else {
    for (const issue of issues) console.log(`issue: ${issue}`);
    process.exitCode = 1;
  }
  process.exit(process.exitCode ?? 0);
}

const workspace = new TerminalWorkspace(config);
if (!args.includes("--fresh")) {
  const saved = loadWorkspaceState();
  if (saved) workspace.restore(saved);
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleSave(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(persistNow, 800);
}
function persistNow(): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  const state = workspace.serialize();
  if (!state) return;
  try {
    saveWorkspaceState(state);
  } catch {
    // A read-only state directory must not break the session.
  }
}
workspace.subscribe(scheduleSave);

const renderer = await createCliRenderer({
  // Ctrl+C belongs to the shell, not to Mimir. Quit is a deliberate shortcut.
  exitOnCtrlC: false,
  exitSignals: [],
  targetFps: config.ui.targetFps,
  backgroundColor: theme.bg,
  useMouse: true,
  autoFocus: true,
  // Where supported, this disambiguates shifted chords such as Ctrl+Shift+C.
  useKittyKeyboard: { disambiguate: true, alternateKeys: true },
  onDestroy: () => {
    persistNow();
    workspace.dispose();
  },
});

const root = createRoot(renderer);
let closing = false;

async function shutdown(code = 0): Promise<void> {
  if (closing) return;
  closing = true;
  try {
    persistNow();
  } catch {
    // Saving is best effort during shutdown.
  }
  try {
    workspace.dispose();
  } catch {
    // Cleanup must never block exit.
  }
  try {
    root.unmount();
  } catch {
    // The tree may already be torn down by the renderer.
  }
  try {
    renderer.destroy();
    await renderer.closed;
  } catch {
    // Terminal restoration is best effort at this point.
  }
  process.exit(code);
}

process.on("SIGTERM", () => void shutdown(0));
process.on("SIGINT", () => void shutdown(0));
process.on("SIGHUP", () => void shutdown(0));

root.render(
  <App
    config={config}
    workspace={workspace}
    warning={warning ? `Config: ${warning}` : undefined}
    onQuit={() => void shutdown(0)}
  />,
);
