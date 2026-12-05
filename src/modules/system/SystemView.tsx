import { theme } from "../../app/theme";

/**
 * Placeholder for the System tab.
 *
 * This is a singleton view by design: it monitors the machine, not a set of
 * independent sessions. Sampling will only run while the tab is visible.
 */
export function SystemView() {
  return (
    <box flexGrow={1} flexDirection="column" alignItems="center" justifyContent="center" gap={1}>
      <text fg={theme.fg}>System</text>
      <text fg={theme.muted}>System monitoring is not implemented yet.</text>
      <text fg={theme.dim}>Planned: CPU, memory, swap, disk, network, battery, temperatures, processes.</text>
    </box>
  );
}
