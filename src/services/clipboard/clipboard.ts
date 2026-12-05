/**
 * Clipboard writes for terminal selections.
 *
 * Prefers the native tool for the session (Wayland or X11) and falls back to
 * OSC 52, which works over SSH too. No clipboard daemon is kept alive.
 */
export interface Osc52Sink {
  copyToClipboardOSC52(text: string): boolean;
}

export type CopyResult = "wl-copy" | "xclip" | "osc52" | "failed";

/** How long to wait before accepting a clipboard owner as running normally. */
const SETTLE_MS = 400;

/**
 * Write text through a clipboard tool.
 *
 * `wl-copy` and `xclip` normally stay resident while they own the selection, so
 * waiting for exit would hang the copy forever. A process that is still alive
 * after a short settle window has accepted the data and keeps serving it; one
 * that exits must do so successfully to count.
 */
async function runTool(command: string, args: string[], text: string): Promise<boolean> {
  try {
    const proc = Bun.spawn([command, ...args], {
      stdin: "pipe",
      stdout: "ignore",
      stderr: "ignore",
    });
    proc.stdin.write(text);
    await proc.stdin.end();

    const outcome = await Promise.race([
      proc.exited.then((code) => (code === 0 ? ("ok" as const) : ("failed" as const))),
      Bun.sleep(SETTLE_MS).then(() => "running" as const),
    ]);
    if (outcome === "running") {
      // It owns the selection now; do not keep Mimir alive for it.
      proc.unref();
      return true;
    }
    return outcome === "ok";
  } catch {
    return false;
  }
}

export async function copyText(sink: Osc52Sink, text: string): Promise<CopyResult> {
  if (text.length === 0) return "failed";

  if (process.env.WAYLAND_DISPLAY) {
    if (await runTool("wl-copy", [], text)) return "wl-copy";
  }
  if (process.env.DISPLAY) {
    if (await runTool("xclip", ["-selection", "clipboard"], text)) return "xclip";
  }
  if (sink.copyToClipboardOSC52(text)) return "osc52";
  return "failed";
}
