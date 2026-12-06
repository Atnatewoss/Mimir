import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  listProjectCandidates,
  projectName,
  resolveProjectPath,
} from "../src/services/project/project";
import {
  currentProjectPath,
  loadProjectState,
  projectStorePath,
  recentProjectPaths,
  setCurrentProject,
} from "../src/services/project/store";

function workspace(): string {
  const root = mkdtempSync(join(tmpdir(), "mimir-project-"));
  mkdirSync(join(root, "mimir", ".git"), { recursive: true });
  mkdirSync(join(root, "sail3", ".git"), { recursive: true });
  mkdirSync(join(root, "trainamodel"), { recursive: true });
  writeFileSync(join(root, "notes.txt"), "not a directory");
  return root;
}

describe("project store", () => {
  test("selecting a project records it as current and recent", () => {
    const dir = mkdtempSync(join(tmpdir(), "mimir-project-state-"));
    const path = projectStorePath(dir);
    expect(loadProjectState(path)).toEqual({ version: 1, current: null, recent: [] });

    setCurrentProject("/work/mimir", path);
    expect(currentProjectPath(path)).toBe("/work/mimir");
    expect(recentProjectPaths(path)).toEqual(["/work/mimir"]);

    setCurrentProject("/work/sail3", path);
    expect(recentProjectPaths(path)).toEqual(["/work/sail3", "/work/mimir"]);
  });

  test("reselecting moves a project to the front without duplicating it", () => {
    const dir = mkdtempSync(join(tmpdir(), "mimir-project-state-"));
    const path = projectStorePath(dir);
    setCurrentProject("/work/mimir", path);
    setCurrentProject("/work/sail3", path);
    setCurrentProject("/work/mimir", path);
    expect(recentProjectPaths(path)).toEqual(["/work/mimir", "/work/sail3"]);
  });

  test("clearing keeps the recent list", () => {
    const dir = mkdtempSync(join(tmpdir(), "mimir-project-state-"));
    const path = projectStorePath(dir);
    setCurrentProject("/work/mimir", path);
    setCurrentProject(null, path);
    expect(currentProjectPath(path)).toBeNull();
    expect(recentProjectPaths(path)).toEqual(["/work/mimir"]);
  });

  test("a corrupt state file is ignored", () => {
    const dir = mkdtempSync(join(tmpdir(), "mimir-project-state-"));
    const path = projectStorePath(dir);
    writeFileSync(path, "{not json");
    expect(loadProjectState(path).current).toBeNull();
  });
});

describe("project resolution", () => {
  test("accepts an absolute directory and rejects files", () => {
    const root = workspace();
    expect(resolveProjectPath(join(root, "mimir"))).toBe(join(root, "mimir"));
    expect(resolveProjectPath(join(root, "notes.txt"))).toBeNull();
    expect(resolveProjectPath(join(root, "missing"))).toBeNull();
  });

  test("looks a bare name up below the configured parent", () => {
    const root = workspace();
    expect(resolveProjectPath("sail3", { root })).toBe(join(root, "sail3"));
    expect(resolveProjectPath("trainamodel", { root })).toBe(join(root, "trainamodel"));
    expect(resolveProjectPath("nope", { root, cwd: root })).toBeNull();
  });

  test("resolves relative and home-relative paths", () => {
    const root = workspace();
    expect(resolveProjectPath("./mimir", { cwd: root })).toBe(join(root, "mimir"));
    expect(resolveProjectPath("~", {})).not.toBeNull();
  });
});

describe("project candidates", () => {
  test("lists recents first, then checkouts below the parent", () => {
    const root = workspace();
    const recent = [join(root, "trainamodel")];
    const candidates = listProjectCandidates({ root, recent, current: join(root, "sail3") });
    expect(candidates.map((candidate) => candidate.name)).toEqual(["trainamodel", "mimir", "sail3"]);
    expect(candidates.find((candidate) => candidate.name === "sail3")?.current).toBe(true);
  });

  test("never repeats a project", () => {
    const root = workspace();
    const recent = [join(root, "mimir")];
    const candidates = listProjectCandidates({ root, recent });
    expect(candidates.filter((candidate) => candidate.name === "mimir")).toHaveLength(1);
  });

  test("names a project after its directory", () => {
    expect(projectName("/home/me/github/mimir")).toBe("mimir");
  });
});

describe("mimir project", () => {
  const entry = join(import.meta.dir, "..", "src", "index.tsx");

  async function run(args: string[], state: string) {
    const proc = Bun.spawn(["bun", "run", entry, ...args], {
      env: { ...process.env, XDG_STATE_HOME: state, XDG_CONFIG_HOME: state },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    return { stdout, stderr, code };
  }

  test(
    "selects, reports and clears the current project",
    async () => {
      const state = mkdtempSync(join(tmpdir(), "mimir-project-cli-"));
      const target = join(workspace(), "sail3");

      const selected = await run(["project", target], state);
      expect(selected.code).toBe(0);
      expect(selected.stdout).toContain(target);

      const reported = await run(["project"], state);
      expect(reported.stdout.trim()).toBe(target);

      const cleared = await run(["project", "--clear"], state);
      expect(cleared.code).toBe(0);
      expect(cleared.stdout).toContain("cleared");

      const empty = await run(["project"], state);
      expect(empty.stdout).toContain("no project selected");
    },
    30_000,
  );

  test(
    "rejects a folder that does not exist",
    async () => {
      const state = mkdtempSync(join(tmpdir(), "mimir-project-cli-"));
      const missing = await run(["project", "/definitely/not/here"], state);
      expect(missing.code).toBe(1);
      expect(missing.stderr).toContain("no folder");
    },
    30_000,
  );
});
