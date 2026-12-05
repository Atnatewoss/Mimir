import { theme } from "../../app/theme";

/** Placeholder for the YouTube tab (search, save, play with mpv). */
export function YouTubeView() {
  return (
    <box flexGrow={1} flexDirection="column" alignItems="center" justifyContent="center" gap={1}>
      <text fg={theme.fg}>YouTube</text>
      <text fg={theme.muted}>YouTube integration is not implemented yet.</text>
      <text fg={theme.dim}>Planned: search, saved videos, and playback through mpv.</text>
    </box>
  );
}
