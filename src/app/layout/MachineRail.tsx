import { useTerminalDimensions } from "@opentui/react";
import { theme } from "../theme";
import { MACHINE_TABS, TAB_GLYPHS, labelForTab, type TabId } from "../../types/tab";

export interface MachineRailProps {
  activeTab: TabId;
  onSelect: (tab: TabId) => void;
}

/**
 * The only left rail in the app: the sections under the Machine top tab.
 * It is a selector, not a second content pane, and it disappears for every
 * other section so those get the full width.
 */
export function MachineRail({ activeTab, onSelect }: MachineRailProps) {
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
        <text fg={theme.dim}>MACHINE</text>
      </box>
      <box height={1} flexShrink={0} />

      {MACHINE_TABS.map((id) => {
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
              {TAB_GLYPHS[id]} {labelForTab(id)}
            </text>
          </box>
        );
      })}

      <box flexGrow={1} />
      <text fg={theme.dim}>[ ] switch</text>
      <text fg={theme.dim}>Alt+1 Machine</text>
      <box height={1} flexShrink={0} />
    </box>
  );
}
