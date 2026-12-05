import { expect, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONFIG } from "../src/core/config";
import { FilesView } from "../src/modules/files/FilesView";
import type { TerminalWorkspace } from "../src/modules/terminal/terminal-manager";

const PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACAQMAAABIeJ9nAAAAIGNIUk0AAHomAACAhAAA+gAAAIDoAAB1MAAA6mAAADqYAAAXcJy6UTwAAAAGUExURf95xv///+b5B3UAAAABYktHRAH/Ai3eAAAAB3RJTUUH6gwFFQciCek5zwAAAAxJREFUCNdjYGBgAAAABAABJzQnCgAAAABJRU5ErkJggg==",
  "base64",
);

function videoFixture(root: string): boolean {
  if (Bun.which("gst-launch-1.0") === null) return false;
  const result = Bun.spawnSync(
    [
      "gst-launch-1.0",
      "-q",
      "videotestsrc",
      "num-buffers=20",
      "pattern=smpte",
      "!",
      "video/x-raw,width=160,height=120,framerate=10/1",
      "!",
      "videoconvert",
      "!",
      "video/x-raw,format=I420",
      "!",
      "x264enc",
      "tune=zerolatency",
      "speed-preset=ultrafast",
      "!",
      "h264parse",
      "!",
      "mp4mux",
      "!",
      "filesink",
      `location=${join(root, "clip.mp4")}`,
    ],
    { stdout: "ignore", stderr: "ignore", stdin: "ignore" },
  );
  return result.exitCode === 0;
}

test(
  "files tab browses folders and previews images and text",
  async () => {
    const root = mkdtempSync(join(tmpdir(), "mimir-files-ui-"));
    mkdirSync(join(root, "pictures"));
    writeFileSync(join(root, "image.png"), PIXEL_PNG);
    writeFileSync(join(root, "notes.txt"), "hello from the device\n");
    const hasVideo = videoFixture(root);
    const notices: string[] = [];

    const setup = await testRender(
      <FilesView
        active
        config={DEFAULT_CONFIG}
        workspace={{} as TerminalWorkspace}
        onNotice={(message) => notices.push(message)}
        onHelp={() => {}}
        onOpenTerminal={() => {}}
        initialDirectory={root}
      />,
      { width: 100, height: 32 },
    );
    const { mockInput, captureCharFrame, renderOnce } = setup;

    const waitFor = async (predicate: (frame: string) => boolean, tries = 100): Promise<string> => {
      let frame = "";
      for (let i = 0; i < tries; i += 1) {
        await renderOnce();
        frame = captureCharFrame();
        if (predicate(frame)) return frame;
        await Bun.sleep(50);
      }
      return frame;
    };

    try {
      let frame = await waitFor((text) => text.includes("pictures/") && text.includes("notes.txt"));
      expect(frame).toContain("Files");
      expect(frame).toContain("Folder");

      if (hasVideo) {
        await mockInput.pressKey("j");
        frame = await waitFor((text) => text.includes("playing") || text.includes("opening video"));
        expect(frame).toContain("clip.mp4");
        frame = await waitFor((text) => text.includes("playing"));
        expect(frame).toContain("space play/pause");
        expect(frame).toContain("160×120");
        await mockInput.pressKey(" ");
        frame = await waitFor((text) => text.includes("paused"));
        expect(frame).toContain("paused");
        await mockInput.pressKey("m");
        expect(notices).toContain("This video has no audio track");
      }

      await mockInput.pressKey("j");
      frame = await waitFor((text) => text.includes("image.png") && text.includes("2×2"));
      expect(frame).toContain("Image");
      expect(frame).toContain("2×2");

      await mockInput.pressKey("j");
      frame = await waitFor((text) => text.includes("hello from the device"));
      expect(frame).toContain("notes.txt");

      await mockInput.pressKey("k");
      await mockInput.pressKey("k");
      if (hasVideo) await mockInput.pressKey("k");
      await renderOnce();
      await mockInput.pressEnter();
      frame = await waitFor((text) => text.includes("This folder is empty."));
      expect(frame).toContain("pictures");

      await mockInput.pressKey("h");
      frame = await waitFor((text) => text.includes("clip.mp4") || text.includes("image.png"));
      expect(frame).toContain("notes.txt");
    } finally {
      await setup.dispose();
    }
  },
  30_000,
);
