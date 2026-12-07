#!/usr/bin/env bun
import { homedir } from "node:os";
import { createCliRenderer } from "@opentui/core";
import { createRoot } from "@opentui/react";
import { useEffect, useRef, useState } from "react";
import { App, type ReloadNotice } from "./app/App";
import { applyTheme, loadThemePlugins, theme } from "./app/theme";
import { configIssues } from "./core/config-check";
import type { MimirConfig } from "./core/config";
import { TerminalWorkspace } from "./modules/terminal/terminal-manager";
import { loadConfig } from "./services/config/store";
import { watchConfig } from "./services/config/watch";
import { resolveProjectPath } from "./services/project/project";
import { currentProjectPath, setCurrentProject } from "./services/project/store";
import { loadRepoSettings } from "./services/repos/store";
import { loadLayouts } from "./services/state/layout-store";
import { logError } from "./services/state/error-log";
import { loadWorkspaceState, saveWorkspaceState, statePath } from "./services/state/session-store";
import packageJson from "../package.json";

/**
 * Application entry point.
 *
 * The renderer owns the terminal; the workspace owns PTYs. Both are released on
 * every shutdown path, including signals, so no shell is left behind.
 */

const args = process.argv.slice(2);
const loaded = loadConfig();
const { path: configFile, warning } = loaded;

// The palette must be chosen before the renderer picks up its background.
loadThemePlugins();
applyTheme(loaded.config.ui.theme);

const layoutFlagIndex = args.indexOf("--layout");
const layoutName = layoutFlagIndex >= 0 ? args[layoutFlagIndex + 1] : undefined;

if (args.includes("--version") || args.includes("-v")) {
  console.log(`mimir ${packageJson.version}`);
  process.exit(0);
}

if (args.includes("--help") || args.includes("-h")) {
  console.log(`mimir - a keyboard-first terminal workspace

usage: mimir [--fresh] [--layout <name>] [--check-config] [--version] [--help]
       mimir project [<name|path>] [--clear]

  --fresh           start a new workspace instead of restoring the last layout
  --layout <name>   start from a named layout saved from the palette
  --check-config    validate the config file and exit
  --version         print the version and exit
  --help            show this text

  project           print the current project
  project <name>    select a project by name (below the local parent)
  project <path>    select a project by path
  project --clear   forget the current project

config: ${configFile}
state:  ${statePath()}`);
  process.exit(0);
}

if (args.includes("--check-config")) {
  const issues = configIssues(loaded.config);
  console.log(`config: ${configFile}`);
  if (issues.length === 0) {
    console.log("ok: no problems found");
  } else {
    for (const issue of issues) console.log(`issue: ${issue}`);
    process.exitCode = 1;
  }
  process.exit(process.exitCode ?? 0);
}

// `mimir project` reports or selects the working directory new shells start in.
// It is a one-shot command: no renderer, no PTYs.
if (args[0] === "project") {
  const target = args[1];
  if (!target) {
    const current = currentProjectPath();
    console.log(current ?? "no project selected");
    if (!current) console.log("usage: mimir project <name|path>");
    process.exit(0);
  }
  if (target === "--clear" || target === "none") {
    setCurrentProject(null);
    console.log("project cleared");
    process.exit(0);
  }
  const resolved = resolveProjectPath(target, { root: loadRepoSettings().localRoot });
  if (!resolved) {
    console.error(`mimir: no folder for “${target}”`);
    process.exit(1);
  }
  setCurrentProject(resolved);
  console.log(`project: ${resolved}`);
  console.log("new shells start here; running Mimir windows are unchanged");
  process.exit(0);
}

if (layoutFlagIndex >= 0 && !layoutName) {
  console.error("mimir: --layout needs a name (see `mimir --help`)");
  process.exit(1);
}

// Start in the current project, then home - never wherever mimir was launched.
const workspace = new TerminalWorkspace(loaded.config, currentProjectPath() ?? homedir());
let startWarning = warning;
const namedLayout = layoutName ? loadLayouts().find((layout) => layout.name === layoutName) : undefined;
if (layoutName && !namedLayout) {
  startWarning = `No saved layout named “${layoutName}”`;
}
if (namedLayout) {
  workspace.restore(namedLayout.state);
} else if (!args.includes("--fresh")) {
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

let renderer: Awaited<ReturnType<typeof createCliRenderer>>;
try {
  renderer = await createCliRenderer({
    // Ctrl+C belongs to the shell, not to Mimir. Quit is a deliberate shortcut.
    exitOnCtrlC: false,
    exitSignals: [],
    targetFps: loaded.config.ui.targetFps,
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
} catch (error) {
  logError("renderer", error);
  console.error("mimir: could not start the terminal renderer", error);
  process.exit(1);
}

const root = createRoot(renderer);
let closing = false;

async function shutdown(code = 0): Promise<void> {
  if (closing) return;
  closing = true;
  // Never leave the process alive because a renderer promise did not settle.
  setTimeout(() => process.exit(code), 2000).unref?.();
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

// A rejected promise outside a handler should be visible later, not fatal: most
// come from probes or background fetches. An exception has already broken the
// render loop, so restore the terminal and exit with the failure logged.
process.on("unhandledRejection", (reason) => {
  logError("unhandledRejection", reason);
});
process.on("uncaughtException", (error) => {
  logError("uncaughtException", error);
  void shutdown(1);
});

/**
 * Holds the live config so edits to the file take effect without a restart.
 * The workspace is updated too: new sessions pick up a changed shell/scrollback
 * while running shells are left alone.
 */
function Root({ initial, path, warning }: { initial: MimirConfig; path: string; warning?: string }) {
  const [config, setConfig] = useState(initial);
  const [reload, setReload] = useState<ReloadNotice | null>(null);
  const configRef = useRef(initial);
  const noticeId = useRef(0);

  useEffect(() => {
    configRef.current = config;
    workspace.updateConfig(config);
  }, [config]);

  useEffect(
    () =>
      watchConfig(path, () => {
        const result = loadConfig(path);
        noticeId.current += 1;
        if (result.warning) {
          setReload({ text: `Config: ${result.warning}`, id: noticeId.current });
          return;
        }
        // Ignore our own writes (theme toggle, hint dismissal).
        if (JSON.stringify(result.config) === JSON.stringify(configRef.current)) return;
        configRef.current = result.config;
        setConfig(result.config);
        setReload({ text: "Config reloaded", id: noticeId.current });
      }),
    [path],
  );

  return (
    <App
      config={config}
      workspace={workspace}
      warning={warning ? `Config: ${warning}` : undefined}
      reload={reload}
      onQuit={() => void shutdown(0)}
    />
  );
}

root.render(<Root initial={loaded.config} path={configFile} warning={startWarning} />);
