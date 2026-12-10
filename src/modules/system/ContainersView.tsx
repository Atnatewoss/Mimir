import type { InputRenderable, ScrollBoxRenderable } from "@opentui/core";
import { useModuleKeyboard, useModuleSize } from "../../app/modules/hooks";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { homedir } from "node:os";
import type { ModuleProps } from "../../app/modules/types";
import { theme } from "../../app/theme";
import { TerminalPane } from "../terminal/TerminalPane";
import { TerminalSession } from "../terminal/TerminalSession";
import {
  LAZYDOCKER_INSTALL,
  LAZYDOCKER_SCOPE,
  lazydockerStatus,
} from "../../services/system/lazydocker";
import {
  actionLabel,
  containerAction,
  containerLogs,
  containerStateLabel,
  EXEC_SHELL,
  readContainers,
  statsFor,
  type ContainerAction,
  type DockerContainer,
  type DockerSnapshot,
} from "../../services/system/docker";

const SAMPLE_MS = 4000;
const LOG_MS = 3000;
const LOG_TAIL = 200;

type ResourceView = { kind: "terminal"; session: TerminalSession } | { kind: "missing" };

function clip(value: string, max: number): string {
  if (max <= 1) return "…";
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

function stateColor(container: DockerContainer): string {
  if (container.state === "running") return theme.success ?? theme.accent;
  if (container.state === "paused" || container.state === "restarting") return theme.warning ?? theme.accent;
  if (container.state === "dead") return theme.danger;
  return theme.dim;
}

function shortImage(image: string): string {
  // Drop the registry host so "ghcr.io/org/app:tag" stays readable in a column.
  const withoutRegistry = image.replace(/^[a-z0-9.-]+\.[a-z]{2,}\//i, "");
  return withoutRegistry.replace(/^library\//, "");
}

/**
 * Docker containers, in the shape of a control room rather than a dashboard.
 *
 * The list is live but the actions are deliberate: start/stop/pause/restart are
 * one key, removal asks first, and nothing is ever force-removed. Logs follow
 * the selection, because that is what trips people up in a terminal.
 */
export function ContainersView({ active, config, workspace, onNotice, onHelp, onOpenTerminal }: ModuleProps) {
  const { width, height } = useModuleSize(active);
  const [snapshot, setSnapshot] = useState<DockerSnapshot | null>(null);
  const [showAll, setShowAll] = useState(true);
  const [selected, setSelected] = useState(0);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [logs, setLogs] = useState<string>("");
  const [logError, setLogError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<DockerContainer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resources, setResources] = useState<ResourceView | null>(null);
  const resourcesRef = useRef<ResourceView | null>(null);
  const inputRef = useRef<InputRenderable | null>(null);
  const listRef = useRef<ScrollBoxRenderable | null>(null);
  const logRef = useRef<ScrollBoxRenderable | null>(null);
  const wide = width >= 112 && height >= 26;

  useEffect(() => {
    resourcesRef.current = resources;
  }, [resources]);

  // A lazydocker that outlives the view would keep a PTY and a daemon client.
  useEffect(
    () => () => {
      const current = resourcesRef.current;
      resourcesRef.current = null;
      if (current?.kind === "terminal") current.session.dispose();
    },
    [],
  );

  useEffect(() => {
    if (resources?.kind !== "terminal") return;
    const session = resources.session;
    return session.onExit(() => {
      // A manual close already cleared the view; do not report it twice.
      if (resourcesRef.current?.kind !== "terminal" || resourcesRef.current.session !== session) return;
      resourcesRef.current = null;
      session.dispose();
      setResources(null);
      onNotice("lazydocker closed · back to Containers");
    });
  }, [onNotice, resources]);

  const closeResources = useCallback(() => {
    const current = resourcesRef.current;
    if (!current) return;
    resourcesRef.current = null;
    if (current.kind === "terminal") current.session.dispose();
    setResources(null);
    onNotice(current.kind === "terminal" ? "lazydocker closed · back to Containers" : "Back to containers");
  }, [onNotice]);

  const openResources = useCallback(() => {
    const status = lazydockerStatus();
    if (!status.available || !status.path) {
      setResources({ kind: "missing" });
      return;
    }
    const session = new TerminalSession({
      id: `lazydocker-${Date.now().toString(36)}`,
      shell: status.path,
      args: [],
      cwd: homedir(),
      cols: Math.max(40, width - 8),
      rows: Math.max(12, height - 8),
    });
    setResources({ kind: "terminal", session });
    onNotice("lazydocker opened inside Containers");
  }, [height, onNotice, width]);

  const refresh = useCallback(async () => {
    const next = await readContainers();
    setSnapshot(next);
    setError(next.ok ? null : next.error);
    return next;
  }, []);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let inFlight = false;
    const tick = async () => {
      // `docker stats` can take a moment on a busy daemon; never stack calls.
      if (inFlight) return;
      inFlight = true;
      try {
        const next = await readContainers();
        if (cancelled) return;
        setSnapshot(next);
        setError(next.ok ? null : next.error);
      } finally {
        inFlight = false;
      }
    };
    void tick();
    const timer = setInterval(() => void tick(), SAMPLE_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [active]);

  useEffect(() => {
    if (searching && active) inputRef.current?.focus();
    else inputRef.current?.blur();
  }, [active, searching]);

  const visible = useMemo(() => {
    if (!snapshot) return [];
    const needle = query.trim().toLowerCase();
    return snapshot.containers.filter((container) => {
      if (!showAll && !container.running) return false;
      if (!needle) return true;
      return `${container.name} ${container.image} ${container.state} ${container.id}`
        .toLowerCase()
        .includes(needle);
    });
  }, [query, showAll, snapshot]);

  const current = visible[Math.min(selected, Math.max(0, visible.length - 1))];
  const currentStats = current && snapshot ? statsFor(snapshot, current) : null;

  useEffect(() => {
    setSelected((index) => Math.min(index, Math.max(0, visible.length - 1)));
  }, [visible.length]);

  useEffect(() => {
    if (!active || !current) return;
    listRef.current?.scrollChildIntoView(`container-${selected}`, { align: "nearest" });
  }, [active, current, selected]);

  useEffect(() => {
    if (!active || !current) {
      setLogs("");
      setLogError(null);
      return;
    }
    let cancelled = false;
    const load = async () => {
      const result = await containerLogs(current.name, LOG_TAIL);
      if (cancelled) return;
      setLogs(result.text);
      setLogError(result.error);
      queueMicrotask(() => logRef.current?.scrollTo(Infinity));
    };
    void load();
    const timer = setInterval(() => void load(), LOG_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [active, current?.id]);

  const act = useCallback(
    async (action: ContainerAction, container: DockerContainer) => {
      setBusy(container.name);
      const result = await containerAction(action, container.name);
      setBusy(null);
      if (!result.ok) {
        onNotice(result.error ?? `Could not ${action} ${container.name}`);
        setError(result.error);
        return;
      }
      onNotice(`${actionLabel(action)} ${container.name}`);
      await refresh();
    },
    [onNotice, refresh],
  );

  useModuleKeyboard(active, (key) => {
    if (!active || key.eventType === "release") return;
    const name = key.name.toLowerCase();

    if (resourcesRef.current) {
      // lazydocker owns the keyboard, except for the same escape hatch Movies
      // uses when a full-screen program is waiting on its own keys.
      if (key.ctrl && key.meta && name === "x") {
        key.stopPropagation();
        closeResources();
      } else if (resourcesRef.current.kind === "missing" && name === "escape") {
        key.stopPropagation();
        closeResources();
      } else if (resourcesRef.current.kind === "missing" && name === "r") {
        key.stopPropagation();
        closeResources();
        openResources();
      }
      return;
    }

    if (confirmRemove) {
      key.stopPropagation();
      if (name === "y") {
        const target = confirmRemove;
        setConfirmRemove(null);
        void act("remove", target);
      } else if (name === "n" || name === "escape") {
        setConfirmRemove(null);
        onNotice("Removal cancelled");
      }
      return;
    }

    if (searching) {
      if (name === "escape") {
        key.stopPropagation();
        setSearching(false);
        setQuery("");
        inputRef.current?.blur();
      }
      return;
    }

    if (name === "?") {
      key.stopPropagation();
      onHelp();
      return;
    }
    if (name === "/") {
      key.stopPropagation();
      setSearching(true);
      return;
    }
    if (name === "l") {
      key.stopPropagation();
      openResources();
      return;
    }
    if (name === "j" || name === "down") {
      key.stopPropagation();
      setSelected((index) => Math.min(visible.length - 1, index + 1));
      return;
    }
    if (name === "k" || name === "up") {
      key.stopPropagation();
      setSelected((index) => Math.max(0, index - 1));
      return;
    }
    if (name === "g") {
      key.stopPropagation();
      setSelected(key.shift ? Math.max(0, visible.length - 1) : 0);
      return;
    }
    if (name === "a") {
      key.stopPropagation();
      setShowAll((value) => !value);
      setSelected(0);
      onNotice(showAll ? "Showing running containers" : "Showing all containers");
      return;
    }
    if (name === "r" && !key.shift) {
      key.stopPropagation();
      void refresh();
      onNotice("Container list refreshed");
      return;
    }
    if (!current) return;
    if (name === "s") {
      key.stopPropagation();
      void act(current.running ? "stop" : "start", current);
      return;
    }
    if (name === "p") {
      key.stopPropagation();
      if (current.paused) void act("unpause", current);
      else if (current.running) void act("pause", current);
      else onNotice(`${current.name} is not running`);
      return;
    }
    if (name === "r" && key.shift) {
      key.stopPropagation();
      if (current.running) void act("restart", current);
      else onNotice(`${current.name} is not running`);
      return;
    }
    if (name === "x") {
      key.stopPropagation();
      if (current.running) {
        onNotice(`Stop ${current.name} before removing it`);
        return;
      }
      setConfirmRemove(current);
      return;
    }
    if (name === "e") {
      key.stopPropagation();
      if (!current.running) {
        onNotice(`${current.name} is not running`);
        return;
      }
      const pane = workspace.openCommand("docker", ["exec", "-it", current.name, EXEC_SHELL], {
        title: `${current.name} · ${EXEC_SHELL}`,
        splitAxis: "row",
      });
      if (pane) {
        onOpenTerminal();
        onNotice(`Opened a shell in ${current.name}`);
      } else {
        onNotice("Could not open a terminal pane");
      }
      return;
    }
  });

  if (resources?.kind === "terminal") {
    return (
      <box flexGrow={1} flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1}>
        <box flexDirection="row" height={1} flexShrink={0}>
          <text fg={theme.accent}>LAZYDOCKER</text>
          <text fg={theme.dim}> · resources</text>
          <box flexGrow={1} />
          {width >= 96 ? <text fg={theme.muted}>{LAZYDOCKER_SCOPE}</text> : null}
          <box width={2} />
          <box onMouseDown={closeResources}>
            <text fg={theme.dim}>× close</text>
          </box>
        </box>
        <text fg={theme.muted} flexShrink={0}>
          {width >= 100
            ? "images, volumes, networks and Compose live here · Esc backs out of its menus · Ctrl+Alt+X closes"
            : "Esc backs out of its menus · Ctrl+Alt+X closes"}
        </text>
        <box height={1} flexShrink={0} />
        <box
          flexGrow={1}
          minHeight={1}
          border
          borderStyle="rounded"
          borderColor={theme.borderActive}
          backgroundColor={theme.bg}
          paddingLeft={1}
          paddingRight={1}
        >
          <TerminalPane
            session={resources.session}
            active={active}
            scrollbackBytes={config.terminal.scrollbackBytes}
            newSession={config.keyboard.newSession}
            onResize={() => {}}
            onReady={() => () => {}}
          />
        </box>
      </box>
    );
  }

  if (resources?.kind === "missing") {
    return (
      <box flexGrow={1} flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1}>
        <box flexDirection="row" height={1} flexShrink={0}>
          <text fg={theme.fgStrong}>Resources</text>
          <text fg={theme.dim}> · lazydocker</text>
          <box flexGrow={1} />
          <text fg={theme.warning ?? theme.muted}>not installed</text>
        </box>
        <box height={1} flexShrink={0} />
        <box
          border
          borderStyle="rounded"
          borderColor={theme.border}
          paddingLeft={2}
          paddingRight={2}
          paddingTop={1}
          paddingBottom={1}
          flexDirection="column"
        >
          <text fg={theme.fg}>
            Images, volumes, networks and Compose projects are left to lazydocker.
          </text>
          <text fg={theme.muted}>Containers keeps the container loop · builds stay with docker compose.</text>
          <box height={1} flexShrink={0} />
          <text fg={theme.dim}>Install lazydocker, then press r to check again:</text>
          {LAZYDOCKER_INSTALL.map((line) => (
            <text key={line} fg={theme.muted}>
              {line}
            </text>
          ))}
          <box height={1} flexShrink={0} />
          <text fg={theme.dim}>lazydocker uses the same Docker CLI, DOCKER_HOST and contexts as Mimir.</text>
        </box>
        <box height={1} flexShrink={0} />
        <text fg={theme.dim}>Esc back · r recheck · ? keys</text>
      </box>
    );
  }

  if (!snapshot) {
    return (
      <box flexGrow={1} alignItems="center" justifyContent="center">
        <text fg={theme.muted}>Reading Docker…</text>
      </box>
    );
  }

  if (!snapshot.ok) {
    return (
      <box flexGrow={1} flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1}>
        <box flexDirection="row" height={1}>
          <text fg={theme.fgStrong}>Containers</text>
          <box width={2} />
          <text fg={theme.danger}>Docker is not reachable</text>
        </box>
        <box height={1} />
        <box border borderStyle="rounded" borderColor={theme.border} paddingLeft={2} paddingRight={2} paddingTop={1} paddingBottom={1} flexDirection="column">
          <text fg={theme.fg}>{error ?? snapshot.error ?? "Docker did not answer."}</text>
          <box height={1} />
          <text fg={theme.muted}>
            {snapshot.missing
              ? "The docker executable was not found on PATH. Install Docker Engine or the Docker CLI, then press r."
              : "Start the Docker service (systemctl start docker), check docker context, or set DOCKER_HOST. Press r to try again."}
          </text>
          <box height={1} />
          <text fg={theme.dim}>r retry · ? keys</text>
        </box>
      </box>
    );
  }

  const running = snapshot.containers.filter((container) => container.running).length;
  const total = snapshot.containers.length;
  const nameWidth = wide ? 18 : 16;
  const stateWidth = 10;
  const cpuWidth = 6;
  const memWidth = 9;

  const list = (
    <box flexGrow={1} minWidth={1} flexDirection="column">
      <box flexDirection="row" height={1} flexShrink={0}>
        <box width={nameWidth} flexShrink={0}>
          <text fg={theme.dim}> NAME</text>
        </box>
        <box width={stateWidth} flexShrink={0}>
          <text fg={theme.dim}>STATE</text>
        </box>
        <box width={cpuWidth} flexShrink={0}>
          <text fg={theme.dim}>CPU</text>
        </box>
        <box width={memWidth} flexShrink={0}>
          <text fg={theme.dim}>MEM</text>
        </box>
        <text fg={theme.dim}>IMAGE</text>
      </box>

      <box flexGrow={1} minHeight={1}>
        <scrollbox ref={listRef} flexGrow={1} scrollY>
          {visible.map((container, index) => {
            const rowSelected = index === selected;
            const stats = statsFor(snapshot, container);
            return (
              <box
                key={container.id}
                id={`container-${index}`}
                flexDirection="row"
                height={1}
                backgroundColor={rowSelected ? theme.surface : undefined}
                onMouseDown={() => setSelected(index)}
              >
                <box width={nameWidth} flexShrink={0}>
                  <text fg={rowSelected ? theme.fgStrong : theme.fg}>
                    <span fg={rowSelected ? theme.accent : theme.dim}>{rowSelected ? "▌" : " "}</span>
                    {busy === container.name ? "…" : clip(container.name, nameWidth - 2)}
                  </text>
                </box>
                <box width={stateWidth} flexShrink={0}>
                  <text fg={stateColor(container)}>{clip(containerStateLabel(container), stateWidth - 1)}</text>
                </box>
                <box width={cpuWidth} flexShrink={0}>
                  <text fg={theme.muted}>{container.running ? (stats?.cpuPercent ?? "-") : "-"}</text>
                </box>
                <box width={memWidth} flexShrink={0}>
                  <text fg={theme.muted}>{container.running ? (stats?.memoryUsage.split(" / ")[0] ?? "-") : "-"}</text>
                </box>
                <text fg={theme.dim}>
                  {clip(shortImage(container.image), Math.max(8, width - nameWidth - stateWidth - cpuWidth - memWidth - (wide ? 42 : 26)))}
                </text>
              </box>
            );
          })}
          {visible.length === 0 ? (
            <text fg={theme.muted}>{showAll ? "No containers." : "No running containers. Press a for all."}</text>
          ) : null}
        </scrollbox>
      </box>
    </box>
  );

  const detail = current ? (
    <box flexDirection="column" flexGrow={1} minWidth={1}>
      <box height={1} flexShrink={0} />
      <text fg={theme.fgStrong}>{clip(current.name, Math.max(12, width - 46))}</text>
      <text fg={stateColor(current)}>{clip(current.status || containerStateLabel(current), Math.max(12, width - 46))}</text>
      <box height={1} flexShrink={0} />
      <Detail label="IMAGE" value={shortImage(current.image)} />
      <Detail label="CPU" value={currentStats?.cpuPercent ?? "-"} />
      <Detail label="MEM" value={currentStats ? `${currentStats.memoryUsage} (${currentStats.memoryPercent})` : "-"} />
      <Detail label="NET" value={currentStats?.netIo ?? "-"} />
      <Detail label="PIDS" value={currentStats?.pids ?? "-"} />
      <Detail label="PORTS" value={current.ports || "none"} />
      <Detail label="CREATED" value={current.createdAt} />
    </box>
  ) : (
    <text fg={theme.muted}>Select a container.</text>
  );

  const logPanel = (
    <box flexDirection="column" flexGrow={1} minHeight={4} border borderStyle="rounded" borderColor={theme.border} paddingLeft={1} paddingRight={1}>
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.dim}>LOGS</text>
        <box width={1} />
        <text fg={theme.dim}>tail {LOG_TAIL} · {current?.name ?? "none"}</text>
        <box flexGrow={1} />
        <text fg={theme.dim}>auto-follow</text>
      </box>
      <scrollbox ref={logRef} flexGrow={1} scrollY>
        {logError ? (
          <text fg={theme.warning ?? theme.muted}>{logError}</text>
        ) : logs.length > 0 ? (
          <text fg={theme.muted}>{logs.replace(/\n$/, "")}</text>
        ) : (
          <text fg={theme.dim}>{current ? "No log output yet." : ""}</text>
        )}
      </scrollbox>
    </box>
  );

  return (
    <box flexGrow={1} flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1}>
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.fgStrong}>Containers</text>
        <box width={2} />
        <text fg={theme.dim}>
          {running} running · {total} total · {showAll ? "all" : "running only"}
        </text>
        <box flexGrow={1} />
        <text fg={theme.dim}>a all/running · s start/stop · e exec · l resources · ? keys</text>
      </box>
              <text fg={theme.muted} flexShrink={0}>
        Docker CLI · p pause · R restart · x remove · / filter · r refresh · l lazydocker
      </text>

      <box height={1} flexShrink={0} />

      {searching ? (
        <box flexDirection="row" height={1} flexShrink={0}>
          <text fg={theme.accent}>› </text>
          <input
            ref={inputRef}
            flexGrow={1}
            value={query}
            placeholder="Filter by name, image, state or ID"
            onInput={setQuery}
            backgroundColor={theme.bg}
            focusedTextColor={theme.fg}
            cursorColor={theme.accent}
          />
        </box>
      ) : query ? (
        <text fg={theme.dim} flexShrink={0}>
          filter: {query}
        </text>
      ) : (
        <box height={1} flexShrink={0} />
      )}

      {wide ? (
        <box flexDirection="row" flexGrow={1} minHeight={1} gap={2}>
          <box flexGrow={3} flexBasis={0} minWidth={1} flexDirection="column">
            {list}
            <box height={1} flexShrink={0} />
            {logPanel}
          </box>
          <box flexGrow={2} flexBasis={0} minWidth={1} flexDirection="column">
            {detail}
          </box>
        </box>
      ) : (
        <box flexDirection="column" flexGrow={1} minHeight={1}>
          <box height={Math.max(6, Math.floor(height / 3))} flexShrink={0} flexDirection="column">
            {list}
          </box>
          <box height={1} flexShrink={0} />
          {detail}
          <box height={1} flexShrink={0} />
          {logPanel}
        </box>
      )}

      <box height={1} flexShrink={0} />
      <box flexDirection="row" height={1} flexShrink={0}>
        {confirmRemove ? (
          <>
            <text fg={theme.danger}>Remove {confirmRemove.name}? </text>
            <text fg={theme.fg}>y confirm · n cancel</text>
          </>
        ) : (
          <>
            <text fg={theme.dim}>
              {error ? `! ${clip(error, Math.max(20, width - 24))}` : "j k move · s start/stop · p pause · R restart · x remove · e exec · l resources"}
            </text>
            <box flexGrow={1} />
            <text fg={theme.dim}>docker cli</text>
          </>
        )}
      </box>
    </box>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <box flexDirection="row" height={1}>
      <box width={9} flexShrink={0}>
        <text fg={theme.dim}>{label}</text>
      </box>
      <box flexGrow={1} minWidth={1}>
        <text fg={theme.fg}>{value}</text>
      </box>
    </box>
  );
}
