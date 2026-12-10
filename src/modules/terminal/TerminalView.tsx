import { theme } from "../../app/theme";
import { formatChord } from "../../core/config";
import type { TerminalPaneHandle } from "./TerminalPane";
import { TerminalPane } from "./TerminalPane";
import type { LayoutNode, TerminalSnapshot, TerminalWorkspace } from "./terminal-manager";

export interface TerminalViewProps {
  workspace: TerminalWorkspace;
  snapshot: TerminalSnapshot;
  scrollbackBytes: number;
  prefix: string;
  newSession: string;
  hintVisible: boolean;
  focusEnabled: boolean;
  registerPane: (paneId: string, handle: TerminalPaneHandle) => () => void;
}

export function TerminalView({
  workspace,
  snapshot,
  scrollbackBytes,
  prefix,
  newSession,
  hintVisible,
  focusEnabled,
  registerPane,
}: TerminalViewProps) {
  const showBorders = snapshot.paneCount > 1;

  return (
    <box flexGrow={1} flexDirection="column" position="relative">
      {snapshot.layout ? (
        <PaneTree
          node={snapshot.layout}
          workspace={workspace}
          activePaneId={focusEnabled ? snapshot.activePaneId : null}
          showBorders={showBorders}
          scrollbackBytes={scrollbackBytes}
          newSession={newSession}
          registerPane={registerPane}
        />
      ) : (
        <box flexGrow={1} flexDirection="column" alignItems="center" justifyContent="center" gap={1}>
          <text fg={theme.muted}>No sessions</text>
          <text fg={theme.dim}>{formatChord(newSession)} starts a shell</text>
        </box>
      )}

      {hintVisible ? <SplitHint prefix={prefix} /> : null}
    </box>
  );
}

interface PaneTreeProps {
  node: LayoutNode;
  workspace: TerminalWorkspace;
  activePaneId: string | null;
  showBorders: boolean;
  scrollbackBytes: number;
  newSession: string;
  registerPane: (paneId: string, handle: TerminalPaneHandle) => () => void;
}

function PaneTree({
  node,
  workspace,
  activePaneId,
  showBorders,
  scrollbackBytes,
  newSession,
  registerPane,
}: PaneTreeProps) {
  if (node.kind === "pane") {
    const session = workspace.getSession(node.sessionId);
    if (!session) return <box flexGrow={1} />;
    const active = node.paneId === activePaneId;
    const attention = workspace.attentionFor(node.sessionId);
    const marker = attention === "bell" ? "● " : attention === "output" ? "· " : "";
    const title = session.isExited ? `${session.title} · ended` : `${marker}${session.title}`;

    // OpenTUI enables a frame as soon as any border style prop is present, even
    // with border={false}, so those props must be omitted entirely rather than
    // passed as undefined/no-ops.
    const frame = showBorders
      ? {
          border: true,
          borderStyle: "rounded" as const,
          borderColor: active ? theme.borderActive : theme.border,
          title: ` ${title} `,
          titleColor: active ? theme.fg : theme.dim,
          titleAlignment: "left" as const,
        }
      : {};

    return (
      <box
        flexGrow={1}
        flexBasis={0}
        flexDirection="column"
        minWidth={1}
        minHeight={1}
        {...frame}
      >
        <TerminalPane
          session={session}
          active={active}
          scrollbackBytes={scrollbackBytes}
          newSession={newSession}
          onResize={(cols, rows) => workspace.notePaneSize(cols, rows, node.paneId)}
          onReady={(handle) => registerPane(node.paneId, handle)}
        />
      </box>
    );
  }

  return (
    <box flexGrow={1} flexDirection={node.axis} gap={1} minWidth={1} minHeight={1}>
      <box flexGrow={node.ratio} flexBasis={0} minWidth={1} minHeight={1} flexDirection="column">
        <PaneTree
          node={node.first}
          workspace={workspace}
          activePaneId={activePaneId}
          showBorders={showBorders}
          scrollbackBytes={scrollbackBytes}
          newSession={newSession}
          registerPane={registerPane}
        />
      </box>
      <box flexGrow={1 - node.ratio} flexBasis={0} minWidth={1} minHeight={1} flexDirection="column">
        <PaneTree
          node={node.second}
          workspace={workspace}
          activePaneId={activePaneId}
          showBorders={showBorders}
          scrollbackBytes={scrollbackBytes}
          newSession={newSession}
          registerPane={registerPane}
        />
      </box>
    </box>
  );
}

function SplitHint({ prefix }: { prefix: string }) {
  const chord = formatChord(prefix);
  return (
    <box
      position="absolute"
      left={2}
      bottom={1}
      flexDirection="column"
      border
      borderStyle="rounded"
      borderColor={theme.border}
      backgroundColor={theme.surfaceSoft}
      paddingX={1}
      title=" splits "
      titleColor={theme.muted}
    >
      <text fg={theme.fg}>Split horizontal: {chord} S</text>
      <text fg={theme.fg}>Split vertical: {chord} V</text>
      <text fg={theme.fg}>Navigate panes: {chord} H/J/K/L</text>
      <text fg={theme.dim}>Esc to dismiss</text>
    </box>
  );
}
