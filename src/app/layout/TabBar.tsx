import { useTerminalDimensions } from "@opentui/react";
import { TABS, type TabId } from "../../types/tab";
import { theme } from "../theme";

export interface TabBarProps {
  activeTab: TabId;
  onSelect: (tab: TabId) => void;
}

export function TabBar({ activeTab, onSelect }: TabBarProps) {
  const { width } = useTerminalDimensions();

  return (
    <box flexDirection="column" flexShrink={0}>
      <box flexDirection="row" height={1} paddingLeft={1} paddingRight={1} alignItems="center">
        <text fg={theme.accent}>mimir</text>
        <box width={2} />
        {TABS.map((tab, index) => {
          const active = tab.id === activeTab;
          return (
            <box
              key={tab.id}
              paddingLeft={1}
              paddingRight={1}
              backgroundColor={active ? theme.surface : undefined}
              onMouseDown={() => onSelect(tab.id)}
            >
              <text fg={active ? theme.fgStrong : theme.muted}>
                <span fg={active ? theme.accent : theme.dim}>{index + 1}</span> {tab.label}
              </text>
            </box>
          );
        })}
      </box>
      <text fg={theme.border}>{"─".repeat(Math.max(1, width))}</text>
    </box>
  );
}
