import { theme } from "../../app/theme";

/**
 * Placeholder for the Editor tab.
 *
 * The boundary is deliberate: this module will own Neovim processes and their
 * sessions; it never draws a terminal itself (the terminal module does).
 */
export function EditorView() {
  return (
    <box flexGrow={1} flexDirection="column" alignItems="center" justifyContent="center" gap={1}>
      <text fg={theme.fg}>Editor</text>
      <text fg={theme.muted}>Neovim integration is not implemented yet.</text>
      <text fg={theme.dim}>Planned: launch Neovim with your existing configuration, one session per project.</text>
    </box>
  );
}
