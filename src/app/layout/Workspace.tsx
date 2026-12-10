import { useEffect, useRef, useState, type ReactNode } from "react";
import type { MimirConfig } from "../../core/config";
import type { TerminalSnapshot, TerminalWorkspace } from "../../modules/terminal/terminal-manager";
import type { TerminalPaneHandle } from "../../modules/terminal/TerminalPane";
import { TerminalView } from "../../modules/terminal/TerminalView";
import { SearchBrowserView } from "../../modules/browser/SearchBrowserView";
import { FilesView } from "../../modules/files/FilesView";
import { MoviesView } from "../../modules/movies/MoviesView";
import { NotesView } from "../../modules/notes/NotesView";
import { NetworkView } from "../../modules/network/NetworkView";
import { ProfileView } from "../../modules/profile/ProfileView";
import { SystemView } from "../../modules/system/SystemView";
import { ProcessesView } from "../../modules/system/ProcessesView";
import { ContainersView } from "../../modules/system/ContainersView";
import { ScreenTimeView } from "../../modules/system/ScreenTimeView";
import type { ScreenTimeRecord, ScreenTimeDay } from "../../services/screentime/screentime";
import { ConfigView } from "../../modules/config/ConfigView";
import { KanbanPanel } from "../../modules/kanban/KanbanPanel";
import type { TabId } from "../../types/tab";
import type { BrowserRequest } from "../modules/types";
import { SectionBoundary } from "../ErrorBoundary";

export interface ScreenTimeCallbacks {
  getToday: () => ScreenTimeRecord;
  getSession: () => ScreenTimeRecord;
  getAllDays: () => ScreenTimeDay[];
}

export interface WorkspaceProps {
  activeTab: TabId;
  workspace: TerminalWorkspace;
  snapshot: TerminalSnapshot;
  scrollbackBytes: number;
  prefix: string;
  hintVisible: boolean;
  registerPane: (paneId: string, handle: TerminalPaneHandle) => () => void;
  config: MimirConfig;
  onNotice: (message: string) => void;
  onHelp: () => void;
  onSelectTab: (tab: TabId) => void;
  browserRequest: BrowserRequest | null;
  onBrowserRequestHandled: () => void;
  onOpenBrowser: (url: string) => void;
  screenTime: ScreenTimeCallbacks;
}

const TAB_SLEEP_MS = 5 * 60_000;

/**
 * Tabs mount on first use. Once hidden, a tab is kept for five minutes so a
 * quick round-trip keeps its search and selection, then its view is released
 * to stop render work and free memory. Terminal is always mounted: its PTYs
 * must outlive navigation.
 */
function useTabMounts(activeTab: TabId): ReadonlySet<TabId> {
  const initial = new Set<TabId>(["terminal", activeTab]);
  const [mounted, setMounted] = useState<ReadonlySet<TabId>>(initial);
  const mountedRef = useRef<ReadonlySet<TabId>>(initial);
  const activeRef = useRef(activeTab);
  const timers = useRef(new Map<TabId, ReturnType<typeof setTimeout>>());

  const mount = (tab: TabId) => {
    if (mountedRef.current.has(tab)) return;
    const next = new Set(mountedRef.current);
    next.add(tab);
    mountedRef.current = next;
    setMounted(next);
  };

  useEffect(() => {
    activeRef.current = activeTab;
    mount(activeTab);

    const activeTimer = timers.current.get(activeTab);
    if (activeTimer) {
      clearTimeout(activeTimer);
      timers.current.delete(activeTab);
    }

    for (const tab of mountedRef.current) {
      if (tab === activeTab || tab === "terminal" || timers.current.has(tab)) continue;
      const timer = setTimeout(() => {
        timers.current.delete(tab);
        if (activeRef.current === tab) return;
        const next = new Set(mountedRef.current);
        next.delete(tab);
        mountedRef.current = next;
        setMounted(next);
      }, TAB_SLEEP_MS);
      timers.current.set(tab, timer);
    }
  }, [activeTab]);

  useEffect(
    () => () => {
      for (const timer of timers.current.values()) clearTimeout(timer);
      timers.current.clear();
    },
    [],
  );

  return mounted;
}

export function Workspace(props: WorkspaceProps) {
  const { activeTab } = props;
  const mounted = useTabMounts(activeTab);
  const moduleProps = {
    config: props.config,
    workspace: props.workspace,
    onNotice: props.onNotice,
    onHelp: props.onHelp,
    onOpenTerminal: () => props.onSelectTab("terminal"),
    onOpenBrowser: props.onOpenBrowser,
    onOpenSection: props.onSelectTab,
  };

  return (
    <box flexGrow={1} minWidth={1} position="relative">
      <Layer visible={activeTab === "terminal"}>
        <TerminalView
          workspace={props.workspace}
          snapshot={props.snapshot}
          scrollbackBytes={props.scrollbackBytes}
          prefix={props.prefix}
          newSession={props.config.keyboard.newSession}
          hintVisible={props.hintVisible}
          focusEnabled={activeTab === "terminal"}
          registerPane={props.registerPane}
        />
      </Layer>
      {mounted.has("browser") ? (
        <Layer visible={activeTab === "browser"}>
          <SearchBrowserView
            active={activeTab === "browser"}
            {...moduleProps}
            request={props.browserRequest}
            onRequestHandled={props.onBrowserRequestHandled}
          />
        </Layer>
      ) : null}
      {mounted.has("files") ? (
        <Layer visible={activeTab === "files"}>
          <FilesView active={activeTab === "files"} {...moduleProps} />
        </Layer>
      ) : null}
      {mounted.has("notes") ? (
        <Layer visible={activeTab === "notes"}>
          <NotesView active={activeTab === "notes"} {...moduleProps} />
        </Layer>
      ) : null}
      {mounted.has("tasks") ? (
        <Layer visible={activeTab === "tasks"}>
          <KanbanPanel
            active={activeTab === "tasks"}
            onClose={() => props.onSelectTab("terminal")}
            onNotice={props.onNotice}
          />
        </Layer>
      ) : null}
      {mounted.has("containers") ? (
        <Layer visible={activeTab === "containers"}>
          <ContainersView active={activeTab === "containers"} {...moduleProps} />
        </Layer>
      ) : null}
      {mounted.has("system") ? (
        <Layer visible={activeTab === "system"}>
          <SystemView active={activeTab === "system"} {...moduleProps} />
        </Layer>
      ) : null}
      {mounted.has("processes") ? (
        <Layer visible={activeTab === "processes"}>
          <ProcessesView active={activeTab === "processes"} {...moduleProps} />
        </Layer>
      ) : null}
      {mounted.has("settings") ? (
        <Layer visible={activeTab === "settings"}>
          <ConfigView
            active={activeTab === "settings"}
            config={props.config}
            onNotice={props.onNotice}
          />
        </Layer>
      ) : null}
      {mounted.has("network") ? (
        <Layer visible={activeTab === "network"}>
          <NetworkView active={activeTab === "network"} {...moduleProps} />
        </Layer>
      ) : null}
      {mounted.has("movies") ? (
        <Layer visible={activeTab === "movies"}>
          <MoviesView active={activeTab === "movies"} {...moduleProps} />
        </Layer>
      ) : null}
      {mounted.has("profile") ? (
        <Layer visible={activeTab === "profile"}>
          <ProfileView active={activeTab === "profile"} {...moduleProps} />
        </Layer>
      ) : null}
      {mounted.has("screentime") ? (
        <Layer visible={activeTab === "screentime"}>
          <ScreenTimeView
            active={activeTab === "screentime"}
            {...moduleProps}
            getToday={props.screenTime.getToday}
            getSession={props.screenTime.getSession}
            getAllDays={props.screenTime.getAllDays}
          />
        </Layer>
      ) : null}
    </box>
  );
}

function Layer({ visible, children }: { visible: boolean; children: ReactNode }) {
  return (
    <box position="absolute" left={0} top={0} width="100%" height="100%" flexDirection="column" visible={visible}>
      <SectionBoundary resetKey={visible}>{children}</SectionBoundary>
    </box>
  );
}
