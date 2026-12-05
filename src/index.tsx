#!/usr/bin/env bun
import { createCliRenderer } from "@opentui/core";
import { createRoot } from "@opentui/react";
import { App } from "./app/App";
import { theme } from "./app/theme";
import { TerminalWorkspace } from "./modules/terminal/terminal-manager";
import { loadConfig } from "./services/config/store";

/**
 * Application entry point.
 *
 * The renderer owns the terminal; the workspace owns PTYs. Both are released on
 * every shutdown path, including signals, so no shell is left behind.
 */

const { config, path: configFile, warning } = loadConfig();
const workspace = new TerminalWorkspace(config);

const renderer = await createCliRenderer({
  // Ctrl+C belongs to the shell, not to Mimir. Quit is a deliberate shortcut.
  exitOnCtrlC: false,
  exitSignals: [],
  targetFps: config.ui.targetFps,
  backgroundColor: theme.bg,
  useMouse: true,
  autoFocus: true,
  onDestroy: () => {
    workspace.dispose();
  },
});

const root = createRoot(renderer);
let closing = false;

async function shutdown(code = 0): Promise<void> {
  if (closing) return;
  closing = true;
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
