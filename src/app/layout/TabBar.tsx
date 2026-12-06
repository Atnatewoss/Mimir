import { useTerminalDimensions } from "@opentui/react";
import { theme } from "../theme";
import { TOP_TABS, topTabFor, type TabId, type TopTabId } from "../../types/tab";

export interface TabBarProps {
  activeTab: TabId;
  onSelect: (tab: TopTabId) => void;
  /** Tabs with unseen work; shown as a dot so attention is visible anywhere. */
  attention?: Partial<Record<TopTabId, boolean>>;
}

/**
 * Top-level navigation. Machine is one tab; its sections live in the rail
 * beside the content instead of taking seven slots in this row.
 */
export function TabBar({ activeTab, onSelect, attention }: TabBarProps) {
  const { width } = useTerminalDimensions();
  const compact = width < 112;
  const narrow = width < 92;
  const activeTop = topTabFor(activeTab);

  return (
    <box flexDirection="column" flexShrink={0}>
      <box flexDirection="row" height={1} paddingLeft={1} paddingRight={1} alignItems="center">
        <text fg={theme.accent}>mimir</text>
        <box width={2} />
        {TOP_TABS.map((tab, index) => {
          const active = tab.id === activeTop;
          const number = index + 1;
          const badge = attention?.[tab.id] === true;
          return (
            <box
              key={tab.id}
              paddingLeft={1}
              paddingRight={1}
              backgroundColor={active ? theme.surface : undefined}
              onMouseDown={() => onSelect(tab.id)}
            >
              <text fg={active ? theme.fgStrong : theme.muted}>
                {narrow ? (
                  <span fg={active ? theme.accent : theme.dim}>{number}</span>
                ) : compact ? (
                  <>
                    <span fg={active ? theme.accent : theme.dim}>{number}</span>{" "}
                    {active ? tab.label : tab.label.slice(0, 4)}
                  </>
                ) : (
                  <>
                    <span fg={active ? theme.accent : theme.dim}>{number}</span> {tab.label}
                  </>
                )}
                {badge ? <span fg={theme.accent}> ●</span> : null}
              </text>
            </box>
          );
        })}
      </box>
      <text fg={theme.border}>{"─".repeat(Math.max(1, width))}</text>
    </box>
  );
}
