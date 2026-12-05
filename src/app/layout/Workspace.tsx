import type { ReactNode } from "react";
import type { TerminalSnapshot, TerminalWorkspace } from "../../modules/terminal/terminal-manager";
import type { TerminalPaneHandle } from "../../modules/terminal/TerminalPane";
import { TerminalView } from "../../modules/terminal/TerminalView";
import { EditorView } from "../../modules/editor/EditorView";
import { BrowserView } from "../../modules/browser/BrowserView";
import { YouTubeView } from "../../modules/youtube/YouTubeView";
import { NotesView } from "../../modules/notes/NotesView";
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
}

/**
 * All tab views stay mounted, stacked and hidden, so switching tabs never
 * tears down a session or its emulator state.
 */
export function Workspace(props: WorkspaceProps) {
  const { activeTab } = props;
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
        <EditorView />
      </Layer>
      <Layer visible={activeTab === "browser"}>
        <BrowserView />
      </Layer>
      <Layer visible={activeTab === "youtube"}>
        <YouTubeView />
      </Layer>
      <Layer visible={activeTab === "notes"}>
        <NotesView />
      </Layer>
      <Layer visible={activeTab === "system"}>
        <SystemView />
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
