import { useTerminalDimensions } from "@opentui/react";
import logoSource from "../../../docs/images/logo-badge-round.png" with { type: "file" };
import { theme } from "../theme";
import { tabsForMode, topTabFor, type AppMode, type TabId, type TopTabId } from "../../types/tab";

export interface TabBarProject {
  name: string;
  branch?: string;
  dirty?: boolean;
}

export interface TabBarProps {
  mode: AppMode;
  onModeChange: (mode: AppMode) => void;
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

/** Mode selector and compact navigation for the current workspace. */
export function TabBar({
  mode,
  onModeChange,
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
  const numbered = width < 88;
  const activeTop = topTabFor(activeTab);
  const tabs = tabsForMode(mode);

  return (
    <box flexDirection="column" flexShrink={0}>
      <box flexDirection="row" height={1} paddingLeft={1} paddingRight={1} alignItems="center">
        <image source={logoSource} width={2} height={1} fit="fit" />
        <text fg={theme.fgStrong}> mimir</text>
        <box width={1} />
        {(["work", "leisure"] as const).map((item) => {
          const active = item === mode;
          const label = item === "work" ? "Work" : "Leisure";
          return (
            <box
              key={item}
              paddingLeft={1}
              paddingRight={1}
              backgroundColor={active ? theme.accentSoft : undefined}
              onMouseDown={() => onModeChange(item)}
            >
              <text fg={active ? theme.fgStrong : theme.muted}>
                {label}
              </text>
            </box>
          );
        })}
        <box width={1} />
        {tabs.map((tab, index) => {
          const active = tab.id === activeTop;
          const badge = attention?.[tab.id] === true;
          return (
            <box
              key={tab.id}
              paddingLeft={1}
              paddingRight={1}
              backgroundColor={active ? theme.accentSoft : undefined}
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
        ) : mode === "work" && project && !numbered ? (
          <text fg={theme.dim}>
            <span fg={theme.dim}>⑂ </span>
            {project.name}
            {project.branch ? <span fg={theme.dim}> {project.branch}</span> : null}
            {project.dirty ? <span fg={theme.danger}> ●</span> : null}
          </text>
        ) : null}

        {mode === "work" ? (
          <>
            <box width={1} />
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
          </>
        ) : null}
      </box>
      <text fg={theme.border}>{"─".repeat(Math.max(1, width))}</text>
    </box>
  );
}
