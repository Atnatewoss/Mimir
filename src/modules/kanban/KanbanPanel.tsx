import type { InputRenderable, KeyEvent, ScrollBoxRenderable } from "@opentui/core";
import { useKeyboard } from "@opentui/react";
import { useEffect, useRef, useState } from "react";
import { PromptDialog } from "../../app/overlays/PromptDialog";
import { theme } from "../../app/theme";
import {
  createKanbanTask,
  KANBAN_STATUSES,
  KANBAN_STATUS_LABELS,
  TASK_PRIORITIES,
  loadKanban,
  nextKanbanStatus,
  normalizeTags,
  parseTags,
  saveKanban,
  type KanbanStatus,
  type KanbanTask,
  type TaskPriority,
} from "../../services/kanban/kanban";

export interface KanbanPanelProps {
  active: boolean;
  onClose: () => void;
  onNotice: (message: string) => void;
}

type PromptState =
  | { kind: "new-title"; value: string }
  | { kind: "edit-title"; id: string; value: string }
  | { kind: "edit-tags"; id: string; value: string }
  | { kind: "edit-priority"; id: string; value: string }
  | { kind: "edit-due"; id: string; value: string }
  | { kind: "edit-project"; id: string; value: string }
  | { kind: "edit-description"; id: string; value: string };

function clip(value: string, max: number): string {
  if (max <= 1) return "…";
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function inStatus(tasks: KanbanTask[], status: KanbanStatus): KanbanTask[] {
  return tasks.filter((task) => task.status === status);
}

export function KanbanPanel({ active, onClose, onNotice }: KanbanPanelProps) {
  const [initial] = useState(() => loadKanban());
  const [tasks, setTasks] = useState<KanbanTask[]>(initial.tasks);
  const [column, setColumn] = useState<KanbanStatus>("todo");
  const [row, setRow] = useState(0);
  const [view, setView] = useState<"board" | "list">("board");
  const [listRow, setListRow] = useState(0);
  const [filter, setFilter] = useState("");
  const [filterFocused, setFilterFocused] = useState(false);
  const [prompt, setPrompt] = useState<PromptState | null>(null);
  const [error, setError] = useState<string | null>(initial.error);
  const [loadFailed] = useState(initial.error !== null);
  const tasksRef = useRef<KanbanTask[]>(initial.tasks);
  const scrollRefs = useRef<Partial<Record<KanbanStatus, ScrollBoxRenderable | null>>>({});
  const listRef = useRef<ScrollBoxRenderable | null>(null);
  const filterRef = useRef<InputRenderable | null>(null);

  const needle = filter.trim().toLowerCase();
  const visibleTasks = tasks.filter((task) =>
    !needle || `${task.title} ${task.project} ${task.tags.join(" ")} ${task.description}`.toLowerCase().includes(needle),
  );
  const currentTasks = inStatus(visibleTasks, column);
  const safeRow = Math.min(row, Math.max(0, currentTasks.length - 1));
  const safeListRow = Math.min(listRow, Math.max(0, visibleTasks.length - 1));
  const current = view === "list" ? visibleTasks[safeListRow] ?? null : currentTasks[safeRow] ?? null;

  // Follow the selection when a short column scrolls or a task changes column.
  useEffect(() => {
    if (!current) return;
    if (view === "list") listRef.current?.scrollChildIntoView(`kanban-task-${current.id}`, { align: "nearest", inset: 1 });
    else scrollRefs.current[column]?.scrollChildIntoView(`kanban-task-${current.id}`, { align: "nearest", inset: 1 });
  }, [column, current?.id, safeRow, safeListRow, tasks.length, view]);

  useEffect(() => {
    if (filterFocused) filterRef.current?.focus();
    else filterRef.current?.blur();
  }, [filterFocused]);

  function commit(next: KanbanTask[]): boolean {
    if (loadFailed) {
      setError("Kanban could not be read. Fix or move kanban.json; Mimir will not overwrite it.");
      return false;
    }
    try {
      saveKanban(next);
    } catch (cause) {
      const detail = `Could not save Kanban: ${message(cause)}`;
      setError(detail);
      onNotice("Could not save Kanban");
      return false;
    }
    tasksRef.current = next;
    setTasks(next);
    setError(null);
    return true;
  }

  /** Move the selection with the task so a status change stays visible. */
  function moveCurrentTo(status: KanbanStatus): void {
    if (!current) return;
    const id = current.id;
    const next = tasksRef.current.map((task) =>
      task.id === id ? { ...task, status, updatedAt: Date.now() } : task,
    );
    if (!commit(next)) return;
    setColumn(status);
    setRow(inStatus(next, status).findIndex((task) => task.id === id));
    setListRow(visibleTasks.findIndex((task) => task.id === id));
  }

  function moveColumn(delta: number): void {
    const index = KANBAN_STATUSES.indexOf(column);
    const target = KANBAN_STATUSES[Math.max(0, Math.min(KANBAN_STATUSES.length - 1, index + delta))];
    if (!target) return;
    setColumn(target);
    setRow(0);
  }

  function moveTask(delta: number): void {
    if (view === "list") setListRow((index) => Math.max(0, Math.min(visibleTasks.length - 1, index + delta)));
    else setRow((index) => Math.max(0, Math.min(currentTasks.length - 1, index + delta)));
  }

  function submitPrompt(): void {
    if (!prompt) return;

    if (prompt.kind === "new-title") {
      const title = prompt.value.trim();
      if (!title) {
        setError("Task title cannot be empty.");
        setPrompt(null);
        return;
      }
      const task = createKanbanTask(title);
      if (commit([...tasksRef.current, task])) {
        setColumn("todo");
        setRow(inStatus(tasksRef.current, "todo").length - 1);
        setListRow(tasksRef.current.findIndex((entry) => entry.id === task.id));
      }
      setPrompt(null);
      return;
    }

    if (prompt.kind === "edit-title") {
      const title = prompt.value.trim();
      if (title) {
        const id = prompt.id;
        const next = tasksRef.current.map((task) =>
          task.id === id ? { ...task, title: title.slice(0, 500), updatedAt: Date.now() } : task,
        );
        commit(next);
      }
      setPrompt(null);
      return;
    }

    const id = prompt.id;
    if (prompt.kind === "edit-tags") {
      const tags = normalizeTags(parseTags(prompt.value));
      const next = tasksRef.current.map((task) => (task.id === id ? { ...task, tags, updatedAt: Date.now() } : task));
      commit(next);
    } else if (prompt.kind === "edit-priority") {
      const priority = prompt.value.trim().toLowerCase();
      if (!(TASK_PRIORITIES as readonly string[]).includes(priority)) {
        setError("Priority must be low, normal, or high.");
        return;
      }
      const next = tasksRef.current.map((task) =>
        task.id === id ? { ...task, priority: priority as TaskPriority, updatedAt: Date.now() } : task,
      );
      commit(next);
    } else if (prompt.kind === "edit-due") {
      const value = prompt.value.trim();
      const date = value === "" ? null : new Date(`${value}T00:00:00Z`);
      if (value && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(date?.getTime()) || date?.toISOString().slice(0, 10) !== value)) {
        setError("Due date must be YYYY-MM-DD, or empty to clear it.");
        return;
      }
      const next = tasksRef.current.map((task) =>
        task.id === id ? { ...task, dueDate: value || null, updatedAt: Date.now() } : task,
      );
      commit(next);
    } else if (prompt.kind === "edit-project") {
      const project = prompt.value.trim().slice(0, 120);
      const next = tasksRef.current.map((task) =>
        task.id === id ? { ...task, project, updatedAt: Date.now() } : task,
      );
      commit(next);
    } else {
      const description = prompt.value.trim().slice(0, 12_000);
      const next = tasksRef.current.map((task) =>
        task.id === id ? { ...task, description, updatedAt: Date.now() } : task,
      );
      commit(next);
    }
    setPrompt(null);
  }

  function handleKey(key: KeyEvent): void {
    if (!active || key.eventType === "release") return;
    const name = key.name.toLowerCase();
    if (key.ctrl || key.meta || key.option) return;

    if (filterFocused) {
      key.stopPropagation();
      if (name === "escape" || name === "enter" || name === "return") {
        setFilterFocused(false);
      }
      return;
    }

    if (prompt) {
      if (name === "escape") {
        key.stopPropagation();
        setPrompt(null);
      }
      return;
    }

    // The board owns its local movement and edit keys while active.
    key.stopPropagation();

    if (name === "escape") {
      key.stopPropagation();
      onClose();
      return;
    }
    if (name === "[" || name === "]") {
      key.stopPropagation();
      setView((value) => value === "board" ? "list" : "board");
      return;
    }
    if (name === "h" || name === "left") {
      key.stopPropagation();
      moveColumn(-1);
      return;
    }
    if (name === "l" || name === "right") {
      key.stopPropagation();
      moveColumn(1);
      return;
    }
    if (name === "j" || name === "down") {
      key.stopPropagation();
      moveTask(1);
      return;
    }
    if (name === "k" || name === "up") {
      key.stopPropagation();
      moveTask(-1);
      return;
    }
    if (name === "/") {
      key.stopPropagation();
      setFilterFocused(true);
      return;
    }
    if (name === "n") {
      key.stopPropagation();
      setPrompt({ kind: "new-title", value: "" });
      return;
    }
    if (!current) return;

    if (name === "e") {
      key.stopPropagation();
      setPrompt({ kind: "edit-title", id: current.id, value: current.title });
      return;
    }
    if (name === "t") {
      key.stopPropagation();
      setPrompt({ kind: "edit-tags", id: current.id, value: current.tags.join(", ") });
      return;
    }
    if (name === "p") {
      key.stopPropagation();
      setPrompt({ kind: "edit-priority", id: current.id, value: current.priority });
      return;
    }
    if (name === "d") {
      key.stopPropagation();
      setPrompt({ kind: "edit-due", id: current.id, value: current.dueDate ?? "" });
      return;
    }
    if (name === "g") {
      key.stopPropagation();
      setPrompt({ kind: "edit-project", id: current.id, value: current.project });
      return;
    }
    if (name === "m") {
      key.stopPropagation();
      setPrompt({ kind: "edit-description", id: current.id, value: current.description });
      return;
    }
    if (name === "space" || name === " ") {
      key.stopPropagation();
      moveCurrentTo(nextKanbanStatus(current.status));
      return;
    }
    if (name === "x") {
      key.stopPropagation();
      moveCurrentTo("done");
    }
  }

  useKeyboard(handleKey);

  function renderColumn(status: KanbanStatus) {
    const entries = inStatus(visibleTasks, status);
    const activeColumn = column === status;
    return (
      <box key={status} flexDirection="column" flexGrow={1} minWidth={1} flexBasis={0} border borderStyle="rounded" borderColor={activeColumn ? theme.borderActive : theme.border} paddingLeft={1} paddingRight={1} paddingTop={1}>
        <box flexDirection="row" height={1}>
          <text fg={activeColumn ? theme.fgStrong : theme.muted}>{KANBAN_STATUS_LABELS[status]}</text>
          <box flexGrow={1} />
          <text fg={theme.dim}>{String(entries.length).padStart(2, "0")}</text>
        </box>
        <box height={1} />
        <scrollbox
          ref={(node) => {
            scrollRefs.current[status] = node;
          }}
          scrollY
          flexGrow={1}
          minHeight={1}
        >
          {entries.length === 0 ? <text fg={theme.dim}>No tasks</text> : null}
          {entries.map((task, index) => {
            const selected = activeColumn && index === safeRow;
            return (
              <box key={task.id} id={`kanban-task-${task.id}`} flexDirection="column" marginBottom={1} paddingLeft={1} paddingRight={1} backgroundColor={selected ? theme.accentSoft : theme.surfaceSoft}>
                <text fg={selected ? theme.fgStrong : theme.fg}>
                  {clip(task.title, 38)}
                </text>
                <text fg={theme.dim}>{task.priority === "normal" ? "" : task.priority.toUpperCase()}{task.dueDate ? `${task.priority === "normal" ? "" : " · "}${task.dueDate}` : ""}{task.tags.length ? `${task.priority === "normal" || task.dueDate ? " · " : ""}${clip(task.tags.map((tag) => `#${tag}`).join(" "), 26)}` : ""}</text>
                {task.project ? <text fg={theme.muted}>{clip(task.project, 38)}</text> : null}
              </box>
            );
          })}
        </scrollbox>
      </box>
    );
  }

  const board = (
    <box
      width="100%"
      height="100%"
      flexDirection="column"
      paddingLeft={2}
      paddingRight={2}
      paddingTop={1}
      paddingBottom={1}
    >
      <box flexDirection="row" height={1} flexShrink={0} alignItems="center">
        <text fg={theme.fgStrong}>Tasks</text>
        <box width={1} />
        <box onMouseDown={() => setView("board")} paddingLeft={1} paddingRight={1} backgroundColor={view === "board" ? theme.accentSoft : undefined}><text fg={view === "board" ? theme.fgStrong : theme.dim}>Board</text></box>
        <box onMouseDown={() => setView("list")} paddingLeft={1} paddingRight={1} backgroundColor={view === "list" ? theme.accentSoft : undefined}><text fg={view === "list" ? theme.fgStrong : theme.dim}>List</text></box>
        <box width={2} />
        <input ref={filterRef} value={filter} placeholder="/ filter tasks" onMouseDown={() => setFilterFocused(true)} onInput={setFilter} width={28}
          backgroundColor={theme.bg} focusedTextColor={theme.fg} cursorColor={theme.accent} />
        <box flexGrow={1} />
        <box onMouseDown={() => setPrompt({ kind: "new-title", value: "" })}>
          <text fg={theme.accent}>+ new task</text>
        </box>
      </box>
      <box height={1} />
      {view === "board" ? (
        <box flexDirection="row" flexGrow={1} minHeight={1} gap={1}>
          {KANBAN_STATUSES.map(renderColumn)}
        </box>
      ) : (
        <scrollbox ref={listRef} scrollY flexGrow={1} minHeight={1}>
          {visibleTasks.length === 0 ? <text fg={theme.dim}>No tasks</text> : null}
          {visibleTasks.map((task, index) => {
            const selected = index === safeListRow;
            return <box id={`kanban-task-${task.id}`} key={task.id} flexDirection="column" marginBottom={1}>
              <text fg={selected ? theme.fgStrong : theme.fg}>{selected ? "▌ " : "  "}{task.status.toUpperCase()} · {clip(task.title, 64)}</text>
              <text fg={theme.dim}>  {task.priority.toUpperCase()}{task.dueDate ? ` · due ${task.dueDate}` : ""}{task.project ? ` · ${task.project}` : ""}{task.tags.length ? ` · ${task.tags.map((tag) => `#${tag}`).join(" ")}` : ""}</text>
              {task.description ? <text fg={theme.muted}>  {clip(task.description.replace(/\s+/g, " "), 100)}</text> : null}
            </box>;
          })}
        </scrollbox>
      )}
      <box height={1} />
      <text fg={error ? theme.danger : theme.dim}>
        {error ?? "[ ] board/list · n new · / filter · j/k select · h/l columns · Space advance · e edit · x done · ? keys"}
      </text>
    </box>
  );

  if (!prompt) return board;

  const promptLabels: Record<PromptState["kind"], [string, string, string]> = {
    "new-title": ["new task", "Task title", "What needs doing?"],
    "edit-title": ["edit task", "Task title", "Task title"],
    "edit-tags": ["edit tags", "Comma-separated tags", "in-progress, work, follow-up"],
    "edit-priority": ["edit priority", "low, normal, or high", "normal"],
    "edit-due": ["edit due date", "YYYY-MM-DD, empty clears", "2026-12-31"],
    "edit-project": ["edit project", "Project name", "Project"],
    "edit-description": ["edit details", "Task details", "Add context or checklist"],
  };
  const [promptTitle, promptLabel, promptPlaceholder] = promptLabels[prompt.kind];

  return (
    <>
      {board}
      <PromptDialog
        title={promptTitle}
        label={promptLabel}
        placeholder={promptPlaceholder}
        value={prompt.value}
        onChange={(value) => setPrompt({ ...prompt, value })}
        onSubmit={submitPrompt}
      />
    </>
  );
}
