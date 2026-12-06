import { homedir } from "node:os";
import { basename } from "node:path";
import { childEnvironment } from "../../services/process/env";
import { currentWorkingDirectory, hasActiveChild } from "../../services/process/probes";
import { PtyProcess } from "../../services/process/pty";

export interface TerminalSessionOptions {
  id: string;
  shell: string;
  args: string[];
  cwd: string;
  cols: number;
  rows: number;
  env?: Record<string, string>;
}

/**
 * One interactive shell behind a real PTY.
 *
 * The session owns the process, not the view: it survives tab switches, and the
 * emulator on screen can be replaced without restarting the shell.
 */
export class TerminalSession {
  readonly id: string;
  readonly shell: string;
  readonly args: string[];
  readonly startedAt = Date.now();
  title: string;
  private readonly startCwd: string;
  private readonly pty: PtyProcess;
  private readonly dataListeners = new Set<(data: Uint8Array) => void>();
  private readonly activityListeners = new Set<(data: Uint8Array) => void>();
  private readonly exitListeners = new Set<(code: number | null) => void>();
  /** Output produced before a viewer attached (session created while hidden). */
  private pending: Uint8Array[] = [];
  private pendingBytes = 0;
  private disposed = false;
  private exited = false;
  private exitCode: number | null = null;
  private outputSeen = false;

  constructor(options: TerminalSessionOptions) {
    this.id = options.id;
    this.shell = options.shell;
    this.args = options.args;
    this.startCwd = options.cwd;
    this.title = defaultTitle(options.cwd);

    this.pty = PtyProcess.spawn({
      command: options.shell,
      args: options.args,
      cwd: options.cwd,
      cols: options.cols,
      rows: options.rows,
      // A direct integration PTY (flix-cli, lazydocker) has no shell to inherit
      // from, so an omitted env must not become an empty one.
      env: options.env ?? childEnvironment(),
      onData: (data) => this.handleData(data),
      onExit: (code) => this.handleExit(code),
    });
  }

  get pid(): number {
    return this.pty.pid;
  }

  get isExited(): boolean {
    return this.exited;
  }

  get status(): number | null {
    return this.exitCode;
  }

  /** Whether the child has produced any output yet. */
  get hasOutput(): boolean {
    return this.outputSeen;
  }

  /** Configured start directory. */
  get cwd(): string {
    return this.startCwd;
  }

  /** Live directory, read from the process rather than guessed. */
  currentCwd(): string {
    return currentWorkingDirectory(this.pid) ?? this.startCwd;
  }

  private handleData(data: Uint8Array): void {
    this.outputSeen = true;
    // Activity observers are separate from viewers: they must not consume the
    // buffered output a hidden pane still needs when it finally renders.
    for (const listener of this.activityListeners) listener(data);
    if (this.dataListeners.size === 0) {
      this.pending.push(data);
      this.pendingBytes += data.byteLength;
      // Bound the buffer for a pane that is never rendered.
      while (this.pendingBytes > 512 * 1024 && this.pending.length > 1) {
        const dropped = this.pending.shift();
        this.pendingBytes -= dropped?.byteLength ?? 0;
      }
      return;
    }
    for (const listener of this.dataListeners) listener(data);
  }

  private handleExit(code: number | null): void {
    if (this.exited) return;
    this.exited = true;
    this.exitCode = code;
    for (const listener of this.exitListeners) listener(code);
  }

  /** Observe output without consuming it. Used for attention badges. */
  onActivity(listener: (data: Uint8Array) => void): () => void {
    this.activityListeners.add(listener);
    return () => {
      this.activityListeners.delete(listener);
    };
  }

  onData(listener: (data: Uint8Array) => void): () => void {
    this.dataListeners.add(listener);
    if (this.pending.length > 0) {
      const buffered = this.pending;
      this.pending = [];
      this.pendingBytes = 0;
      for (const chunk of buffered) listener(chunk);
    }
    return () => {
      this.dataListeners.delete(listener);
    };
  }

  onExit(listener: (code: number | null) => void): () => void {
    this.exitListeners.add(listener);
    return () => {
      this.exitListeners.delete(listener);
    };
  }

  write(data: string | Uint8Array): void {
    this.pty.write(data);
  }

  resize(cols: number, rows: number): void {
    this.pty.resize(cols, rows);
  }

  /** True when something other than the shell itself is running. */
  hasActiveWork(): boolean {
    return !this.exited && hasActiveChild(this.pid);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.pty.dispose();
    this.dataListeners.clear();
    this.activityListeners.clear();
    this.pending = [];
    this.pendingBytes = 0;
  }
}

function defaultTitle(cwd: string): string {
  const home = homedir();
  if (cwd === home) return "~";
  const name = basename(cwd);
  return name.length > 0 ? name : cwd;
}
