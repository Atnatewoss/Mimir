import type { ReactNode } from "react";
import type { MimirConfig } from "../../core/config";
import type { TerminalSnapshot, TerminalWorkspace } from "../../modules/terminal/terminal-manager";
import type { TerminalPaneHandle } from "../../modules/terminal/TerminalPane";
import { TerminalView } from "../../modules/terminal/TerminalView";
import { EditorView } from "../../modules/editor/EditorView";
import { BrowserView } from "../../modules/browser/BrowserView";
import { FilesView } from "../../modules/files/FilesView";
import { MoviesView } from "../../modules/movies/MoviesView";
import { NotesView } from "../../modules/notes/NotesView";
import { NetworkView } from "../../modules/network/NetworkView";
import { ProfileView } from "../../modules/profile/ProfileView";
import { SystemView } from "../../modules/system/SystemView";
import type { TabId } from "../../types/tab";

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
}

/**
 * All tab views stay mounted, stacked and hidden, so switching tabs never
 * tears down a session, a search or a selection.
 */
export function Workspace(props: WorkspaceProps) {
  const { activeTab } = props;
  const moduleProps = {
    config: props.config,
    workspace: props.workspace,
    onNotice: props.onNotice,
    onHelp: props.onHelp,
    onOpenTerminal: () => props.onSelectTab("terminal"),
  };

  return (
    <box flexGrow={1} position="relative">
      <Layer visible={activeTab === "terminal"}>
        <TerminalView
          workspace={props.workspace}
          snapshot={props.snapshot}
          scrollbackBytes={props.scrollbackBytes}
          prefix={props.prefix}
          hintVisible={props.hintVisible}
          focusEnabled={activeTab === "terminal"}
          registerPane={props.registerPane}
        />
      </Layer>
      <Layer visible={activeTab === "editor"}>
        <EditorView active={activeTab === "editor"} {...moduleProps} />
      </Layer>
      <Layer visible={activeTab === "browser"}>
        <BrowserView active={activeTab === "browser"} {...moduleProps} />
      </Layer>
      <Layer visible={activeTab === "files"}>
        <FilesView active={activeTab === "files"} {...moduleProps} />
      </Layer>
      <Layer visible={activeTab === "notes"}>
        <NotesView active={activeTab === "notes"} {...moduleProps} />
      </Layer>
      <Layer visible={activeTab === "system"}>
        <SystemView active={activeTab === "system"} {...moduleProps} />
      </Layer>
      <Layer visible={activeTab === "network"}>
        <NetworkView active={activeTab === "network"} {...moduleProps} />
      </Layer>
      <Layer visible={activeTab === "movies"}>
        <MoviesView active={activeTab === "movies"} {...moduleProps} />
      </Layer>
      <Layer visible={activeTab === "profile"}>
        <ProfileView active={activeTab === "profile"} {...moduleProps} />
      </Layer>
    </box>
  );
}

function Layer({ visible, children }: { visible: boolean; children: ReactNode }) {
  return (
    <box position="absolute" left={0} top={0} width="100%" height="100%" flexDirection="column" visible={visible}>
      {children}
    </box>
  );
}
