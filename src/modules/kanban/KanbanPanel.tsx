import type { KeyEvent } from "@opentui/core";
import { useKeyboard } from "@opentui/react";
import { useRef, useState } from "react";
import { PromptDialog } from "../../app/overlays/PromptDialog";
import { theme } from "../../app/theme";
import {
  createKanbanTask,
  KANBAN_STATUSES,
  KANBAN_STATUS_LABELS,
  loadKanban,
  nextKanbanStatus,
  normalizeTags,
  parseTags,
  saveKanban,
  type KanbanStatus,
  type KanbanTask,
} from "../../services/kanban/kanban";

export interface KanbanPanelProps {
  onClose: () => void;
  onNotice: (message: string) => void;
}

type PromptState =
  | { kind: "new-title"; value: string }
  | { kind: "edit-title"; id: string; value: string }
  | { kind: "edit-tags"; id: string; value: string };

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

export function KanbanPanel({ onClose, onNotice }: KanbanPanelProps) {
  const [initial] = useState(() => loadKanban());
  const [tasks, setTasks] = useState<KanbanTask[]>(initial.tasks);
  const [column, setColumn] = useState<KanbanStatus>("todo");
  const [row, setRow] = useState(0);
  const [prompt, setPrompt] = useState<PromptState | null>(null);
  const [error, setError] = useState<string | null>(initial.error);
  const [loadFailed] = useState(initial.error !== null);
  const tasksRef = useRef<KanbanTask[]>(initial.tasks);

  const currentTasks = inStatus(tasks, column);
  const safeRow = Math.min(row, Math.max(0, currentTasks.length - 1));
  const current = currentTasks[safeRow] ?? null;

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

  function patchCurrent(patch: Partial<Pick<KanbanTask, "title" | "status" | "tags">>): void {
    if (!current) return;
    const id = current.id;
    const next = tasksRef.current.map((task) =>
      task.id === id ? { ...task, ...patch, updatedAt: Date.now() } : task,
    );
    commit(next);
  }

  function moveColumn(delta: number): void {
    const index = KANBAN_STATUSES.indexOf(column);
    const target = KANBAN_STATUSES[Math.max(0, Math.min(KANBAN_STATUSES.length - 1, index + delta))];
    if (!target) return;
    setColumn(target);
    setRow(0);
  }

  function moveTask(delta: number): void {
    setRow((index) => Math.max(0, Math.min(currentTasks.length - 1, index + delta)));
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
    const tags = normalizeTags(parseTags(prompt.value));
    const next = tasksRef.current.map((task) => (task.id === id ? { ...task, tags, updatedAt: Date.now() } : task));
    commit(next);
    setPrompt(null);
  }

  function handleKey(key: KeyEvent): void {
    if (key.eventType === "release") return;
    const name = key.name.toLowerCase();
    if (key.ctrl || key.meta || key.option) return;

    if (prompt) {
      if (name === "escape") {
        key.stopPropagation();
        setPrompt(null);
      }
      return;
    }

    if (name === "escape") {
      key.stopPropagation();
      onClose();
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
    if (name === "space" || name === " ") {
      key.stopPropagation();
      patchCurrent({ status: nextKanbanStatus(current.status) });
      return;
    }
    if (name === "x") {
      key.stopPropagation();
      patchCurrent({ status: "done" });
    }
  }

  useKeyboard(handleKey);

  function renderColumn(status: KanbanStatus) {
    const entries = inStatus(tasks, status);
    const activeColumn = column === status;
    return (
      <box key={status} flexDirection="column" flexGrow={1} minWidth={1} flexBasis={0}>
        <text fg={activeColumn ? theme.accent : theme.fgStrong}>
          {KANBAN_STATUS_LABELS[status]} ({entries.length})
        </text>
        <box height={1} />
        <scrollbox scrollY flexGrow={1} minHeight={1}>
          {entries.length === 0 ? <text fg={theme.dim}>empty</text> : null}
          {entries.map((task, index) => {
            const selected = activeColumn && index === safeRow;
            const tags = task.tags.length ? task.tags.map((tag) => `#${tag}`).join(" ") : "no tags";
            return (
              <box key={task.id} flexDirection="column" marginBottom={1}>
                <text fg={selected ? theme.fgStrong : theme.fg}>
                  {selected ? "▌ " : "  "}
                  {clip(task.title, 42)}
                </text>
                <text fg={theme.dim}>  {clip(tags, 44)}</text>
              </box>
            );
          })}
        </scrollbox>
      </box>
    );
  }

  const board = (
    <box
      position="absolute"
      left={0}
      top={0}
      width="100%"
      height="100%"
      flexDirection="column"
      backgroundColor={theme.surface}
      zIndex={10}
      paddingLeft={2}
      paddingRight={2}
      paddingTop={1}
      paddingBottom={1}
      title=" Kanban "
      titleColor={theme.accent}
      titleAlignment="left"
      border
      borderStyle="single"
      borderColor={theme.borderActive}
    >
      <box flexDirection="row" flexGrow={1} minHeight={1} gap={1}>
        {KANBAN_STATUSES.map(renderColumn)}
      </box>
      <box height={1} />
      <text fg={error ? theme.danger : theme.dim}>
        {error ?? "h/l columns · j/k tasks · space move · n new · e title · t tags · x done · Esc close"}
      </text>
      <text fg={theme.dim}>comma-separated tags · saved locally · to do / in progress / done</text>
    </box>
  );

  if (!prompt) return board;

  const promptTitle =
    prompt.kind === "new-title" ? "new task" : prompt.kind === "edit-title" ? "edit task" : "edit tags";
  const promptLabel =
    prompt.kind === "edit-tags" ? "Comma-separated tags" : prompt.kind === "edit-title" ? "Task title" : "Task title";

  return (
    <>
      {board}
      <PromptDialog
        title={promptTitle}
        label={promptLabel}
        placeholder={prompt.kind === "edit-tags" ? "in-progress, work, follow-up" : "What needs doing?"}
        value={prompt.value}
        onChange={(value) => setPrompt({ ...prompt, value })}
        onSubmit={submitPrompt}
      />
    </>
  );
}