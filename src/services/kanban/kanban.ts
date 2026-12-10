import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { stateDirectory } from "../state/session-store";

export const KANBAN_STATUSES = ["todo", "in-progress", "done"] as const;
export type KanbanStatus = (typeof KANBAN_STATUSES)[number];
export const TASK_PRIORITIES = ["low", "normal", "high"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const KANBAN_STATUS_LABELS: Record<KanbanStatus, string> = {
  todo: "To do",
  "in-progress": "In progress",
  done: "Done",
};

export interface KanbanTask {
  id: string;
  title: string;
  status: KanbanStatus;
  tags: string[];
  priority: TaskPriority;
  dueDate: string | null;
  project: string;
  description: string;
  createdAt: number;
  updatedAt: number;
}

export interface KanbanLoadResult {
  tasks: KanbanTask[];
  error: string | null;
}

const TITLE_LIMIT = 500;
const TAG_LIMIT = 50;

export function kanbanPath(): string {
  return join(stateDirectory(), "kanban.json");
}

export function normalizeTags(values: string[]): string[] {
  const tags = values
    .map((value) => value.trim().replace(/^#+/, "").trim().toLowerCase())
    .filter(Boolean);
  return [...new Set(tags)].slice(0, TAG_LIMIT);
}

export function parseTags(value: string): string[] {
  return normalizeTags(value.split(","));
}

export function createKanbanTask(title: string, now = Date.now()): KanbanTask {
  const trimmed = title.trim();
  if (!trimmed) throw new Error("Task title cannot be empty.");
  return {
    id: randomUUID(),
    title: trimmed.slice(0, TITLE_LIMIT),
    status: "todo",
    tags: [],
    priority: "normal",
    dueDate: null,
    project: "",
    description: "",
    createdAt: now,
    updatedAt: now,
  };
}

export function nextKanbanStatus(status: KanbanStatus): KanbanStatus {
  const index = KANBAN_STATUSES.indexOf(status);
  return KANBAN_STATUSES[(index + 1) % KANBAN_STATUSES.length] ?? "todo";
}

function isStatus(value: unknown): value is KanbanStatus {
  return typeof value === "string" && (KANBAN_STATUSES as readonly string[]).includes(value);
}

function isPriority(value: unknown): value is TaskPriority {
  return typeof value === "string" && (TASK_PRIORITIES as readonly string[]).includes(value);
}

function normalizeDueDate(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}

function normalizeTask(raw: unknown): KanbanTask | null {
  if (typeof raw !== "object" || raw === null) return null;
  const entry = raw as Record<string, unknown>;
  const id = typeof entry.id === "string" ? entry.id.trim() : "";
  const title = typeof entry.title === "string" ? entry.title.trim() : "";
  if (!id || !title || title.length > TITLE_LIMIT || !isStatus(entry.status)) return null;
  if (!Array.isArray(entry.tags) || !entry.tags.every((tag) => typeof tag === "string")) return null;
  if (typeof entry.createdAt !== "number" || !Number.isFinite(entry.createdAt)) return null;
  if (typeof entry.updatedAt !== "number" || !Number.isFinite(entry.updatedAt)) return null;
  return {
    id,
    title,
    status: entry.status,
    tags: normalizeTags(entry.tags),
    priority: isPriority(entry.priority) ? entry.priority : "normal",
    dueDate: normalizeDueDate(entry.dueDate),
    project: typeof entry.project === "string" ? entry.project.trim().slice(0, 120) : "",
    description: typeof entry.description === "string" ? entry.description.slice(0, 12_000) : "",
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  };
}

function validateTasks(tasks: KanbanTask[]): KanbanTask[] {
  const checked = tasks.map((task) => {
    const normalized = normalizeTask(task);
    if (!normalized) throw new Error("Invalid Kanban task.");
    return normalized;
  });
  if (new Set(checked.map((task) => task.id)).size !== checked.length) throw new Error("Duplicate Kanban task id.");
  return checked;
}

export function loadKanban(path = kanbanPath()): KanbanLoadResult {
  try {
    if (!existsSync(path)) return { tasks: [], error: null };
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (typeof parsed !== "object" || parsed === null) throw new Error("invalid root");
    const root = parsed as Record<string, unknown>;
    if (root.version !== 1 || !Array.isArray(root.tasks)) throw new Error("invalid schema");
    const tasks = root.tasks.map(normalizeTask);
    if (tasks.some((task) => task === null)) throw new Error("invalid task");
    const checked = tasks.filter((task): task is KanbanTask => task !== null);
    if (new Set(checked.map((task) => task.id)).size !== checked.length) throw new Error("duplicate id");
    return { tasks: checked, error: null };
  } catch {
    return {
      tasks: [],
      error: "Kanban could not be read. Fix or move kanban.json; Mimir will not overwrite it.",
    };
  }
}

export function saveKanban(tasks: KanbanTask[], path = kanbanPath()): void {
  const checked = validateTasks(tasks);
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, `${JSON.stringify({ version: 1, tasks: checked }, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
  renameSync(temporary, path);
}
