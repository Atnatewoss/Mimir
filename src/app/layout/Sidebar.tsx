import { useTerminalDimensions } from "@opentui/react";
import { TABS, TAB_GLYPHS, TAB_GROUPS, type TabId } from "../../types/tab";
import { theme } from "../theme";

export interface SidebarProps {
  activeTab: TabId;
  onSelect: (tab: TabId) => void;
  /** Sections with unseen work; shown as a dot so attention is visible anywhere. */
  attention?: Partial<Record<TabId, boolean>>;
}

/**
 * The left rail is the section picker: grouped by what the section is for,
 * with System first because machine state is the ambient view. It stays a
 * selector, never a second content pane — the right side holds the one section
 * you are actually reading.
 */
export function Sidebar({ activeTab, onSelect, attention }: SidebarProps) {
  const { width, height } = useTerminalDimensions();
  const compact = width < 96;
  const railWidth = compact ? 15 : 22;
  const showNumbers = !compact && height >= 22;

  const labelOf = (id: TabId) => TABS.find((tab) => tab.id === id)?.label ?? id;
  const slotOf = (id: TabId) => {
    const index = TABS.findIndex((tab) => tab.id === id);
    return index >= 0 && index < 9 ? String(index + 1) : "";
  };

  return (
    <box
      flexDirection="column"
      width={railWidth}
      flexShrink={0}
      backgroundColor={theme.surfaceSoft}
      paddingLeft={1}
      paddingRight={1}
      paddingTop={1}
    >
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.accent}>mimir</text>
        {compact ? null : <box flexGrow={1} />}
        {compact ? null : <text fg={theme.dim}>v0.1</text>}
      </box>

      <box height={1} flexShrink={0} />

      {TAB_GROUPS.map((group) => (
        <box key={group.label} flexDirection="column" flexShrink={0} marginBottom={1}>
          <box paddingLeft={1} height={1} flexShrink={0}>
            <text fg={theme.dim}>{compact ? group.label.toUpperCase() : group.label.toUpperCase()}</text>
          </box>
          {group.tabs.map((id) => {
            const active = id === activeTab;
            const badge = attention?.[id] === true;
            const slot = slotOf(id);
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
                <text fg={badge ? theme.accent : active ? theme.fgStrong : theme.muted}>
                  {badge ? "● " : compact ? "" : `${TAB_GLYPHS[id]} `}
                  {labelOf(id)}
                </text>
                <box flexGrow={1} />
                {showNumbers && slot ? <text fg={theme.dim}> {slot}</text> : null}
              </box>
            );
          })}
        </box>
      ))}

      <box flexGrow={1} />
      <text fg={theme.dim}>{compact ? "? keys" : "Alt+1…9 jump"}</text>
      <box height={1} flexShrink={0} />
    </box>
  );
}
