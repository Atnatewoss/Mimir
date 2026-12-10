import { theme } from "../theme";
import { SYSTEM_TABS, TAB_GLYPHS, railLabelForTab, type TabId } from "../../types/tab";

export interface SystemRailProps {
  activeTab: TabId;
  onSelect: (tab: TabId) => void;
}

/**
 * System's secondary destinations stay in a compact horizontal strip so the
 * workspace never gives up a column to navigation.
 */
export function SystemRail({ activeTab, onSelect }: SystemRailProps) {
  return (
    <box flexDirection="row" height={2} flexShrink={0} paddingLeft={2} paddingRight={2} alignItems="center">
      {SYSTEM_TABS.map((id) => {
        const active = id === activeTab;
        return (
          <box
            key={id}
            flexDirection="row"
            height={1}
            flexShrink={0}
            paddingLeft={1}
            paddingRight={1}
            backgroundColor={active ? theme.accentSoft : undefined}
            onMouseDown={() => onSelect(id)}
          >
            <text fg={active ? theme.accent : theme.dim}>{TAB_GLYPHS[id]}</text>
            <text fg={active ? theme.fgStrong : theme.muted}>
              {` ${railLabelForTab(id)}`}
            </text>
          </box>
        );
      })}
    </box>
  );
}
