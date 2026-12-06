import type { InputRenderable, ScrollBoxRenderable } from "@opentui/core";
import { useModuleKeyboard, useModuleSize } from "../../app/modules/hooks";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ModuleProps } from "../../app/modules/types";
import { theme } from "../../app/theme";
import { formatBytes } from "../../services/system/sample";
import {
  sampleProcesses,
  sortProcesses,
  stateLabel,
  type ProcessSnapshot,
  type ProcessSort,
} from "../../services/system/processes";

const SAMPLE_MS = 2000;
const SORT_LABELS: Record<ProcessSort, string> = { cpu: "CPU", memory: "memory", name: "name", pid: "PID" };

function clip(value: string, max: number): string {
  if (max <= 1) return "…";
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

/**
 * Native module: a read-only task list from /proc. It never sends signals, so
 * nothing here can end a process by accident; use the shell for that.
 */
export function ProcessesView({ active, onHelp, onNotice }: ModuleProps) {
  const { width } = useModuleSize(active);
  const [snapshot, setSnapshot] = useState<ProcessSnapshot | null>(null);
  const [sort, setSort] = useState<ProcessSort>("cpu");
  const [selected, setSelected] = useState(0);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const inputRef = useRef<InputRenderable | null>(null);
  const listRef = useRef<ScrollBoxRenderable | null>(null);
  const previous = useRef<ProcessSnapshot | null>(null);
  const compact = width < 100;

  useEffect(() => {
    if (!active) {
      previous.current = null;
      return;
    }
    let cancelled = false;
    const tick = () => {
      const next = sampleProcesses(previous.current);
      previous.current = next;
      if (!cancelled) setSnapshot(next);
    };
    tick();
    const timer = setInterval(tick, SAMPLE_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [active]);

  useEffect(() => {
    if (searching && active) inputRef.current?.focus();
    else inputRef.current?.blur();
  }, [active, searching]);

  const filtered = useMemo(() => {
    if (!snapshot) return [];
    const needle = query.trim().toLowerCase();
    const matches = needle
      ? snapshot.processes.filter((entry) =>
          `${entry.name} ${entry.command} ${entry.pid} ${entry.user}`.toLowerCase().includes(needle),
        )
      : snapshot.processes;
    return sortProcesses(matches, sort);
  }, [query, snapshot, sort]);

  const current = filtered[Math.min(selected, Math.max(0, filtered.length - 1))];

  useEffect(() => {
    setSelected((index) => Math.min(index, Math.max(0, filtered.length - 1)));
  }, [filtered.length]);

  useEffect(() => {
    if (!active || !current) return;
    listRef.current?.scrollChildIntoView(`process-${selected}`, { align: "nearest" });
  }, [active, current, selected]);

  useModuleKeyboard(active, (key) => {
    if (!active || key.eventType === "release") return;
    const name = key.name.toLowerCase();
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
    if (name === "j" || name === "down") {
      key.stopPropagation();
      setSelected((index) => Math.min(filtered.length - 1, index + 1));
      return;
    }
    if (name === "k" || name === "up") {
      key.stopPropagation();
      setSelected((index) => Math.max(0, index - 1));
      return;
    }
    if (name === "g" && !key.shift) {
      key.stopPropagation();
      setSelected(0);
      return;
    }
    if (name === "g" && key.shift) {
      key.stopPropagation();
      setSelected(Math.max(0, filtered.length - 1));
      return;
    }
    if (name === "s") {
      key.stopPropagation();
      const order: ProcessSort[] = ["cpu", "memory", "name", "pid"];
      const next = order[(order.indexOf(sort) + 1) % order.length]!;
      setSort(next);
      setSelected(0);
      onNotice(`Sorted by ${SORT_LABELS[next]}`);
      return;
    }
    if (name === "r") {
      key.stopPropagation();
      const next = sampleProcesses(previous.current);
      previous.current = next;
      setSnapshot(next);
      return;
    }
  });

  if (!snapshot) {
    return (
      <box flexGrow={1} alignItems="center" justifyContent="center">
        <text fg={theme.muted}>Reading the process table…</text>
      </box>
    );
  }

  const pidWidth = 7;
  const cpuWidth = 6;
  const memWidth = 9;
  const userWidth = compact ? 0 : 10;
  const nameWidth = Math.max(12, width - pidWidth - cpuWidth - memWidth - userWidth - (compact ? 24 : 30));

  return (
    <box flexGrow={1} flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1}>
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.fgStrong}>Processes</text>
        <box width={2} />
        <text fg={theme.dim}>
          {snapshot.processes.length} tasks · {snapshot.threads} threads · sorted by {SORT_LABELS[sort]}
        </text>
        <box flexGrow={1} />
        <text fg={theme.dim}>s sort · / filter · r refresh</text>
      </box>
      <text fg={theme.muted} flexShrink={0}>
        Live CPU share from two samples. Read-only: Mimir never sends signals.
      </text>

      <box height={1} flexShrink={0} />

      {searching ? (
        <box flexDirection="row" height={1} flexShrink={0}>
          <text fg={theme.accent}>› </text>
          <input
            ref={inputRef}
            flexGrow={1}
            value={query}
            placeholder="Filter by name, command, PID or user"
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

      <box flexDirection="row" height={1} flexShrink={0}>
        <box width={pidWidth} flexShrink={0}>
          <text fg={theme.dim}>PID</text>
        </box>
        <box width={cpuWidth} flexShrink={0}>
          <text fg={theme.dim}>CPU%</text>
        </box>
        <box width={memWidth} flexShrink={0}>
          <text fg={theme.dim}>MEM</text>
        </box>
        {userWidth ? (
          <box width={userWidth} flexShrink={0}>
            <text fg={theme.dim}>USER</text>
          </box>
        ) : null}
        <text fg={theme.dim}>COMMAND</text>
      </box>

      <box flexGrow={1} minHeight={1}>
        <scrollbox ref={listRef} flexGrow={1} scrollY>
          {filtered.map((entry, index) => {
            const selectedRow = index === selected;
            return (
              <box
                key={entry.pid}
                id={`process-${index}`}
                flexDirection="row"
                height={1}
                backgroundColor={selectedRow ? theme.surface : undefined}
                onMouseDown={() => setSelected(index)}
              >
                <box width={pidWidth} flexShrink={0}>
                  <text fg={selectedRow ? theme.accent : theme.dim}>{entry.pid}</text>
                </box>
                <box width={cpuWidth} flexShrink={0}>
                  <text fg={entry.cpuPercent >= 50 ? theme.warning ?? theme.accent : theme.fg}>
                    {entry.cpuPercent.toFixed(1)}
                  </text>
                </box>
                <box width={memWidth} flexShrink={0}>
                  <text fg={theme.muted}>{formatBytes(entry.memoryBytes)}</text>
                </box>
                {userWidth ? (
                  <box width={userWidth} flexShrink={0}>
                    <text fg={theme.dim}>{clip(entry.user, userWidth - 1)}</text>
                  </box>
                ) : null}
                <text fg={selectedRow ? theme.fgStrong : theme.fg}>
                  {clip(entry.name, nameWidth)}
                  <span fg={theme.dim}>{` · ${stateLabel(entry.state)}`}</span>
                </text>
              </box>
            );
          })}
          {filtered.length === 0 ? <text fg={theme.muted}>No processes match this filter.</text> : null}
        </scrollbox>
      </box>

      <box height={1} flexShrink={0} />
      <box flexDirection="column" flexShrink={0}>
        <text fg={theme.dim}>{current ? `PID ${current.pid} · ${clip(current.command, Math.max(20, width - 20))}` : ""}</text>
        <text fg={theme.dim}>j k move · s sort · / filter · r refresh · ? keys</text>
      </box>
    </box>
  );
}
