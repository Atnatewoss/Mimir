import { useTerminalDimensions } from "@opentui/react";
import { theme } from "../theme";
import { SYSTEM_TABS, TAB_GLYPHS, railLabelForTab, type TabId } from "../../types/tab";

export interface SystemRailProps {
  activeTab: TabId;
  onSelect: (tab: TabId) => void;
}

/**
 * The System views, in the order they are used: what the machine is doing now,
 * then the tasks, containers and network that explain it. This is the only rail
 * in the app and it disappears outside System, so every other section gets the
 * full width.
 */
export function SystemRail({ activeTab, onSelect }: SystemRailProps) {
  const { width } = useTerminalDimensions();
  const compact = width < 96;

  return (
    <box
      flexDirection="column"
      width={compact ? 14 : 18}
      flexShrink={0}
      backgroundColor={theme.surfaceSoft}
      paddingLeft={1}
      paddingRight={1}
      paddingTop={1}
    >
      <box height={1} flexShrink={0} paddingLeft={1}>
        <text fg={theme.dim}>SYSTEM</text>
      </box>
      <box height={1} flexShrink={0} />

      {SYSTEM_TABS.map((id) => {
        const active = id === activeTab;
        return (
          <box
            key={id}
            flexDirection="row"
            height={1}
            flexShrink={0}
            backgroundColor={active ? theme.surface : undefined}
            onMouseDown={() => onSelect(id)}
          >
            <text fg={active ? theme.accent : theme.dim}>{active ? "▌" : " "}</text>
            <text fg={active ? theme.fgStrong : theme.muted}>
              {TAB_GLYPHS[id]} {railLabelForTab(id)}
            </text>
          </box>
        );
      })}

      <box flexGrow={1} />
      <text fg={theme.dim}>[ ] switch</text>
      <text fg={theme.dim}>Alt+2 System</text>
      <box height={1} flexShrink={0} />
    </box>
  );
}
