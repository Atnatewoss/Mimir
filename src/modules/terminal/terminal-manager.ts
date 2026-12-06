import { existsSync } from "node:fs";
import { SessionManager } from "../../core/session-manager";
import type { MimirConfig } from "../../core/config";
import { resolveShell } from "../../services/process/probes";
import type { SessionRecord } from "../../types/session";
import { TerminalSession } from "./TerminalSession";

/**
 * Terminal workspace: sessions (shells) plus the split layout that shows them.
 *
 * A pane is a viewport; a session is a PTY. They are 1:1 today, but the two are
 * tracked separately so a future session switcher can repoint a pane.
 */

export type SplitAxis = "row" | "column";
export type Direction = "left" | "right" | "up" | "down";

export interface PaneNode {
  kind: "pane";
  paneId: string;
  sessionId: string;
}

export interface SplitNode {
  kind: "split";
  splitId: string;
  axis: SplitAxis;
  ratio: number;
  first: LayoutNode;
  second: LayoutNode;
}

export type LayoutNode = PaneNode | SplitNode;

export type AttentionKind = "none" | "output" | "bell";

export interface TerminalSessionView {
  id: string;
  title: string;
  cwd: string;
  exited: boolean;
  active: boolean;
  /** Unseen output, or a bell, from a session the user is not looking at. */
  attention: AttentionKind;
}

export interface TerminalSnapshot {
  layout: LayoutNode | null;
  sessions: TerminalSessionView[];
  activePaneId: string | null;
  activeSessionId: string | null;
  paneCount: number;
}

/** Serialized layout: enough to rebuild the same workspace in a new process. */
export interface PaneLayoutState {
  kind: "pane";
  paneId: string;
  cwd: string;
}

export interface SplitLayoutState {
  kind: "split";
  axis: SplitAxis;
  ratio: number;
  first: LayoutState;
  second: LayoutState;
}

export type LayoutState = PaneLayoutState | SplitLayoutState;

export interface WorkspaceState {
  version: 1;
  layout: LayoutState;
  activePaneId: string | null;
}

export interface OpenCommandOptions {
  cwd?: string;
  title?: string;
  splitAxis?: SplitAxis;
}

interface TerminalRecord extends SessionRecord {
  tabId: "terminal";
}

const MIN_COLS = 12;
const MIN_ROWS = 4;
const MIN_RATIO = 0.15;
const MAX_RATIO = 0.85;
const RESIZE_STEP = 0.04;

/** Shell environment for a child: a color terminal with a stable TERM. */
function childEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === "string") env[key] = value;
  }
  env.TERM = "xterm-256color";
  env.COLORTERM = "truecolor";
  env.TERM_PROGRAM = "mimir";
  delete env.BUN_INSPECT;
  return env;
}

export class TerminalWorkspace {
  private readonly sessions = new SessionManager<TerminalRecord>("terminal");
  private readonly runtimes = new Map<string, TerminalSession>();
  private readonly paneSizes = new Map<string, { cols: number; rows: number }>();
  private readonly attention = new Map<string, Exclude<AttentionKind, "none">>();
  private readonly listeners = new Set<() => void>();
  /** Whether the terminal tab is the one on screen. */
  private terminalVisible = true;
  private layout: LayoutNode | null = null;
  private activePaneId: string | null = null;
  private snapshot: TerminalSnapshot = {
    layout: null,
    sessions: [],
    activePaneId: null,
    activeSessionId: null,
    paneCount: 0,
  };
  private paneCounter = 0;
  private splitCounter = 0;
  private disposed = false;

  constructor(
    private config: MimirConfig,
    private readonly initialCwd = process.cwd(),
  ) {
    this.createSession({ cwd: this.initialCwd });
  }

  /** Apply a reloaded config; new sessions use it, live ones keep their shell. */
  updateConfig(config: MimirConfig): void {
    this.config = config;
  }

  // --- subscription -------------------------------------------------------

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): TerminalSnapshot => this.snapshot;

  private emit(): void {
    this.snapshot = this.buildSnapshot();
    for (const listener of this.listeners) listener();
  }

  private buildSnapshot(): TerminalSnapshot {
    const panes = this.layout ? flatten(this.layout) : [];
    const activePane = this.activePaneId ? panes.find((pane) => pane.paneId === this.activePaneId) : undefined;
    const sessions: TerminalSessionView[] = [];
    for (const pane of panes) {
      const runtime = this.runtimes.get(pane.sessionId);
      if (!runtime) continue;
      sessions.push({
        id: pane.sessionId,
        title: runtime.title,
        cwd: runtime.currentCwd(),
        exited: runtime.isExited,
        active: pane.paneId === activePane?.paneId,
        attention: this.attention.get(pane.sessionId) ?? "none",
      });
    }
    return {
      layout: this.layout,
      sessions,
      activePaneId: this.activePaneId,
      activeSessionId: activePane?.sessionId ?? null,
      paneCount: panes.length,
    };
  }

  // --- sessions -----------------------------------------------------------

  private spawnSession(
    cwd: string,
    size: { cols: number; rows: number },
    command?: { command: string; args: string[]; title?: string },
  ): string {
    const shell = command ?? resolveShell(this.config.terminal);
    const id = this.sessions.nextId();
    const runtime = new TerminalSession({
      id,
      shell: shell.command,
      args: shell.args,
      cwd,
      cols: Math.max(MIN_COLS, size.cols),
      rows: Math.max(MIN_ROWS, size.rows),
      env: childEnv(),
    });
    if (command?.title) runtime.title = command.title;
    this.attention.delete(id);
    // Record attention without touching the pane's own output path.
    runtime.onActivity((data) => this.noteActivity(id, data));
    // `exit` (or any command pane finishing) closes its own pane instead of
    // leaving a dead screen behind. Defer until the PTY callback has returned;
    // closePane disposes the same runtime.
    runtime.onExit(() => {
      queueMicrotask(() => {
        if (this.runtimes.get(id) !== runtime) return;
        const pane = this.layout ? flatten(this.layout).find((entry) => entry.sessionId === id) : null;
        if (pane) this.closePane(pane.paneId);
      });
    });
    this.runtimes.set(id, runtime);
    this.sessions.add({ id, tabId: "terminal", title: runtime.title, createdAt: runtime.startedAt });
    return id;
  }

  createSession(
    options: {
      cwd?: string;
      splitAxis?: SplitAxis;
      command?: { command: string; args: string[]; title?: string };
    } = {},
  ): PaneNode | null {
    const current = this.activePane();
    const currentSession = current ? this.runtimes.get(current.sessionId) : undefined;
    // A project directory can disappear between selections; a stale cwd must not
    // stop the shell from starting.
    const requested = options.cwd && existsSync(options.cwd) ? options.cwd : null;
    const cwd = requested ?? currentSession?.currentCwd() ?? this.initialCwd;
    const base = current ? (this.paneSizes.get(current.paneId) ?? { cols: 80, rows: 24 }) : { cols: 80, rows: 24 };
    const size =
      options.splitAxis === "row"
        ? { cols: Math.floor(base.cols / 2), rows: base.rows }
        : options.splitAxis === "column"
          ? { cols: base.cols, rows: Math.floor(base.rows / 2) }
          : base;

    const sessionId = this.spawnSession(cwd, size, options.command);
    const pane: PaneNode = { kind: "pane", paneId: this.nextPaneId(), sessionId };

    if (this.layout === null) {
      this.layout = pane;
    } else if (current) {
      this.layout = replaceLeaf(this.layout, current.paneId, pane, this.nextSplitId(), options.splitAxis ?? "column", 0.5);
    }
    this.activePaneId = pane.paneId;
    this.sessions.setActive(sessionId);
    this.emit();
    return pane;
  }

  /**
   * Ctrl+N: a new shell, shown beside the current one. It starts in the current
   * project when one is selected; existing shells keep their own directory.
   */
  newSession(cwd?: string): PaneNode | null {
    return this.createSession({ cwd });
  }

  splitActive(axis: SplitAxis): PaneNode | null {
    return this.createSession({ splitAxis: axis });
  }

  /**
   * Run an external tool in a new pane: how Notes opens Neovim, for example.
   * The tool gets a real PTY, exactly like a shell does.
   */
  openCommand(command: string, args: string[], options: OpenCommandOptions = {}): PaneNode | null {
    return this.createSession({
      cwd: options.cwd,
      splitAxis: options.splitAxis ?? "row",
      command: { command, args, title: options.title },
    });
  }

  closePane(paneId?: string): void {
    const targetId = paneId ?? this.activePaneId;
    if (!targetId || !this.layout) return;
    const pane = findPane(this.layout, targetId);
    if (!pane) return;

    const panesBefore = flatten(this.layout);
    const indexBefore = panesBefore.findIndex((item) => item.paneId === targetId);
    this.layout = removeLeaf(this.layout, targetId);
    this.destroySession(pane.sessionId);
    this.paneSizes.delete(targetId);

    if (this.layout === null) {
      this.activePaneId = null;
      this.sessions.setActive(null);
    } else if (this.activePaneId === targetId) {
      const remaining = flatten(this.layout);
      const next = remaining[Math.min(indexBefore, remaining.length - 1)] ?? remaining[0] ?? null;
      this.activePaneId = next?.paneId ?? null;
      if (next) this.sessions.setActive(next.sessionId);
    }
    this.emit();
  }

  closeActivePane(): void {
    this.closePane();
  }

  closeActiveSession(): void {
    this.closePane();
  }

  private destroySession(sessionId: string): void {
    const runtime = this.runtimes.get(sessionId);
    runtime?.dispose();
    this.runtimes.delete(sessionId);
    this.attention.delete(sessionId);
    this.sessions.remove(sessionId);
  }

  // --- attention ----------------------------------------------------------

  /**
   * Mark a session that produced output or rang the terminal bell while the
   * user was elsewhere. Emits only on the first change, so a busy background
   * pane does not re-render the interface on every byte.
   */
  private noteActivity(sessionId: string, data: Uint8Array): void {
    if (this.terminalVisible && sessionId === this.activeSessionId) return;
    const current = this.attention.get(sessionId);
    if (current === "bell") return;
    const kind: Exclude<AttentionKind, "none"> = data.includes(0x07) ? "bell" : "output";
    if (current === kind) return;
    this.attention.set(sessionId, kind);
    this.emit();
  }

  attentionFor(sessionId: string): AttentionKind {
    return this.attention.get(sessionId) ?? "none";
  }

  /** Clear badges for every visible session when the terminal tab is shown. */
  setTerminalVisible(visible: boolean): void {
    if (this.terminalVisible === visible) return;
    this.terminalVisible = visible;
    if (!visible) return;
    let changed = false;
    for (const session of this.attention.keys()) {
      if (session === this.activeSessionId) changed = this.attention.delete(session) || changed;
    }
    if (changed) this.emit();
  }

  renameSession(sessionId: string, title: string): void {
    const runtime = this.runtimes.get(sessionId);
    if (!runtime) return;
    const trimmed = title.trim();
    if (trimmed.length === 0) return;
    runtime.title = trimmed.slice(0, 60);
    this.sessions.rename(sessionId, runtime.title);
    this.emit();
  }

  renameActive(title: string): void {
    const pane = this.activePane();
    if (pane) this.renameSession(pane.sessionId, title);
  }

  // --- panes --------------------------------------------------------------

  private nextPaneId(): string {
    this.paneCounter += 1;
    return `pane-${this.paneCounter}`;
  }

  private nextSplitId(): string {
    this.splitCounter += 1;
    return `split-${this.splitCounter}`;
  }

  activePane(): PaneNode | null {
    if (!this.layout || !this.activePaneId) return null;
    return findPane(this.layout, this.activePaneId);
  }

  get activeSessionId(): string | null {
    return this.activePane()?.sessionId ?? null;
  }

  getSession(sessionId: string): TerminalSession | undefined {
    return this.runtimes.get(sessionId);
  }

  sessionForPane(paneId: string): TerminalSession | undefined {
    if (!this.layout) return undefined;
    const pane = findPane(this.layout, paneId);
    return pane ? this.runtimes.get(pane.sessionId) : undefined;
  }

  /** The pane currently showing a session, if any. */
  paneIdForSession(sessionId: string): string | null {
    if (!this.layout) return null;
    return flatten(this.layout).find((pane) => pane.sessionId === sessionId)?.paneId ?? null;
  }

  focusPane(paneId: string): void {
    if (!this.layout) return;
    const pane = findPane(this.layout, paneId);
    if (!pane) return;
    this.activePaneId = pane.paneId;
    this.sessions.setActive(pane.sessionId);
    this.attention.delete(pane.sessionId);
    this.emit();
  }

  /** Focus the pane that holds a session. */
  focusSession(sessionId: string): void {
    if (!this.layout) return;
    const pane = flatten(this.layout).find((item) => item.sessionId === sessionId);
    if (pane) this.focusPane(pane.paneId);
  }

  moveFocus(direction: Direction): void {
    if (!this.layout || !this.activePaneId) return;
    const rects = layoutRects(this.layout);
    const current = rects.get(this.activePaneId);
    if (!current) return;

    let best: { paneId: string; score: number; distance: number } | null = null;
    for (const [paneId, rect] of rects) {
      if (paneId === this.activePaneId) continue;
      const dx = rect.centerX - current.centerX;
      const dy = rect.centerY - current.centerY;
      const overlapsX = rect.left < current.right - 0.001 && rect.right > current.left + 0.001;
      const overlapsY = rect.top < current.bottom - 0.001 && rect.bottom > current.top + 0.001;

      let distance: number;
      if (direction === "left") {
        if (dx >= -0.001 || !overlapsY) continue;
        distance = -dx;
      } else if (direction === "right") {
        if (dx <= 0.001 || !overlapsY) continue;
        distance = dx;
      } else if (direction === "up") {
        if (dy >= -0.001 || !overlapsX) continue;
        distance = -dy;
      } else {
        if (dy <= 0.001 || !overlapsX) continue;
        distance = dy;
      }

      const score = Math.abs(direction === "left" || direction === "right" ? dy : dx);
      if (!best || distance < best.distance - 0.001 || (Math.abs(distance - best.distance) <= 0.001 && score < best.score)) {
        best = { paneId, score, distance };
      }
    }
    if (best) this.focusPane(best.paneId);
  }

  /** Grow/shrink the active pane along an axis by moving its nearest divider. */
  resizeActive(direction: Direction): void {
    const pane = this.activePane();
    if (!pane || !this.layout) return;
    const axis: SplitAxis = direction === "left" || direction === "right" ? "row" : "column";

    let node: LayoutNode | null = this.layout;
    let target: SplitNode | null = null;
    while (node && node.kind === "split") {
      if (node.axis === axis && (containsPane(node.first, pane.paneId) || containsPane(node.second, pane.paneId))) {
        target = node;
      }
      node = containsPane(node.first, pane.paneId) ? node.first : node.second;
    }
    if (!target) return;

    const inFirst = containsPane(target.first, pane.paneId);
    const grow = direction === "right" || direction === "down" ? inFirst : !inFirst;
    const ratio = clamp(target.ratio + (grow ? RESIZE_STEP : -RESIZE_STEP), MIN_RATIO, MAX_RATIO);
    if (ratio === target.ratio) return;
    target.ratio = ratio;
    this.emit();
  }

  cycleSession(delta: number): void {
    if (!this.layout) return;
    const panes = flatten(this.layout);
    if (panes.length < 2) return;
    const index = panes.findIndex((pane) => pane.paneId === this.activePaneId);
    const next = panes[(index + delta + panes.length) % panes.length];
    if (next) this.focusPane(next.paneId);
  }

  /** Record a pane's emulator size so new splits start with a sane grid. */
  notePaneSize(cols: number, rows: number, paneId = this.activePaneId): void {
    if (!paneId) return;
    this.paneSizes.set(paneId, { cols, rows });
  }

  /** True when closing this pane would kill a foreground job. */
  paneHasActiveWork(paneId?: string): boolean {
    const targetId = paneId ?? this.activePaneId;
    if (!targetId) return false;
    return this.sessionForPane(targetId)?.hasActiveWork() ?? false;
  }

  anyActiveWork(): boolean {
    for (const runtime of this.runtimes.values()) {
      if (runtime.hasActiveWork()) return true;
    }
    return false;
  }

  // --- persistence --------------------------------------------------------

  /** Snapshot the layout and every pane's live directory for a later restore. */
  serialize(): WorkspaceState | null {
    if (!this.layout) return null;
    return {
      version: 1,
      layout: this.serializeNode(this.layout),
      activePaneId: this.activePaneId,
    };
  }

  private serializeNode(node: LayoutNode): LayoutState {
    if (node.kind === "pane") {
      return {
        kind: "pane",
        paneId: node.paneId,
        cwd: this.runtimes.get(node.sessionId)?.currentCwd() ?? this.initialCwd,
      };
    }
    return {
      kind: "split",
      axis: node.axis,
      ratio: node.ratio,
      first: this.serializeNode(node.first),
      second: this.serializeNode(node.second),
    };
  }

  /** Rebuild a saved layout. Sessions are new shells in the saved directories. */
  restore(state: WorkspaceState): boolean {
    if (this.disposed || !isWorkspaceState(state)) return false;

    for (const runtime of this.runtimes.values()) runtime.dispose();
    this.runtimes.clear();
    this.sessions.removeAll();
    this.paneSizes.clear();
    this.attention.clear();
    this.layout = null;
    this.activePaneId = null;

    const layout = this.restoreNode(state.layout);
    if (!layout) return false;

    this.layout = layout;
    const panes = flatten(layout);
    const active = state.activePaneId ? panes.find((pane) => pane.paneId === state.activePaneId) : undefined;
    this.activePaneId = active?.paneId ?? panes[0]?.paneId ?? null;
    if (this.activePaneId) {
      const session = findPane(layout, this.activePaneId);
      if (session) this.sessions.setActive(session.sessionId);
    }
    this.emit();
    return true;
  }

  private restoreNode(state: LayoutState): LayoutNode | null {
    if (state.kind === "pane") {
      const cwd = state.cwd && existsSync(state.cwd) ? state.cwd : this.initialCwd;
      const sessionId = this.spawnSession(cwd, { cols: 80, rows: 24 });
      const paneId = state.paneId || this.nextPaneId();
      this.bumpCounters(paneId);
      return { kind: "pane", paneId, sessionId };
    }
    const first = this.restoreNode(state.first);
    const second = this.restoreNode(state.second);
    if (!first) return second;
    if (!second) return first;
    return {
      kind: "split",
      splitId: this.nextSplitId(),
      axis: state.axis === "row" ? "row" : "column",
      ratio: clamp(Number(state.ratio) || 0.5, MIN_RATIO, MAX_RATIO),
      first,
      second,
    };
  }

  /** Keep generated ids from colliding with ids adopted from a saved layout. */
  private bumpCounters(paneId: string): void {
    const match = /^pane-(\d+)$/.exec(paneId);
    if (match) this.paneCounter = Math.max(this.paneCounter, Number(match[1]) || 0);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const runtime of this.runtimes.values()) runtime.dispose();
    this.runtimes.clear();
    this.attention.clear();
    this.listeners.clear();
  }
}

/** Structural check for state read from disk. */
export function isWorkspaceState(value: unknown): value is WorkspaceState {
  const isState = (node: unknown, depth: number): node is LayoutState => {
    if (depth > 32 || typeof node !== "object" || node === null) return false;
    const candidate = node as Record<string, unknown>;
    if (candidate.kind === "pane") {
      return typeof candidate.paneId === "string" && typeof candidate.cwd === "string";
    }
    if (candidate.kind === "split") {
      return (
        (candidate.axis === "row" || candidate.axis === "column") &&
        typeof candidate.ratio === "number" &&
        isState(candidate.first, depth + 1) &&
        isState(candidate.second, depth + 1)
      );
    }
    return false;
  };

  if (typeof value !== "object" || value === null) return false;
  const state = value as Record<string, unknown>;
  if (state.version !== 1) return false;
  if (state.activePaneId !== null && typeof state.activePaneId !== "string") return false;
  return isState(state.layout, 0);
}

// --- layout helpers -------------------------------------------------------

export function flatten(node: LayoutNode): PaneNode[] {
  if (node.kind === "pane") return [node];
  return [...flatten(node.first), ...flatten(node.second)];
}

export function findPane(node: LayoutNode, paneId: string): PaneNode | null {
  if (node.kind === "pane") return node.paneId === paneId ? node : null;
  return findPane(node.first, paneId) ?? findPane(node.second, paneId);
}

export function containsPane(node: LayoutNode, paneId: string): boolean {
  return findPane(node, paneId) !== null;
}

function replaceLeaf(
  node: LayoutNode,
  paneId: string,
  replacement: PaneNode,
  splitId: string,
  axis: SplitAxis,
  ratio: number,
): LayoutNode {
  if (node.kind === "pane") {
    if (node.paneId !== paneId) return node;
    return {
      kind: "split",
      splitId,
      axis,
      ratio,
      first: node,
      second: replacement,
    };
  }
  return {
    ...node,
    first: replaceLeaf(node.first, paneId, replacement, splitId, axis, ratio),
    second: replaceLeaf(node.second, paneId, replacement, splitId, axis, ratio),
  };
}

function removeLeaf(node: LayoutNode, paneId: string): LayoutNode | null {
  if (node.kind === "pane") return node.paneId === paneId ? null : node;
  if (containsPane(node.first, paneId)) {
    const first = removeLeaf(node.first, paneId);
    return first === null ? node.second : { ...node, first };
  }
  if (containsPane(node.second, paneId)) {
    const second = removeLeaf(node.second, paneId);
    return second === null ? node.first : { ...node, second };
  }
  return node;
}

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  centerX: number;
  centerY: number;
}

/** Pane rectangles in normalized [0,1] space, proportional to the real layout. */
function layoutRects(node: LayoutNode): Map<string, Rect> {
  const rects = new Map<string, Rect>();
  const walk = (current: LayoutNode, left: number, top: number, right: number, bottom: number): void => {
    if (current.kind === "pane") {
      rects.set(current.paneId, {
        left,
        top,
        right,
        bottom,
        centerX: (left + right) / 2,
        centerY: (top + bottom) / 2,
      });
      return;
    }
    if (current.axis === "row") {
      const split = left + (right - left) * current.ratio;
      walk(current.first, left, top, split, bottom);
      walk(current.second, split, top, right, bottom);
    } else {
      const split = top + (bottom - top) * current.ratio;
      walk(current.first, left, top, right, split);
      walk(current.second, left, split, right, bottom);
    }
  };
  walk(node, 0, 0, 1, 1);
  return rects;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
