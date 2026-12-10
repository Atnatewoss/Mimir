import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createKanbanTask,
  KANBAN_STATUSES,
  loadKanban,
  nextKanbanStatus,
  normalizeTags,
  parseTags,
  saveKanban,
  type KanbanTask,
} from "../src/services/kanban/kanban";

function scratch(): string {
  return mkdtempSync(join(tmpdir(), "mimir-kanban-"));
}

test("kanban tags are trimmed, stripped, lowercased and de-duplicated", () => {
  expect(parseTags(" Work, #in-progress, work, ,FOLLOW-UP ")).toEqual(["work", "in-progress", "follow-up"]);
  expect(normalizeTags(["In progress", "in progress", " done "])).toEqual(["in progress", "done"]);
});

test("kanban has to do, in-progress and done statuses", () => {
  expect(KANBAN_STATUSES).toEqual(["todo", "in-progress", "done"]);
  expect(nextKanbanStatus("todo")).toBe("in-progress");
  expect(nextKanbanStatus("in-progress")).toBe("done");
  expect(nextKanbanStatus("done")).toBe("todo");
});

test("kanban tasks persist atomically and reload", () => {
  const path = join(scratch(), "state", "kanban.json");
  const task: KanbanTask = {
    ...createKanbanTask("  Write release notes  ", 100),
    status: "in-progress",
    tags: normalizeTags(["Work", "#in-progress", "work"]),
    updatedAt: 200,
  };

  saveKanban([task], path);

  expect(loadKanban(path)).toEqual({ tasks: [task], error: null });
  expect(readFileSync(path, "utf8")).toContain('"version": 1');
});

test("empty task titles are rejected", () => {
  expect(() => createKanbanTask("   ")).toThrow("Task title cannot be empty.");
});

test("corrupt kanban data is reported and not overwritten", () => {
  const path = join(scratch(), "kanban.json");
  writeFileSync(path, "{ not json");

  const loaded = loadKanban(path);

  expect(loaded.tasks).toEqual([]);
  expect(loaded.error).toContain("Mimir will not overwrite it");
  expect(readFileSync(path, "utf8")).toBe("{ not json");
});
