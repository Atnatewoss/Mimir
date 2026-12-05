/**
 * Thin wrapper around Bun's native PTY support (`Bun.spawn({ terminal })`).
 *
 * Bun allocates a real pseudo-terminal, so the child sees `isatty() === true`,
 * keeps its own job control, and behaves like a shell started from a terminal.
 */

export interface PtyOptions {
  command: string;
  args?: string[];
  cwd: string;
  env?: Record<string, string>;
  cols: number;
  rows: number;
  onData: (data: Uint8Array) => void;
  onExit?: (code: number | null) => void;
}

type SpawnedProcess = ReturnType<typeof Bun.spawn>;

export class PtyProcess {
  readonly pid: number;
  private readonly encoder = new TextEncoder();
  private disposed = false;
  private exited = false;
  private exitCode: number | null = null;

  constructor(
    private readonly proc: SpawnedProcess,
    private readonly terminal: Bun.Terminal,
    private readonly options: PtyOptions,
  ) {
    this.pid = proc.pid;
  }

  static spawn(options: PtyOptions): PtyProcess {
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(options.env ?? {})) {
      if (typeof value === "string") env[key] = value;
    }

    let self: PtyProcess | null = null;
    const proc = Bun.spawn([options.command, ...(options.args ?? [])], {
      cwd: options.cwd,
      env,
      // A separate session gives the PTY its own foreground process group, so
      // signals can be delivered to the whole job on shutdown.
      detached: true,
      terminal: {
        cols: options.cols,
        rows: options.rows,
        name: "xterm-256color",
        data: (_terminal, data) => {
          if (self && !self.disposed) options.onData(data);
        },
        exit: (_terminal, code) => {
          if (self) self.markExited(code ?? null);
        },
      },
    });

    const terminal = proc.terminal;
    if (!terminal) {
      throw new Error(`Could not attach a PTY to ${options.command}`);
    }

    self = new PtyProcess(proc, terminal, options);
    proc.exited.then((code) => self?.markExited(code ?? null)).catch(() => self?.markExited(null));
    return self;
  }

  private markExited(code: number | null): void {
    if (this.exited) return;
    this.exited = true;
    this.exitCode = code;
    this.options.onExit?.(code);
  }

  get isExited(): boolean {
    return this.exited;
  }

  get status(): number | null {
    return this.exitCode;
  }

  write(data: string | Uint8Array): void {
    if (this.disposed || this.exited) return;
    try {
      this.terminal.write(typeof data === "string" ? this.encoder.encode(data) : data);
    } catch {
      // The child may have gone away between the check and the write.
    }
  }

  resize(cols: number, rows: number): void {
    if (this.disposed || this.exited) return;
    const safeCols = Math.max(1, Math.floor(cols));
    const safeRows = Math.max(1, Math.floor(rows));
    try {
      this.terminal.resize(safeCols, safeRows);
    } catch {
      // Resizing a closed PTY is a no-op.
    }
  }

  /** Terminate the whole PTY job, then release the terminal handle. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    // The child was spawned detached, so signal the process group first. This
    // reaches foreground jobs (editors, pagers) as well as the shell.
    try {
      process.kill(-this.pid, "SIGHUP");
    } catch {
      try {
        this.proc.kill("SIGHUP");
      } catch {
        // Already gone.
      }
    }

    try {
      this.terminal.close();
    } catch {
      // Closing a PTY twice is safe to ignore.
    }

    const force = setTimeout(() => {
      if (this.proc.killed || this.exited) return;
      try {
        process.kill(-this.pid, "SIGKILL");
      } catch {
        try {
          this.proc.kill("SIGKILL");
        } catch {
          // Already gone.
        }
      }
    }, 400);
    force.unref?.();
  }
}
