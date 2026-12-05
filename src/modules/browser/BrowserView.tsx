import { theme } from "../../app/theme";

/** Placeholder for the Browser tab (default browser integration). */
export function BrowserView() {
  return (
    <box flexGrow={1} flexDirection="column" alignItems="center" justifyContent="center" gap={1}>
      <text fg={theme.fg}>Browser</text>
      <text fg={theme.muted}>Browser integration is not implemented yet.</text>
      <text fg={theme.dim}>Planned: saved URLs and opening pages in your default browser.</text>
    </box>
  );
}
