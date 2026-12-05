import { useTerminalDimensions } from "@opentui/react";
import { TABS, type TabId } from "../../types/tab";
import { theme } from "../theme";

export interface TabBarProps {
  activeTab: TabId;
  onSelect: (tab: TabId) => void;
  /** Tabs with unseen work; shown as a dot so attention is visible anywhere. */
  attention?: Partial<Record<TabId, boolean>>;
}

export function TabBar({ activeTab, onSelect, attention }: TabBarProps) {
  const { width } = useTerminalDimensions();
  const compact = width < 112;
  const narrow = width < 92;

  return (
    <box flexDirection="column" flexShrink={0}>
      <box flexDirection="row" height={1} paddingLeft={1} paddingRight={1} alignItems="center">
        <text fg={theme.accent}>mimir</text>
        <box width={2} />
        {TABS.map((tab, index) => {
          const active = tab.id === activeTab;
          const number = index === 9 ? 0 : index + 1;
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
                  active ? (
                    <>
                      <span fg={theme.accent}>{number}</span> {tab.label}
                    </>
                  ) : (
                    <span fg={theme.dim}>{number}</span>
                  )
                ) : compact ? (
                  active ? (
                    <>
                      <span fg={theme.accent}>{number}</span> {tab.label}
                    </>
                  ) : (
                    tab.label
                  )
                ) : (
                  <>
                    <span fg={active ? theme.accent : theme.dim}>{number}</span> {tab.label}
                  </>
                )}
                {attention?.[tab.id] ? <span fg={theme.accent}> ●</span> : null}
              </text>
            </box>
          );
        })}
      </box>
      <text fg={theme.border}>{"─".repeat(Math.max(1, width))}</text>
    </box>
  );
}
