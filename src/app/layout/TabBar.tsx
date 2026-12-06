import { useTerminalDimensions } from "@opentui/react";
import logoSource from "../../../docs/images/logo-badge-round.png" with { type: "file" };
import { theme } from "../theme";
import { TOP_TABS, topTabFor, type TabId, type TopTabId } from "../../types/tab";

export interface TabBarProject {
  name: string;
  branch?: string;
  dirty?: boolean;
}

export interface TabBarProps {
  activeTab: TabId;
  onSelect: (tab: TopTabId) => void;
  /** Tabs with unseen work; shown as a dot so attention is visible anywhere. */
  attention?: Partial<Record<TopTabId, boolean>>;
  /** Current project, shown quietly on the right; it is context, not a tab. */
  project?: TabBarProject | null;
  /** Whether the daily note panel is currently open. */
  stickyNoteOpen: boolean;
  onToggleStickyNote: () => void;
  /** Whether the focus timer panel is currently open. */
  focusTimerOpen: boolean;
  onToggleFocusTimer: () => void;
}

/**
 * Top-level navigation: one flat row. The right edge carries two small toggle
 * buttons: "n" (daily note) and "t" (focus timer). They highlight when the
 * respective panel is open.
 */
export function TabBar({
  activeTab,
  onSelect,
  attention,
  project,
  stickyNoteOpen,
  onToggleStickyNote,
  focusTimerOpen,
  onToggleFocusTimer,
}: TabBarProps) {
  const { width } = useTerminalDimensions();
  const numbered = width < 100;
  const activeTop = topTabFor(activeTab);

  return (
    <box flexDirection="column" flexShrink={0}>
      <box flexDirection="row" height={1} paddingLeft={1} paddingRight={1} alignItems="center">
        <image source={logoSource} width={2} height={1} fit="fit" />
        <text fg={theme.fgStrong}> mimir</text>
        <box width={2} />
        {TOP_TABS.map((tab, index) => {
          const active = tab.id === activeTop;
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
                <span fg={active ? theme.accent : theme.dim}>{index + 1}</span>
                {numbered ? null : ` ${tab.label}`}
                {badge ? <span fg={theme.accent}> ●</span> : null}
              </text>
            </box>
          );
        })}
        <box flexGrow={1} />

        {activeTab === "settings" ? (
          <text fg={theme.accent}>⚙ settings</text>
        ) : project && !numbered ? (
          <text fg={theme.dim}>
            <span fg={theme.dim}>⑂ </span>
            {project.name}
            {project.branch ? <span fg={theme.dim}> {project.branch}</span> : null}
            {project.dirty ? <span fg={theme.danger}> ●</span> : null}
          </text>
        ) : null}

        <box width={1} />

        {/* daily note toggle */}
        <box
          paddingLeft={1}
          paddingRight={1}
          backgroundColor={stickyNoteOpen ? theme.surface : undefined}
          onMouseDown={(event) => {
            event.stopPropagation();
            onToggleStickyNote();
          }}
        >
          <text fg={stickyNoteOpen ? theme.accent : theme.muted}>n</text>
        </box>

        {/* focus timer toggle */}
        <box
          paddingLeft={1}
          paddingRight={1}
          backgroundColor={focusTimerOpen ? theme.surface : undefined}
          onMouseDown={(event) => {
            event.stopPropagation();
            onToggleFocusTimer();
          }}
        >
          <text fg={focusTimerOpen ? theme.accent : theme.muted}>t</text>
        </box>
      </box>
      <text fg={theme.border}>{"─".repeat(Math.max(1, width))}</text>
    </box>
  );
}
