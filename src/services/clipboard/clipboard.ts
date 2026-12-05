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

async function runTool(command: string, args: string[], text: string): Promise<boolean> {
  try {
    const proc = Bun.spawn([command, ...args], {
      stdin: "pipe",
      stdout: "ignore",
      stderr: "ignore",
    });
    proc.stdin?.write(text);
    proc.stdin?.end();
    const code = await proc.exited;
    return code === 0;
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
