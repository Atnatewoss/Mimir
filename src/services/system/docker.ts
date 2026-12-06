/**
 * Docker, read through the CLI the machine already has.
 *
 * The CLI is the contract: it respects DOCKER_HOST and context the user set up,
 * needs no daemon socket parsing of our own, and gives the same answers as the
 * commands they would type. Nothing here runs on a timer - the Containers view
 * calls these only while it is visible.
 */

export interface DockerContainer {
  id: string;
  name: string;
  image: string;
  state: string;
  status: string;
  ports: string;
  createdAt: string;
  running: boolean;
  paused: boolean;
}

export interface DockerStats {
  cpuPercent: string;
  memoryUsage: string;
  memoryPercent: string;
  netIo: string;
  blockIo: string;
  pids: string;
}

export interface DockerSnapshot {
  ok: boolean;
  containers: DockerContainer[];
  stats: Map<string, DockerStats>;
  /** Human-readable failure, already stripped of docker's wrapping. */
  error: string | null;
  /** True when the docker executable itself is missing. */
  missing: boolean;
}

interface CommandResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  missing: boolean;
}

const EMPTY: DockerSnapshot = {
  ok: false,
  containers: [],
  stats: new Map(),
  error: null,
  missing: false,
};

async function docker(args: string[], timeoutMs = 6000): Promise<CommandResult> {
  let proc: ReturnType<typeof Bun.spawn>;
  try {
    proc = Bun.spawn(["docker", ...args], {
      stdout: "pipe",
      stderr: "pipe",
      stdin: "ignore",
      env: process.env,
    });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    return { ok: false, stdout: "", stderr: message, missing: /ENOENT|not found/i.test(message) };
  }

  const timer = setTimeout(() => {
    try {
      proc.kill();
    } catch {
      // Already gone.
    }
  }, timeoutMs);

  try {
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout as ReadableStream).text(),
      new Response(proc.stderr as ReadableStream).text(),
      proc.exited,
    ]);
    return { ok: code === 0, stdout, stderr, missing: code === 127 };
  } finally {
    clearTimeout(timer);
  }
}

/** The first line of a docker error, without the "see 'docker...'" tail. */
export function friendlyError(stderr: string, fallback = "Docker is not responding."): string {
  const line = stderr
    .split("\n")
    .map((entry) => entry.trim())
    .find((entry) => entry.length > 0);
  return (line ?? fallback).slice(0, 160);
}

export function parseContainerLine(line: string): DockerContainer | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    return null;
  }
  const id = typeof raw.ID === "string" ? raw.ID : "";
  const name = typeof raw.Names === "string" ? raw.Names.split(",")[0]!.trim() : "";
  if (!id || !name) return null;
  const state = typeof raw.State === "string" ? raw.State.trim() : "";
  return {
    id,
    name,
    image: typeof raw.Image === "string" ? raw.Image : "",
    state,
    status: typeof raw.Status === "string" ? raw.Status : "",
    ports: typeof raw.Ports === "string" ? raw.Ports : "",
    createdAt: typeof raw.CreatedAt === "string" ? raw.CreatedAt : "",
    running: state === "running",
    paused: state === "paused",
  };
}

export function parseStatsLine(line: string): { key: string; stats: DockerStats } | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    return null;
  }
  const name = typeof raw.Name === "string" ? raw.Name : "";
  const id = typeof raw.ID === "string" ? raw.ID : "";
  if (!name && !id) return null;
  const text = (value: unknown): string => (typeof value === "string" ? value : "");
  return {
    key: name || id,
    stats: {
      cpuPercent: text(raw.CPUPerc),
      memoryUsage: text(raw.MemUsage),
      memoryPercent: text(raw.MemPerc),
      netIo: text(raw.NetIO),
      blockIo: text(raw.BlockIO),
      pids: text(raw.PIDs),
    },
  };
}

/** Running containers only, in name order. */
export function sortContainers(list: DockerContainer[]): DockerContainer[] {
  return [...list].sort((a, b) => {
    if (a.running !== b.running) return a.running ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

/** A short, theme-friendly state word. */
export function containerStateLabel(container: DockerContainer): string {
  switch (container.state) {
    case "running":
      return "running";
    case "paused":
      return "paused";
    case "restarting":
      return "restarting";
    case "exited":
      return "exited";
    case "created":
      return "created";
    case "dead":
      return "dead";
    default:
      return container.state || "unknown";
  }
}

function statsKey(container: DockerContainer): string {
  return container.name;
}

export async function readContainers(options: { stats?: boolean } = {}): Promise<DockerSnapshot> {
  const list = await docker(["ps", "-a", "--format", "{{json .}}"], 8000);
  if (!list.ok) {
    return {
      ...EMPTY,
      error: friendlyError(list.stderr),
      missing: list.missing,
    };
  }

  const containers = list.stdout
    .split("\n")
    .map(parseContainerLine)
    .filter((entry): entry is DockerContainer => entry !== null);

  let stats = new Map<string, DockerStats>();
  if (options.stats !== false && containers.some((entry) => entry.running)) {
    const measured = await docker(["stats", "--no-stream", "--format", "{{json .}}"], 12000);
    if (measured.ok) {
      stats = new Map<string, DockerStats>();
      for (const line of measured.stdout.split("\n")) {
        const parsed = parseStatsLine(line);
        if (parsed) stats.set(parsed.key, parsed.stats);
      }
    }
  }

  return {
    ok: true,
    containers: sortContainers(containers),
    stats,
    error: null,
    missing: false,
  };
}

export function statsFor(snapshot: DockerSnapshot, container: DockerContainer): DockerStats | null {
  return snapshot.stats.get(statsKey(container)) ?? null;
}

export async function containerLogs(name: string, tail = 200): Promise<{ ok: boolean; text: string; error: string | null }> {
  // No --timestamps: most containers already print their own, and docker's
  // prefix makes every line wrap in a narrow pane.
  const result = await docker(["logs", "--tail", String(tail), name], 8000);
  if (!result.ok && !result.stdout) {
    return { ok: false, text: "", error: friendlyError(result.stderr, "No logs available.") };
  }
  // docker writes the container's stderr to its own stderr; merge them in order
  // the tool reported them rather than dropping half the output.
  const text = [result.stderr, result.stdout].filter((part) => part.length > 0).join("");
  return { ok: true, text, error: null };
}

export type ContainerAction = "start" | "stop" | "restart" | "pause" | "unpause" | "remove";

const ACTION_LABELS: Record<ContainerAction, string> = {
  start: "Starting",
  stop: "Stopping",
  restart: "Restarting",
  pause: "Pausing",
  unpause: "Resuming",
  remove: "Removing",
};

export function actionLabel(action: ContainerAction): string {
  return ACTION_LABELS[action];
}

export async function containerAction(
  action: ContainerAction,
  name: string,
): Promise<{ ok: boolean; error: string | null }> {
  const args =
    action === "remove"
      ? ["rm", name]
      : action === "unpause"
        ? ["unpause", name]
        : [action, name];
  const result = await docker(args, 30000);
  if (!result.ok) return { ok: false, error: friendlyError(result.stderr, `Could not ${action} ${name}.`) };
  return { ok: true, error: null };
}

/** The shell used by `e`; sh is the one image almost every container carries. */
export const EXEC_SHELL = "sh";
