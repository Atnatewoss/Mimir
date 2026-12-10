import { CliRenderEvents, type KeyEvent } from "@opentui/core";
import { homedir } from "node:os";
import { useKeyboard, useRenderer, useTerminalDimensions } from "@opentui/react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { formatChord, type MimirConfig, type ThemeName } from "../core/config";
import {
  Keymap,
  PrefixController,
  prefixHint,
  type GlobalAction,
  type PrefixCommand,
} from "../core/keyboard-manager";
import type { TerminalPaneHandle } from "../modules/terminal/TerminalPane";
import type { TerminalSessionView, TerminalWorkspace } from "../modules/terminal/terminal-manager";
import type { BrowserRequest } from "./modules/types";
import { copyText } from "../services/clipboard/clipboard";
import { saveConfig } from "../services/config/store";
import {
  inspectProject,
  listProjectCandidates,
  projectName,
  resolveProjectPath,
} from "../services/project/project";
import { currentProjectPath, recentProjectPaths, setCurrentProject } from "../services/project/store";
import type { LocalRepo } from "../services/repos/repos";
import { loadRepoSettings, saveRepoSettings } from "../services/repos/store";
import { deleteLayout, loadLayouts, saveLayout, type NamedLayout } from "../services/state/layout-store";
import { ScreenTimeTracker } from "../services/screentime/screentime";
import {
  loadStickyNote,
  saveStickyNote,
  stickyDirectory,
  formatStickyDate,
  formatStickyTime,
  stickyDayKey,
} from "../services/sticky/sticky";
import {
  initialTimerState,
  timerTick,
  timerToggle,
  timerAdvance,
  timerReset,
  timerApplyDurations,
  type TimerState,
} from "../services/timer/timer";
import {
  DEFAULT_TAB,
  tabsForMode,
  tabAvailableInMode,
  SYSTEM_TABS,
  isSystemTab,
  labelForTab,
  railLabelForTab,
  topTabFor,
  type TabId,
  type AppMode,
  type TopTabId,
} from "../types/tab";
import { StatusBar, type StatusHint } from "./layout/StatusBar";
import { SystemRail } from "./layout/SystemRail";
import { TabBar } from "./layout/TabBar";
import { Workspace } from "./layout/Workspace";
import { CommandPalette, type PaletteItem } from "./overlays/CommandPalette";
import { ConfirmDialog } from "./overlays/ConfirmDialog";
import { HelpOverlay } from "./overlays/HelpOverlay";
import { LayoutPicker, type LayoutPickerEntry } from "./overlays/LayoutPicker";
import { ProjectPicker } from "./overlays/ProjectPicker";
import { ProjectPanel } from "../modules/project/ProjectPanel";
import { VaultPanel } from "../modules/vault/VaultPanel";
import { PromptDialog } from "./overlays/PromptDialog";
import { RenameDialog } from "./overlays/RenameDialog";
import { SessionSwitcher } from "./overlays/SessionSwitcher";
import { StickyNote } from "./overlays/StickyNote";
import { FocusTimer } from "./overlays/FocusTimer";
import { applyTheme, nextTheme, theme, themeList, themes } from "./theme";
import { loadModeState, saveModeState } from "../services/state/mode-store";

type Overlay =
  | { kind: "none" }
  | { kind: "help" }
  | { kind: "switcher" }
  | { kind: "palette"; query: string; index: number }
  | { kind: "rename"; sessionId: string; value: string }
  | { kind: "layoutName"; value: string }
  | { kind: "layouts"; index: number }
  | { kind: "projectPicker"; query: string; index: number }
  | { kind: "projectRoot"; value: string }
  | { kind: "project"; path: string }
  | { kind: "vault" }
  | { kind: "confirm"; message: string; detail?: string; action: () => void };

export interface ReloadNotice {
  text: string;
  id: number;
}

export interface AppProps {
  config: MimirConfig;
  workspace: TerminalWorkspace;
  onQuit: () => void;
  warning?: string;
  /** Shown when the config file changed on disk (hot reload). */
  reload?: ReloadNotice | null;
}

/** Panes in a saved layout, for the picker's detail column. */
function layoutPaneCount(layout: NamedLayout): number {
  const walk = (node: NamedLayout["state"]["layout"]): number =>
    node.kind === "pane" ? 1 : walk(node.first) + walk(node.second);
  return walk(layout.state.layout);
}

const PREFIX_TIMEOUT_MS = 1500;
const NOTICE_MS = 2200;

/** Home-relative, then left-truncated so the status bar keeps its key hints. */
function shortenPath(path: string, limit = 30): string {
  const home = homedir();
  let display = home && (path === home || path.startsWith(`${home}/`)) ? `~${path.slice(home.length)}` : path;
  if (display.length > limit) display = `…${display.slice(display.length - limit + 1)}`;
  return display;
}

export function App({ config, workspace, onQuit, warning, reload }: AppProps) {
  const renderer = useRenderer();
  const { width, height } = useTerminalDimensions();
  const snapshot = useSyncExternalStore(workspace.subscribe, workspace.getSnapshot, workspace.getSnapshot);

  const [modeState, setModeState] = useState(() => loadModeState());
  const mode = modeState.mode;
  const [activeTab, setActiveTab] = useState<TabId>(() => modeState.lastTab[modeState.mode] ?? DEFAULT_TAB);
  // Remembered so System returns to the view you were reading, not always to
  // the overview.
  const [systemTab, setSystemTab] = useState<TabId>("system");
  // Project context: new shells start here, existing shells keep their cwd.
  const [project, setProject] = useState<string | null>(() => currentProjectPath());
  const [projectStatus, setProjectStatus] = useState<LocalRepo | null>(null);
  const [recentProjects, setRecentProjects] = useState<string[]>(() => recentProjectPaths());
  // Where the picker looks for checkouts and how a bare project name resolves.
  const [repoSettings, setRepoSettings] = useState(() => loadRepoSettings());
  const [browserRequest, setBrowserRequest] = useState<BrowserRequest | null>(null);
  const browserRequestId = useRef(0);
  const [overlay, setOverlay] = useState<Overlay>({ kind: "none" });
  const [switcherIndex, setSwitcherIndex] = useState(0);
  const [prefixPending, setPrefixPending] = useState(false);
  // Key events can arrive back-to-back between renders (fast typing, pasted
  // sequences), so the authoritative prefix state must be a ref.
  const prefixPendingRef = useRef(false);
  const [hintVisible, setHintVisible] = useState(!config.ui.hintsDismissed);
  const [notice, setNotice] = useState<string | null>(warning ?? null);
  const [themeName, setThemeName] = useState<ThemeName>(config.ui.theme);
  // The palette previews themes without saving them, so the applied id lives in
  // a ref: a preview must be able to return to it after the saved theme changed.
  const appliedTheme = useRef<string>(config.ui.theme);
  appliedTheme.current = themeName;
  // `theme` is mutated in place; previews need a render without a new theme name.
  const [, setThemeTick] = useState(0);
  const [savedLayouts, setSavedLayouts] = useState<NamedLayout[]>(() => loadLayouts());

  useEffect(() => {
    try {
      saveModeState({
        ...modeState,
        lastTab: { ...modeState.lastTab, [modeState.mode]: activeTab },
      });
    } catch {
      // A mode preference is helpful but never blocks the workspace.
    }
  }, [activeTab, modeState]);

  // --- screen time --------------------------------------------------------

  const screenTimeTracker = useRef(new ScreenTimeTracker());

  // Track time spent per tab. Flush and persist on every tab change.
  useEffect(() => {
    screenTimeTracker.current.setTab(activeTab);
    return () => {
      screenTimeTracker.current.persist();
    };
  }, [activeTab]);

  // Also persist on unmount (quit).
  useEffect(() => () => screenTimeTracker.current.persist(), []);

  // --- sticky note --------------------------------------------------------

  const stickyDir = stickyDirectory(config.stickyNote.directory);
  const [stickyOpen, setStickyOpen] = useState(false);
  const [stickyNow, setStickyNow] = useState(() => new Date());
  const [stickyFile, setStickyFile] = useState(() => loadStickyNote(stickyDir, new Date()));
  const [stickyBody, setStickyBody] = useState(stickyFile.body);
  // Ref tracks the latest body so the auto-save closure always has the current
  // value without being re-created on every keystroke.
  const stickyBodyRef = useRef(stickyFile.body);
  const [stickySavedLabel, setStickySavedLabel] = useState<string | null>(null);
  const [stickyError, setStickyError] = useState<string | null>(null);
  const stickyAutoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stickySavedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const commitStickyNote = useCallback((body: string, date: Date) => {
    const result = saveStickyNote(stickyDir, body, date);
    if (result.ok) {
      setStickyError(null);
      setStickySavedLabel(formatStickyTime(new Date()));
      if (stickySavedTimer.current) clearTimeout(stickySavedTimer.current);
      stickySavedTimer.current = setTimeout(() => setStickySavedLabel(null), 4000);
    } else {
      setStickyError(result.error ?? "unknown error");
    }
  }, [stickyDir]);

  const handleStickyChange = useCallback((value: string) => {
    stickyBodyRef.current = value;
    setStickyBody(value);
    if (stickyAutoTimer.current) clearTimeout(stickyAutoTimer.current);
    // Capture the ref value at schedule time so the timeout always fires with
    // the content that was current when the debounce started.
    const snapshot = value;
    stickyAutoTimer.current = setTimeout(() => {
      commitStickyNote(snapshot, stickyNow);
    }, 2000);
  }, [commitStickyNote, stickyNow]);

  const handleStickySave = useCallback(() => {
    if (stickyAutoTimer.current) { clearTimeout(stickyAutoTimer.current); stickyAutoTimer.current = null; }
    commitStickyNote(stickyBodyRef.current, stickyNow);
  }, [commitStickyNote, stickyNow]);

  // Roll over to a new daily file at midnight.
  useEffect(() => {
    const now = new Date();
    const msUntilMidnight =
      new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime();
    const id = setTimeout(() => {
      const next = new Date();
      setStickyNow(next);
      const loaded = loadStickyNote(stickyDir, next);
      setStickyFile(loaded);
      setStickyBody(loaded.body);
      stickyBodyRef.current = loaded.body;
    }, msUntilMidnight);
    return () => clearTimeout(id);
  }, [stickyDir, stickyNow]);

  const toggleStickyNote = useCallback(() => setStickyOpen((open) => !open), []);

  // --- focus timer --------------------------------------------------------

  // Durations the panel edits at runtime and saves back to config.
  const [timerFocusDuration, setTimerFocusDuration] = useState(config.timer.focusDuration);
  const [timerBreakDuration, setTimerBreakDuration] = useState(config.timer.breakDuration);
  // Refs so the tick closure always sees current durations without being re-created.
  const timerFocusDurationRef = useRef(config.timer.focusDuration);
  const timerBreakDurationRef = useRef(config.timer.breakDuration);
  timerFocusDurationRef.current = timerFocusDuration;
  timerBreakDurationRef.current = timerBreakDuration;

  const [timerOpen, setTimerOpen] = useState(false);
  const [timerState, setTimerState] = useState<TimerState>(() =>
    initialTimerState(config.timer.focusDuration, config.timer.breakDuration),
  );
  const timerTickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Ref avoids a forward-reference to showNotice, which is declared below.
  const showNoticeRef = useRef<(text: string) => void>(() => {});

  const stopTimerTick = useCallback(() => {
    if (timerTickRef.current) { clearInterval(timerTickRef.current); timerTickRef.current = null; }
  }, []);

  const startTimerTick = useCallback(() => {
    stopTimerTick();
    timerTickRef.current = setInterval(() => {
      setTimerState((prev) => {
        const next = timerTick(prev);
        if (next.status === "done") {
          // Auto-advance to the next session and start it immediately. The
          // interval keeps running because the returned status is "running";
          // stopping it here would freeze the new session.
          const advanced = timerAdvance(
            next,
            timerFocusDurationRef.current,
            timerBreakDurationRef.current,
            true, // autoStart
          );
          const label = prev.mode === "focus"
            ? "Focus done. Break starting."
            : "Break done. Focus starting.";
          showNoticeRef.current(label);
          return advanced;
        }
        return next;
      });
    }, 1000);
  }, [stopTimerTick]);

  useEffect(() => {
    if (timerState.status === "running") startTimerTick();
    else stopTimerTick();
    return stopTimerTick;
  }, [timerState.status, startTimerTick, stopTimerTick]);

  useEffect(() => () => stopTimerTick(), [stopTimerTick]);

  const handleTimerToggle = useCallback(() => {
    setTimerState((prev) => timerToggle(prev));
  }, []);

  const handleTimerAdvance = useCallback(() => {
    setTimerState((prev) =>
      timerAdvance(prev, timerFocusDuration, timerBreakDuration, false),
    );
  }, [timerFocusDuration, timerBreakDuration]);

  const handleTimerReset = useCallback(() => {
    setTimerState(timerReset(timerFocusDuration, timerBreakDuration));
  }, [timerFocusDuration, timerBreakDuration]);

  const handleTimerChangeDurations = useCallback((focusMinutes: number, breakMinutes: number) => {
    setTimerFocusDuration(focusMinutes);
    setTimerBreakDuration(breakMinutes);
    setTimerState((prev) => timerApplyDurations(prev, focusMinutes, breakMinutes));
    try {
      saveConfig({
        ...config,
        timer: { ...config.timer, focusDuration: focusMinutes, breakDuration: breakMinutes },
      });
    } catch {
      // The timer still uses the new durations; only persistence failed.
    }
  }, [config]);

  const toggleFocusTimer = useCallback(() => setTimerOpen((open) => !open), []);

  const keymap = useMemo(() => new Keymap(config.keyboard), [config]);
  const prefix = useMemo(() => new PrefixController(config.terminal.prefix, PREFIX_TIMEOUT_MS), [config]);
  const paneHandles = useRef(new Map<string, TerminalPaneHandle>());
  const prefixTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // --- small utilities ----------------------------------------------------

  const clearPrefixTimer = useCallback(() => {
    if (prefixTimer.current) {
      clearTimeout(prefixTimer.current);
      prefixTimer.current = null;
    }
  }, []);

  const setPrefixState = useCallback((pending: boolean) => {
    prefixPendingRef.current = pending;
    setPrefixPending(pending);
  }, []);

  const showNotice = useCallback((text: string) => {
    setNotice(text);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), NOTICE_MS);
  }, []);
  showNoticeRef.current = showNotice;

  const focusActivePane = useCallback(() => {
    const paneId = workspace.getSnapshot().activePaneId;
    if (!paneId) return;
    paneHandles.current.get(paneId)?.focus();
  }, [workspace]);

  const dismissHint = useCallback(() => {
    setHintVisible(false);
    try {
      saveConfig({ ...config, ui: { ...config.ui, hintsDismissed: true } });
    } catch {
      // Losing the preference is harmless; the hints simply reappear next time.
    }
  }, [config]);

  const selectTab = useCallback((tab: TabId) => {
    if (!tabAvailableInMode(tab, modeState.mode)) return;
    if (isSystemTab(tab)) setSystemTab(tab);
    setActiveTab(tab);
    setModeState((current) => ({
      ...current,
      lastTab: { ...current.lastTab, [current.mode]: tab },
    }));
    setOverlay({ kind: "none" });
  }, [modeState.mode]);

  const selectMode = useCallback((nextMode: AppMode) => {
    if (nextMode === modeState.mode) return;
    const nextTab = modeState.lastTab[nextMode];
    const nextState = { ...modeState, mode: nextMode };
    setModeState(nextState);
    setActiveTab(tabAvailableInMode(nextTab, nextMode) ? nextTab : tabsForMode(nextMode)[0]!.id);
    setStickyOpen(false);
    setTimerOpen(false);
    setOverlay({ kind: "none" });
  }, [modeState]);

  const selectTopTab = useCallback(
    (top: TopTabId) => {
      if (!tabAvailableInMode(top, modeState.mode)) return;
      setActiveTab(top === "system" ? systemTab : top);
      setModeState((current) => ({
        ...current,
        lastTab: { ...current.lastTab, [current.mode]: top === "system" ? systemTab : top },
      }));
      setOverlay({ kind: "none" });
    },
    [modeState.mode, systemTab],
  );

  const openBrowser = useCallback(
    (url: string) => {
      const target = url.trim();
      if (!target) return;
      browserRequestId.current += 1;
      setBrowserRequest({ id: browserRequestId.current, url: target });
      selectTab("browser");
    },
    [selectTab],
  );

  const clearBrowserRequest = useCallback(() => setBrowserRequest(null), []);

  const stepTab = useCallback(
    (delta: number) => {
      const tabs = tabsForMode(modeState.mode);
      const currentModeIndex = tabs.findIndex((tab) => tab.id === topTabFor(activeTab));
      if (currentModeIndex < 0) {
        // Settings lives outside the row; stepping from it lands at an end.
        const edge = delta > 0 ? tabs[0] : tabs.at(-1);
        if (edge) selectTopTab(edge.id);
        return;
      }
      const next = tabs[(currentModeIndex + delta + tabs.length) % tabs.length];
      if (next) selectTopTab(next.id);
    },
    [activeTab, modeState.mode, selectTopTab],
  );

  // The System rail has no Alt slots of its own; brackets move within it.
  const stepSystem = useCallback(
    (delta: number) => {
      const current = SYSTEM_TABS.findIndex((tab) => tab === activeTab);
      const next = SYSTEM_TABS[(current + delta + SYSTEM_TABS.length) % SYSTEM_TABS.length];
      if (next) selectTab(next);
    },
    [activeTab, selectTab],
  );

  // The terminal tab is where sessions are watched; while it is hidden every
  // session is unattended, so output raises a badge.
  useEffect(() => {
    workspace.setTerminalVisible(activeTab === "terminal");
  }, [activeTab, workspace]);

  // Branch and dirty marker for the top bar. One read-only git call on change.
  useEffect(() => {
    if (!project) {
      setProjectStatus(null);
      return;
    }
    let cancelled = false;
    void inspectProject(project)
      .then((info) => {
        if (!cancelled) setProjectStatus(info);
      })
      .catch(() => {
        if (!cancelled) setProjectStatus(null);
      });
    return () => {
      cancelled = true;
    };
  }, [project]);

  useEffect(() => {
    const applied = applyTheme(config.ui.theme);
    setThemeName(applied);
  }, [config.ui.theme]);

  useEffect(() => {
    if (reload) showNotice(reload.text);
    // Each reload gets a fresh id; the text alone can repeat.
  }, [reload?.id, showNotice]);

  const registerPane = useCallback((paneId: string, handle: TerminalPaneHandle) => {
    paneHandles.current.set(paneId, handle);
    return () => {
      if (paneHandles.current.get(paneId) === handle) paneHandles.current.delete(paneId);
    };
  }, []);

  useEffect(
    () => () => {
      clearPrefixTimer();
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
      if (stickyAutoTimer.current) clearTimeout(stickyAutoTimer.current);
      if (stickySavedTimer.current) clearTimeout(stickySavedTimer.current);
    },
    [clearPrefixTimer],
  );

  // --- actions ------------------------------------------------------------

  const requestClosePane = useCallback(
    (paneId?: string) => {
      const state = workspace.getSnapshot();
      const target = paneId ?? state.activePaneId;
      if (!target) return;

      if (config.terminal.confirmOnActiveWork && workspace.paneHasActiveWork(target)) {
        const session = workspace.sessionForPane(target);
        setOverlay({
          kind: "confirm",
          message: "Close this session?",
          detail: `${session?.title ?? "Session"} is still running a process.`,
          action: () => workspace.closePane(target),
        });
        return;
      }
      workspace.closePane(target);
    },
    [config.terminal.confirmOnActiveWork, workspace],
  );

  const requestQuit = useCallback(() => {
    if (config.terminal.confirmOnActiveWork && workspace.anyActiveWork()) {
      setOverlay({
        kind: "confirm",
        message: "Quit Mimir?",
        detail: "Sessions with running processes will be terminated.",
        action: onQuit,
      });
      return;
    }
    onQuit();
  }, [config.terminal.confirmOnActiveWork, onQuit, workspace]);

  const copySelection = useCallback(async () => {
    const paneId = workspace.getSnapshot().activePaneId;
    if (!paneId) {
      showNotice("No session to copy from");
      return;
    }
    const text = paneHandles.current.get(paneId)?.selectedText();
    if (!text) {
      showNotice("Select text with the mouse first");
      return;
    }
    const result = await copyText(renderer, text);
    showNotice(result === "failed" ? "Copy failed" : `Copied ${text.length} characters`);
  }, [renderer, showNotice, workspace]);

  /**
   * Copy the active pane's mouse selection. Selecting text copies it straight
   * away, and a right click on the terminal copies what is selected there too.
   */
  const copyTerminalSelection = useCallback(() => {
    if (activeTab !== "terminal") return;
    const paneId = workspace.getSnapshot().activePaneId;
    const text = paneId ? paneHandles.current.get(paneId)?.selectedText() : null;
    if (!text) return;
    void copyText(renderer, text).then((result) => {
      showNotice(result === "failed" ? "Copy failed" : `Copied ${text.length} characters`);
    });
  }, [activeTab, renderer, showNotice, workspace]);

  // A finished mouse selection is copied at once. The renderable takes the new
  // selection just after announcing it, so the text is read on the next tick.
  useEffect(() => {
    const onSelection = () => queueMicrotask(copyTerminalSelection);
    renderer.on(CliRenderEvents.SELECTION, onSelection);
    return () => {
      renderer.off(CliRenderEvents.SELECTION, onSelection);
    };
  }, [copyTerminalSelection, renderer]);

  const openSwitcher = useCallback(() => {
    if (activeTab !== "terminal") {
      showNotice("Sessions live in Terminal");
      return;
    }
    const sessions = workspace.getSnapshot().sessions;
    const activeIndex = sessions.findIndex((session) => session.active);
    setSwitcherIndex(activeIndex >= 0 ? activeIndex : 0);
    setOverlay({ kind: "switcher" });
  }, [activeTab, showNotice, workspace]);

  const openPalette = useCallback(() => {
    setOverlay({ kind: "palette", query: "", index: 0 });
  }, []);

  // --- project context -----------------------------------------------------

  const chooseProject = useCallback(
    (input: string | null) => {
      if (!input) {
        setCurrentProject(null);
        setProject(null);
        setProjectStatus(null);
        showNotice("Project cleared · new shells start at home");
        return;
      }
      const resolved = resolveProjectPath(input, { root: repoSettings.localRoot });
      if (!resolved) {
        showNotice(`No folder at ${input}`);
        return;
      }
      const state = setCurrentProject(resolved);
      setProject(resolved);
      setRecentProjects(state.recent);
      showNotice(`Project ${projectName(resolved)} · new shells start here`);
    },
    [repoSettings.localRoot, showNotice],
  );

  const openProjectRoot = useCallback(() => {
    setOverlay({ kind: "projectRoot", value: repoSettings.localRoot });
  }, [repoSettings.localRoot]);

  const saveProjectRoot = useCallback(
    (value: string) => {
      const next = { ...repoSettings, localRoot: value.trim() };
      try {
        saveRepoSettings(next);
      } catch {
        showNotice("Could not save the local parent");
        return;
      }
      setRepoSettings(next);
      setOverlay({ kind: "none" });
      focusActivePane();
      showNotice(next.localRoot ? `Local parent ${next.localRoot}` : "Local parent cleared");
    },
    [focusActivePane, repoSettings, showNotice],
  );

  const openProjectPicker = useCallback(() => {
    setOverlay({ kind: "projectPicker", query: "", index: 0 });
  }, []);

  const openProjectPanel = useCallback(() => {
    if (!project) {
      showNotice("No project selected");
      return;
    }
    setOverlay({ kind: "project", path: project });
  }, [project, showNotice]);

  // --- layouts and theme ---------------------------------------------------

  const refreshLayouts = useCallback((): NamedLayout[] => {
    const layouts = loadLayouts();
    setSavedLayouts(layouts);
    return layouts;
  }, []);

  const openLayoutPicker = useCallback(() => {
    refreshLayouts();
    setOverlay({ kind: "layouts", index: 0 });
  }, [refreshLayouts]);

  const saveCurrentLayout = useCallback(
    (name: string) => {
      const trimmed = name.trim();
      if (!trimmed) {
        showNotice("Layout name required");
        return;
      }
      const state = workspace.serialize();
      if (!state) {
        showNotice("No panes to save");
        return;
      }
      try {
        setSavedLayouts(saveLayout(trimmed, state));
        showNotice(`Saved layout “${trimmed}”`);
      } catch {
        showNotice("Could not save the layout");
      }
    },
    [showNotice, workspace],
  );

  const loadNamedLayout = useCallback(
    (name: string) => {
      const layout = savedLayouts.find((item) => item.name === name) ?? loadLayouts().find((item) => item.name === name);
      if (!layout) {
        showNotice(`No layout named “${name}”`);
        return;
      }
      workspace.restore(layout.state);
      setActiveTab("terminal");
      setOverlay({ kind: "none" });
      showNotice(`Loaded layout “${name}”`);
    },
    [savedLayouts, showNotice, workspace],
  );

  const chooseTheme = useCallback((id: string) => {
    const applied = applyTheme(id);
    appliedTheme.current = applied;
    setThemeName(applied);
    try {
      saveConfig({ ...config, ui: { ...config.ui, theme: applied } });
    } catch {
      // The palette still changed; only persistence failed.
    }
    setOverlay({ kind: "none" });
    showNotice(`${themes[applied]?.name ?? applied} theme`);
  }, [config, showNotice]);

  const toggleTheme = useCallback(() => {
    chooseTheme(nextTheme(themeName));
  }, [chooseTheme, themeName]);

  /** Paint a theme for a hover preview, or the saved one when given null. */
  const previewTheme = useCallback((id: string | null) => {
    applyTheme(id ?? appliedTheme.current);
    setThemeTick((tick) => tick + 1);
  }, []);

  const hoverPaletteItem = useCallback(
    (item: PaletteItem | null) => {
      previewTheme(item?.previewTheme ?? null);
    },
    [previewTheme],
  );


  const openRename = useCallback(
    (sessionId?: string) => {
      const sessions = workspace.getSnapshot().sessions;
      const target = sessionId ?? sessions.find((session) => session.active)?.id;
      if (!target) {
        showNotice("No session to rename");
        return;
      }
      const session = sessions.find((item) => item.id === target);
      setOverlay({ kind: "rename", sessionId: target, value: session?.title ?? "" });
    },
    [showNotice, workspace],
  );

  const switchToSession = useCallback(
    (session: TerminalSessionView) => {
      workspace.focusSession(session.id);
      setActiveTab("terminal");
      setOverlay({ kind: "none" });
    },
    [workspace],
  );

  const runPrefixCommand = useCallback(
    (command: PrefixCommand) => {
      switch (command) {
        case "splitHorizontal":
          workspace.splitActive("column");
          break;
        case "splitVertical":
          workspace.splitActive("row");
          break;
        case "focusLeft":
          workspace.moveFocus("left");
          break;
        case "focusRight":
          workspace.moveFocus("right");
          break;
        case "focusUp":
          workspace.moveFocus("up");
          break;
        case "focusDown":
          workspace.moveFocus("down");
          break;
        case "resizeLeft":
          workspace.resizeActive("left");
          break;
        case "resizeRight":
          workspace.resizeActive("right");
          break;
        case "resizeUp":
          workspace.resizeActive("up");
          break;
        case "resizeDown":
          workspace.resizeActive("down");
          break;
        case "closePane":
          requestClosePane();
          break;
        case "scrollPageUp":
          paneHandles.current.get(workspace.getSnapshot().activePaneId ?? "")?.scrollPage(-1);
          break;
        case "scrollPageDown":
          paneHandles.current.get(workspace.getSnapshot().activePaneId ?? "")?.scrollPage(1);
          break;
        case "scrollTop":
          paneHandles.current.get(workspace.getSnapshot().activePaneId ?? "")?.scrollToEdge("top");
          break;
        case "scrollBottom":
          paneHandles.current.get(workspace.getSnapshot().activePaneId ?? "")?.scrollToEdge("bottom");
          break;
        case "nextSession":
          workspace.cycleSession(1);
          break;
        case "prevSession":
          workspace.cycleSession(-1);
          break;
        case "sessionSwitcher":
          if (mode === "work") openSwitcher();
          break;
        case "renameSession":
          openRename();
          break;
        case "help":
          setOverlay({ kind: "help" });
          break;
        case "cancel":
          break;
      }
    },
    [mode, openRename, openSwitcher, requestClosePane, workspace],
  );

  const runGlobal = useCallback(
    (action: GlobalAction, slot?: number) => {
      switch (action) {
        case "nextTab":
          stepTab(1);
          break;
        case "prevTab":
          stepTab(-1);
          break;
        case "tabSlot": {
          const tab = tabsForMode(modeState.mode)[slot ?? 0];
          if (tab) selectTopTab(tab.id);
          break;
        }
        case "settings":
          selectTab("settings");
          break;
        case "newSession":
          if (activeTab !== "terminal") {
            showNotice("Only Terminal has sessions so far");
            break;
          }
          workspace.newSession(project ?? undefined);
          break;
        case "closeSession":
          if (activeTab !== "terminal") {
            showNotice("Only Terminal has sessions so far");
            break;
          }
          requestClosePane();
          break;
        case "copySelection":
          if (activeTab === "terminal") void copySelection();
          break;
        case "sessionSwitcher":
          if (mode === "work") openSwitcher();
          break;
        case "help":
          setOverlay({ kind: "help" });
          break;
        case "commandPalette":
          openPalette();
          break;
        case "toggleTheme":
          toggleTheme();
          break;
        case "quit":
          requestQuit();
          break;
        case "stickyNote":
          if (mode === "work") toggleStickyNote();
          break;
        case "focusTimer":
          if (mode === "work") toggleFocusTimer();
          break;
        case "timerToggle":
          if (mode === "work") {
            setTimerOpen(true);
            handleTimerToggle();
          }
          break;
        case "timerSkip":
          if (mode === "work") {
            setTimerOpen(true);
            handleTimerAdvance();
          }
          break;
        case "timerReset":
          if (mode === "work") {
            setTimerOpen(true);
            handleTimerReset();
          }
          break;
      }
    },
    [
      activeTab,
      mode,
      copySelection,
      handleTimerAdvance,
      handleTimerReset,
      handleTimerToggle,
      openPalette,
      openSwitcher,
      project,
      requestClosePane,
      requestQuit,
      selectTab,
      selectTopTab,
      showNotice,
      stepTab,
      toggleTheme,
      toggleStickyNote,
      toggleFocusTimer,
      workspace,
    ],
  );

  // --- command palette ------------------------------------------------------

  const paletteItems = useMemo<PaletteItem[]>(() => {
    // Actions first; section navigation follows. The palette opens on work you
    // can start here, and Alt slots already cover the sections.
    const items: PaletteItem[] = [
      {
        id: "switch-mode",
        label: mode === "work" ? "Switch to Leisure" : "Switch to Work",
        hint: mode === "work" ? "movies and downtime" : "projects and tools",
        run: () => selectMode(mode === "work" ? "leisure" : "work"),
      },
      {
        id: "new-session",
        label: project ? `New shell in ${projectName(project)}` : "New shell",
        hint: formatChord(config.keyboard.newSession),
        run: () => {
          selectTab("terminal");
          workspace.newSession(project ?? undefined);
        },
      },
      {
        id: "project-switch",
        label: "Project: switch…",
        hint: project ? projectName(project) : "none selected",
        run: openProjectPicker,
      },
      {
        id: "project-inspect",
        label: "Project: status, diff, pull requests",
        hint: project ? "inspect" : "no project",
        run: openProjectPanel,
      },
    ];
    items.push({
      id: "project-root",
      label: "Project: set local parent…",
      hint: repoSettings.localRoot ? shortenPath(repoSettings.localRoot, 28) : "unset",
      run: openProjectRoot,
    });
    if (project) {
      items.push({
        id: "project-clear",
        label: "Project: clear",
        hint: projectName(project),
        run: () => chooseProject(null),
      });
    }
    items.push({
      id: "tasks",
      label: "Tasks: open board",
      hint: "to do · in progress · done · tags",
      run: () => selectTab("tasks"),
    });
    items.push({
      id: "vault",
      label: "Vault: Bitwarden secrets…",
      hint: "unlock · search · copy · lock",
      run: () => setOverlay({ kind: "vault" }),
    });
    items.push({
      id: "sticky-note",
      label: stickyOpen ? "Daily note: close" : "Daily note: open",
      hint: formatChord(config.keyboard.stickyNote),
      run: toggleStickyNote,
    });
    items.push({
      id: "focus-timer",
      label: timerOpen ? "Focus timer: close" : "Focus timer: open",
      hint: formatChord(config.keyboard.focusTimer),
      run: toggleFocusTimer,
    });
    items.push({
      id: "identities",
      label: "Identities: accounts, AI models",
      hint: "accounts · models",
      run: () => selectTab("profile"),
    });
    items.push({
      id: "settings",
      label: "Settings",
      hint: formatChord(config.keyboard.settings),
      run: () => selectTab("settings"),
    });
    items.push({
      id: "switcher",
      label: "Session switcher",
      hint: formatChord(config.keyboard.sessionSwitcher),
      run: openSwitcher,
    });
    items.push({
      id: "copy",
      label: "Copy selection",
      hint: formatChord(config.keyboard.copySelection),
      run: () => {
        selectTab("terminal");
        void copySelection();
      },
    });
    items.push({
      id: "help",
      label: "Keyboard shortcuts",
      hint: formatChord(config.keyboard.help),
      run: () => setOverlay({ kind: "help" }),
    });
    items.push({
      id: "layout-save",
      label: "Save current layout…",
      hint: `${snapshot.paneCount} panes`,
      run: () => setOverlay({ kind: "layoutName", value: "" }),
    });
    items.push({
      id: "layout-open",
      label: "Open a saved layout…",
      hint: savedLayouts.length === 0 ? "none saved" : `${savedLayouts.length} saved`,
      run: openLayoutPicker,
    });
    tabsForMode(mode).forEach((tab, index) => {
      const slot = config.keyboard.tabSlots[index];
      items.push({
        id: `tab-${tab.id}`,
        label: `Go to ${tab.label}`,
        hint: slot ? formatChord(slot) : "top bar",
        run: () => selectTopTab(tab.id),
      });
    });
    for (const id of SYSTEM_TABS) {
      items.push({
        id: `system-${id}`,
        label: `System: ${railLabelForTab(id)}`,
        hint: "rail · [ ]",
        run: () => selectTab(id),
      });
    }
    for (const path of recentProjects.slice(0, 4)) {
      if (path === project) continue;
      items.push({
        id: `project-${path}`,
        label: `Project: ${projectName(path)}`,
        hint: shortenPath(path, 34),
        run: () => chooseProject(path),
      });
    }
    for (const layout of savedLayouts) {
      items.push({
        id: `layout-${layout.name}`,
        label: `Load layout ${layout.name}`,
        hint: `${layoutPaneCount(layout)} panes`,
        run: () => loadNamedLayout(layout.name),
      });
    }
    items.push({
      id: "theme-next",
      label: `Next theme: ${themes[nextTheme(themeName)]?.name ?? "next"}`,
      hint: formatChord(config.keyboard.toggleTheme),
      run: toggleTheme,
    });
    for (const entry of themeList()) {
      items.push({
        id: `theme-${entry.id}`,
        label: `Theme: ${entry.name}`,
        hint: entry.id === themeName ? "current" : entry.dark ? "dark" : "light",
        previewTheme: entry.id,
        run: () => chooseTheme(entry.id),
      });
    }
    for (const session of snapshot.sessions) {
      items.push({
        id: `session-${session.id}`,
        label: `Switch to ${session.title}`,
        hint: session.cwd,
        run: () => switchToSession(session),
      });
    }
    items.push({
      id: "quit",
      label: "Quit Mimir",
      hint: formatChord(config.keyboard.quit),
      run: requestQuit,
    });
    return items;
  }, [
    chooseProject,
    chooseTheme,
    config.keyboard,
    copySelection,
    loadNamedLayout,
    openLayoutPicker,
    openProjectPanel,
    openProjectPicker,
    openProjectRoot,
    openSwitcher,
    project,
    recentProjects,
    repoSettings.localRoot,
    requestQuit,
    savedLayouts,
    selectTab,
    snapshot.paneCount,
    snapshot.sessions,
    stickyOpen,
    timerOpen,
    switchToSession,
    themeName,
    toggleFocusTimer,
    toggleStickyNote,
    toggleTheme,
    workspace,
    mode,
    selectMode,
  ]);

  const paletteMatches = useMemo(() => {
    if (overlay.kind !== "palette") return [];
    const needle = overlay.query.trim().toLowerCase();
    const scoped = paletteItems.filter((item) => {
      if (["switch-mode", "settings", "help", "quit"].includes(item.id)) return true;
      if (item.id === "theme-next" || item.id.startsWith("theme-")) return true;
      if (item.id.startsWith("tab-")) {
        const tab = item.id.slice(4) as TabId;
        return tabAvailableInMode(tab, mode);
      }
      return mode === "work";
    });
    if (!needle) return scoped;
    return scoped.filter((item) => `${item.label} ${item.hint ?? ""}`.toLowerCase().includes(needle));
  }, [mode, overlay, paletteItems]);

  const paletteIndex =
    overlay.kind === "palette" ? Math.min(overlay.index, Math.max(0, paletteMatches.length - 1)) : 0;

  /** Wheel input moves the palette by whole rows, bounded like the arrows. */
  const movePalette = useCallback(
    (delta: number) => {
      setOverlay((current) =>
        current.kind === "palette"
          ? { ...current, index: Math.max(0, Math.min(paletteMatches.length - 1, current.index + delta)) }
          : current,
      );
    },
    [paletteMatches.length],
  );

  // --- project picker ------------------------------------------------------

  const projectCandidates = useMemo(
    () =>
      overlay.kind === "projectPicker"
        ? listProjectCandidates({ root: repoSettings.localRoot, current: project })
        : [],
    [overlay.kind, project, repoSettings.localRoot],
  );

  const projectMatches = useMemo(() => {
    if (overlay.kind !== "projectPicker") return [];
    const needle = overlay.query.trim().toLowerCase();
    if (!needle) return projectCandidates;
    return projectCandidates.filter((candidate) =>
      `${candidate.name} ${candidate.path}`.toLowerCase().includes(needle),
    );
  }, [overlay, projectCandidates]);

  const pickerPath =
    overlay.kind === "projectPicker" && overlay.query.trim()
      ? resolveProjectPath(overlay.query, { root: repoSettings.localRoot })
      : null;

  const pickerIndex =
    overlay.kind === "projectPicker" ? Math.min(overlay.index, Math.max(0, projectMatches.length - 1)) : 0;

  // --- keyboard -----------------------------------------------------------

  const handleKey = useCallback(
    (key: KeyEvent) => {
      if (key.eventType === "release") return;
      const name = key.name.toLowerCase();

      // Palette-only panels are modal and handle their own keys;
      // they stop them from reaching the shell behind it.
      if (overlay.kind === "project" || overlay.kind === "vault") return;

      if (overlay.kind === "projectPicker") {
        if (name === "escape") {
          key.stopPropagation();
          setOverlay({ kind: "none" });
          focusActivePane();
        } else if (name === "down") {
          key.stopPropagation();
          setOverlay({ ...overlay, index: Math.min(projectMatches.length - 1, overlay.index + 1) });
        } else if (name === "up") {
          key.stopPropagation();
          setOverlay({ ...overlay, index: Math.max(0, overlay.index - 1) });
        } else if (name === "return") {
          key.stopPropagation();
          const candidate = projectMatches[pickerIndex];
          const typed = overlay.query.trim();
          setOverlay({ kind: "none" });
          if (candidate) chooseProject(candidate.path);
          else if (typed) chooseProject(typed);
          focusActivePane();
        }
        return;
      }

      if (overlay.kind === "confirm") {
        key.stopPropagation();
        if (name === "y" || name === "return") {
          const action = overlay.action;
          setOverlay({ kind: "none" });
          action();
        } else if (name === "escape" || name === "n") {
          setOverlay({ kind: "none" });
          focusActivePane();
        }
        return;
      }

      if (overlay.kind === "rename") {
        if (name === "escape") {
          key.stopPropagation();
          setOverlay({ kind: "none" });
          focusActivePane();
        } else if (name === "return") {
          key.stopPropagation();
          workspace.renameSession(overlay.sessionId, overlay.value);
          setOverlay({ kind: "none" });
          focusActivePane();
        }
        // Other keys belong to the focused input.
        return;
      }

      if (overlay.kind === "layoutName" || overlay.kind === "projectRoot") {
        if (name === "escape") {
          key.stopPropagation();
          setOverlay({ kind: "none" });
          focusActivePane();
        }
        // Enter is handled by the input's onSubmit.
        return;
      }

      if (overlay.kind === "layouts") {
        key.stopPropagation();
        const current = savedLayouts[overlay.index];
        if (name === "escape") {
          setOverlay({ kind: "none" });
          focusActivePane();
        } else if (name === "j" || name === "down") {
          setOverlay({ kind: "layouts", index: Math.min(savedLayouts.length - 1, overlay.index + 1) });
        } else if (name === "k" || name === "up") {
          setOverlay({ kind: "layouts", index: Math.max(0, overlay.index - 1) });
        } else if (name === "return") {
          if (current) loadNamedLayout(current.name);
        } else if (name === "d") {
          if (current) {
            const remaining = deleteLayout(current.name);
            setSavedLayouts(remaining);
            showNotice(`Deleted layout “${current.name}”`);
            setOverlay({ kind: "layouts", index: Math.max(0, Math.min(overlay.index, remaining.length - 1)) });
          }
        }
        return;
      }

      if (overlay.kind === "help") {
        // Scrolling belongs to the overlay's own listener; only closing is here.
        if (name === "escape" || name === "?" || name === "q") {
          key.stopPropagation();
          setOverlay({ kind: "none" });
          focusActivePane();
        }
        return;
      }

      if (overlay.kind === "palette") {
        if (name === "escape") {
          key.stopPropagation();
          setOverlay({ kind: "none" });
          focusActivePane();
        } else if (name === "down") {
          key.stopPropagation();
          setOverlay({ ...overlay, index: Math.min(paletteMatches.length - 1, overlay.index + 1) });
        } else if (name === "up") {
          key.stopPropagation();
          setOverlay({ ...overlay, index: Math.max(0, overlay.index - 1) });
        } else if (name === "return") {
          key.stopPropagation();
          const item = paletteMatches[paletteIndex];
          setOverlay({ kind: "none" });
          item?.run();
        }
        return;
      }

      if (overlay.kind === "switcher") {
        key.stopPropagation();
        const sessions = workspace.getSnapshot().sessions;
        const current = sessions[switcherIndex];

        if (name === "escape") {
          setOverlay({ kind: "none" });
          focusActivePane();
        } else if (name === "j" || name === "down") {
          setSwitcherIndex((index) => Math.min(sessions.length - 1, index + 1));
        } else if (name === "k" || name === "up") {
          setSwitcherIndex((index) => Math.max(0, index - 1));
        } else if (/^[1-9]$/.test(name)) {
          const target = sessions[Number(name) - 1];
          if (target) switchToSession(target);
        } else if (name === "return") {
          if (current) switchToSession(current);
        } else if (name === "r") {
          if (current) openRename(current.id);
        } else if (name === "q") {
          if (current) {
            setOverlay({ kind: "none" });
            requestClosePane(workspace.paneIdForSession(current.id) ?? undefined);
          }
        }
        return;
      }

      // Ctrl+S writes the daily note while its panel is open. Sections that
      // edit files (Notes, Settings) keep their own listener and claim it first.
      if (stickyOpen && key.ctrl && !key.meta && !key.option && !key.shift && name === "s") {
        key.stopPropagation();
        handleStickySave();
        return;
      }

      // The System rail has no Alt slots; brackets cycle its views.
      if (!key.ctrl && !key.meta && !key.option && isSystemTab(activeTab) && (name === "[" || name === "]")) {
        key.stopPropagation();
        stepSystem(name === "]" ? 1 : -1);
        return;
      }

      // Terminal prefix (tmux-style). Consumed deliberately so the chord never
      // reaches the shell on its own; pressing it twice passes it through.
      if (activeTab === "terminal") {        if (prefixPendingRef.current) {
          key.stopPropagation();
          clearPrefixTimer();
          setPrefixState(false);
          const result = prefix.press(key);
          if (result.kind === "command") {
            runPrefixCommand(result.command);
          } else if (result.kind === "unknown" || result.kind === "literal") {
            // A second prefix press belongs to the program (Neovim's own Ctrl+W).
            const paneId = workspace.getSnapshot().activePaneId;
            if (paneId) paneHandles.current.get(paneId)?.sendKey(key);
          }
          return;
        }
        if (prefix.isPrefix(key)) {
          key.stopPropagation();
          prefix.begin();
          setPrefixState(true);
          clearPrefixTimer();
          prefixTimer.current = setTimeout(() => {
            prefix.reset();
            setPrefixState(false);
          }, PREFIX_TIMEOUT_MS);
          return;
        }
      }

      // First-run hint dismissal.
      if (hintVisible && activeTab === "terminal" && name === "escape") {
        key.stopPropagation();
        dismissHint();
        return;
      }

      const modified = key.ctrl || key.meta || key.option;
      const binding = keymap.resolve(key);

      // Modules own their unmodified keys (lists, fields, "?"). Outside the
      // terminal only modified global chords apply.
      if (activeTab !== "terminal") {
        if (binding && modified) {
          key.stopPropagation();
          runGlobal(binding.action, binding.slot);
        }
        return;
      }

      if (!binding) return;

      // "?" must reach the shell; a modified help chord is safe to claim.
      if (binding.action === "help" && !modified) return;

      key.stopPropagation();
      runGlobal(binding.action, binding.slot);
    },
    [
      activeTab,
      chooseProject,
      clearPrefixTimer,
      dismissHint,
      focusActivePane,
      handleStickySave,
      hintVisible,
      keymap,
      loadNamedLayout,
      openRename,
      overlay,
      paletteIndex,
      paletteMatches,
      pickerIndex,
      prefix,
      projectMatches,
      requestClosePane,
      savedLayouts,
      setPrefixState,
      showNotice,
      runGlobal,
      runPrefixCommand,
      stepSystem,
      stickyOpen,
      switcherIndex,
      switchToSession,
      workspace,
    ],
  );

  useKeyboard(handleKey);

  // --- rendering ----------------------------------------------------------

  const activeSession = snapshot.sessions.find((session) => session.active);
  const tabLabel = labelForTab(activeTab).toLowerCase();
  const moduleLabel: Record<string, string> = {
    browser: "web search · desktop browser handoff",
    files: "device files · media preview",
    notes: "markdown and documents",
    tasks: "local task board",
    system: "/proc · /sys · machine health",
    network: "interfaces · live throughput",
    processes: "running tasks · memory use",
    settings: "edit config.json",
    movies: "luffy · mpv",
    profile: "accounts · models",
    screentime: "time per section · today and history",
  };
  const waiting = snapshot.sessions.filter((session) => session.attention !== "none").length;
  const right =
    activeTab === "terminal"
      ? `${activeSession ? `${activeSession.title} · ${shortenPath(activeSession.cwd)}` : "no session"}${
          waiting > 0 ? ` · ${waiting} waiting` : ""
        } · ${width}×${height}`
      : `${tabLabel} · ${moduleLabel[activeTab] ?? ""}`;

  const hints: StatusHint[] =
    activeTab === "terminal"
      ? [
          { keys: formatChord(config.keyboard.newSession), label: "session" },
          { keys: formatChord(config.terminal.prefix), label: "prefix" },
          { keys: formatChord(config.keyboard.sessionSwitcher), label: "sessions" },
          { keys: formatChord(config.keyboard.copySelection), label: "copy" },
        ]
      : [
          ...(isSystemTab(activeTab) ? [{ keys: "[ ]", label: "views" }] : []),
          { keys: formatChord(config.keyboard.help), label: "shortcuts" },
          { keys: "Ctrl+Tab", label: "sections" },
          { keys: formatChord(config.keyboard.quit), label: "quit" },
        ];
  return (
    <box flexDirection="column" width="100%" height="100%" backgroundColor={theme.bg}>
      <TabBar
        mode={mode}
        onModeChange={selectMode}
        activeTab={activeTab}
        onSelect={selectTopTab}
        attention={{ terminal: snapshot.sessions.some((session) => session.attention !== "none") }}
        project={
          project
            ? {
                name: projectName(project),
                branch: projectStatus?.path === project ? projectStatus.branch : undefined,
                dirty: projectStatus?.path === project ? projectStatus.dirty : false,
              }
            : null
        }
        stickyNoteOpen={stickyOpen}
        onToggleStickyNote={toggleStickyNote}
        focusTimerOpen={timerOpen}
        onToggleFocusTimer={toggleFocusTimer}
      />
      <box flexDirection="column" flexGrow={1} minWidth={1} minHeight={1} border borderStyle="rounded" borderColor={theme.border} backgroundColor={theme.bg}>
        {isSystemTab(activeTab) ? <SystemRail activeTab={activeTab} onSelect={selectTab} /> : null}
        <Workspace
        activeTab={activeTab}
        workspace={workspace}
        snapshot={snapshot}
        scrollbackBytes={config.terminal.scrollbackBytes}
        prefix={config.terminal.prefix}
        hintVisible={hintVisible}
        registerPane={registerPane}
        config={config}
        onNotice={showNotice}
        onHelp={() => setOverlay({ kind: "help" })}
        onSelectTab={selectTab}
        browserRequest={browserRequest}
        onBrowserRequestHandled={clearBrowserRequest}
        onOpenBrowser={openBrowser}
        screenTime={{
          getToday: () => screenTimeTracker.current.todaySeconds(),
          getSession: () => screenTimeTracker.current.sessionSeconds_(),
          getAllDays: () => screenTimeTracker.current.allDays(),
        }}
      />
      </box>
      <StatusBar
        hints={hints}
        right={right}
        pending={prefixPending ? prefixHint(config.terminal.prefix) : null}
        notice={notice}
      />

      {overlay.kind === "palette" ? (
        <CommandPalette
          items={paletteMatches}
          index={paletteIndex}
          query={overlay.query}
          onQueryChange={(query) => setOverlay({ kind: "palette", query, index: 0 })}
          onMove={movePalette}
          onItemHover={hoverPaletteItem}
        />
      ) : null}
      {overlay.kind === "projectPicker" ? (
        <ProjectPicker
          candidates={projectMatches}
          index={pickerIndex}
          query={overlay.query}
          pathHint={pickerPath}
          onQueryChange={(query) => setOverlay({ kind: "projectPicker", query, index: 0 })}
        />
      ) : null}
      {overlay.kind === "project" ? (
        <ProjectPanel
          path={overlay.path}
          onClose={() => {
            setOverlay({ kind: "none" });
            focusActivePane();
          }}
          onOpenBrowser={openBrowser}
          onNotice={showNotice}
        />
      ) : null}
      {overlay.kind === "vault" ? (
        <VaultPanel
          onClose={() => {
            setOverlay({ kind: "none" });
            focusActivePane();
          }}
          onNotice={showNotice}
        />
      ) : null}
      {overlay.kind === "help" ? <HelpOverlay config={config} height={height} mode={mode} /> : null}
      {overlay.kind === "switcher" ? <SessionSwitcher sessions={snapshot.sessions} index={switcherIndex} /> : null}
      {overlay.kind === "rename" ? (
        <RenameDialog
          value={overlay.value}
          onChange={(value) => setOverlay({ kind: "rename", sessionId: overlay.sessionId, value })}
          onSubmit={() => {
            workspace.renameSession(overlay.sessionId, overlay.value);
            setOverlay({ kind: "none" });
            focusActivePane();
          }}
        />
      ) : null}
      {overlay.kind === "layoutName" ? (
        <PromptDialog
          title="save layout"
          label="Name for this layout"
          placeholder="project name"
          value={overlay.value}
          onChange={(value) => setOverlay({ kind: "layoutName", value })}
          onSubmit={() => {
            saveCurrentLayout(overlay.value);
            setOverlay({ kind: "none" });
            focusActivePane();
          }}
        />
      ) : null}
      {overlay.kind === "layouts" ? (
        <LayoutPicker
          entries={savedLayouts.map(
            (layout): LayoutPickerEntry => ({ name: layout.name, detail: `${layoutPaneCount(layout)} panes` }),
          )}
          index={overlay.index}
        />
      ) : null}
      {overlay.kind === "projectRoot" ? (
        <PromptDialog
          title="local parent"
          label="Folder whose checkouts the picker offers"
          placeholder="~/github"
          value={overlay.value}
          onChange={(value) => setOverlay({ kind: "projectRoot", value })}
          onSubmit={() => saveProjectRoot(overlay.value)}
        />
      ) : null}
      {overlay.kind === "confirm" ? <ConfirmDialog message={overlay.message} detail={overlay.detail} /> : null}

      {stickyOpen ? (
        <StickyNote
          contentKey={stickyDayKey(stickyNow)}
          body={stickyBody}
          path={stickyFile.path}
          dateLabel={formatStickyDate(stickyNow)}
          timeLabel={formatStickyTime(stickyNow)}
          anchorLeft={Math.max(0, width - Math.min(60, width - 2) - 6)}
          width={Math.min(60, width - 2)}
          height={Math.min(18, height - 6)}
          viewportWidth={width}
          savedLabel={stickySavedLabel}
          error={stickyError}
          hideChord={formatChord(config.keyboard.stickyNote)}
          onChange={handleStickyChange}
          onClose={toggleStickyNote}
          onSave={handleStickySave}
        />
      ) : null}

      {timerOpen ? (
        <FocusTimer
          mode={timerState.mode}
          status={timerState.status}
          remaining={timerState.remaining}
          total={timerState.total}
          focusCycles={timerState.focusCycles}
          focusDuration={timerFocusDuration}
          breakDuration={timerBreakDuration}
          anchorLeft={Math.max(0, width - Math.min(36, width - 2) - 2)}
          width={Math.min(36, width - 2)}
          viewportWidth={width}
          viewportHeight={height}
          toggleChord={formatChord(config.keyboard.timerToggle)}
          skipChord={formatChord(config.keyboard.timerSkip)}
          resetChord={formatChord(config.keyboard.timerReset)}
          hideChord={formatChord(config.keyboard.focusTimer)}
          onToggle={handleTimerToggle}
          onAdvance={handleTimerAdvance}
          onReset={handleTimerReset}
          onClose={toggleFocusTimer}
          onChangeDurations={handleTimerChangeDurations}
        />
      ) : null}
    </box>
  );
}
