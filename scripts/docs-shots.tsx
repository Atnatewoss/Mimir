/**
 * Render each Mimir section to an SVG image for the docs site.
 *
 * The docs show what the interface looks like, so the pictures are produced
 * from the real views rather than drawn by hand: the app is mounted in the
 * OpenTUI test renderer, driven with the same keys a person would press, and
 * the captured frame (text plus colours) is written out as vector art. Run it
 * with `bun scripts/docs-shots.tsx`; it writes `docs/public/shots/*.svg`.
 */

import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testRender } from "@opentui/react/test-utils";
import type { CapturedFrame, CapturedSpan } from "@opentui/core";
import { App } from "../src/app/App";
import { DEFAULT_CONFIG, type MimirConfig } from "../src/core/config";
import { theme } from "../src/app/theme";
import { TerminalWorkspace } from "../src/modules/terminal/terminal-manager";

// Browser tabs, history and cookies persist under XDG_STATE_HOME. The shots are
// of a fresh new tab, so the run gets its own state directory instead of
// inheriting whatever the machine was last browsing.
process.env.XDG_STATE_HOME = join(tmpdir(), "mimir-docs-state");

// Narrow enough that the text stays readable when the image is scaled into the
// docs column, wide enough that every section keeps its two-pane layout.
const WIDTH = 110;
const HEIGHT = 30;
const CELL = 8;
const LINE = 17;
const FONT_SIZE = 13;

interface Shot {
  name: string;
  /** Keys to press before the frame is captured. */
  keys: Array<
    | { type: "key"; name: string; modifiers?: { meta?: boolean; ctrl?: boolean } }
    | { type: "text"; text: string }
    | { type: "enter" }
  >;
  /** Extra time for live data to arrive before the capture. */
  settleMs?: number;
}

const SHOTS: Shot[] = [
  {
    name: "terminal",
    keys: [
      { type: "text", text: "ls" },
      { type: "enter" },
      { type: "text", text: "git log --oneline -4" },
      { type: "enter" },
    ],
    settleMs: 1200,
  },
  { name: "system", keys: [{ type: "key", name: "2", modifiers: { meta: true } }], settleMs: 500 },
  {
    name: "processes",
    keys: [
      { type: "key", name: "2", modifiers: { meta: true } },
      { type: "key", name: "]" },
    ],
    settleMs: 500,
  },
  {
    name: "containers",
    keys: [
      { type: "key", name: "2", modifiers: { meta: true } },
      { type: "key", name: "]" },
      { type: "key", name: "]" },
    ],
    settleMs: 500,
  },
  {
    name: "network",
    keys: [
      { type: "key", name: "2", modifiers: { meta: true } },
      { type: "key", name: "]" },
      { type: "key", name: "]" },
      { type: "key", name: "]" },
    ],
    settleMs: 600,
  },
  { name: "files", keys: [{ type: "key", name: "3", modifiers: { meta: true } }], settleMs: 500 },
  {
    name: "browser",
    keys: [{ type: "key", name: "4", modifiers: { meta: true } }],
    // Icons come from the network the first time and from the cache after, so
    // give the grid a moment to paint them.
    settleMs: 3000,
  },
  {
    name: "notes",
    keys: [
      { type: "key", name: "5", modifiers: { meta: true } },
      // Move off the journal so the pane shows a note instead of an empty day.
      { type: "key", name: "j" },
    ],
    settleMs: 700,
  },
  { name: "movies", keys: [{ type: "key", name: "6", modifiers: { meta: true } }], settleMs: 900 },
  {
    name: "settings",
    keys: [
      { type: "key", name: "p", modifiers: { meta: true } },
      { type: "text", text: "settings" },
      { type: "enter" },
    ],
    settleMs: 400,
  },
  {
    name: "identities",
    keys: [
      { type: "key", name: "p", modifiers: { meta: true } },
      { type: "text", text: "identities" },
      { type: "enter" },
    ],
    settleMs: 600,
  },
];

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function rgb(span: RGBA): { css: string; alpha: number } {
  const [r, g, b, a] = span.toInts();
  return { css: `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`, alpha: a };
}

interface Run {
  x: number;
  width: number;
  text: string;
  fg: string;
  bg: string | null;
}

type RGBA = CapturedSpan["fg"];

/** Merge neighbouring spans that share a colour so the file stays small. */
function lineRuns(line: CapturedSpan[], background: string): Run[] {
  const runs: Run[] = [];
  let column = 0;
  for (const span of line) {
    const { width } = span;
    if (width <= 0) continue;
    const fg = rgb(span.fg);
    const bg = rgb(span.bg);
    const bgCss = bg.alpha > 0 && bg.css !== background ? bg.css : null;
    const visible = span.text.trim().length > 0 || bgCss !== null;
    const x = column;
    column += width;
    if (!visible) continue;
    const previous = runs.at(-1);
    if (previous && previous.x + previous.width === x && previous.fg === fg.css && previous.bg === bgCss) {
      previous.text += span.text;
      previous.width += width;
      continue;
    }
    runs.push({
      x,
      width,
      text: span.text,
      fg: fg.alpha > 0 ? fg.css : background,
      bg: bgCss,
    });
  }
  return runs;
}

function frameToSvg(frame: CapturedFrame): string {
  const width = frame.cols * CELL;
  // A few pixels of slack so the last row is not clipped at its descenders.
  const height = frame.rows * LINE + 6;
  const background = theme.bg;
  // Spans inherit the page background; drawing a rect for each one triples the
  // file for no visible gain.
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img">`,
    `<rect width="${width}" height="${height}" fill="${background}"/>`,
  ];
  frame.lines.forEach((line, row) => {
    const y = row * LINE;
    const runs = lineRuns(line.spans, background);
    for (const run of runs) {
      if (run.bg) {
        parts.push(
          `<rect x="${run.x * CELL}" y="${y}" width="${run.width * CELL}" height="${LINE}" fill="${run.bg}"/>`,
        );
      }
    }
    for (const run of runs) {
      if (run.text.trim().length === 0) continue;
      parts.push(
        `<text x="${run.x * CELL}" y="${y + FONT_SIZE + 1}" fill="${run.fg}" ` +
          `font-family="Geist Mono Variable, ui-monospace, SFMono-Regular, Menlo, monospace" ` +
          `font-size="${FONT_SIZE}" xml:space="preserve" ` +
          `textLength="${run.width * CELL}" lengthAdjust="spacingAndGlyphs">${escapeXml(run.text)}</text>`,
      );
    }
  });
  parts.push("</svg>");
  return `${parts.join("\n")}\n`;
}

// A short, obviously temporary path: the notes header prints the notebook
// folder, and a random mkdtemp name would be both long and unreadable there.
const scratch = join(tmpdir(), "mimir-docs");
mkdirSync(scratch, { recursive: true });
const config: MimirConfig = {
  ...DEFAULT_CONFIG,
  ui: { ...DEFAULT_CONFIG.ui, hintsDismissed: true },
  notes: {
    directory: join(scratch, "notes"),
    personal: { directory: join(scratch, "notes", "personal") },
    work: { ...DEFAULT_CONFIG.notes.work, directory: join(scratch, "notes", "work") },
  },
};

const notesDirectory = join(scratch, "notes");
mkdirSync(join(notesDirectory, "personal"), { recursive: true });
const seedNotes: Array<[string, string]> = [
  [
    "welcome.md",
    "# Welcome to Mimir\n\nOne window for the shell, the machine and the things you\nreach for with the keyboard.\n",
  ],
  [
    "keymap.md",
    "# Keys worth learning\n\n- Alt+1 to Alt+6 switch sections\n- Ctrl+Tab cycles everything\n- Alt+P opens the palette\n",
  ],
  [
    "release.md",
    "# Release checklist\n\n- [ ] Audio tracks on the screening list\n- [ ] Package for the AUR\n",
  ],
];
for (const [name, body] of seedNotes) {
  writeFileSync(join(notesDirectory, "personal", name), body, "utf8");
}

const outputDirectory = join(import.meta.dir, "..", "docs", "public", "shots");
mkdirSync(outputDirectory, { recursive: true });

const projectRoot = join(import.meta.dir, "..");
const workspace = new TerminalWorkspace(config, projectRoot);
const setup = await testRender(<App config={config} workspace={workspace} onQuit={() => {}} />, {
  width: WIDTH,
  height: HEIGHT,
});

try {
  for (const shot of SHOTS) {
    for (const step of shot.keys) {
      if (step.type === "text") {
        await setup.mockInput.typeText(step.text);
      } else if (step.type === "enter") {
        await setup.mockInput.pressEnter();
      } else {
        await setup.mockInput.pressKey(step.name, step.modifiers ?? {});
      }
      await setup.renderOnce();
      await Bun.sleep(200);
    }
    // Let live data (proc sampling, artwork, the shell prompt) arrive.
    const deadline = Date.now() + (shot.settleMs ?? 300);
    while (Date.now() < deadline) {
      await setup.renderOnce();
      await Bun.sleep(60);
    }
    await setup.renderOnce();
    const svg = frameToSvg(setup.captureSpans());
    writeFileSync(join(outputDirectory, `${shot.name}.svg`), svg, "utf8");
    console.log(`wrote ${shot.name}.svg`);
  }
} finally {
  await setup.dispose();
  workspace.dispose();
}
