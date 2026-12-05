import { theme } from "../../app/theme";

/** Placeholder for the Notes tab (plain Markdown files on disk). */
export function NotesView() {
  return (
    <box flexGrow={1} flexDirection="column" alignItems="center" justifyContent="center" gap={1}>
      <text fg={theme.fg}>Notes</text>
      <text fg={theme.muted}>Notes are not implemented yet.</text>
      <text fg={theme.dim}>Planned: Markdown files on disk, search, and quick capture.</text>
    </box>
  );
}
