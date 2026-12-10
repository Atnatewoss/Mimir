import { afterAll, expect, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KanbanPanel } from "../src/modules/kanban/KanbanPanel";

const directory = mkdtempSync(join(tmpdir(), "mimir-kanban-ui-"));
const previousStateHome = process.env.XDG_STATE_HOME;
process.env.XDG_STATE_HOME = directory;

afterAll(() => {
  if (previousStateHome === undefined) delete process.env.XDG_STATE_HOME;
  else process.env.XDG_STATE_HOME = previousStateHome;
});

test("kanban keyboard creates a tagged in-progress task", async () => {
  let closed = 0;
  const notices: string[] = [];
  const setup = await testRender(
    <KanbanPanel active onClose={() => (closed += 1)} onNotice={(message) => notices.push(message)} />,
    { width: 110, height: 32 },
  );
  const { mockInput, renderOnce, captureCharFrame } = setup;

  const waitFor = async (predicate: (frame: string) => boolean, tries = 50): Promise<string> => {
    let frame = "";
    for (let i = 0; i < tries; i += 1) {
      await renderOnce();
      frame = captureCharFrame();
      if (predicate(frame)) return frame;
      await Bun.sleep(10);
    }
    return frame;
  };

  try {
    await renderOnce();

    await mockInput.pressKey("n");
    await renderOnce();
    await mockInput.pasteBracketedText("Review Kanban board");
    await renderOnce();
    await mockInput.pressEnter();
    await waitFor((frame) => frame.includes("Review Kanban board") && !frame.includes("new task"));

    await mockInput.pressKey("t");
    await renderOnce();
    await mockInput.pasteBracketedText("work, in-progress");
    await renderOnce();
    await mockInput.pressEnter();
    await waitFor((frame) => frame.includes("#work #in-progress") && !frame.includes("edit tags"));

    await mockInput.pressKey("]");
    await waitFor((frame) => frame.includes("TODO · Review Kanban board"));
    await mockInput.pressKey("[");

    await mockInput.pressKey(" ");
    await waitFor((frame) => frame.includes("In progress (1)"));

    const saved = JSON.parse(readFileSync(join(directory, "mimir", "kanban.json"), "utf8")) as {
      version: number;
      tasks: Array<{ title: string; status: string; tags: string[] }>;
    };
    expect(saved.version).toBe(1);
    expect(saved.tasks).toHaveLength(1);
    expect(saved.tasks[0]).toMatchObject({
      title: "Review Kanban board",
      status: "in-progress",
      tags: ["work", "in-progress"],
    });
    expect(notices).toEqual([]);

    await mockInput.pressEscape();
    await Bun.sleep(100);
    await renderOnce();
    expect(closed).toBe(1);
  } finally {
    setup.renderer.destroy();
  }
});
